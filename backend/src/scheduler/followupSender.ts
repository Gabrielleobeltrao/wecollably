import dayjs from "dayjs"
import { User, hasFollowups, hasOpenedNoReply } from "../models/user.js"
import { FOLLOWUP_LIMITS } from "../lib/followupLimits.js"
import { Brand } from "../models/brand.js"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { TalentTemplate } from "../models/talentTemplate.js"
import { getMailer } from "../services/mailer/index.js"
import { invalidateInboxSummary } from "../services/inboxSummary.js"
import { buildSocialVars } from "../lib/socialTemplateVars.js"
import { buildTalentCreatorTemplateVars } from "../lib/talentTemplateVars.js"
import { getPublicApiBaseUrl } from "../services/publicApiUrl.js"
import { isPlatformEmailAddress } from "../services/internalEmail.js"
import { outboundMessageActorFields } from "../services/emailContext.js"
import { recordAcceptedFollowupUsage } from "../services/followupSendAccounting.js"
import {
  assertQueuedEmailWithinQuota,
  releaseEmailQuotaAddonReservation,
  EMAIL_MONTH_QUOTA_EXCEEDED,
  getAvailableEmailSends,
} from "../services/emailQuotaUsage.js"
import {
  fillPlaceholders,
  fillCreatorSignatureVariables,
  inferFirstNameFromEmail,
  injectOpenPixel,
  newTrackingId,
} from "../services/outreach.js"

const MAX_CLAIMS_PER_RUN = 200
const RESCHEDULE_ON_ERROR_MINUTES = 60
const CLAIM_TTL_MINUTES = 5            // se worker crashar, retry após esse tempo
const JITTER_MAX_HOURS  = 2            // espalha sends pra evitar bursts
// Resend retains email idempotency keys for 24 hours. Stop and surface an
// uncertain delivery before that window closes instead of risking a duplicate.
const PROVIDER_IDEMPOTENCY_WINDOW_MS = 23 * 60 * 60 * 1000

function providerStatusCode(error: any): number {
  return Number(error?.statusCode) || 0
}

function isDefiniteProviderRejection(error: any): boolean {
  const status = providerStatusCode(error)
  const code = String(error?.code || "").toLowerCase()
  if (code === "concurrent_idempotent_requests") return false
  return status >= 400 && status < 500 && ![408, 425, 429].includes(status)
}

export async function recordFollowupSendFailure(options: {
  error: any
  message: any
  conversationId: any
  nextAtField: "nextFollowupAt" | "nextOnrFollowupAt"
  requestStarted: boolean
}) {
  const { error, message, conversationId, nextAtField, requestStarted } = options
  const code = String(error?.code || "")
  const hasPriorProviderAttempt = Boolean(message?.providerIdempotencyStartedAt)
  const mayHaveReachedProvider = requestStarted || hasPriorProviderAttempt
  const quotaRejected = code === EMAIL_MONTH_QUOTA_EXCEEDED
  const definiteRejection = isDefiniteProviderRejection(error)

  if (quotaRejected && mayHaveReachedProvider) {
    await Message.updateOne(
      { _id: message._id, status: { $in: ["queued", "failed"] } },
      { $set: { status: "uncertain", error: "delivery_status_uncertain_quota_recheck" } },
    )
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { [nextAtField]: null, stopReason: "delivery_status_uncertain" } },
    )
    return
  }

  const safeToReleaseReservation = quotaRejected || definiteRejection || !mayHaveReachedProvider
  if (safeToReleaseReservation) await releaseEmailQuotaAddonReservation(message._id).catch(() => {})

  if (mayHaveReachedProvider && !safeToReleaseReservation) {
    // A timeout/network/5xx response can happen after provider acceptance.
    // Leave the message queued (and its quota reservation held) so the next
    // attempt reuses the same provider idempotency key and exact stored body.
    await Message.updateOne(
      { _id: message._id, status: "queued" },
      { $set: { error: `delivery_status_uncertain: ${String(error?.message || error).slice(0, 500)}` } },
    )
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { [nextAtField]: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
    )
    return
  }

  await Message.updateOne(
    { _id: message._id, status: "queued" },
    { $set: { status: "failed", error: String(error?.message || error).slice(0, 500) } },
  )
  if (quotaRejected) {
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { [nextAtField]: null, stopReason: "monthly_email_limit_reached" } },
    )
  } else if (definiteRejection) {
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { [nextAtField]: null, stopReason: "provider_rejected_message" } },
    )
  } else {
    // Local setup errors did not reach the provider. Provider throttles,
    // concurrent idempotent requests, timeouts, and 5xx responses stay queued
    // above so retry can safely use the same key and quota reservation.
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { [nextAtField]: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } },
    )
  }
}

