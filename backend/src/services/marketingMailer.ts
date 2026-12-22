import crypto from "crypto"
import { Types } from "mongoose"
import { User } from "../models/user.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { MarketingCampaign, MarketingSend, EmailTrigger } from "../models/marketing.js"
import { getMailer } from "./mailer/index.js"
import { injectOpenPixel, newTrackingId } from "./outreach.js"
import { getPublicApiBaseUrl } from "./publicApiUrl.js"
import { getAdminSenderName, resolveAdminSenderAddress } from "./adminEmail.js"
import { deliverInternalEmail, isPlatformEmailAddress } from "./internalEmail.js"
import { isCreatorWorkspaceAccount } from "./creatorPlanEntitlement.js"

/**
 * Mailer pra marketing (broadcasts + triggers). Diferenças vs system mailer:
 *   - Respeita user.marketingEmailsOptOut (system emails ignoram esse flag)
 *   - Injeta link de unsubscribe automaticamente no rodapé do HTML
 *   - Loga MarketingSend pra dedup (mesmo user nunca recebe a mesma campaign 2x)
 *   - Injeta tracking pixel pra firstOpenAt
 */

function frontBase(): string {
  return (process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "")
}
function apiBase(): string {
  return getPublicApiBaseUrl()
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (match, code) => {
      const point = Number(code)
      return point <= 0x10ffff ? String.fromCodePoint(point) : match
    })
    .replace(/&#x([\da-f]+);/gi, (match, code) => {
      const point = parseInt(code, 16)
      return point <= 0x10ffff ? String.fromCodePoint(point) : match
    })
}

/** Plain-text MIME alternative for clients that do not render HTML. */
function htmlFragmentToText(html: string): string {
  const text = String(html || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a\s*>/gi, (_match, _quote, href, label) => {
      const linkText = String(label).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
      return linkText ? `${linkText} (${decodeHtmlEntities(String(href))})` : decodeHtmlEntities(String(href))
    })
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
  return decodeHtmlEntities(text).trim()
}

function buildMarketingText(html: string, unsubToken: string): string {
  const body = htmlFragmentToText(html)
  const unsubscribe = `${apiBase()}/unsub?token=${encodeURIComponent(unsubToken)}`
  return `${body}${body ? "\n\n" : ""}Unsubscribe from marketing emails: ${unsubscribe}`
}

/** Gera unsubscribeToken (32 chars hex) — chamado lazily na 1ª vez que o user
 *  recebe um marketing email. Mantém URL `/unsub?token=...` válida pra sempre. */
async function ensureUnsubToken(userId: Types.ObjectId | string): Promise<string> {
  const user: any = await User.findById(userId).select("unsubscribeToken").lean()
  if (user?.unsubscribeToken) return user.unsubscribeToken
  const token = crypto.randomBytes(16).toString("hex")
  await User.updateOne({ _id: userId }, { $set: { unsubscribeToken: token } })
  return token
}

/** Capitaliza primeira letra (pra plan). */
function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ""
}

/** Substitui placeholders básicos por dados do user. Hoje: firstName, plan,
 *  platformName. Placeholders vazios são engolidos (e o espaço anterior), igual
 *  ao outreach normal — evita "Hi , welcome" virar "Hi  welcome". */
function fillUserPlaceholders(html: string, user: { firstName?: string; plan?: string }): string {
  const vars: Record<string, string> = {
    firstName:    String(user.firstName || "").trim(),
    plan:         cap(String(user.plan || "")),
    platformName: "WeCollably",
  }
  return (html || "").replace(
    /([ \t])?\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g,
    (_m, leadingWs, rawKey) => {
      const key = String(rawKey)
      const val = vars[key] ?? vars[key.toLowerCase()] ?? vars[key[0].toLowerCase() + key.slice(1)]
      if (val && String(val).trim()) return (leadingWs || "") + String(val).trim()
      return ""
    },
  )
}

