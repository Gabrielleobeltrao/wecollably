import dayjs from "dayjs"
import { PLAN_LIMITS, User } from "../models/user.js"
import { FOLLOWUP_LIMITS } from "../lib/followupLimits.js"
import { Brand } from "../models/brand.js"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { getMailer } from "../services/mailer/index.js"
import { buildSocialVars } from "../lib/socialTemplateVars.js"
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

function remainingEmailsForUser(user: any) {
  const plan = (user?.plan || "free") as "free" | "pro"
  const limit = PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth
  const mk = getMonthKey()
  const usage = user?.emailUsage || { monthKey: mk, sent: 0 }
  const used = usage.monthKey === mk ? (usage.sent || 0) : 0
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
  const user = await User.findById(conv.userId).lean() as any
  if (!user) return

  const plan = user.plan || "free"
  const fu = (user.followupSettings || {}) as { enabled?: boolean; delayDays?: number; maxCount?: number }
  const enabled = plan === "pro" && !!fu.enabled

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
  if (remainingEmailsForUser(user) <= 0) {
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

  let fuTpl: { body: string } | null = null
  if (targetTplId) {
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
  const firstName = info?.firstname || inferFirstNameFromEmail(conv.brandEmail)

  const rawHtml = fuTpl?.body?.trim()
    ? fuTpl.body
    : `<p>Hi {{firstName}},</p>
<p>Just following up on my previous email about {{companyName}}. I'd love to hear your thoughts when you have a moment.</p>
<p>Best,<br/>${[user.firstName, user.lastName].filter(Boolean).join(" ")}</p>`

  const vars = { firstName, companyName, ...buildSocialVars(user as any) }
  const renderedHtml = fillPlaceholders(rawHtml, vars)

  const BASE = process.env.PUBLIC_API_BASE_URL || "http://localhost:3000"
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
  })

  try {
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

    // Contadores do user
    const mk = getMonthKey()
    await User.updateOne(
      { _id: user._id },
      {
        $inc: {
          totalEmailsSent:         1,
          totalFollowupEmailsSent: 1,
          "emailUsage.sent":       1,
          "followupUsage.sent":    1,
        },
        $set: { "emailUsage.monthKey": mk, "followupUsage.monthKey": mk },
      },
    )
  } catch (e: any) {
    await Message.updateOne(
      { _id: msg._id },
      { $set: { status: "failed", error: e?.message || String(e) } },
    )
    // Reagenda em ~1h pra retry
    await Conversation.updateOne(
      { _id: conv._id },
      { $set: { nextFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
    )
  }
}

export async function runFollowupSender() {
  let processed = 0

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