type FollowupProviderAttemptResult = { providerMsgId: string; messageId: string | null }

/**
 * Shared provider boundary for both scheduled follow-up types. Keeping the
 * side-effect sequence here makes quota revalidation, final consent checks,
 * the persisted attempt marker, provider dispatch, acceptance persistence,
 * and uncertain-result handling one testable lifecycle.
 */
export async function sendFollowupProviderAttempt(options: {
  assertQuota: () => Promise<void>
  revalidate: () => Promise<boolean>
  markProviderAttemptStarted: () => Promise<void>
  send: () => Promise<FollowupProviderAttemptResult>
  persistAccepted: (result: FollowupProviderAttemptResult) => Promise<{ modifiedCount?: number }>
  onAccepted: (result: FollowupProviderAttemptResult, sentTransition: { modifiedCount?: number }) => Promise<void>
  onFailure: (error: unknown, requestStarted: boolean) => Promise<void>
}): Promise<"accepted" | "suppressed" | "failed"> {
  let requestStarted = false
  try {
    await options.assertQuota()
    if (!(await options.revalidate())) return "suppressed"
    await options.markProviderAttemptStarted()
    requestStarted = true
    const result = await options.send()
    const sentTransition = await options.persistAccepted(result)
    await options.onAccepted(result, sentTransition)
    return "accepted"
  } catch (error) {
    await options.onFailure(error, requestStarted)
    return "failed"
  }
}

async function getOrCreateFollowupMessage(providerIdempotencyKey: string, input: Record<string, unknown>) {
  const existing = await Message.findOne({ providerIdempotencyKey }).lean() as any
  if (existing) return existing
  try {
    return await Message.create({ ...input, providerIdempotencyKey })
  } catch (error: any) {
    if (Number(error?.code) !== 11000) throw error
    const concurrent = await Message.findOne({ providerIdempotencyKey }).lean() as any
    if (concurrent) return concurrent
    throw error
  }
}

async function prepareFollowupMessageForRetry(
  message: any,
  conversationId: any,
  nextIndex: number,
  maxCount: number,
  delayDays: number,
  openedNoReply: boolean,
) {
  const status = String(message?.status || "")
  if (["sent", "delivered", "bounced"].includes(status)) {
    await recordAcceptedFollowupUsage(message._id)
    const update = openedNoReply
      ? { $set: { onrSent: true, nextOnrFollowupAt: null, onrTriggerMessageId: null, nextFollowupAt: null, lastMessageAt: message.sentAt || message.createdAt || new Date(), stopReason: status === "bounced" ? "email_bounced" : "onr_sent" } }
      : { $set: { followupIndex: nextIndex, nextFollowupAt: status !== "bounced" && nextIndex < maxCount ? nextWithJitter(delayDays) : null, lastMessageAt: message.sentAt || message.createdAt || new Date(), stopReason: status === "bounced" ? "email_bounced" : null } }
    await Conversation.updateOne(
      { _id: conversationId, ...(openedNoReply ? {} : { followupIndex: { $lt: nextIndex } }) },
      update,
    )
    return { send: false, uncertain: false }
  }

  const idempotencyStartedAtMs = message?.providerIdempotencyStartedAt
    ? new Date(message.providerIdempotencyStartedAt).getTime()
    : 0
  if (idempotencyStartedAtMs && Date.now() - idempotencyStartedAtMs >= PROVIDER_IDEMPOTENCY_WINDOW_MS) {
    await Message.updateOne(
      { _id: message._id, status: { $in: ["queued", "failed"] } },
      { $set: { status: "uncertain", error: "delivery_status_uncertain_provider_retry_window_expired" } },
    )
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { ...(openedNoReply ? { nextOnrFollowupAt: null } : { nextFollowupAt: null }), stopReason: "delivery_status_uncertain" } },
    )
    return { send: false, uncertain: true }
  }

  if (status === "failed") {
    await Message.updateOne(
      { _id: message._id, status: "failed" },
      { $set: { status: "queued", error: null } },
    )
  }
  const latest = await Message.findById(message._id).lean() as any
  if (["sent", "delivered", "bounced"].includes(String(latest?.status || ""))) {
    return prepareFollowupMessageForRetry(latest, conversationId, nextIndex, maxCount, delayDays, openedNoReply)
  }
  return { send: latest?.status === "queued", uncertain: false }
}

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
  return getAvailableEmailSends(user._id, user)
}