/** base64url-safe encoder pro target da URL trackeada. Sem padding `=`. */
function b64url(s: string): string {
  return Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

/** Reescreve todos os href="..." pra passar pelo /t/click (que loga clique +
 *  302 pro destino). Mantém intactos:
 *    - mailto:, tel:, #anchor
 *    - URLs já trackeadas (apontam pro nosso /t/click)
 *    - URLs do open-pixel
 *    - Sem href (raros)
 *  HTML quebrado/sem aspas é ignorado (regex aceita só `href="..."` ou `href='...'`).
 */
function rewriteLinksForTracking(html: string, trackingId: string): string {
  const base = apiBase()
  const trackBase = `${base}/t/click`
  return (html || "").replace(
    /href\s*=\s*("([^"]+)"|'([^']+)')/gi,
    (match, _full, dq, sq) => {
      const url = (dq || sq || "").trim()
      if (!url) return match
      const lower = url.toLowerCase()
      if (
        lower.startsWith("mailto:") ||
        lower.startsWith("tel:")    ||
        lower.startsWith("#")       ||
        lower.startsWith(trackBase.toLowerCase())
      ) return match
      // Só http(s) é trackeado. Outras schemes (sms:, custom) ficam inalteradas.
      if (!/^https?:\/\//i.test(url)) return match
      const tracked = `${trackBase}?tid=${encodeURIComponent(trackingId)}&u=${b64url(url)}`
      return `href="${tracked}"`
    },
  )
}

/** Injeta footer com unsub link + tracking pixel + reescreve links pra click
 *  tracking. HTML do admin é preservado above-the-fold; footer entra antes do </body>.
 *  Importante: rewrite ANTES de adicionar o footer pra não trackear o link
 *  do unsubscribe (não queremos contar "unsubscribed" como clique).            */
function injectMarketingFooter(
  html: string,
  unsubToken: string,
  trackingId: string,
  options: { includeOpenPixel?: boolean } = {},
): string {
  const rewritten = rewriteLinksForTracking(html, trackingId)
  const unsubUrl = `${apiBase()}/unsub?token=${unsubToken}`
  const footer = `
    <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e6e8ec;font-family:Inter,Arial,sans-serif;font-size:11px;color:#98a2b3;text-align:center;">
      You're getting this because you have a WeCollably account.<br/>
      <a href="${unsubUrl}" style="color:#5e51a8;text-decoration:underline;">Unsubscribe from marketing emails</a>
    </div>`
  const withFooter = rewritten.includes("</body>")
    ? rewritten.replace(/<\/body>/i, `${footer}</body>`)
    : rewritten + footer
  return options.includeOpenPixel === false
    ? withFooter
    : injectOpenPixel(withFooter, apiBase(), trackingId)
}

/**
 * Avalia o RecipientFilter contra a coleção User e retorna uma query Mongoose
 * ready-to-find. Não inclui opt-out — esse check é feito por send.
 */
const RECIPIENT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i

function parseSignupDate(value: unknown, endOfDay = false): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date
}

/** Reject malformed targeting rules before they can be saved or dispatched. */
export function validateRecipientFilter(input: unknown): string | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "invalid_recipient_filter"
  const filter = input as Record<string, any>
  if (filter.plans != null && (!Array.isArray(filter.plans) || filter.plans.some((plan: unknown) => typeof plan !== "string"))) {
    return "invalid_recipient_plans"
  }
  if (filter.accountTypes != null && (!Array.isArray(filter.accountTypes) || filter.accountTypes.some((type: unknown) => !["talent_user", "talent_manager"].includes(String(type))))) return "invalid_recipient_account_types"
  for (const field of ["minDaysSinceSignup", "maxDaysSinceSignup"] as const) {
    const value = filter[field]
    if (value != null && value !== "" && (!Number.isFinite(Number(value)) || Number(value) < 0)) return "invalid_signup_age"
  }
  if (filter.minDaysSinceSignup != null && filter.maxDaysSinceSignup != null
    && Number(filter.minDaysSinceSignup) > Number(filter.maxDaysSinceSignup)) return "invalid_signup_age_range"
  for (const field of ["signupAfter", "signupBefore"] as const) {
    const value = filter[field]
    if (value != null && value !== "" && !parseSignupDate(value, field === "signupBefore")) return `invalid_${field}`
  }
  if (filter.signupAfter && filter.signupBefore && filter.signupAfter > filter.signupBefore) return "invalid_signup_date_range"
  if (filter.emails != null) {
    if (!Array.isArray(filter.emails)) return "invalid_recipient_emails"
    if (filter.emails.length > 100) return "too_many_recipient_emails"
    if (filter.emails.some((email: unknown) => typeof email !== "string" || !RECIPIENT_EMAIL_RE.test(email.trim()))) {
      return "invalid_recipient_email"
    }
  }
  return null
}

