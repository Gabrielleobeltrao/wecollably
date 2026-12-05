// Campaign execution engine. Lê campanhas active + decide quem mandar AGORA
// usando a mesma schedule engine que a UI prevê (contactSchedule.ts).
//
// Garantias chave:
//  - Determinismo: schedule é o "guia da verdade". Não improvisa ordem.
//  - Auto-pausa quando email cap mensal esgota (escolha do user).
//  - Marca Conversation.campaignId em cada send pra trackOpen/reply hooks.
//  - Idempotência: se uma conv já existe pra (campaign, brand, email),
//    não tenta enviar de novo.

import { Campaign } from "../models/campaign.js"
import { User, PLAN_LIMITS } from "../models/user.js"
import { Brand } from "../models/brand.js"
import { Conversation } from "../models/conversation.js"
import { buildContactSchedule, type ContactInput, type ContactAssignment } from "../lib/contactSchedule.js"
import { dateKey } from "../lib/campaignSchedule.js"
import {
  fillPlaceholders,
  inferFirstNameFromEmail,
  injectOpenPixel,
  newTrackingId,
  startOutreach,
} from "./outreach.js"
import { buildSocialVars } from "../lib/socialTemplateVars.js"
import { notifyUsageThresholdAlerts } from "./webPush.js"
import { generateCampaignEmail } from "./campaignAiEmail.js"
import { getCooldownFor } from "./manualCooldown.js"
import { isCampaignEmailSendingEnabled } from "./campaignEmailGate.js"
import { getPublicApiBaseUrl } from "./publicApiUrl.js"
import { isPlatformEmailAddress } from "./internalEmail.js"
import { getQuotaPeriodKey } from "../lib/quotaPeriod.js"
import { getBillableEmailUsage } from "./emailQuotaUsage.js"

const HARD_DAILY_CAP = 15
// 2/hora = 1 a cada 30 minutos. Mesmo valor do frontend (CampaignNew).
const EMAILS_PER_HOUR = 2

async function remainingEmailsForUser(user: any): Promise<number> {
  const plan = (user?.plan || "free") as keyof typeof PLAN_LIMITS
  const limit = PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth
  const used = await getBillableEmailUsage(user._id, user)
  return Math.max(0, limit - used)
}

// Escolhe template pra envio HOJE — checa templateRules (override por mês)
// antes de cair no initialTemplateId default. Primeira regra que bate o mês
// atual ganha (mesma semântica da UI).
function pickTemplateForToday(campaign: any, userTemplates: any[]): any | null {
  const todayMonth = new Date().getMonth() + 1  // 1-12
  const rules = Array.isArray(campaign.templateRules) ? campaign.templateRules : []
  for (const r of rules) {
    const months = Array.isArray(r.months) ? r.months : []
    if (months.length === 0 || months.includes(todayMonth)) {
      const tpl = userTemplates.find((t) => String(t?._id || t?.id) === String(r.templateId))
      if (tpl?.body) return tpl
    }
  }
  // Fallback: initial
  return userTemplates.find((t) => String(t?._id || t?.id) === String(campaign.initialTemplateId)) || null
}

