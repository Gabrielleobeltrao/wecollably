import dayjs from "dayjs"
import { PLAN_LIMITS, User, hasFollowups } from "../models/user.js"
import { FOLLOWUP_LIMITS } from "../lib/followupLimits.js"
import { Brand } from "../models/brand.js"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { Campaign } from "../models/campaign.js"
import { getMailer } from "../services/mailer/index.js"
import { invalidateInboxSummary } from "../services/inboxSummary.js"
import { buildSocialVars } from "../lib/socialTemplateVars.js"
import { generateCampaignFollowup } from "../services/campaignAiEmail.js"
import { isCampaignEmailSendingEnabled } from "../services/campaignEmailGate.js"
import { notifyUsageThresholdAlerts } from "../services/webPush.js"
import { getPublicApiBaseUrl } from "../services/publicApiUrl.js"
import { isPlatformEmailAddress } from "../services/internalEmail.js"
import { getQuotaPeriodKey } from "../lib/quotaPeriod.js"
import {
  assertQueuedEmailWithinQuota,
  EMAIL_MONTH_QUOTA_EXCEEDED,
  getBillableEmailUsage,
} from "../services/emailQuotaUsage.js"
import {
  fillPlaceholders,
  inferFirstNameFromEmail,
  injectOpenPixel,
  newTrackingId,
} from "../services/outreach.js"

const MAX_CLAIMS_PER_RUN = 200
const RESCHEDULE_ON_ERROR_MINUTES = 60
const CLAIM_TTL_MINUTES = 5            // se worker crashar, retry após esse tempo
const JITTER_MAX_HOURS  = 2            // espalha sends pra evitar bursts

/** Calcula próximo nextFollowupAt com jitter ±JITTER_MAX_HOURS pra evitar bunching. */
function nextWithJitter(delayDays: number): Date {
  const jitterMs = (Math.random() * 2 - 1) * JITTER_MAX_HOURS * 60 * 60 * 1000
  return dayjs().add(delayDays, "day").add(jitterMs, "millisecond").toDate()
}

function getMonthKey() {
  return dayjs().format("YYYY-MM")
}

function remainingFollowupsForUser(user: any) {
  const raw = user?.followupSettings?.monthlyLimit
  // null/0 = sem teto específico de follow-up (ainda fica sujeito ao limite total do plano)
  if (raw == null || Number(raw) <= 0) return Infinity
  const monthlyLimit = Math.max(0, Number(raw))
  const mk = getMonthKey()
  const fu = user?.followupUsage || { monthKey: mk, sent: 0 }
  const used = fu.monthKey === mk ? (fu.sent || 0) : 0
  return Math.max(0, monthlyLimit - used)
}

async function remainingEmailsForUser(user: any) {
  const plan = (user?.plan || "free") as keyof typeof PLAN_LIMITS
  const limit = PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth
  const used = await getBillableEmailUsage(user._id, user)
  return Math.max(0, limit - used)
}