export async function buildRecipientQuery(filter: {
  plans?: string[]
  accountTypes?: Array<"talent_user" | "talent_manager">
  verifiedOnly?: boolean
  minDaysSinceSignup?: number | null
  maxDaysSinceSignup?: number | null
  signupAfter?: string | null
  signupBefore?: string | null
  emails?: string[]
}): Promise<Record<string, any>> {
  const q: Record<string, any> = {}
  if (Array.isArray(filter.accountTypes) && filter.accountTypes.length) {
    const relationships = await TalentRelationship.find({ status: "active" }).select("managerUserId creatorUserId").lean()
    const ids = new Set<string>()
    for (const relationship of relationships as any[]) {
      if (filter.accountTypes.includes("talent_user")) ids.add(String(relationship.creatorUserId))
      if (filter.accountTypes.includes("talent_manager")) ids.add(String(relationship.managerUserId))
    }
    q._id = ids.size ? { $in: [...ids] } : { $exists: false }
  }
  if (Array.isArray(filter.plans) && filter.plans.length > 0) {
    const selectedPlans = [...new Set(filter.plans)]
    const paidPlans = selectedPlans.filter(plan => plan !== "free")
    const planMatches: Record<string, any>[] = []
    if (paidPlans.length) planMatches.push({ plan: { $in: paidPlans } })
    // normalizePlan() treats missing, null, and unknown stored plan values as
    // Free. Match that same behavior here so legacy accounts aren't silently
    // omitted from a Free broadcast audience.
    if (selectedPlans.includes("free")) planMatches.push({ plan: { $nin: ["pro", "plus", "max"] } })
    q.$and = [...(Array.isArray(q.$and) ? q.$and : []), { $or: planMatches }]
  }
  if (filter.verifiedOnly) q.emailVerified = true
  if (Array.isArray(filter.emails) && filter.emails.length > 0) {
    const emails = [...new Set(filter.emails.map(email => String(email).trim().toLowerCase()).filter(email => RECIPIENT_EMAIL_RE.test(email)))].slice(0, 100)
    // Invalid persisted data must fail closed instead of widening to all users.
    q.email = { $in: emails }
  }

  const now = Date.now()
  const dayMs = 86_400_000
  let createdAtAfter: Date | null = null
  let createdAtBefore: Date | null = null
  // Relative age limits are retained for old saved campaigns/triggers.
  if (Number.isFinite(filter.minDaysSinceSignup) && filter.minDaysSinceSignup! >= 0) {
    createdAtBefore = new Date(now - filter.minDaysSinceSignup! * dayMs)
  }
  if (Number.isFinite(filter.maxDaysSinceSignup) && filter.maxDaysSinceSignup! >= 0) {
    createdAtAfter = new Date(now - filter.maxDaysSinceSignup! * dayMs)
  }

  const signupAfter = filter.signupAfter ? parseSignupDate(filter.signupAfter) : null
  const signupBefore = filter.signupBefore ? parseSignupDate(filter.signupBefore, true) : null
  if ((filter.signupAfter && !signupAfter) || (filter.signupBefore && !signupBefore)) {
    q._id = { $exists: false }
    return q
  }
  if (signupAfter && (!createdAtAfter || signupAfter > createdAtAfter)) createdAtAfter = signupAfter
  if (signupBefore && (!createdAtBefore || signupBefore < createdAtBefore)) createdAtBefore = signupBefore
  if (createdAtAfter || createdAtBefore) {
    q.createdAt = {}
    if (createdAtAfter) q.createdAt.$gte = createdAtAfter
    if (createdAtBefore) q.createdAt.$lte = createdAtBefore
  }
  return q
}

type CampaignRecipientType = "account_email" | "wecollab_inbox"

function platformInboxAddress(user: { role?: string; username?: string | null }): string | null {
  const domain = String(process.env.MAIL_FROM_DOMAIN || "").trim().toLowerCase().replace(/^@/, "")
  const username = String(user.username || "").trim().toLowerCase()
  if (!domain || !isCreatorWorkspaceAccount(user) || !username || /[^a-z0-9._-]/.test(username)) return null
  const address = `${username}@${domain}`
  return isPlatformEmailAddress(address) ? address : null
}

function campaignDeliveryTargets(user: { email?: string; role?: string; username?: string | null }, includeWeCollabInbox: boolean) {
  const accountEmail = String(user.email || "").trim().toLowerCase()
  const targets: Array<{ recipientType: CampaignRecipientType; email: string }> = accountEmail
    ? [{ recipientType: "account_email", email: accountEmail }]
    : []
  if (includeWeCollabInbox) {
    const platformEmail = platformInboxAddress(user)
    // A legacy account may already use its WeCollab address as User.email.
    // Do not create a duplicate delivery to the same mailbox.
    if (platformEmail && platformEmail !== accountEmail) {
      targets.push({ recipientType: "wecollab_inbox", email: platformEmail })
    }
  }
  return targets
}

export type CampaignPreviewRecipient = {
  userId: string
  email: string
  platformEmail: string | null
  name: string
  plan: string
  createdAt: string | null
  optedOut: boolean
  excluded: boolean
}

