import { Request, Response } from "express"
import mongoose from "mongoose"
import dayjs from "dayjs"
import { getQuotaPeriodKey } from "../lib/quotaPeriod.js"
import {
  startOutreach,
  startOutreachBatch,
  startCustomEmail,
  fillPlaceholders,
  fillCreatorSignatureVariables,
  inferFirstNameFromEmail,
  injectOpenPixel,
  newTrackingId,
} from "../services/outreach.js"
import { User, PLAN_LIMITS, hasProContacts, hasFollowups, hasOpenedNoReply, type PlanName } from "../models/user.js"
import { EmailDraft } from "../models/emailDraft.js"
import { normalizeEmailDraftHtml } from "../services/emailDraftContent.js"
import { TalentTemplate } from "../models/talentTemplate.js"
import { Brand } from "../models/brand.js"
import { checkCooldown, getCooldownFor } from "../services/manualCooldown.js"
import { buildSocialVars } from "../lib/socialTemplateVars.js"
import { buildTalentCreatorTemplateVars } from "../lib/talentTemplateVars.js"
import { notifyUsageThresholdAlerts } from "../services/webPush.js"
import { getPublicApiBaseUrl } from "../services/publicApiUrl.js"
import { getAvailableEmailSends, getBillableEmailUsage } from "../services/emailQuotaUsage.js"
import { isPlatformEmailAddress } from "../services/internalEmail.js"
import { isExpiredHunterContact } from "../lib/hunterContacts.js"

const MAX_ATTACHMENTS = 5
const MAX_ATTACH_BYTES = 10 * 1024 * 1024 // 10MB binário

/**
 * Sanitiza anexos vindos do body. Retorna { attachments, error }.
 * - cap em count + tamanho total.
 * - cada item precisa ter filename e content (base64).
 */
function sanitizeAttachments(raw: unknown): {
  attachments: Array<{ filename: string; content: string; contentType?: string }>
  error?: { code: string; max?: number; maxBytes?: number }
} {
  if (!Array.isArray(raw)) return { attachments: [] }
  if (raw.length > MAX_ATTACHMENTS) return { attachments: [], error: { code: "too_many_attachments", max: MAX_ATTACHMENTS } }
  const out: Array<{ filename: string; content: string; contentType?: string }> = []
  let total = 0
  for (const a of raw) {
    if (!a || typeof a !== "object") continue
    const filename = String((a as any).filename || "").trim().slice(0, 200)
    const content  = String((a as any).content || "")
    const contentType = (a as any).contentType ? String((a as any).contentType).slice(0, 120) : undefined
    if (!filename || !content) continue
    total += Math.floor(content.length * 0.75)
    if (total > MAX_ATTACH_BYTES) return { attachments: [], error: { code: "attachments_too_large", maxBytes: MAX_ATTACH_BYTES } }
    out.push({ filename, content, contentType })
  }
  return { attachments: out }
}

function getUserId(req: Request): string {
  return String((req as any).user?._id || "")
}

export async function sendOutreachHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const { brandId, brandEmail, subject, html, text, attachments: rawAttachments } = req.body || {}
  if (!brandId || !brandEmail || !subject || !html) {
    return res.status(400).json({ error: "missing_fields", required: ["brandId", "brandEmail", "subject", "html"] })
  }

  const att = sanitizeAttachments(rawAttachments)
  if (att.error) return res.status(400).json({ error: att.error.code, ...att.error })

  // Internal addresses normally skip cooldown. The shared Business brand contact
  // is internal and free, but must still use the standard outreach cooldown.
  const brandForCooldown: any = await Brand.findById(brandId).select("emailList").lean()
  const selectedContact: any = (brandForCooldown?.emailList || []).find((entry: any) => String(entry?.email || entry || "").trim().toLowerCase() === String(brandEmail).trim().toLowerCase())
  const applyCooldown = !isPlatformEmailAddress(brandEmail) || selectedContact?.antiSpamExempt === false
  const cool = applyCooldown ? await checkCooldown(userId, String(brandEmail)) : null
  if (cool && !cool.allowed) {
    return res.status(429).json({
      error: "manual_cooldown",
      email: cool.email,
      lastSentAt: cool.lastSentAt,
      nextAllowedAt: cool.nextAllowedAt,
      remainingMs: cool.remainingMs,
      cooldownHours: cool.cooldownHours,
    })
  }

  try {
    const out = await startOutreach({
      userId,
      brandId:    String(brandId),
      brandEmail: String(brandEmail),
      subject:    String(subject),
      html:       String(html),
      text:       text ? String(text) : undefined,
      ...(att.attachments.length > 0 ? { attachments: att.attachments } : {}),
    })
    return res.json({ ok: true, ...out })
  } catch (e: any) {
    const msg = e?.message || String(e)
    if (e?.code === "email_month_quota_exceeded") {
      return res.status(403).json({
        error: "email_month_quota_exceeded",
        limit: e.limit,
        used: e.used,
        remaining: e.remaining,
        requested: 1,
      })
    }
    if (e?.code === "pro_contact_required") {
      return res.status(403).json({ error: "not_authorized", message: "Your current plan can't reach PRO contacts." })
    }
    if (msg === "business_contact_not_available") {
      return res.status(404).json({ error: "business_contact_not_available" })
    }
    const knownClient = ["user_not_found", "brand_not_found", "brand_email_not_in_list", "hunter_contact_expired"]
    if (knownClient.includes(msg)) return res.status(400).json({ error: msg })
    console.error("[outreach.send] failed:", e)
    return res.status(500).json({ error: "send_failed", detail: msg })
  }
}