type FollowupEligibilityMode = "regular" | "opened_no_reply"

/**
 * Pure final guard for the last persisted state before a scheduled send.
 * The scheduler's initial claim can become stale while it loads templates,
 * account data, or quota reservations, so reply/pause/downgrade must be checked
 * again at the provider boundary.
 */
export function isFollowupSendEligible(input: {
  conversation: any
  user: any
  mode: FollowupEligibilityMode
  maxCount?: number
  triggerMessageId?: unknown
}): boolean {
  const { conversation, user, mode } = input
  if (!conversation || !user || conversation.status !== "open" || conversation.deletedAt || conversation.repliedAt) return false

  if (mode === "regular") {
    const maxCount = Math.max(0, Number(input.maxCount || 0))
    return hasFollowups(user.plan)
      && user?.followupSettings?.enabled === true
      && conversation.nextFollowupAt != null
      && Number(conversation.followupIndex || 0) < maxCount
  }

  return hasOpenedNoReply(user.plan)
    && conversation.openedNoreplyEnabled === true
    && conversation.onrSent !== true
    && conversation.nextOnrFollowupAt != null
    && Boolean(conversation.onrTriggerMessageId)
    && String(conversation.onrTriggerMessageId) === String(input.triggerMessageId || "")
}

function getAcceptedRegularFollowupStopReason(conversation: any, user: any, nextIndex: number, maxCount: number) {
  if (!conversation) return "conversation_missing"
  if (conversation.deletedAt) return "conversation_deleted"
  if (conversation.status === "replied" || conversation.repliedAt) return "replied_by_brand"
  if (["archived", "closed"].includes(String(conversation.status || ""))) return `conversation_${conversation.status}`
  if (!user || !hasFollowups(user.plan)) return "plan_feature_unavailable"
  if (user?.followupSettings?.enabled !== true) return "disabled_by_user"
  if (nextIndex >= maxCount) return "max_followups_reached"
  return "followup_state_changed"
}

/**
 * Record an accepted follow-up without scheduling another step if the creator
 * replied, paused, or lost the feature while this provider request was in
 * flight. A conditional update closes the conversation-state race; the next
 * run still rechecks account consent and plan before any further dispatch.
 */