/** Count and page matching users, honoring per-campaign recipient exclusions. */
export async function countRecipients(
  filter: Parameters<typeof buildRecipientQuery>[0],
  options: {
    includeWeCollabInbox?: boolean
    excludedUserIds?: string[]
    page?: number
    search?: string
  } = {},
): Promise<{
  total: number
  optOut: number
  excluded: number
  effective: number
  accountEmailRecipients: number
  wecollabInboxRecipients: number
  deliveryTotal: number
  page: number
  pageSize: number
  listedTotal: number
  totalPages: number
  recipients: CampaignPreviewRecipient[]
}> {
  const q = await buildRecipientQuery(filter)
  const domain = String(process.env.MAIL_FROM_DOMAIN || "").trim().toLowerCase().replace(/^@/, "")
  const includeWeCollabInbox = options.includeWeCollabInbox === true
  const excludedIds = [...new Set((options.excludedUserIds || []).filter((id) => Types.ObjectId.isValid(id)))]
    .map((id) => new Types.ObjectId(id))
  const pageSize = 20
  const page = Math.max(1, Math.floor(Number(options.page) || 1))
  const search = String(options.search || "").trim().slice(0, 100)
  const listQuery: Record<string, any> = { ...q }
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    listQuery.$and = [
      ...(Array.isArray(q.$and) ? q.$and : []),
      { $or: [
        { email: { $regex: escaped, $options: "i" } },
        { username: { $regex: escaped, $options: "i" } },
        { firstName: { $regex: escaped, $options: "i" } },
        { lastName: { $regex: escaped, $options: "i" } },
      ] },
    ]
    delete listQuery.$or
  }
  const [total, optOut, excluded, listedTotal, recipientRows, platformCountRows] = await Promise.all([
    User.countDocuments(q),
    User.countDocuments({ ...q, marketingEmailsOptOut: true }),
    excludedIds.length
      ? User.countDocuments({ ...q, _id: { $in: excludedIds }, marketingEmailsOptOut: { $ne: true } })
      : Promise.resolve(0),
    User.countDocuments(listQuery),
    User.find(listQuery)
      .select("_id email username role firstName lastName plan createdAt marketingEmailsOptOut")
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    includeWeCollabInbox && domain
      ? User.aggregate([
          { $match: {
            ...q,
            marketingEmailsOptOut: { $ne: true },
            role: "Creator",
            username: { $type: "string", $regex: /^[a-z0-9._-]+$/i },
            ...(excludedIds.length ? { _id: { $nin: excludedIds } } : {}),
          } },
          { $project: {
            platformAddress: { $concat: [{ $toLower: "$username" }, `@${domain}`] },
            accountAddress: { $toLower: { $ifNull: ["$email", ""] } },
          } },
          { $match: { $expr: { $ne: ["$platformAddress", "$accountAddress"] } } },
          { $count: "count" },
        ])
      : Promise.resolve([]),
  ])
  const effective = Math.max(0, total - optOut - excluded)
  const wecollabInboxRecipients = Number((platformCountRows as any[])[0]?.count) || 0
  const recipients = (recipientRows as any[]).map(user => ({
    userId: String(user._id),
    email: user.email,
    // Show the candidate internal address even when this account is excluded
    // or opted out. The UI crosses it out along with the account address, and
    // this lets the recipient toggle update delivery totals optimistically.
    platformEmail: includeWeCollabInbox
      ? platformInboxAddress(user) && platformInboxAddress(user) !== String(user.email || "").trim().toLowerCase()
        ? platformInboxAddress(user)
        : null
      : null,
    name: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email,
    plan: user.plan || "free",
    createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : null,
    optedOut: user.marketingEmailsOptOut === true,
    excluded: excludedIds.some((id) => String(id) === String(user._id)),
  }))
  return {
    total,
    optOut,
    excluded,
    effective,
    accountEmailRecipients: effective,
    wecollabInboxRecipients,
    deliveryTotal: effective + wecollabInboxRecipients,
    page,
    pageSize,
    listedTotal,
    totalPages: Math.ceil(listedTotal / pageSize),
    recipients,
  }
}

/**
 * Envia UMA campaign pra todos os destinatários que casam com o filtro.
 * Loop sequencial. O ResendProvider aplica pacing global e retries de 429,
 * então broadcasts e outros envios do sistema compartilham o mesmo limite.
 *
 * Idempotente: destinatários aceitos pelo provedor são pulados em reenvios.
 * Logs de falha podem ser tentados novamente com a mesma chave de idempotência.
 */