function slugifyName(first?: string, last?: string): string {
  const base = `${first || ""}-${last || ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
  return base || "creator"
}

/**
 * Processa um único follow-up vencido (Conversation com nextFollowupAt <= now).
 * O lock é feito pelo runner (claim via findOneAndUpdate).
 */
async function processOneConversation(conv: any) {
  if (isPlatformEmailAddress(conv.brandEmail)) {
    await Conversation.updateOne({ _id: conv._id }, {
      $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "internal_platform_address" },
    })
    return
  }
  const user = await User.findById(conv.userId).lean() as any
  if (!user) return

  // Se a conv pertence a uma campanha NÃO-ativa, silencia.
  // Belt-and-suspenders: a rota /campaigns/:id/pause já zera nextFollowupAt em
  // bulk, mas se o sender pegou a conv num race condition (paused entre claim
  // e fire), aborta sem enviar.
  // Campanha dona da conv (quando houver) — precisamos dela pro status E pra
  // saber se os emails desta campanha são escritos por IA.
  let campaign: any = null
  if (conv.campaignId) {
    campaign = await Campaign.findById(conv.campaignId)
      .select("status aiGeneration queue").lean() as any
    if (!campaign || campaign.status !== "active") {
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextFollowupAt: null, stopReason: "campaign_not_active" } },
      )
      return
    }
    const enrolledItem = (campaign.queue || []).find((item: any) =>
      String(item.brandId) === String(conv.brandId)
      && (item.emails || []).some((email: string) => String(email).toLowerCase() === String(conv.brandEmail).toLowerCase()),
    )
    if (!enrolledItem) {
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "removed_from_campaign" } },
      )
      return
    }
    if ((enrolledItem.pausedEmails || []).some((email: string) => String(email).toLowerCase() === String(conv.brandEmail).toLowerCase())) {
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: {
          nextFollowupAt: null,
          pausedCampaignFollowupAt: conv.nextFollowupAt || null,
          stopReason: "campaign_contact_paused",
        } },
      )
      return
    }
  }

  const fu = (user.followupSettings || {}) as { enabled?: boolean; delayDays?: number; maxCount?: number }
  const enabled = hasFollowups(user.plan) && !!fu.enabled

  // Configs vivas do usuário sobrescrevem o snapshot, sempre dentro dos limites anti-spam.
  const rawMaxCount   = Number.isFinite(fu.maxCount)  ? Number(fu.maxCount)  : conv.followupMax
  const rawDelayDays  = Number.isFinite(fu.delayDays) ? Number(fu.delayDays) : conv.followupDelayDays
  const maxCount   = Math.min(FOLLOWUP_LIMITS.maxCount.max,  Math.max(0, rawMaxCount))
  const delayDays  = Math.min(FOLLOWUP_LIMITS.delayDays.max, Math.max(FOLLOWUP_LIMITS.delayDays.min, rawDelayDays))

  if (!enabled || maxCount <= 0) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextFollowupAt: null, stopReason: !enabled ? "disabled_by_user" : "max_count_zero" } },
    )
    return
  }

  // Já recebeu reply? Não manda mais FU.
  if (conv.status === "replied" || conv.status === "archived" || conv.status === "closed") {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextFollowupAt: null, stopReason: `conversation_${conv.status}` } },
    )
    return
  }

  // Já atingiu o cap?
  if ((conv.followupIndex || 0) >= maxCount) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextFollowupAt: null, stopReason: "max_followups_reached" } },
    )
    return
  }

  // Quotas mensais
  if (remainingFollowupsForUser(user) <= 0) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextFollowupAt: null, stopReason: "monthly_followup_limit_reached" } },
    )
    return
  }
  if (await remainingEmailsForUser(user) <= 0) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextFollowupAt: null, stopReason: "monthly_email_limit_reached" } },
    )
    return
  }

  // Último outbound (pra encadear In-Reply-To/References)
  const lastOutbound = await Message.findOne({
    conversationId: conv._id,
    direction:      "outbound",
  }).sort({ createdAt: -1 }).lean() as any

  if (!lastOutbound) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextFollowupAt: null, stopReason: "no_previous_outbound" } },
    )
    return
  }

  const newIndex = (conv.followupIndex || 0) + 1
  // Template do step — vem do snapshot da conversa (FU#1 = followupTemplateIds[0]).
  // Fallback no último ID disponível pra manter voz se conv tem menos IDs que max.
  // Last fallback: user.followupTemplates legado (back-compat com convs antigas).
  const convTplIds: string[] = Array.isArray((conv as any).followupTemplateIds) ? (conv as any).followupTemplateIds : []
  const targetTplId = convTplIds[newIndex - 1] || convTplIds[convTplIds.length - 1] || null
  const convSteps: any[] = Array.isArray((conv as any).followupSteps) ? (conv as any).followupSteps : []
  const targetStep = convSteps[newIndex - 1] || convSteps[convSteps.length - 1] || null

  let fuTpl: { body: string } | null = null
  if (targetStep?.mode === "manual" && String(targetStep.body || "").trim()) {
    fuTpl = { body: String(targetStep.body) }
  } else if (targetStep?.mode === "template" && targetStep.templateId) {
    const userTpls: any[] = Array.isArray((user as any).templates) ? (user as any).templates : []
    const tpl = userTpls.find((t) => String(t?._id || t?.id) === String(targetStep.templateId))
    if (tpl?.body) fuTpl = { body: tpl.body }
  } else if (targetTplId) {
    const userTpls: any[] = Array.isArray((user as any).templates) ? (user as any).templates : []
    const tpl = userTpls.find((t) => String(t?._id || t?.id) === String(targetTplId))
    if (tpl?.body) fuTpl = { body: tpl.body }
  }
  if (!fuTpl) {
    // Fallback legado: convs antigas (pré-refactor) usavam user.followupTemplates
    const legacy: any[] = Array.isArray((user as any).followupTemplates) ? (user as any).followupTemplates : []
    const legacyTpl = legacy[newIndex - 1] || legacy[legacy.length - 1] || null
    if (legacyTpl?.body) fuTpl = { body: legacyTpl.body }
  }

  const brand = conv.brandId ? await Brand.findById(conv.brandId).lean() as any : null
  const companyName = brand?.name || ""

  const normalizedList = Array.isArray(brand?.emailList)
    ? brand.emailList.map((e: any) => (typeof e === "string" ? { email: e } : e))
    : []
  const info = normalizedList.find((e: any) => String(e?.email || "").toLowerCase() === String(conv.brandEmail).toLowerCase())

  // Skip se o email tá marcado como bounced — não desperdiça send em endereço morto.
  if (info?.bouncedAt) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextFollowupAt: null, stopReason: "email_bounced" } },
    )
    return
  }
  // Nota: aqui NÃO chama checkCooldown. Follow-up vai como reply no mesmo
  // thread (In-Reply-To + References) — não é cold outreach novo. O delay do
  // FU (min 3 dias) já é o anti-spam dele, e o checkCooldown bloqueia em
  // 100% dos casos onde FU deveria disparar (brand sem reply = lastReplyAt
  // null = cooldown ativo).

  const firstName = info?.firstname || inferFirstNameFromEmail(conv.brandEmail)

  // ===== Corpo do follow-up: IA ou template =====
  // Campanhas com aiGeneration escrevem TODOS os emails por IA, não só o
  // inicial — senão a voz mudaria no meio da thread.
  let rawHtml: string | null = null

  if (campaign?.aiGeneration?.enabled) {
    const gen = await generateCampaignFollowup({
      userDoc:      user,
      brandId:      String(conv.brandId || ""),
      campaignPrompt: String(campaign.aiGeneration?.prompt || ""),
      previousHtml: String(lastOutbound.html || lastOutbound.text || ""),
      stepNumber:   newIndex,
      options:      campaign.aiGeneration || {},
    })

    if (gen.status === "credits_exhausted" || gen.status === "not_configured") {
      // Mesma regra do inicial: sem crédito, a campanha PAUSA em vez de mandar
      // algo que o usuário não escolheu.
      const t = new Date()
      await Campaign.updateOne(
        { _id: conv.campaignId, status: "active" },
        {
          $set: { status: "paused", pausedAt: t, pausedReason: "ai_credits_exhausted" },
          $push: { events: { kind: "paused", at: t, text: "Auto-paused: AI credits ran out on a follow-up", detail: "ai_credits" } },
        },
      )
      await Conversation.updateMany(
        { campaignId: conv.campaignId, status: "open" },
        { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "campaign_paused" } },
      )
      return
    }

    if (gen.status === "failed") {
      // Transitório — reagenda pra daqui a pouco em vez de queimar o step.
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
      )
      return
    }

    rawHtml = gen.body
  }

  if (!rawHtml) {
    rawHtml = fuTpl?.body?.trim()
      ? fuTpl.body
      : `<p>Hi {{firstName}},</p>
<p>Just following up on my previous email about {{companyName}}. I'd love to hear your thoughts when you have a moment.</p>
<p>Best,<br/>${[user.firstName, user.lastName].filter(Boolean).join(" ")}</p>`
  }

  const vars = { firstName, companyName, ...buildSocialVars(user as any) }
  const renderedHtml = fillPlaceholders(rawHtml, vars)

  const BASE = getPublicApiBaseUrl()
  const trackingId = newTrackingId()
  const trackedHtml = injectOpenPixel(renderedHtml, BASE, trackingId)

  const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "").trim()
  if (!MAIL_FROM_DOMAIN) {
    console.error("[followupSender] MAIL_FROM_DOMAIN not configured")
    return
  }
  const localPart = (user as any).username || slugifyName(user.firstName, user.lastName)
  const fromAddress = `${localPart}@${MAIL_FROM_DOMAIN}`
  const fromName    = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()
  const subject     = (lastOutbound.subject || conv.subject || "").startsWith("Re:")
    ? (lastOutbound.subject || conv.subject)
    : `Re: ${lastOutbound.subject || conv.subject || ""}`.trim()

  const inReplyTo  = lastOutbound.messageId || undefined
  const references = [lastOutbound.references, lastOutbound.messageId].filter(Boolean).join(" ") || undefined

  // Cria o Message ANTES de tentar enviar — fica em "queued" e atualiza pra "sent"/"failed".
  // Flags isFollowup/followupIndex marcam que é envio do scheduler (não reply manual).
  const msg = await Message.create({
    conversationId: conv._id,
    userId:         conv.userId,
    direction:      "outbound",
    fromAddress,
    fromName,
    toAddress:      conv.brandEmail,
    subject,
    html:           trackedHtml,
    text:           "",
    provider:       "resend",
    inReplyTo:      inReplyTo || null,
    references:     references || null,
    status:         "queued",
    trackingId,
    isFollowup:     true,
    followupIndex:  newIndex,
    countsTowardEmailQuota: true,
  })

  try {
    await assertQueuedEmailWithinQuota(msg._id, conv.userId, user)
    const mailer = getMailer()
    const result = await mailer.send({
      from:       { address: fromAddress, name: fromName || undefined },
      to:         conv.brandEmail,
      replyTo:    conv.replyAddress,
      subject,
      html:       trackedHtml,
      inReplyTo,
      references,
      tags: {
        conversationId: conv._id.toString(),
        messageId:      msg._id.toString(),
        kind:           "followup",
      },
    })

    await Message.updateOne(
      { _id: msg._id },
      { $set: { status: "sent", providerMsgId: result.providerMsgId, messageId: result.messageId } },
    )

    const hasMore = newIndex < maxCount
    const next = hasMore ? nextWithJitter(delayDays) : null
    await Conversation.updateOne(
      { _id: conv._id },
      {
        $set: {
          followupIndex:  newIndex,
          nextFollowupAt: next,
          lastMessageAt:  new Date(),
          stopReason:     null, // sucesso limpa qualquer reason anterior
        },
      },
    )
    void invalidateInboxSummary(String(conv.userId))

    // Contadores do user
    const mk = getQuotaPeriodKey(user)
    const followupMonthKey = getMonthKey()
    await User.updateOne(
      { _id: user._id },
      {
        $inc: {
          totalEmailsSent:         1,
          totalFollowupEmailsSent: 1,
          "emailUsage.sent":       1,
          "followupUsage.sent":    1,
        },
        $set: { "emailUsage.monthKey": mk, "followupUsage.monthKey": followupMonthKey },
      },
    )
    void notifyUsageThresholdAlerts(String(user._id))
  } catch (e: any) {
    await Message.updateOne(
      { _id: msg._id },
      { $set: { status: "failed", error: e?.message || String(e) } },
    )
    if (e?.code === EMAIL_MONTH_QUOTA_EXCEEDED) {
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextFollowupAt: null, stopReason: "monthly_email_limit_reached" } },
      )
      if (conv.campaignId) {
        await Campaign.updateOne(
          { _id: conv.campaignId, status: "active" },
          {
            $set: { status: "paused", pausedAt: new Date() },
            $push: { events: { kind: "paused", at: new Date(), text: "Auto-paused: monthly email cap reached", detail: "monthly_cap" } },
          },
        )
      }
    } else {
      // Reagenda em ~1h pra retry
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
      )
    }
  }
}

/**
 * Processa um único ONR follow-up vencido. Usa o template da campaign
 * (openedNoreply.templateId), grava como Message normal na mesma thread,
 * marca conv.onrSent=true e cancela qualquer nextFollowupAt regular
 * (regra: open detectado → cancela outros follow-ups).
 */
async function processOneOnr(conv: any) {
  if (isPlatformEmailAddress(conv.brandEmail)) {
    await Conversation.updateOne({ _id: conv._id }, {
      $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "internal_platform_address" },
    })
    return
  }
  const directConfig = conv.openedNoreplyEnabled ? {
    enabled: true,
    delayDays: Number(conv.openedNoreplyDelayDays ?? 2),
    mode: String(conv.openedNoreplyMode || "manual"),
    templateId: String(conv.openedNoreplyTemplateId || ""),
    body: String(conv.openedNoreplyBody || ""),
  } : null
  const [user, campaign] = await Promise.all([
    User.findById(conv.userId).lean() as Promise<any>,
    conv.campaignId ? Campaign.findById(conv.campaignId).lean() as Promise<any> : Promise.resolve(null),
  ])
  const campaignFlow = !directConfig && !!campaign
  // Template de ONR só é exigido no modo template — com IA o corpo é gerado
  // aqui mesmo, então não há template pra checar.
  const onrAiMode = campaignFlow && !!campaign?.aiGeneration?.enabled
  const campaignConfig = campaignFlow ? campaign?.openedNoreply : null
  const onrConfig = directConfig || campaignConfig
  if (!user || !onrConfig?.enabled
      || (!directConfig && !onrAiMode && !campaignConfig?.templateId)
      || (directConfig && directConfig.mode === "template" && !directConfig.templateId)
      || (directConfig && directConfig.mode === "manual" && !directConfig.body.trim())) {
    await Conversation.updateOne({ _id: conv._id }, { $set: { nextOnrFollowupAt: null } })
    return
  }
  // Campaign não está ativa? skip (race entre pause e claim do sender)
  if (campaignFlow && campaign!.status !== "active") {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextOnrFollowupAt: null, stopReason: "campaign_not_active" } },
    )
    return
  }
  const enrolledItem = campaignFlow ? (campaign!.queue || []).find((item: any) =>
    String(item.brandId) === String(conv.brandId)
    && (item.emails || []).some((email: string) => String(email).toLowerCase() === String(conv.brandEmail).toLowerCase()),
  ) : null
  if (campaignFlow && !enrolledItem) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextOnrFollowupAt: null, stopReason: "removed_from_campaign" } },
    )
    return
  }
  if (campaignFlow && (enrolledItem.pausedEmails || []).some((email: string) => String(email).toLowerCase() === String(conv.brandEmail).toLowerCase())) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: {
        nextOnrFollowupAt: null,
        pausedCampaignOnrAt: conv.nextOnrFollowupAt || null,
        stopReason: "campaign_contact_paused",
      } },
    )
    return
  }
  // Conv já respondida? skip
  if (conv.status === "replied" || conv.status === "archived" || conv.status === "closed") {
    await Conversation.updateOne({ _id: conv._id }, { $set: { nextOnrFollowupAt: null, onrSent: true } })
    return
  }
  // Cap mensal — se esgotou, pausa a campaign
  if (await remainingEmailsForUser(user) <= 0) {
    if (campaignFlow) await Campaign.updateOne(
      { _id: campaign._id, status: "active" },
      {
        $set: { status: "paused", pausedAt: new Date() },
        $push: { events: { kind: "paused", at: new Date(), text: "Auto-paused: monthly email cap reached", detail: "monthly_cap" } },
      },
    )
    void invalidateInboxSummary(String(conv.userId))
    await Conversation.updateOne({ _id: conv._id }, { $set: { nextOnrFollowupAt: dayjs().add(60, "minute").toDate() } })
    return
  }
  // Resolve template (só no modo template — com IA o corpo vem da geração)
  const userTpls: any[] = Array.isArray(user.templates) ? user.templates : []
  const templateId = directConfig ? directConfig.templateId : String(campaignConfig?.templateId || "")
  const tpl = userTpls.find((t) => String(t?._id || t?.id) === templateId)
  if ((directConfig?.mode === "template" || (!directConfig && !onrAiMode)) && !tpl?.body) {
    await Conversation.updateOne({ _id: conv._id }, { $set: { nextOnrFollowupAt: null, onrSent: true } })
    return
  }

  const lastOutbound = await Message.findOne({
    conversationId: conv._id, direction: "outbound",
  }).sort({ createdAt: -1 }).lean() as any
  if (!lastOutbound) {
    await Conversation.updateOne({ _id: conv._id }, { $set: { nextOnrFollowupAt: null } })
    return
  }

  const brand = conv.brandId ? await Brand.findById(conv.brandId).lean() as any : null
  const companyName = brand?.name || ""
  const normalizedList = Array.isArray(brand?.emailList)
    ? brand.emailList.map((e: any) => (typeof e === "string" ? { email: e } : e))
    : []
  const info = normalizedList.find((e: any) => String(e?.email || "").toLowerCase() === String(conv.brandEmail).toLowerCase())

  // Skip se o email tá bounced — não desperdiça ONR em endereço morto.
  if (info?.bouncedAt) {
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextOnrFollowupAt: null, onrSent: true, stopReason: "email_bounced" } },
    )
    return
  }
  // Mesmo motivo da FU regular: ONR é reply no thread, não cold outreach.
  // checkCooldown não se aplica aqui.

  const firstName = info?.firstname || inferFirstNameFromEmail(conv.brandEmail)

  // ONR também é um follow-up — em campanha com IA, escrito por IA.
  let onrHtml: string | null = null
  if (!directConfig && campaign?.aiGeneration?.enabled) {
    const gen = await generateCampaignFollowup({
      userDoc:        user,
      brandId:        String(conv.brandId || ""),
      campaignPrompt: [
        String(campaign.aiGeneration?.prompt || ""),
        "This contact OPENED the previous email but did not reply — acknowledge their interest lightly, without being pushy about the fact that they opened it.",
      ].filter(Boolean).join("\n\n"),
      previousHtml:   String(lastOutbound.html || lastOutbound.text || ""),
      stepNumber:     (conv.followupIndex || 0) + 1,
      options:        campaign.aiGeneration || {},
    })

    if (gen.status === "credits_exhausted" || gen.status === "not_configured") {
      const t = new Date()
      await Campaign.updateOne(
        { _id: campaign._id, status: "active" },
        {
          $set: { status: "paused", pausedAt: t, pausedReason: "ai_credits_exhausted" },
          $push: { events: { kind: "paused", at: t, text: "Auto-paused: AI credits ran out on a follow-up", detail: "ai_credits" } },
        },
      )
      await Conversation.updateMany(
        { campaignId: campaign._id, status: "open" },
        { $set: { nextFollowupAt: null, nextOnrFollowupAt: null, stopReason: "campaign_paused" } },
      )
      return
    }
    if (gen.status === "failed") {
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextOnrFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
      )
      return
    }
    onrHtml = gen.body
  }

  const vars = { firstName, companyName, ...buildSocialVars(user as any) }
  const rawOnrBody = directConfig
    ? (directConfig.mode === "manual" ? directConfig.body : tpl?.body || "")
    : (onrHtml || tpl?.body || "")
  const renderedHtml = fillPlaceholders(rawOnrBody, vars)
  const BASE = getPublicApiBaseUrl()
  const trackingId = newTrackingId()
  const trackedHtml = injectOpenPixel(renderedHtml, BASE, trackingId)

  const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "").trim()
  if (!MAIL_FROM_DOMAIN) {
    console.error("[followupSender:ONR] MAIL_FROM_DOMAIN not configured")
    return
  }
  const localPart = (user as any).username || slugifyName(user.firstName, user.lastName)
  const fromAddress = `${localPart}@${MAIL_FROM_DOMAIN}`
  const fromName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()
  const subject = (lastOutbound.subject || conv.subject || "").startsWith("Re:")
    ? (lastOutbound.subject || conv.subject)
    : `Re: ${lastOutbound.subject || conv.subject || ""}`.trim()
  const inReplyTo = lastOutbound.messageId || undefined
  const references = [lastOutbound.references, lastOutbound.messageId].filter(Boolean).join(" ") || undefined

  const msg = await Message.create({
    conversationId: conv._id, userId: conv.userId, direction: "outbound",
    fromAddress, fromName, toAddress: conv.brandEmail, subject,
    html: trackedHtml, text: "", provider: "resend",
    inReplyTo: inReplyTo || null, references: references || null,
    status: "queued", trackingId, isFollowup: true, countsTowardEmailQuota: true,
  })

  try {
    await assertQueuedEmailWithinQuota(msg._id, conv.userId, user)
    const mailer = getMailer()
    const result = await mailer.send({
      from: { address: fromAddress, name: fromName || undefined },
      to: conv.brandEmail, replyTo: conv.replyAddress, subject, html: trackedHtml,
      inReplyTo, references,
      tags: { conversationId: conv._id.toString(), messageId: msg._id.toString(), kind: "onr_followup" },
    })
    await Message.updateOne(
      { _id: msg._id },
      { $set: { status: "sent", providerMsgId: result.providerMsgId, messageId: result.messageId } },
    )
    // Marca ONR como enviado + cancela qualquer follow-up regular pendente
    await Conversation.updateOne(
      { _id: conv._id },
      {
        $set: {
          onrSent: true,
          nextOnrFollowupAt: null,
          nextFollowupAt: null,       // open detectado → cancela follow-ups regulares
          stopReason: "onr_sent",
          lastMessageAt: new Date(),
        },
      },
    )
    void invalidateInboxSummary(String(conv.userId))
    // Bump usage
    const mk = getQuotaPeriodKey(user)
    await User.updateOne(
      { _id: user._id },
      {
        $inc: { totalEmailsSent: 1, "emailUsage.sent": 1 },
        $set: { "emailUsage.monthKey": mk },
      },
    )
    void notifyUsageThresholdAlerts(String(user._id))
    // Campaign log
    if (campaignFlow) await Campaign.updateOne(
      { _id: campaign._id },
      {
        $inc: { "stats.totalSent": 1 },
        $set: { "stats.lastSentAt": new Date() },
        $push: { events: { kind: "sent", at: new Date(), text: `ONR follow-up sent to ${companyName}`, detail: String(conv.brandEmail) } },
      },
    )
  } catch (e: any) {
    await Message.updateOne(
      { _id: msg._id },
      { $set: { status: "failed", error: e?.message || String(e) } },
    )
    if (e?.code === EMAIL_MONTH_QUOTA_EXCEEDED) {
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextOnrFollowupAt: null, stopReason: "monthly_email_limit_reached" } },
      )
      if (campaignFlow && conv.campaignId) {
        await Campaign.updateOne(
          { _id: conv.campaignId, status: "active" },
          {
            $set: { status: "paused", pausedAt: new Date() },
            $push: { events: { kind: "paused", at: new Date(), text: "Auto-paused: monthly email cap reached", detail: "monthly_cap" } },
          },
        )
      }
    } else {
      // Reagenda em 1h pra retry
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextOnrFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
      )
    }
  }
}

export async function runFollowupSender() {
  let processed = 0
  // Keep regular inbox follow-ups running locally, but leave campaign-owned
  // follow-ups queued until campaign sending is enabled in production.
  const campaignFilter = isCampaignEmailSendingEnabled() ? {} : { campaignId: null }

  // ===== ONR queue first =====
  // Mesma estratégia de claim atômico (TTL via deslocamento do nextOnrFollowupAt).
  while (processed < MAX_CLAIMS_PER_RUN) {
    const claimUntil = dayjs().add(CLAIM_TTL_MINUTES, "minute").toDate()
    const conv = await Conversation.findOneAndUpdate(
      {
        status: "open",
        deletedAt: null,
        onrSent: { $ne: true },
        nextOnrFollowupAt: { $ne: null, $lte: new Date() },
        ...campaignFilter,
      },
      { $set: { nextOnrFollowupAt: claimUntil } },
      { sort: { nextOnrFollowupAt: 1 }, new: false },
    )
    if (!conv) break
    try {
      await processOneOnr(conv)
    } catch (err) {
      console.error("[followupSender:ONR] erro:", err)
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextOnrFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
      ).catch(() => {})
    }
    processed++
  }

  while (processed < MAX_CLAIMS_PER_RUN) {
    // Claim atômico crash-safe: empurra nextFollowupAt pra CLAIM_TTL_MINUTES à frente.
    // Se o worker terminar, o handler reescreve com a próxima data real OU null.
    // Se o worker crashar, depois de CLAIM_TTL_MINUTES outro tick pode pegar de novo.
    const claimUntil = dayjs().add(CLAIM_TTL_MINUTES, "minute").toDate()
    const conv = await Conversation.findOneAndUpdate(
      {
        status: "open",
        deletedAt: null,                        // pula convs na trash
        nextFollowupAt: { $ne: null, $lte: new Date() },
        ...campaignFilter,
      },
      { $set: { nextFollowupAt: claimUntil } },
      { sort: { nextFollowupAt: 1 }, new: false },
    )

    if (!conv) break

    try {
      await processOneConversation(conv)
    } catch (err) {
      console.error("[followupSender] erro:", err)
      await Conversation.updateOne(
        { _id: conv._id },
        { $set: { nextFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
      ).catch(() => {})
    }

    processed++
  }

  if (processed > 0) {
    console.log(`[followupSender] processed ${processed} follow-up(s).`)
  }
}