async function dispatchOneCampaign(campaign: any, now: Date): Promise<{ sent: number; skipped: number; paused: boolean }> {
  const result = { sent: 0, skipped: 0, paused: false }

  // ===== Schedule gates =====
  const sched = campaign.schedule || {}
  const sendDays: number[] = Array.isArray(sched.sendDays) ? sched.sendDays : [1,2,3,4,5]
  const sendHourStart: number = Number.isFinite(sched.sendHourStart) ? sched.sendHourStart : 9
  const sendHourEnd: number = Number.isFinite(sched.sendHourEnd) ? sched.sendHourEnd : 18
  const dow = now.getDay()
  const hr = now.getHours()
  if (!sendDays.includes(dow)) return result
  if (hr < sendHourStart || hr >= sendHourEnd) return result

  // ===== Resolve user (templates + plan + email usage) =====
  const user = await User.findById(campaign.userId).lean() as any
  if (!user) return result

  const remEmails = await remainingEmailsForUser(user)
  if (remEmails <= 0) {
    await Campaign.updateOne(
      { _id: campaign._id, status: "active" },
      {
        $set: { status: "paused", pausedAt: now },
        $push: { events: { kind: "paused", at: now, text: "Auto-paused: monthly email cap reached", detail: "monthly_cap" } },
      },
    )
    // Mesma regra do pause manual: silencia FUs + ONR pendentes nessa campaign.
    await Conversation.updateMany(
      { campaignId: campaign._id, status: "open" },
      { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "campaign_paused" } },
    )
    result.paused = true
    return result
  }

  // ===== Build contact list (brand × email) from queue =====
  const queue: any[] = Array.isArray(campaign.queue) ? campaign.queue : []
  const allContacts: ContactInput[] = []
  for (const q of queue) {
    const emails: string[] = Array.isArray(q.emails) ? q.emails : []
    const pausedEmails = new Set((q.pausedEmails || []).map((email: string) => String(email).toLowerCase()))
    for (const em of emails) {
      const normalized = String(em || "").toLowerCase()
      if (normalized && !pausedEmails.has(normalized)) allContacts.push({ brandId: String(q.brandId), email: normalized })
    }
  }
  if (allContacts.length === 0) return result

  // ===== Lookup conversations already created for this campaign =====
  // cycleLockSet = pares cuja última conv ainda está dentro do cooldown
  //                regular (loopCooldownDays). Não disparam até cooldown bater.
  // repliedSet   = pares com reply dentro de 3 MESES (anti-spam). Após 3m,
  //                liberam (mas só voltam à campanha se forem re-adicionados
  //                à queue manualmente via swap — replied removidos saíram).
  const loopCooldownDays = Number(sched.loopCooldownDays) || 30
  const COOLDOWN_MS = loopCooldownDays * 86_400_000
  const REPLY_COOLDOWN_MS = 90 * 86_400_000  // 3 meses — regra anti-spam pós-reply
  const existingConvs = await Conversation.find({ $or: [{ campaignId: campaign._id }, { campaignIds: campaign._id }] })
    .select({ brandId: 1, brandEmail: 1, status: 1, createdAt: 1, repliedAt: 1 }).lean() as any[]
  const cycleLockSet = new Set<string>()
  const repliedSet = new Set<string>()
  const latestByPair = new Map<string, { createdAt: Date; replied: boolean; repliedAt: Date | null }>()
  for (const c of existingConvs) {
    const key = `${c.brandId}|${String(c.brandEmail).toLowerCase()}`
    const isReplied = c.status === "replied"
    const prev = latestByPair.get(key)
    if (!prev || +new Date(c.createdAt) > +new Date(prev.createdAt)) {
      latestByPair.set(key, {
        createdAt: c.createdAt,
        replied: prev?.replied || isReplied,
        repliedAt: isReplied ? (c.repliedAt || c.createdAt) : (prev?.repliedAt || null),
      })
    } else if (isReplied) {
      latestByPair.set(key, {
        ...prev, replied: true,
        repliedAt: prev?.repliedAt || c.repliedAt || c.createdAt,
      })
    }
  }
  const now2 = now.getTime()
  for (const [key, info] of latestByPair) {
    if (info.replied) {
      const repliedAt = info.repliedAt || info.createdAt
      if (now2 - new Date(repliedAt).getTime() < REPLY_COOLDOWN_MS) {
        repliedSet.add(key)  // ainda no cooldown anti-spam
      }
      // else: 3+ meses passados, libera (mas só volta se re-adicionado à queue)
    } else if (now2 - new Date(info.createdAt).getTime() < COOLDOWN_MS) {
      cycleLockSet.add(key)
    }
    // else: passou do cooldown regular e não respondeu → eligível pra novo ciclo
  }
  // pending = sem conv OU (conv expirou cooldown E não respondeu)
  const pendingContacts = allContacts.filter((c) => {
    const key = `${c.brandId}|${c.email}`
    return !cycleLockSet.has(key) && !repliedSet.has(key)
  })
  // sentSet aqui é só pra checks de idempotência intra-tick — usa o
  // cycleLockSet pra cobrir conv recém-criada DURANTE este tick.
  const sentSet = new Set<string>(cycleLockSet)
  if (pendingContacts.length === 0) {
    // A paused contact is intentionally waiting; do not mark the campaign
    // completed while any selected contact is paused.
    const hasPausedContacts = queue.some((item) => (item.pausedEmails || []).length > 0)
    if (hasPausedContacts) return result
    // Tudo já foi enviado — campaign provavelmente já deveria estar completed.
    // Verifica e marca se onSentAll está ligado.
    if (campaign.stops?.onSentAll) {
      await Campaign.updateOne(
        { _id: campaign._id, status: "active" },
        {
          $set: { status: "completed", completedAt: now },
          $push: { events: { kind: "completed", at: now, text: "Campaign completed: all contacts dispatched" } },
        },
      )
    }
    return result
  }

  // ===== Build schedule pra contatos PENDENTES =====
  // Importante: passa pendingContacts (não allContacts) — assim os slots
  // disponíveis nos próximos dias respeitam o tamanho real do que falta enviar.
  // startDate = HOJE direto (não effectiveStartDate, que pularia hoje). Pro
  // dispatcher só importa "quem fira HOJE": já estamos dentro da sending window
  // (gate no topo da função garante), então hoje tem que ser distribuído.
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startDate = today

  const followupEnabled = !!campaign.followup?.enabled
  const followupSteps = followupEnabled ? (Array.isArray(campaign.followup.templateIds) ? campaign.followup.templateIds.length : 0) : 0
  const followupDelayDays = Number.isFinite(campaign.followup?.delayDays) ? campaign.followup.delayDays : 7
  // loopCooldownDays já resolvido acima a partir de sched.loopCooldownDays
  const hoursWindow = Math.max(1, sendHourEnd - sendHourStart)
  const maxPerDay = Math.min(HARD_DAILY_CAP, hoursWindow * EMAILS_PER_HOUR)
  const contactsPerWeek = Number.isFinite(sched.contactsPerWeek) ? sched.contactsPerWeek : 5

  const schedule = buildContactSchedule({
    contacts: pendingContacts,
    followupEnabled,
    followupSteps,
    followupDelayDays,
    loopCooldownDays,
    sendDays,
    sendHourStart,
    sendHourEnd,
    maxPerDay,
    contactsPerWeek,
    monthlyEmailBudget: null,
    startDate,
  })

  // ===== Pega as assignments de HOJE que já passaram do horário =====
  // Defensive: mesmo que o buildContactSchedule já enforce 1 por brand/dia,
  // dedupamos por brandId aqui pra garantir que um tick NUNCA dispare 2+
  // emails pra mesma brand (anti-cluster pra gateway tipo Mimecast).
  const todayKey = dateKey(today)
  const dedupByBrand = new Map<string, ContactAssignment>()
  for (const a of (schedule.byDay.get(todayKey) || [])) {
    if (a.kind !== "initial" && a.kind !== "re-initial") continue
    if (a.datetime > now) continue
    if (!dedupByBrand.has(a.brandId)) dedupByBrand.set(a.brandId, a)
  }
  const todayAssignments = Array.from(dedupByBrand.values())
  if (todayAssignments.length === 0) return result

  // ===== Resolve templates =====
  const userTemplates: any[] = Array.isArray(user.templates) ? user.templates : []
  const tpl = pickTemplateForToday(campaign, userTemplates)
  // Sem template só é impeditivo no modo template. Com IA o corpo e o assunto
  // vêm da geração, então uma template apagada não pode travar a campanha.
  if (!tpl && !campaign.aiGeneration?.enabled) {
    console.warn(`[campaignDispatcher] campaign ${campaign._id} has no valid template — skipping`)
    return result
  }

  const fuTemplateIds = followupEnabled && Array.isArray(campaign.followup.templateIds)
    ? campaign.followup.templateIds.filter(Boolean)
    : []

  // Campanha com IA escreve TODOS os emails (inicial e follow-ups). O corpo
  // dos follow-ups é gerado pelo followupSender no momento do disparo.
  const aiEnabled = !!campaign.aiGeneration?.enabled

  // Quantos follow-ups agendar. Sem IA = 1 por template escolhido. Com IA não
  // há templates, então vem do campo `steps` — sem isso o outreach agendaria
  // zero follow-ups e a sequência morreria no inicial.
  const fuSteps = aiEnabled
    ? Math.max(0, Number(campaign.followup?.steps) || 0)
    : fuTemplateIds.length

  // ===== Pré-carrega brands pra montar template vars =====
  const brandIds = Array.from(new Set(todayAssignments.map((a) => a.brandId)))
  const brands = await Brand.find({ _id: { $in: brandIds } }).lean() as any[]
  const brandById = new Map(brands.map((b) => [String(b._id), b]))

  // ===== Loop de envio =====
  let cap = remEmails
  for (const a of todayAssignments) {
    if (cap <= 0) {
      // Cap esgotou meio do tick → pausa
      const t = new Date()
      await Campaign.updateOne(
        { _id: campaign._id, status: "active" },
        {
          $set: { status: "paused", pausedAt: t },
          $push: { events: { kind: "paused", at: t, text: "Auto-paused: monthly email cap reached", detail: "monthly_cap" } },
        },
      )
      await Conversation.updateMany(
        { campaignId: campaign._id, status: "open" },
        { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "campaign_paused" } },
      )
      result.paused = true
      return result
    }

    // Re-check idempotência (em concorrência com outro tick) + skip replied
    const dupKey = `${a.brandId}|${a.email}`
    if (sentSet.has(dupKey) || repliedSet.has(dupKey)) continue
    const existing = await Conversation.findOne({
      $or: [{ campaignId: campaign._id }, { campaignIds: campaign._id }],
      brandId: a.brandId,
      brandEmail: a.email,
    }).select("status").lean() as any
    if (existing) {
      sentSet.add(dupKey)
      if (existing.status === "replied") repliedSet.add(dupKey)
      continue
    }

    const brand = brandById.get(a.brandId)
    if (!brand) {
      result.skipped++
      continue
    }

    // ===== Skip se email bouceou DEPOIS de entrar na campanha =====
    // queue.emails é snapshot do momento da criação; checa estado atual
    // da emailList do Brand pra não desperdiçar send em endereço morto.
    const brandEmailEntry = (Array.isArray(brand.emailList) ? brand.emailList : [])
      .find((e: any) => String(e?.email || "").toLowerCase() === a.email)
    if (!isPlatformEmailAddress(a.email) && brandEmailEntry?.bouncedAt) {
      await Campaign.updateOne(
        { _id: campaign._id },
        { $push: { events: { kind: "skipped", at: new Date(), text: `Skipped ${brand.name}: email bounced`, detail: `${a.email} · ${brandEmailEntry.bounceReason || "invalid address"}` } } },
      )
      result.skipped++
      continue
    }

    // ===== Cooldown anti-spam (compartilhado com manual sends) =====
    const cdList = await getCooldownFor(String(campaign.userId), [a.email])
    const cd = isPlatformEmailAddress(a.email) ? null : cdList[0]
    if (cd && !cd.allowed) {
      await Campaign.updateOne(
        { _id: campaign._id },
        { $push: { events: { kind: "skipped", at: new Date(), text: `Skipped ${brand.name}: cooldown active`, detail: "cooldown" } } },
      )
      result.skipped++
      continue
    }

    // ===== Monta o conteúdo do email =====
    const normalizedList = Array.isArray(brand.emailList)
      ? brand.emailList.map((e: any) => (typeof e === "string" ? { email: e } : e))
      : []
    const info = normalizedList.find((e: any) => String(e?.email || "").toLowerCase() === a.email)
    const firstName = info?.firstname || inferFirstNameFromEmail(a.email)
    const vars = { firstName, companyName: brand.name || "", ...buildSocialVars(user) }

    let subject: string
    let renderedHtml: string

    if (aiEnabled) {
      // ===== Geração por IA (mesmo caminho do BrandPopup) =====
      const gen = await generateCampaignEmail({
        userDoc:  user,
        brandId:  a.brandId,
        prompt:   String(campaign.aiGeneration?.prompt || ""),
        options:  campaign.aiGeneration || {},
      })

      if (gen.status === "credits_exhausted" || gen.status === "not_configured") {
        // Decisão de produto: em vez de enviar a template (que o user não
        // escolheu pra este envio), pausa e avisa. O motivo fica persistido
        // pra UI explicar e oferecer as saídas.
        const t = new Date()
        const reasonText = gen.status === "credits_exhausted"
          ? "Auto-paused: AI credits ran out"
          : "Auto-paused: AI generation is not available"
        await Campaign.updateOne(
          { _id: campaign._id, status: "active" },
          {
            $set: { status: "paused", pausedAt: t, pausedReason: "ai_credits_exhausted" },
            $push: { events: { kind: "paused", at: t, text: reasonText, detail: "ai_credits" } },
          },
        )
        await Conversation.updateMany(
          { campaignId: campaign._id, status: "open" },
          { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "campaign_paused" } },
        )
        result.paused = true
        return result
      }

      if (gen.status === "failed") {
        // Erro transitório (rede/provider) — NÃO pausa a campanha. Pula este
        // contato; o próximo tick tenta de novo.
        await Campaign.updateOne(
          { _id: campaign._id },
          { $push: { events: { kind: "skipped", at: new Date(), text: `Skipped ${brand.name}: AI generation failed`, detail: gen.reason } } },
        )
        result.skipped++
        continue
      }

      // A IA já escreve com o nome da brand/contato embutido, mas ainda
      // passamos pelo fillPlaceholders: se ela usar {{firstName}} etc, resolve.
      subject = fillPlaceholders(gen.subject || tpl.title || "", vars)
      renderedHtml = fillPlaceholders(gen.body, vars)
    } else {
      subject = fillPlaceholders(tpl.title || "", vars)
      renderedHtml = fillPlaceholders(tpl.body || "", vars)
    }

    const BASE = getPublicApiBaseUrl()
    const trackingId = newTrackingId()
    const trackedHtml = injectOpenPixel(renderedHtml, BASE, trackingId)

    try {
      const r = await startOutreach({
        userId:     String(campaign.userId),
        brandId:    a.brandId,
        brandEmail: a.email,
        campaignId: String(campaign._id),
        subject:    subject || "(no subject)",
        html:       trackedHtml,
        trackingId,
        followup: followupEnabled && fuSteps > 0
          ? { enabled: true, delayDays: followupDelayDays, templateIds: fuTemplateIds, steps: fuSteps }
          : { enabled: false, delayDays: 7, templateIds: [], steps: 0 },
      })

      // Marca conv como sendo dessa campaign (vital pra reply/open hooks)
      await Conversation.updateOne(
        { _id: r.conversationId },
        { $set: { campaignId: campaign._id } },
      )

      // Internal WeCollab conversations do not consume the creator's monthly
      // email allowance. The Message record still appears in inbox activity.
      if (!r.internal) {
        const mk = getQuotaPeriodKey(user)
        await User.updateOne(
          { _id: campaign.userId },
          {
            $inc: { totalEmailsSent: 1, "emailUsage.sent": 1 },
            $set: { "emailUsage.monthKey": mk },
          },
        )
        void notifyUsageThresholdAlerts(String(campaign.userId))
      }

      // Bump campaign stats + log event
      await Campaign.updateOne(
        { _id: campaign._id },
        {
          $inc: { "stats.totalSent": 1 },
          $set: { "stats.lastSentAt": new Date() },
          $push: { events: { kind: "sent", at: new Date(), text: `Sent to ${brand.name}`, detail: a.email } },
        },
      )

      // Atualiza queue item: marca como "sent" quando TODOS os emails do brand foram enviados
      sentSet.add(dupKey)
      const brandQueueItem = queue.find((q) => String(q.brandId) === a.brandId)
      if (brandQueueItem) {
        const allBrandEmails: string[] = Array.isArray(brandQueueItem.emails) ? brandQueueItem.emails : []
        const allSent = allBrandEmails.every((em) => sentSet.has(`${a.brandId}|${String(em).toLowerCase()}`))
        if (allSent) {
          await Campaign.updateOne(
            { _id: campaign._id, "queue.brandId": brandQueueItem.brandId },
            { $set: { "queue.$.status": "sent", "queue.$.sentAt": new Date(), "queue.$.conversationId": r.conversationId } },
          )
        }
      }

      cap--
      result.sent++
    } catch (e: any) {
      console.error(`[campaignDispatcher] send failed ${a.brandId}/${a.email}:`, e?.message || e)
      await Campaign.updateOne(
        { _id: campaign._id },
        { $push: { events: { kind: "skipped", at: new Date(), text: `Failed to send to ${brand.name}`, detail: e?.message || String(e) } } },
      )
      result.skipped++
    }
  }

  return result
}

/**
 * Loop principal: lê todas as campanhas active e tenta dispachar.
 * Rodado pelo cron via scheduler/campaign.ts.
 */
export async function runCampaignDispatcher() {
  if (!isCampaignEmailSendingEnabled()) return
  const now = new Date()
  const active = await Campaign.find({ status: "active" }).lean() as any[]
  if (active.length === 0) return
  let totalSent = 0, totalSkipped = 0, paused = 0
  for (const c of active) {
    try {
      const r = await dispatchOneCampaign(c, now)
      totalSent += r.sent
      totalSkipped += r.skipped
      if (r.paused) paused++
    } catch (err) {
      console.error(`[campaignDispatcher] campaign ${c._id} failed:`, err)
    }
  }
  if (totalSent > 0 || totalSkipped > 0 || paused > 0) {
    console.log(`[campaignDispatcher] tick → sent=${totalSent} skipped=${totalSkipped} paused=${paused}`)
  }
}