export async function dispatchCampaign(campaignId: Types.ObjectId | string): Promise<{
  sent: number
  failed: number
  skippedOptOut: number
  skippedAlreadySent: number
  skippedNotYet: number
  errors: string[]
}> {
  const campaign: any = await MarketingCampaign.findById(campaignId)
  if (!campaign) throw new Error("campaign_not_found")
  if (!["scheduled", "draft", "sending", "sent"].includes(campaign.status)) {
    throw new Error(`campaign_status_${campaign.status}_cannot_send`)
  }

  const recipientQuery = await buildRecipientQuery(campaign.filter || {})
  const excludedUserIds = Array.isArray(campaign.excludedUserIds)
    ? [...new Set<string>(campaign.excludedUserIds.map((id: unknown) => String(id)).filter((id: string) => Types.ObjectId.isValid(id)))].map((id: string) => new Types.ObjectId(id))
    : []
  const q = excludedUserIds.length
    ? { $and: [recipientQuery, { _id: { $nin: excludedUserIds } }] }
    : recipientQuery
  // user_local mode precisa do timezone do user pra avaliar quando enviar.
  // absolute mode ignora — todos os users qualificados recebem nessa rodada.
  const users = await User.find(q).select("_id email username role firstName lastName plan timezone marketingEmailsOptOut").lean()

  const result = { sent: 0, failed: 0, skippedOptOut: 0, skippedAlreadySent: 0, skippedNotYet: 0, errors: [] as string[] }
  const mailer = getMailer()
  const from = await resolveAdminSenderAddress(campaign.senderAddress)
  const fromName = await getAdminSenderName(from)
  await MarketingCampaign.updateOne({ _id: campaign._id }, { $set: { status: "sending" } })
  const now = new Date()
  const isUserLocal = campaign.deliveryMode === "user_local"
  const includeWeCollabInbox = campaign.includeWeCollabInbox === true
  const audienceTargets = users.flatMap((user: any) => campaignDeliveryTargets(user, includeWeCollabInbox))
  const accountEmailRecipients = users.length
  const wecollabInboxRecipients = audienceTargets.filter((target) => target.recipientType === "wecollab_inbox").length

  for (const u of users) {
    const userId = (u as any)._id as Types.ObjectId
    if ((u as any).marketingEmailsOptOut) { result.skippedOptOut++; continue }

    // user_local: avalia se já chegou na hora local do user. Se ainda
    // não chegou, skipa — próximo tick do scheduler tenta de novo.
    if (isUserLocal) {
      const due = campaign.scheduledLocalDate && campaign.scheduledLocalHour != null
        && isLocalScheduleDue(now, (u as any).timezone, campaign.scheduledLocalDate, campaign.scheduledLocalHour)
      if (!due) { result.skippedNotYet++; continue }
    }

    const targets = campaignDeliveryTargets(u as any, includeWeCollabInbox)
    const filledHtml = fillUserPlaceholders(campaign.html, u as any)
    const filledSubject = fillUserPlaceholders(campaign.subject, u as any)
    const unsubToken = await ensureUnsubToken(userId)

    for (const target of targets) {
      // Dedup is per account and delivery address so a retry can resume one
      // failed channel without resending the other channel that already worked.
      let trackingId = newTrackingId()
      let sendDoc: any
      try {
        sendDoc = await MarketingSend.create({
          campaignId: campaign._id,
          userId,
          email: target.email,
          recipientType: target.recipientType,
          deliveryMethod: isPlatformEmailAddress(target.email) ? "internal" : "resend",
          senderAddress: from,
          sentAt: new Date(),
          trackingId,
        })
      } catch (e: any) {
        if (e?.code === 11000) {
          const previous: any = await MarketingSend.findOne({ campaignId: campaign._id, userId, recipientType: target.recipientType })
          if (!previous || previous.providerMsgId || !previous.error) {
            result.skippedAlreadySent++
            continue
          }
          sendDoc = previous
          trackingId = previous.trackingId || trackingId
          await MarketingSend.updateOne(
            { _id: previous._id, providerMsgId: null, error: { $ne: null } },
            { $set: {
              error: null,
              sentAt: new Date(),
              deliveryMethod: isPlatformEmailAddress(target.email) ? "internal" : "resend",
            } },
          )
        } else {
          result.failed++
          console.error("[marketing] log create failed:", e?.message)
          if (result.errors.length < 5) result.errors.push(String(e?.message || "send_log_failed"))
          continue
        }
      }

      try {
        if (isPlatformEmailAddress(target.email)) {
          // Internal inbox deliveries can track clicks, but must not use the
          // external email open pixel (there is no Resend delivery here).
          const finalHtml = injectMarketingFooter(filledHtml, unsubToken, trackingId, { includeOpenPixel: false })
          const delivery = await deliverInternalEmail({
            deliveryId: `marketing:${String(sendDoc._id)}`,
            fromAddress: from,
            fromName,
            toAddress: target.email,
            subject: filledSubject,
            html: finalHtml,
            text: buildMarketingText(filledHtml, unsubToken),
          })
          if (!delivery.handled || !delivery.delivered) {
            throw new Error(delivery.error || "internal_recipient_not_found")
          }
          await MarketingSend.updateOne({ _id: sendDoc._id }, {
            $set: { providerMsgId: `internal:${String(sendDoc._id)}`, error: null },
          })
          result.sent++
          continue
        }
        const finalHtml = injectMarketingFooter(filledHtml, unsubToken, trackingId)
        const r = await mailer.send({
          from: { address: from, name: fromName },
          to: target.email,
          subject: filledSubject,
          html: finalHtml,
          text: buildMarketingText(filledHtml, unsubToken),
          idempotencyKey: target.recipientType === "account_email"
            ? `mkt-campaign/${campaign._id}/${userId}`
            : `mkt-campaign/${campaign._id}/${userId}/${target.recipientType}`,
          tags: {
            marketingCampaignId: String(campaign._id),
            marketingSendId:     String(sendDoc._id),
          },
        })
        await MarketingSend.updateOne(
          { _id: sendDoc._id },
          { $set: { providerMsgId: r.providerMsgId } },
        )
        result.sent++
      } catch (e: any) {
        result.failed++
        if (result.errors.length < 5) result.errors.push(String(e?.message || "send_failed"))
        await MarketingSend.updateOne(
          { _id: sendDoc._id },
          { $set: { error: e?.message || String(e) } },
        ).catch(() => {})
      }
    }
  }

  // Finalização:
  //   absolute mode → todos os qualificados receberam nessa rodada. status=sent.
  //   user_local mode → só users cujo horário local já chegou receberam.
  //     Status fica "sending" até skippedNotYet === 0. Como o dispatcher
  //     roda múltiplas vezes pra user_local, stats estáticas (recipients,
  //     skippedOptOut) usam $set pra não inflar. Sent/failed são $inc (delta).
  const allDelivered = !isUserLocal || result.skippedNotYet === 0
  const skippedOptOutCount = users.filter((u: any) => u.marketingEmailsOptOut).length
  const acceptedQuery = { campaignId: campaign._id, providerMsgId: { $exists: true, $nin: [null, ""] } }
  const [acceptedCount, failedCount, resendCount, internalCount, wecollabInboxSent] = await Promise.all([
    MarketingSend.countDocuments(acceptedQuery),
    MarketingSend.countDocuments({ campaignId: campaign._id, error: { $ne: null } }),
    MarketingSend.countDocuments({ ...acceptedQuery, deliveryMethod: "resend" }),
    MarketingSend.countDocuments({ ...acceptedQuery, deliveryMethod: "internal" }),
    MarketingSend.countDocuments({ ...acceptedQuery, recipientType: "wecollab_inbox" }),
  ])
  await MarketingCampaign.updateOne(
    { _id: campaign._id },
    {
      $set: {
        status: allDelivered ? "sent" : "sending",
        ...(allDelivered ? { sentAt: new Date() } : {}),
        "stats.recipients":    accountEmailRecipients + wecollabInboxRecipients,
        "stats.accountEmailRecipients": accountEmailRecipients,
        "stats.wecollabInboxRecipients": wecollabInboxRecipients,
        "stats.skippedOptOut": skippedOptOutCount,
        "stats.sent": acceptedCount,
        "stats.resendSent": resendCount,
        "stats.internalSent": internalCount,
        "stats.wecollabInboxSent": wecollabInboxSent,
        "stats.failed": failedCount,
      },
    },
  )

  return result
}