export async function finishAcceptedRegularFollowup(options: {
  conversationId: any
  userId: any
  nextIndex: number
  maxCount: number
  delayDays: number
}) {
  const { conversationId, userId, nextIndex, maxCount, delayDays } = options
  const [conversation, user] = await Promise.all([
    Conversation.findOne({ _id: conversationId, userId }).lean() as any,
    User.findById(userId).lean() as any,
  ])
  const continueSequence = isFollowupSendEligible({ conversation, user, mode: "regular", maxCount })
    && nextIndex < maxCount
  if (continueSequence) {
    const result = await Conversation.updateOne(
      { _id: conversationId, userId, status: "open", deletedAt: null, repliedAt: null, nextFollowupAt: { $ne: null } },
      { $set: { followupIndex: nextIndex, nextFollowupAt: nextWithJitter(delayDays), lastMessageAt: new Date(), stopReason: null } },
    )
    if (Number(result.matchedCount ?? result.modifiedCount ?? 0) > 0) return true
  }

  const latestConversation: any = await Conversation.findOne({ _id: conversationId, userId }).lean()
  const latestUser: any = await User.findById(userId).lean()
  await Conversation.updateOne(
    { _id: conversationId, userId },
    {
      $set: {
        followupIndex: nextIndex,
        nextFollowupAt: null,
        lastMessageAt: new Date(),
        stopReason: getAcceptedRegularFollowupStopReason(latestConversation, latestUser, nextIndex, maxCount),
      },
    },
  )
  return false
}