// Limites do follow-up — espelhados do lib/followupLimits.ts pra validar input do popup.
const FU_MIN_DELAY_DAYS = 3
const FU_MAX_DELAY_DAYS = 30
const FU_MAX_COUNT      = 3

type FollowupDraftStep = { mode: "manual" | "template"; templateId: string; body: string }
type SanitizedFollowupConfig = { enabled: boolean; delayDays: number; templateIds: string[]; messages: FollowupDraftStep[] }

function hasReadableText(html: string) {
  return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim().length > 0
}

function sanitizeFollowupConfig(raw: any): SanitizedFollowupConfig {
  if (!raw || typeof raw !== "object") return { enabled: false, delayDays: 7, templateIds: [], messages: [] }
  const rawSteps = Array.isArray(raw.messages)
    ? raw.messages
    : Array.isArray(raw.steps)
      ? raw.steps
      : Array.isArray(raw.templateIds)
        ? raw.templateIds.map((templateId: unknown) => ({ mode: "template", templateId }))
        : []
  const messages: FollowupDraftStep[] = rawSteps.slice(0, FU_MAX_COUNT).map((step: any) => {
    const mode = step?.mode === "template" ? "template" : "manual"
    const body = String(step?.body || "").slice(0, 50_000)
    const templateId = String(step?.templateId || "").trim().slice(0, 100)
    return { mode, templateId, body }
  }).filter((step: FollowupDraftStep) => step.mode === "template"
    ? !!step.templateId
    : hasReadableText(step.body))
  const ids = messages.map((step) => step.mode === "template" ? step.templateId : "")
  let delay = Number(raw.delayDays)
  if (!Number.isFinite(delay)) delay = 7
  delay = Math.max(FU_MIN_DELAY_DAYS, Math.min(FU_MAX_DELAY_DAYS, Math.floor(delay)))
  return {
    enabled: !!raw.enabled && messages.length > 0,
    delayDays: delay,
    templateIds: ids,
    messages,
  }
}

function sanitizeOpenedNoreplyConfig(raw: any) {
  if (!raw || typeof raw !== "object") return null
  const mode: "manual" | "template" = raw.mode === "template" ? "template" : "manual"
  const templateId = String(raw.templateId || "").trim().slice(0, 100)
  const body = String(raw.body || "").slice(0, 50_000)
  let delayDays = Number(raw.delayDays)
  if (!Number.isFinite(delayDays)) delayDays = 2
  delayDays = Math.max(0, Math.min(14, Math.floor(delayDays)))
  const hasContent = mode === "template" ? !!templateId : hasReadableText(body)
  return { enabled: !!raw.enabled && hasContent, delayDays, mode, templateId, body }
}

/**
 * POST /outreach/send-batch
 * Body: { brandId, brandEmails: string[], subject, html, text? }
 *
 * Handle pesado — porta quota mensal, PRO email gate, placeholders {{firstName}}/
 * {{companyName}}, tracking pixel, e increment dos contadores do user.
 */