// Limites de emails por plano — usado pelo trigger quota_near_limit.
// Sincronizado com PLAN_LIMITS.emailsPerMonth em models/user.ts.
const PLAN_EMAIL_LIMITS: Record<string, number> = {
  free: 15, pro: 100, plus: 300, max: 700,
}

/** TZ default usado quando user.timezone é null. Mesmo padrão do scheduler. */
function fallbackTz(): string {
  return process.env.SCHEDULER_TZ || "America/Sao_Paulo"
}

/** Pega { year, month, day, hour } no TZ informado. */
function localParts(now: Date, tz: string): { y: number; m: number; d: number; h: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23",
  })
  const parts = fmt.formatToParts(now).reduce<Record<string, string>>((acc, p) => {
    if (p.type !== "literal") acc[p.type] = p.value
    return acc
  }, {})
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
    h: Number(parts.hour),
  }
}

/** Hora local atual do user (0..23) dado seu timezone (com fallback). */
function userLocalHour(now: Date, userTz: string | null | undefined): number {
  const tz = userTz || fallbackTz()
  try { return localParts(now, tz).h }
  catch { return localParts(now, fallbackTz()).h }
}

/** True se já passou da data+hora local agendada pro user. Aceita
 *  scheduledLocalDate como "YYYY-MM-DD" e scheduledLocalHour 0..23. */