async function revalidateFollowupBeforeProviderSend(options: {
  message: any
  conversationId: any
  userId: any
  mode: FollowupEligibilityMode
  maxCount?: number
  triggerMessageId?: unknown
}): Promise<boolean> {
  const { message, conversationId, userId, mode } = options
  const field = mode === "opened_no_reply" ? "nextOnrFollowupAt" : "nextFollowupAt"
  const [conversation, user] = await Promise.all([
    Conversation.findOne({ _id: conversationId, userId }).lean() as any,
    User.findById(userId).lean() as any,
  ])
  let eligible = isFollowupSendEligible({ ...options, conversation, user })
  if (eligible && mode === "opened_no_reply") {
    eligible = Boolean(await Message.exists({
      _id: options.triggerMessageId,
      conversationId,
      userId,
      direction: "outbound",
      firstActionableOpenAt: { $ne: null },
    }))
  }
  if (eligible) return true

  // If this stable key already crossed the provider boundary and its outcome
  // is still unknown, suppress another request but keep the quota reservation
  // until a provider event reconciles whether the email was accepted.
  const priorOutcomeWasDefinitiveFailure = String(message?.status || "") === "failed"
  const mayHaveBeenAccepted = Boolean(message?.providerIdempotencyStartedAt) && !priorOutcomeWasDefinitiveFailure
  await Message.updateOne(
    { _id: message._id, status: "queued" },
    {
      $set: {
        status: mayHaveBeenAccepted ? "uncertain" : "failed",
        error: mayHaveBeenAccepted
          ? "delivery_status_uncertain_suppressed_after_state_change"
          : "followup_suppressed_before_provider",
      },
    },
  )
  if (!mayHaveBeenAccepted) await releaseEmailQuotaAddonReservation(message._id).catch(() => {})

  const stopReason = conversation?.status === "replied" || conversation?.repliedAt
    ? "replied_by_brand"
    : conversation?.deletedAt
      ? "conversation_deleted"
      : user && mode === "regular" && (!hasFollowups(user.plan) || user?.followupSettings?.enabled !== true)
        ? "disabled_by_user"
        : user && mode === "opened_no_reply" && !hasOpenedNoReply(user.plan)
          ? "plan_feature_unavailable"
          : "paused_by_user"
  await Conversation.updateOne(
    { _id: conversationId, userId, [field]: { $ne: null }, status: "open" },
    { $set: { [field]: null, stopReason } },
  )
  return false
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

  let fuTpl: { body: string; attachments: Array<{ filename: string; content: string; contentType?: string }> } | null = null
  if (targetStep?.mode === "manual" && String(targetStep.body || "").trim()) {
    fuTpl = { body: String(targetStep.body), attachments: [] }
  } else if (targetStep?.mode === "template" && targetStep.templateId) {
    const talentTemplate: any = conv.talentManagerPrivate && conv.talentManagerUserId
      ? await TalentTemplate.findOne({ _id: targetStep.templateId, managerUserId: conv.talentManagerUserId, type: "followup", $or: [{ availableToAll: true }, { creatorUserIds: conv.userId }] }).lean()
      : null
    const userTpls: any[] = Array.isArray((user as any).templates) ? (user as any).templates : []
    const tpl = talentTemplate || userTpls.find((t) => String(t?._id || t?.id) === String(targetStep.templateId))
    if (tpl?.body) fuTpl = { body: String(targetStep.body || tpl.body), attachments: Array.isArray(tpl.attachments) ? tpl.attachments : [] }
  } else if (targetTplId) {
    const talentTemplate: any = conv.talentManagerPrivate && conv.talentManagerUserId
      ? await TalentTemplate.findOne({ _id: targetTplId, managerUserId: conv.talentManagerUserId, type: "followup", $or: [{ availableToAll: true }, { creatorUserIds: conv.userId }] }).lean()
      : null
    const userTpls: any[] = Array.isArray((user as any).templates) ? (user as any).templates : []
    const tpl = talentTemplate || userTpls.find((t) => String(t?._id || t?.id) === String(targetTplId))
    if (tpl?.body) fuTpl = { body: tpl.body, attachments: Array.isArray(tpl.attachments) ? tpl.attachments : [] }
  }
  if (!fuTpl) {
    // Fallback legado: convs antigas (pré-refactor) usavam user.followupTemplates
    const legacy: any[] = Array.isArray((user as any).followupTemplates) ? (user as any).followupTemplates : []
    const legacyTpl = legacy[newIndex - 1] || legacy[legacy.length - 1] || null
    if (legacyTpl?.body) fuTpl = { body: legacyTpl.body, attachments: [] }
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

  const rawHtml = fuTpl?.body?.trim()
    ? fuTpl.body
    : `<p>Hi {{firstName}},</p>
<p>Just following up on my previous email about {{companyName}}. I'd love to hear your thoughts when you have a moment.</p>
<p>Best,<br/>${[user.firstName, user.lastName].filter(Boolean).join(" ")}</p>`

  const vars = { firstName, companyName, ...buildSocialVars(user as any), ...buildTalentCreatorTemplateVars(user) }
  const renderedHtml = fillPlaceholders(fillCreatorSignatureVariables(rawHtml, user), vars)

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
  const providerIdempotencyKey = `followup/${String(conv._id)}/${newIndex}`
  const msg = await getOrCreateFollowupMessage(providerIdempotencyKey, {
    conversationId: conv._id,
    userId:         conv.userId,
    ...outboundMessageActorFields(conv.userId, lastOutbound.sentByTalentManagerUserId || (conv.talentManagerPrivate ? conv.talentManagerUserId : undefined)),
    direction:      "outbound",
    fromAddress,
    fromName,
    toAddress:      conv.brandEmail,
    subject,
    html:           trackedHtml,
    text:           "",
    provider:       "resend",
    providerReplyTo: conv.replyAddress,
    inReplyTo:      inReplyTo || null,
    references:     references || null,
    status:         "queued",
    trackingId,
    isFollowup:     true,
    followupIndex:  newIndex,
    countsTowardEmailQuota: true,
  })
  const retryState = await prepareFollowupMessageForRetry(msg, conv._id, newIndex, maxCount, delayDays, false)
  if (!retryState.send) return

  const mailer = getMailer()
  await sendFollowupProviderAttempt({
    assertQuota: () => assertQueuedEmailWithinQuota(msg._id, conv.userId, user),
    revalidate: () => revalidateFollowupBeforeProviderSend({
      message: msg,
      conversationId: conv._id,
      userId: conv.userId,
      mode: "regular",
      maxCount,
    }),
    markProviderAttemptStarted: async () => {
      const attemptAt = new Date()
      await Message.updateOne(
        { _id: msg._id, status: "queued", providerIdempotencyStartedAt: null },
        { $set: { providerIdempotencyStartedAt: attemptAt } },
      )
      await Message.updateOne(
        { _id: msg._id, status: "queued" },
        { $set: { providerLastAttemptAt: attemptAt } },
      )
    },
    send: () => mailer.send({
      from:       { address: String(msg.fromAddress), name: String(msg.fromName || "") || undefined },
      to:         String(msg.toAddress),
      replyTo:    String(msg.providerReplyTo || conv.replyAddress),
      subject:    String(msg.subject || ""),
      html:       String(msg.html || ""),
      inReplyTo:  msg.inReplyTo || undefined,
      references: msg.references || undefined,
      idempotencyKey: providerIdempotencyKey,
      tags: {
        conversationId: conv._id.toString(),
        messageId:      msg._id.toString(),
        kind:           "followup",
      },
      ...(fuTpl?.attachments?.length ? { attachments: fuTpl.attachments } : {}),
    }),
    persistAccepted: (result) => Message.updateOne(
      { _id: msg._id, status: "queued" },
      { $set: { status: "sent", sentAt: new Date(), providerMsgId: result.providerMsgId, messageId: result.messageId } },
    ),
    onAccepted: async (_result, sentTransition) => {
      await finishAcceptedRegularFollowup({ conversationId: conv._id, userId: conv.userId, nextIndex: newIndex, maxCount, delayDays })
      void invalidateInboxSummary(String(conv.userId))
      if (sentTransition.modifiedCount && sentTransition.modifiedCount > 0) await recordAcceptedFollowupUsage(msg._id)
    },
    onFailure: (error, requestStarted) => recordFollowupSendFailure({ error, message: msg, conversationId: conv._id, nextAtField: "nextFollowupAt", requestStarted }),
  })
}

/**
 * Processa um único follow-up por abertura vencido. Usa a configuração
 * capturada na conversa, grava como Message normal na mesma thread,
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
  const qualifyingTrigger = conv.onrTriggerMessageId
    ? await Message.exists({
        _id: conv.onrTriggerMessageId,
        conversationId: conv._id,
        direction: "outbound",
        firstActionableOpenAt: { $ne: null },
      })
    : null
  if (!qualifyingTrigger) {
    await Conversation.updateOne({ _id: conv._id }, {
      $set: { nextOnrFollowupAt: null, onrTriggerMessageId: null },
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
  const user = await User.findById(conv.userId).lean() as any
  if (user && !hasOpenedNoReply(user.plan)) {
    await Conversation.updateOne({ _id: conv._id }, {
      $set: {
        nextOnrFollowupAt: null,
        onrTriggerMessageId: null,
        stopReason: "plan_feature_unavailable",
      },
    })
    return
  }
  if (!user || !directConfig?.enabled
      || (directConfig.mode === "template" && !directConfig.templateId)
      || (directConfig.mode === "manual" && !directConfig.body.trim())) {
    await Conversation.updateOne({ _id: conv._id }, { $set: { nextOnrFollowupAt: null, onrTriggerMessageId: null } })
    return
  }
  // Conv já respondida? skip
  if (conv.status === "replied" || conv.status === "archived" || conv.status === "closed") {
    await Conversation.updateOne({ _id: conv._id }, { $set: { nextOnrFollowupAt: null, onrSent: true } })
    return
  }
  // Cap mensal do plano.
  if (await remainingEmailsForUser(user) <= 0) {
    void invalidateInboxSummary(String(conv.userId))
    await Conversation.updateOne({ _id: conv._id }, { $set: { nextOnrFollowupAt: dayjs().add(60, "minute").toDate() } })
    return
  }
  // Resolve template (só no modo template — com IA o corpo vem da geração)
  const userTpls: any[] = Array.isArray(user.templates) ? user.templates : []
  const templateId = directConfig.templateId
  const talentTemplate: any = conv.talentManagerPrivate && conv.talentManagerUserId
    ? await TalentTemplate.findOne({ _id: templateId, managerUserId: conv.talentManagerUserId, type: "opened_noreply", $or: [{ availableToAll: true }, { creatorUserIds: conv.userId }] }).lean()
    : null
  const tpl = talentTemplate || userTpls.find((t) => String(t?._id || t?.id) === templateId)
  if (directConfig.mode === "template" && !tpl?.body) {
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

  const vars = { firstName, companyName, ...buildSocialVars(user as any), ...buildTalentCreatorTemplateVars(user) }
  const rawOnrBody = directConfig.mode === "manual" ? directConfig.body : tpl?.body || ""
  const onrAttachments = directConfig.mode === "manual" ? [] : Array.isArray(tpl?.attachments) ? tpl.attachments : []
  const renderedHtml = fillPlaceholders(fillCreatorSignatureVariables(rawOnrBody, user), vars)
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

  const providerIdempotencyKey = `opened-noreply/${String(conv._id)}`
  const msg = await getOrCreateFollowupMessage(providerIdempotencyKey, {
    conversationId: conv._id, userId: conv.userId, direction: "outbound",
    ...outboundMessageActorFields(conv.userId, lastOutbound.sentByTalentManagerUserId || (conv.talentManagerPrivate ? conv.talentManagerUserId : undefined)),
    fromAddress, fromName, toAddress: conv.brandEmail, subject,
    html: trackedHtml, text: "", provider: "resend",
    providerReplyTo: conv.replyAddress,
    inReplyTo: inReplyTo || null, references: references || null,
    status: "queued", trackingId, isFollowup: true, countsTowardEmailQuota: true,
  })
  const retryState = await prepareFollowupMessageForRetry(msg, conv._id, Number(conv.followupIndex || 0), 0, Number(directConfig.delayDays || 2), true)
  if (!retryState.send) return

  const mailer = getMailer()
  await sendFollowupProviderAttempt({
    assertQuota: () => assertQueuedEmailWithinQuota(msg._id, conv.userId, user),
    revalidate: () => revalidateFollowupBeforeProviderSend({
      message: msg,
      conversationId: conv._id,
      userId: conv.userId,
      mode: "opened_no_reply",
      triggerMessageId: conv.onrTriggerMessageId,
    }),
    markProviderAttemptStarted: async () => {
      const attemptAt = new Date()
      await Message.updateOne(
        { _id: msg._id, status: "queued", providerIdempotencyStartedAt: null },
        { $set: { providerIdempotencyStartedAt: attemptAt } },
      )
      await Message.updateOne(
        { _id: msg._id, status: "queued" },
        { $set: { providerLastAttemptAt: attemptAt } },
      )
    },
    send: () => mailer.send({
      from: { address: String(msg.fromAddress), name: String(msg.fromName || "") || undefined },
      to: String(msg.toAddress), replyTo: String(msg.providerReplyTo || conv.replyAddress), subject: String(msg.subject || ""), html: String(msg.html || ""),
      inReplyTo: msg.inReplyTo || undefined, references: msg.references || undefined,
      idempotencyKey: providerIdempotencyKey,
      tags: { conversationId: conv._id.toString(), messageId: msg._id.toString(), kind: "onr_followup" },
      ...(onrAttachments.length ? { attachments: onrAttachments } : {}),
    }),
    persistAccepted: (result) => Message.updateOne(
      { _id: msg._id, status: "queued" },
      { $set: { status: "sent", sentAt: new Date(), providerMsgId: result.providerMsgId, messageId: result.messageId } },
    ),
    onAccepted: async (_result, sentTransition) => {
      // Mark ONR as sent and cancel any regular follow-up after provider acceptance.
      await Conversation.updateOne(
        { _id: conv._id },
        {
          $set: {
            onrSent: true,
            nextOnrFollowupAt: null,
            onrTriggerMessageId: null,
            nextFollowupAt: null,
            stopReason: "onr_sent",
            lastMessageAt: new Date(),
          },
        },
      )
      void invalidateInboxSummary(String(conv.userId))
      if (sentTransition.modifiedCount && sentTransition.modifiedCount > 0) await recordAcceptedFollowupUsage(msg._id)
    },
    onFailure: (error, requestStarted) => recordFollowupSendFailure({ error, message: msg, conversationId: conv._id, nextAtField: "nextOnrFollowupAt", requestStarted }),
  })
}

export async function runFollowupSender() {
  let processed = 0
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