export async function sendOutreachBatchHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const {
    brandId, brandEmails, subject, html, text,
    attachments: rawAttachments,
    followup: rawFollowup,
    openedNoreply: rawOpenedNoreply,
  } = req.body || {}
  if (!brandId || !Array.isArray(brandEmails) || brandEmails.length === 0 || !subject || !html) {
    return res.status(400).json({
      error: "missing_fields",
      required: ["brandId", "brandEmails (array)", "subject", "html"],
    })
  }

  // Sanitiza follow-up config (vem do popup de contato — por envio)
  const followup = sanitizeFollowupConfig(rawFollowup)
  const openedNoreply = sanitizeOpenedNoreplyConfig(rawOpenedNoreply)

  const att = sanitizeAttachments(rawAttachments)
  if (att.error) return res.status(400).json({ error: att.error.code, ...att.error })

  const user = await User.findById(userId).lean() as any
  if (!user) return res.status(401).json({ error: "user_not_found" })

  const plan = (user.plan || "free") as PlanName
  const talentActorUserId = String((req as any).talentActorUserId || "")
  const talentSignatures = talentActorUserId
    ? (await TalentTemplate.find({ managerUserId: talentActorUserId, type: "signature" }).select("signatureKey body creatorUserIds availableToAll").lean())
      .filter((template: any) => template.availableToAll !== false || (template.creatorUserIds || []).some((id: any) => String(id) === userId))
    : []
  if (followup.enabled && hasFollowups(plan)) {
    const selectedTemplateIds = [...new Set(followup.messages.filter((step) => step.mode === "template").map((step) => step.templateId))]
    const talentTemplateCount = talentActorUserId && selectedTemplateIds.length
      ? await TalentTemplate.countDocuments({ managerUserId: talentActorUserId, _id: { $in: selectedTemplateIds }, type: "followup", $or: [{ availableToAll: true }, { creatorUserIds: new mongoose.Types.ObjectId(userId) }] })
      : 0
    const templates: any[] = Array.isArray(user.templates) ? user.templates : []
    const hasInvalidTemplate = followup.messages.some((step) => step.mode === "template"
      && (talentActorUserId
        ? !selectedTemplateIds.includes(step.templateId) || talentTemplateCount !== selectedTemplateIds.length
        : !templates.some((template) => String(template?._id || template?.id) === step.templateId && template.type === "followup")))
    if (hasInvalidTemplate) return res.status(400).json({ error: "invalid_followup_template" })
  }
  if (openedNoreply?.enabled && hasOpenedNoReply(plan) && openedNoreply.mode === "template") {
    const talentTemplate = talentActorUserId
      ? await TalentTemplate.exists({ _id: openedNoreply.templateId, managerUserId: talentActorUserId, type: "opened_noreply", $or: [{ availableToAll: true }, { creatorUserIds: new mongoose.Types.ObjectId(userId) }] })
      : null
    const templates: any[] = Array.isArray(user.templates) ? user.templates : []
    const exists = talentActorUserId ? Boolean(talentTemplate) : templates.some((template) => String(template?._id || template?.id) === openedNoreply.templateId && template.type === "opened_noreply")
    if (!exists) return res.status(400).json({ error: "invalid_opened_noreply_template" })
  }

  const brand = await Brand.findById(String(brandId)).lean() as any
  if (!brand) return res.status(404).json({ error: "brand_not_found" })
  const targets = [...new Set(brandEmails.map((raw: any) => String(raw || "").trim().toLowerCase()).filter(Boolean))]
  // Internal WeCollab messages use neither Resend nor the creator's email quota.
  const billableTargets = targets.filter((email: string) => !isPlatformEmailAddress(email))

  // ===== Quota mensal por plano =====
  const monthLimit = PLAN_LIMITS[plan].emailsPerMonth
  // Período de quota: Free = mês calendário; Pro = ciclo de billing do Stripe
  const monthKey = getQuotaPeriodKey(user)
  const usedThisMonth = await getBillableEmailUsage(userId, user)
  const remaining = await getAvailableEmailSends(userId, user)

  if (billableTargets.length > remaining) {
    return res.status(403).json({
      error: "email_month_quota_exceeded",
      limit: monthLimit,
      used: usedThisMonth,
      remaining,
      requested: billableTargets.length,
    })
  }

  // ===== Lookup info da emailList (firstname, pro flag) =====
  const normalizedList = (brand.emailList || []).map((e: any) =>
    typeof e === "string" ? { email: e, pro: false } : { ...e, pro: !!e?.pro },
  )

  // Defense-in-depth: bloqueia envio pra emails marcados como bounced.
  // A UI já filtra (serializeBrand), mas o backend reforça pra prevenir
  // request manual / API direta tentando contornar.
  const bouncedSet = new Set(
    normalizedList
      .filter((e: any) => e?.email && e?.bouncedAt)
      .map((e: any) => String(e.email).toLowerCase()),
  )
  const bouncedRequested = brandEmails
    .map((e: any) => String(e).toLowerCase())
    .filter((e: string) => !isPlatformEmailAddress(e) && bouncedSet.has(e))
  if (bouncedRequested.length > 0) {
    return res.status(400).json({
      error: "email_bounced",
      message: "One or more emails are marked invalid (bounced).",
      emails: bouncedRequested,
    })
  }

  const expiredHunterSet = new Set(normalizedList
    .filter((email: any) => email?.email && isExpiredHunterContact(email))
    .map((email: any) => String(email.email).toLowerCase()))
  const expiredHunterRequested = brandEmails
    .map((email: any) => String(email || "").toLowerCase())
    .filter((email: string) => expiredHunterSet.has(email))
  if (expiredHunterRequested.length > 0) {
    return res.status(400).json({
      error: "hunter_contact_expired",
      message: "One or more Hunter contacts reached the 90-day retention limit and are no longer available.",
      emails: expiredHunterRequested,
    })
  }

  const infoByEmail = new Map<string, { firstname?: string; pro?: boolean; antiSpamExempt?: boolean }>(
    normalizedList
      .filter((e: any) => e?.email)
      .map((e: any) => [String(e.email).toLowerCase(), { firstname: e.firstname, pro: !!e.pro, antiSpamExempt: e.antiSpamExempt }]),
  )

  // PRO email gate — Free não alcança contatos PRO; Pro/Plus/Max sim.
  // Bug histórico: o teste antigo era `plan !== "pro"`, escrito quando só
  // existiam free + pro. Quando vieram plus/max o teste passou a bloquear
  // exatamente os tiers que deveriam ter acesso. hasProContacts() centraliza
  // a regra junto com o PLAN_FEATURES.
  const proTargets = targets.filter((to: string) => infoByEmail.get(to)?.pro === true)
  if (proTargets.length > 0 && !hasProContacts(plan)) {
    return res.status(403).json({
      error: "not_authorized",
      message: "Your current plan can't reach PRO contacts.",
    })
  }

  const BASE = getPublicApiBaseUrl()

  // Anti-spam: lookup cooldown pra todos os targets antes do loop
  const cooldownTargets = targets.filter((email) => !isPlatformEmailAddress(email) || infoByEmail.get(email)?.antiSpamExempt === false)
  const cooldowns = await getCooldownFor(userId, cooldownTargets)
  const blockedMap = new Map<string, typeof cooldowns[number]>()
  for (const c of cooldowns) if (!c.allowed) blockedMap.set(c.email, c)

  // ===== Per-email send loop =====
  // Em vez de chamar startOutreachBatch direto (que não conhece placeholders),
  // expandimos aqui e disparamos startOutreach individualmente.
  const result = {
    sent: 0,
    billableSent: 0,
    failed: [] as Array<{ email: string; error: string; nextAllowedAt?: Date; remainingMs?: number; cooldownHours?: number }>,
    conversationIds: [] as string[],
  }
  const seen = new Set<string>()

  for (const to of targets) {
    if (seen.has(to)) continue
    seen.add(to)
    const blocked = blockedMap.get(to)
    if (blocked) {
      result.failed.push({
        email: to,
        error: "manual_cooldown",
        nextAllowedAt: blocked.nextAllowedAt || undefined,
        remainingMs: blocked.remainingMs,
        cooldownHours: blocked.cooldownHours,
      })
      continue
    }
    const info = infoByEmail.get(to)
    const firstName = info?.firstname || inferFirstNameFromEmail(to)
    // Vars de template: básicas (firstName/companyName) + sociais (handle, followers, badge Verified)
    const vars: Record<string, string> = {
      firstName,
      companyName: brand.name,
      ...buildSocialVars(user as any),
      ...((req as any).talentActorUserId ? buildTalentCreatorTemplateVars(user) : {}),
    }
    for (const signature of talentSignatures) {
      const key = String(signature.signatureKey || "").trim().toLowerCase()
      if (!/^[a-z0-9_]{1,60}$/.test(key)) continue
      const signatureHtml = fillPlaceholders(fillCreatorSignatureVariables(String(signature.body || ""), user), vars)
      vars[`signature_${key}`] = signatureHtml
    }
    const renderedSubject = fillPlaceholders(String(subject), vars)
    const renderedHtml    = fillPlaceholders(fillCreatorSignatureVariables(String(html), user), vars)
    const internal = isPlatformEmailAddress(to)
    const trackingId = internal ? undefined : newTrackingId()
    const trackedHtml = internal ? renderedHtml : injectOpenPixel(renderedHtml, BASE, trackingId!)

    try {
      const r = await startOutreach({
        userId,
        ...((req as any).talentActorUserId ? { sentByTalentManagerUserId: String((req as any).talentActorUserId) } : {}),
        brandId:    String(brandId),
        brandEmail: to,
        subject:    renderedSubject,
        html:       trackedHtml,
        text:       text ? fillPlaceholders(fillCreatorSignatureVariables(String(text), user, "text"), Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, key.startsWith("signature_") ? value.replace(/<\/(?:p|div|li|tr)\s*>/gi, "\n").replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").trim() : value]))) : undefined,
        trackingId,
        followup,
        openedNoreply: hasOpenedNoReply(plan) ? openedNoreply || undefined : undefined,
        ...(att.attachments.length > 0 ? { attachments: att.attachments } : {}),
      })
      result.sent++
      if (!internal) result.billableSent++
      result.conversationIds.push(r.conversationId)
    } catch (e: any) {
      result.failed.push({ email: to, error: e?.message || String(e) })
    }
  }

  // A concurrent send may consume the last reserved slot after the preflight
  // check above. Surface an all-quota rejection as a real 403 instead of a
  // successful-but-empty batch response.
  if (result.sent === 0 && result.failed.length > 0 && result.failed.every((failure) => failure.error === "email_month_quota_exceeded")) {
    const currentUsed = await getBillableEmailUsage(userId, user)
    return res.status(403).json({
      error: "email_month_quota_exceeded",
      limit: monthLimit,
      used: currentUsed,
      remaining: await getAvailableEmailSends(userId, user),
      requested: billableTargets.length,
    })
  }

  // ===== Increment contadores =====
  if (result.billableSent > 0) {
    await User.updateOne(
      { _id: userId },
      {
        $inc: { totalEmailsSent: result.billableSent, "emailUsage.sent": result.billableSent },
        $set: { "emailUsage.monthKey": monthKey },
      },
    ).catch(err => console.error("[outreach] user counters update error:", err))
    void notifyUsageThresholdAlerts(String(userId))

    // Persiste a config de follow-up usada como default pra próximos envios
    // (sincroniza entre devices — sem UI dedicada, atualiza silenciosamente).
    await User.updateOne(
      { _id: userId },
      {
        $set: {
          "followupDefaults.enabled":     !!followup.enabled,
          "followupDefaults.delayDays":   followup.delayDays,
          "followupDefaults.templateIds": followup.templateIds,
          "followupDefaults.steps": followup.messages,
          "followupDefaults.updatedAt":   new Date(),
        },
      },
    ).catch(err => console.error("[outreach] followupDefaults update error:", err))
  }

  // Devolve user fresco pro frontend atualizar localStorage
  let freshUser: any = null
  try {
    const doc = await User.findById(userId)
    freshUser = doc ? doc.toJSON() : null
  } catch {}

  return res.json({ ok: true, ...result, ...(freshUser ? { user: freshUser } : {}) })
}