function isLocalScheduleDue(
  now: Date,
  userTz: string | null | undefined,
  scheduledLocalDate: string,
  scheduledLocalHour: number,
): boolean {
  const tz = userTz || fallbackTz()
  let local
  try { local = localParts(now, tz) }
  catch { local = localParts(now, fallbackTz()) }
  const [sy, sm, sd] = scheduledLocalDate.split("-").map(Number)
  // Hoje (ou depois) E hora >= scheduledHour
  if (local.y > sy)  return true
  if (local.y < sy)  return false
  if (local.m > sm)  return true
  if (local.m < sm)  return false
  if (local.d > sd)  return true
  if (local.d < sd)  return false
  return local.h >= scheduledLocalHour
}

/**
 * Envia 1 trigger pros users que casam com a condição + filtro.
 * Idempotente por user (dedup via MarketingSend.triggerId).
 *
 * Condições suportadas:
 *   - signup_no_send:       user.createdAt <= now - Xd && totalEmailsSent === 0
 *   - signup_no_verify:     user.createdAt <= now - Xd && !user.emailVerified
 *   - signup_no_template:   user.createdAt <= now - Xd && templates está vazio
 *   - verify_no_send:       emailVerified=true && updatedAt <= cutoff (proxy)
 *   - first_reply_received: firstReplyAt set && firstReplyAt <= now - Xd
 *   - quota_near_limit:     emailUsage.sent / planLimit >= quotaPercent (default 80%)
 */