/**
 * GET /outreach/cooldown?emails=a@x.com,b@y.com
 * Retorna status de cooldown anti-spam pra cada email (envio manual).
 */
export async function getCooldownHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const raw = String(req.query.emails || "").trim()
  if (!raw) return res.json({ data: [] })
  const emails = raw.split(",").map(s => s.trim()).filter(Boolean).slice(0, 200)
  const data = await getCooldownFor(userId, emails)
  return res.json({ data })
}

/**
 * POST /outreach/send-custom
 * Body: { toEmails: string[], subject, html, text?, attachments? }
 *
 * Compose manual no Inbox — múltiplos destinatários arbitrários, sem brand.
 * Conta cada destinatário na quota mensal igual ao outreach normal, mas SEM
 * cooldown (cooldown só existe pra anti-spam em outreach pra brand catálogo).
 * Sem follow-ups. Cria 1 Conversation por destinatário.
 */
export async function sendCustomEmailHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const { toEmails: rawToEmails, subject, html, text, attachments: rawAttachments } = req.body || {}
  // Aceita array ou string única (back-compat com chamadas antigas)
  const recipients: string[] = Array.isArray(rawToEmails)
    ? rawToEmails.map((s: any) => String(s || "").trim().toLowerCase()).filter(Boolean)
    : (typeof rawToEmails === "string" ? [rawToEmails.trim().toLowerCase()].filter(Boolean) : [])

  if (recipients.length === 0 || !subject || !html) {
    return res.status(400).json({
      error: "missing_fields",
      required: ["toEmails (array)", "subject", "html"],
    })
  }

  // Dedup + validação básica de formato — backend é defesa final
  const dedup = Array.from(new Set(recipients))
  const invalid = dedup.filter(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
  if (invalid.length > 0) {
    return res.status(400).json({ error: "invalid_recipient_email", emails: invalid })
  }

  const att = sanitizeAttachments(rawAttachments)
  if (att.error) return res.status(400).json({ error: att.error.code, ...att.error })

  const user = await User.findById(userId).lean() as any
  if (!user) return res.status(401).json({ error: "user_not_found" })

  // Only external recipients consume quota; WeCollab addresses stay internal.
  const plan = (user.plan || "free") as PlanName
  const monthLimit = PLAN_LIMITS[plan].emailsPerMonth
  const monthKey = getQuotaPeriodKey(user)
  const usedThisMonth = await getBillableEmailUsage(userId, user)
  const remaining = await getAvailableEmailSends(userId, user)
  const billableRecipients = dedup.filter((email) => !isPlatformEmailAddress(email))
  if (billableRecipients.length > remaining) {
    return res.status(403).json({
      error: "email_month_quota_exceeded",
      limit: monthLimit,
      used: usedThisMonth,
      remaining,
      requested: billableRecipients.length,
    })
  }

  const BASE = getPublicApiBaseUrl()

  // Loop por destinatário — tracking ID único por send pra que opens
  // sejam contabilizados separadamente por message.
  const result = {
    sent: 0,
    billableSent: 0,
    failed: [] as Array<{ email: string; error: string }>,
    conversationIds: [] as string[],
  }
  for (const to of dedup) {
    const internal = isPlatformEmailAddress(to)
    const trackingId = internal ? undefined : newTrackingId()
    const isTalentSend = Boolean((req as any).talentActorUserId)
    const templateVars = isTalentSend
      ? { ...buildTalentCreatorTemplateVars(user), firstName: inferFirstNameFromEmail(to) }
      : null
    const renderedSubject = templateVars ? fillPlaceholders(String(subject), templateVars) : String(subject)
    const renderedHtml = templateVars
      ? fillPlaceholders(fillCreatorSignatureVariables(String(html), user), templateVars)
      : String(html)
    const renderedText = text
      ? templateVars
        ? fillPlaceholders(fillCreatorSignatureVariables(String(text), user, "text"), templateVars)
        : String(text)
      : undefined
    const trackedHtml = internal ? renderedHtml : injectOpenPixel(renderedHtml, BASE, trackingId!)
    try {
      const r = await startCustomEmail({
        userId,
        ...((req as any).talentActorUserId ? { sentByTalentManagerUserId: String((req as any).talentActorUserId) } : {}),
        toEmail: to,
        subject: renderedSubject,
        html:    trackedHtml,
        text:    renderedText,
        trackingId,
        ...(att.attachments.length > 0 ? { attachments: att.attachments } : {}),
      })
      result.sent++
      if (!internal) result.billableSent++
      result.conversationIds.push(r.conversationId)
    } catch (e: any) {
      result.failed.push({ email: to, error: e?.message || String(e) })
    }
  }

  // A concurrent send can reserve the last slot after preflight. Keep the
  // compose UI on the form and show its quota message when nothing was sent.
  if (result.sent === 0 && result.failed.length > 0 && result.failed.every((failure) => failure.error === "email_month_quota_exceeded")) {
    const currentUsed = await getBillableEmailUsage(userId, user)
    return res.status(403).json({
      error: "email_month_quota_exceeded",
      limit: monthLimit,
      used: currentUsed,
      remaining: await getAvailableEmailSends(userId, user),
      requested: billableRecipients.length,
    })
  }

  // Incrementa contadores na sucesso (uma vez, pelo total enviado)
  if (result.billableSent > 0) {
    await User.updateOne(
      { _id: userId },
      {
        $inc: { totalEmailsSent: result.billableSent, "emailUsage.sent": result.billableSent },
        $set: { "emailUsage.monthKey": monthKey },
      },
    ).catch(err => console.error("[outreach.custom] counter update error:", err))
    void notifyUsageThresholdAlerts(String(userId))
  }

  let freshUser: any = null
  try {
    const doc = await User.findById(userId)
    freshUser = doc ? doc.toJSON() : null
  } catch {}

  return res.json({ ok: true, ...result, ...(freshUser ? { user: freshUser } : {}) })
}