export async function dispatchTrigger(triggerId: Types.ObjectId | string): Promise<{
  sent: number
  failed: number
  skipped: number
}> {
  const trigger: any = await EmailTrigger.findById(triggerId)
  if (!trigger) throw new Error("trigger_not_found")
  if (!trigger.isActive) throw new Error("trigger_inactive")

  const cond = trigger.condition || {}
  const q = await buildRecipientQuery(trigger.filter || {})
  const now = Date.now()
  const dayMs = 86_400_000
  const cutoffAt = new Date(now - (cond.daysAfter || 1) * dayMs)

  // Condição-específico — aplica em cima do filter base do trigger
  switch (cond.type) {
    case "signup_no_send":
      q.createdAt = q.createdAt || {}
      q.createdAt.$lte = cutoffAt
      if (cond.requireNoSend !== false) q.totalEmailsSent = { $eq: 0 }
      break
    case "signup_no_verify":
      q.createdAt = q.createdAt || {}
      q.createdAt.$lte = cutoffAt
      q.emailVerified = false
      break
    case "signup_no_template":
      q.createdAt = q.createdAt || {}
      q.createdAt.$lte = cutoffAt
      // templates array empty OR field absent (legacy users sem o array setado).
      q.$or = [{ templates: { $size: 0 } }, { templates: { $exists: false } }]
      break
    case "verify_no_send":
      // Proxy: emailVerified=true E updatedAt anterior ao cutoff (verify mexeu no doc)
      q.emailVerified = true
      q.updatedAt = q.updatedAt || {}
      q.updatedAt.$lte = cutoffAt
      if (cond.requireNoSend !== false) q.totalEmailsSent = { $eq: 0 }
      break
    case "first_reply_received":
      // firstReplyAt setado E chegou no cutoff (permite delay opcional pra
      // mandar X dias depois do reply em vez de imediato).
      q.firstReplyAt = { $ne: null, $lte: cutoffAt }
      break
    case "quota_near_limit": {
      // Busca todos os users (não dá pra filtrar por % em query Mongo simples
      // porque o limit muda por plano). Filtramos no JS depois do find.
      // Combinamos com filter base — assim admin pode restringir a um plano
      // específico no filter (ex: Free).
      break
    }
  }

  let users = await User.find(q).select("_id email firstName lastName plan timezone marketingEmailsOptOut emailUsage").lean()

  // Pós-filtro pra quota_near_limit — avalia % por user contra limit do plano.
  if (cond.type === "quota_near_limit") {
    const percent = Number.isFinite(cond.quotaPercent) ? cond.quotaPercent : 80
    users = users.filter((u: any) => {
      const limit = PLAN_EMAIL_LIMITS[u.plan as string] || PLAN_EMAIL_LIMITS.free
      const used  = u.emailUsage?.sent || 0
      return limit > 0 && (used / limit) * 100 >= percent
    })
  }

  // sendAtMode=user_local + sendAtHour set → só dispara pros users cuja
  // hora local atual === sendAtHour. Os outros ficam pra próximos ticks
  // (dedup via MarketingSend índice único garante que mesmo nas próximas
  // tentativas dentro do mesmo horário não duplica).
  if (trigger.sendAtMode === "user_local" && trigger.sendAtHour !== null && trigger.sendAtHour !== undefined) {
    const now = new Date()
    users = users.filter((u: any) => userLocalHour(now, u.timezone) === trigger.sendAtHour)
  }
  const result = { sent: 0, failed: 0, skipped: 0 }
  const mailer = getMailer()
  const from = await resolveAdminSenderAddress(trigger.senderAddress)
  const fromName = await getAdminSenderName(from)

  for (const u of users) {
    const userId = (u as any)._id as Types.ObjectId
    if ((u as any).marketingEmailsOptOut) { result.skipped++; continue }

    let trackingId = newTrackingId()
    let sendDoc: any
    try {
      sendDoc = await MarketingSend.create({
        triggerId: trigger._id,
        userId,
        email: (u as any).email,
        recipientType: "account_email",
        deliveryMethod: isPlatformEmailAddress((u as any).email) ? "internal" : "resend",
        senderAddress: from,
        trackingId,
      })
    } catch (e: any) {
      if (e?.code === 11000) {
        const previous: any = await MarketingSend.findOne({ triggerId: trigger._id, userId })
        const previousError = String(previous?.error || "")
        const wasRateLimited = /(?:http\s*)?429|too many requests|rate.?limit/i.test(previousError)
        if (!previous || previous.providerMsgId || !previous.error || !wasRateLimited) {
          result.skipped++
          continue
        }
        sendDoc = previous
        trackingId = previous.trackingId || trackingId
        await MarketingSend.updateOne(
          { _id: previous._id, providerMsgId: null, error: { $ne: null } },
          { $set: {
            error: null,
            sentAt: new Date(),
            deliveryMethod: isPlatformEmailAddress((u as any).email) ? "internal" : "resend",
          } },
        )
      } else {
        result.failed++
        continue
      }
    }

    try {
      const filledHtml = fillUserPlaceholders(trigger.html, u as any)
      const filledSubject = fillUserPlaceholders(trigger.subject, u as any)
      if (isPlatformEmailAddress((u as any).email)) {
        const delivery = await deliverInternalEmail({
          deliveryId: `marketing:${String(sendDoc._id)}`,
          fromAddress: from,
          fromName,
          toAddress: (u as any).email,
          subject: filledSubject,
          html: filledHtml,
          text: htmlFragmentToText(filledHtml),
        })
        if (!delivery.handled || !delivery.delivered) {
          throw new Error(delivery.error || "internal_recipient_not_found")
        }
        await MarketingSend.updateOne({ _id: sendDoc._id }, {
          $set: { providerMsgId: `internal:${String(sendDoc._id)}`, trackingId: null, error: null },
        })
        result.sent++
        continue
      }
      const unsubToken = await ensureUnsubToken(userId)
      const finalHtml = injectMarketingFooter(filledHtml, unsubToken, trackingId)
      const r = await mailer.send({
        from: { address: from, name: fromName },
        to: (u as any).email,
        subject: filledSubject,
        html: finalHtml,
        text: buildMarketingText(filledHtml, unsubToken),
        idempotencyKey: `mkt-trigger/${trigger._id}/${userId}`,
        tags: {
          triggerId:       String(trigger._id),
          marketingSendId: String(sendDoc._id),
        },
      })
      await MarketingSend.updateOne({ _id: sendDoc._id }, { $set: { providerMsgId: r.providerMsgId } })
      result.sent++
    } catch (e: any) {
      result.failed++
      await MarketingSend.updateOne(
        { _id: sendDoc._id },
        { $set: { error: e?.message || String(e) } },
      ).catch(() => {})
    }
  }

  await EmailTrigger.updateOne(
    { _id: trigger._id },
    {
      $inc: { "stats.totalSent": result.sent },
      $set: { "stats.lastRunAt": new Date() },
    },
  )
  return result
}