function serializeEmailDraft(draft: any) {
  return {
    id: String(draft._id),
    kind: draft.kind === "brand" ? "brand" : "custom",
    brandId: draft.brandId ? String(draft.brandId) : undefined,
    brandName: draft.brandName || "",
    recipients: draft.recipients || [],
    recipientText: draft.recipientText || "",
    subject: draft.subject || "",
    // Normalize on read as well so legacy plain-text AI drafts remain editable
    // by the rich text composer without a destructive data migration.
    html: normalizeEmailDraftHtml(draft.html || "", 2_000_000),
    attachments: (draft.attachments || []).map((attachment: any) => ({
      filename: attachment.filename,
      contentType: attachment.contentType || undefined,
      content: attachment.content,
      size: attachment.size || 0,
    })),
    updatedAt: draft.updatedAt,
  }
}

export async function listCustomEmailDraftsHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const drafts = await EmailDraft.find({ userId }).sort({ updatedAt: -1, _id: -1 }).lean()
  return res.json({ drafts: drafts.map(serializeEmailDraft) })
}

export async function saveCustomEmailDraftHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const body = req.body || {}
  const kind = body.kind === "brand" ? "brand" : "custom"
  const brandId = typeof body.brandId === "string" && mongoose.isValidObjectId(body.brandId) ? body.brandId : null
  if (kind === "brand" && !brandId) return res.status(400).json({ error: "invalid_brand_id" })
  const brandName = kind === "brand" && typeof body.brandName === "string" ? body.brandName.slice(0, 200) : ""
  const recipients = Array.isArray(body.recipients)
    ? body.recipients.filter((value: unknown) => typeof value === "string").slice(0, 100).map((value: string) => value.trim().toLowerCase()).filter(Boolean)
    : []
  const subject = typeof body.subject === "string" ? body.subject.slice(0, 998) : ""
  const html = typeof body.html === "string" ? body.html : ""
  const recipientText = typeof body.recipientText === "string" ? body.recipientText.slice(0, 2_000) : ""
  if (html.length > 2_000_000) return res.status(413).json({ error: "draft_too_large" })
  const normalizedHtml = normalizeEmailDraftHtml(html, 2_000_000)

  const sanitized = sanitizeAttachments(body.attachments)
  if (sanitized.error) return res.status(400).json({ error: sanitized.error.code, ...sanitized.error })
  const attachments = sanitized.attachments.map(attachment => ({
    ...attachment,
    size: Math.floor(attachment.content.length * 0.75),
  }))

  const draftId = typeof body.id === "string" ? body.id : ""
  let draft: any
  if (draftId) {
    if (!mongoose.isValidObjectId(draftId)) return res.status(400).json({ error: "invalid_id" })
    draft = await EmailDraft.findOneAndUpdate(
      { _id: draftId, userId },
      { $set: { kind, brandId, brandName, recipients, recipientText, subject, html: normalizedHtml, attachments } },
      { new: true, runValidators: true },
    ).lean()
    if (!draft) return res.status(404).json({ error: "not_found" })
  } else {
    draft = await EmailDraft.create({ userId, kind, brandId, brandName, recipients, recipientText, subject, html: normalizedHtml, attachments })
    draft = draft.toObject()
  }
  return res.json({ draft: serializeEmailDraft(draft) })
}

export async function deleteCustomEmailDraftHandler(req: Request, res: Response) {
  const userId = getUserId(req)
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "invalid_id" })
  const result = await EmailDraft.deleteOne({ _id: req.params.id, userId })
  if (!result.deletedCount) return res.status(404).json({ error: "not_found" })
  return res.json({ ok: true })
}

// Keep import for backward-compatible export (used externally if any)
export { startOutreachBatch }
