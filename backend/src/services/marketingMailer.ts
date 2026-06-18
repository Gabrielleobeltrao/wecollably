import crypto from "crypto"
import { Types } from "mongoose"
import { User } from "../models/user.js"
import { MarketingCampaign, MarketingSend, EmailTrigger } from "../models/marketing.js"
import { getMailer } from "./mailer/index.js"
import { injectOpenPixel, newTrackingId } from "./outreach.js"

/**
 * Mailer pra marketing (broadcasts + triggers). Diferenças vs system mailer:
 *   - Respeita user.marketingEmailsOptOut (system emails ignoram esse flag)
 *   - Injeta link de unsubscribe automaticamente no rodapé do HTML
 *   - Loga MarketingSend pra dedup (mesmo user nunca recebe a mesma campaign 2x)
 *   - Injeta tracking pixel pra firstOpenAt
 */

const MARKETING_FROM_LOCAL = "noreply"

function frontBase(): string {
  return (process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "")
}
function apiBase(): string {
  return process.env.PUBLIC_API_BASE_URL || process.env.APP_BASE_URL || "http://localhost:8181"
}
function fromAddress(): string {
  const domain = (process.env.MAIL_FROM_DOMAIN || "").trim()
  if (!domain) throw new Error("MAIL_FROM_DOMAIN not configured")
  return `${MARKETING_FROM_LOCAL}@${domain}`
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

/** Injeta footer com unsub link + tracking pixel. HTML do admin é
 *  preservado above-the-fold; o footer entra antes do </body>. */
function injectMarketingFooter(html: string, unsubToken: string, trackingId: string): string {
  const unsubUrl = `${apiBase()}/unsub?token=${unsubToken}`
  const footer = `
    <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e6e8ec;font-family:Inter,Arial,sans-serif;font-size:11px;color:#98a2b3;text-align:center;">
      You're getting this because you have a WeCollably account.<br/>
      <a href="${unsubUrl}" style="color:#5e51a8;text-decoration:underline;">Unsubscribe from marketing emails</a>
    </div>`
  const withFooter = html.includes("</body>")
    ? html.replace(/<\/body>/i, `${footer}</body>`)
    : html + footer
  return injectOpenPixel(withFooter, apiBase(), trackingId)
}

/**
 * Avalia o RecipientFilter contra a coleção User e retorna uma query Mongoose
 * ready-to-find. Não inclui opt-out — esse check é feito por send.
 */
export function buildRecipientQuery(filter: {
  plans?: string[]
  verifiedOnly?: boolean
  minDaysSinceSignup?: number | null
  maxDaysSinceSignup?: number | null
}): Record<string, any> {
  const q: Record<string, any> = {}
  if (Array.isArray(filter.plans) && filter.plans.length > 0) q.plan = { $in: filter.plans }
  if (filter.verifiedOnly) q.emailVerified = true
  const now = Date.now()
  const dayMs = 86_400_000
  // signup_at = createdAt
  if (Number.isFinite(filter.minDaysSinceSignup) && filter.minDaysSinceSignup! >= 0) {
    q.createdAt = q.createdAt || {}
    q.createdAt.$lte = new Date(now - filter.minDaysSinceSignup! * dayMs)
  }
  if (Number.isFinite(filter.maxDaysSinceSignup) && filter.maxDaysSinceSignup! >= 0) {
    q.createdAt = q.createdAt || {}
    q.createdAt.$gte = new Date(now - filter.maxDaysSinceSignup! * dayMs)
  }
  return q
}

/** Count matching users (excluindo opt-out) — usado no preview. */
export async function countRecipients(filter: Parameters<typeof buildRecipientQuery>[0]): Promise<{
  total: number
  optOut: number
  effective: number
}> {
  const q = buildRecipientQuery(filter)
  const total = await User.countDocuments(q)
  const optOut = await User.countDocuments({ ...q, marketingEmailsOptOut: true })
  return { total, optOut, effective: total - optOut }
}

/**
 * Envia UMA campaign pra todos os destinatários que casam com o filtro.
 * Loop sequencial — sem throttle por enquanto, mas cada send é independente
 * (falha de um não derruba os outros).
 *
 * Idempotente: re-envio skipa users que já receberam essa campaign
 * (via index único em MarketingSend).
 */
export async function dispatchCampaign(campaignId: Types.ObjectId | string): Promise<{
  sent: number
  failed: number
  skippedOptOut: number
  skippedAlreadySent: number
}> {
  const campaign: any = await MarketingCampaign.findById(campaignId)
  if (!campaign) throw new Error("campaign_not_found")
  if (!["scheduled", "draft", "sending"].includes(campaign.status)) {
    throw new Error(`campaign_status_${campaign.status}_cannot_send`)
  }

  await MarketingCampaign.updateOne({ _id: campaign._id }, { $set: { status: "sending" } })

  const q = buildRecipientQuery(campaign.filter || {})
  const users = await User.find(q).select("_id email firstName lastName marketingEmailsOptOut").lean()

  const result = { sent: 0, failed: 0, skippedOptOut: 0, skippedAlreadySent: 0 }
  const mailer = getMailer()
  const from = fromAddress()

  for (const u of users) {
    const userId = (u as any)._id as Types.ObjectId
    if ((u as any).marketingEmailsOptOut) { result.skippedOptOut++; continue }

    // Dedup via index único — se já existe MarketingSend pra (campaign, user)
    // o create falha e a gente skipa.
    const trackingId = newTrackingId()
    let sendDoc
    try {
      sendDoc = await MarketingSend.create({
        campaignId: campaign._id,
        userId,
        email: (u as any).email,
        sentAt: new Date(),
        trackingId,
      })
    } catch (e: any) {
      if (e?.code === 11000) { result.skippedAlreadySent++; continue }
      result.failed++
      console.error("[marketing] log create failed:", e?.message)
      continue
    }

    try {
      const unsubToken = await ensureUnsubToken(userId)
      const finalHtml = injectMarketingFooter(campaign.html, unsubToken, trackingId)
      const r = await mailer.send({
        from: { address: from, name: "WeCollably" },
        to: (u as any).email,
        subject: campaign.subject,
        html: finalHtml,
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
      await MarketingSend.updateOne(
        { _id: sendDoc._id },
        { $set: { error: e?.message || String(e) } },
      ).catch(() => {})
    }
  }

  await MarketingCampaign.updateOne(
    { _id: campaign._id },
    {
      $set: {
        status: "sent",
        sentAt: new Date(),
        "stats.recipients":    users.length,
        "stats.sent":          result.sent,
        "stats.failed":        result.failed,
        "stats.skippedOptOut": result.skippedOptOut,
      },
    },
  )

  return result
}

/**
 * Envia 1 trigger pros users que casam com a condição + filtro.
 * Idempotente por user (dedup via MarketingSend.triggerId).
 *
 * Condições suportadas:
 *   - signup_no_send:    user.createdAt <= now - Xd && user.totalEmailsSent === 0
 *   - signup_no_verify:  user.createdAt <= now - Xd && !user.emailVerified
 *   - verify_no_send:    user.emailVerified=true && verifiedAt? não temos esse field, usamos updatedAt como proxy
 *   - quota_threshold:   user usou >= quotaPercent do limite mensal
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
  const q = buildRecipientQuery(trigger.filter || {})
  const now = Date.now()
  const dayMs = 86_400_000
  const cutoffAt = new Date(now - (cond.daysAfter || 1) * dayMs)

  // Condição-específico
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
    case "verify_no_send":
      // Proxy: emailVerified=true E updatedAt anterior ao cutoff (verify mexeu no doc)
      q.emailVerified = true
      q.updatedAt = q.updatedAt || {}
      q.updatedAt.$lte = cutoffAt
      if (cond.requireNoSend !== false) q.totalEmailsSent = { $eq: 0 }
      break
    case "quota_threshold":
      // Sem suporte sofisticado por agora — admin pode usar broadcast manual.
      // TODO: usar aggregation pra avaliar emailUsage / monthLimit por plano.
      return { sent: 0, failed: 0, skipped: 0 }
  }

  const users = await User.find(q).select("_id email marketingEmailsOptOut").lean()
  const result = { sent: 0, failed: 0, skipped: 0 }
  const mailer = getMailer()
  const from = fromAddress()

  for (const u of users) {
    const userId = (u as any)._id as Types.ObjectId
    if ((u as any).marketingEmailsOptOut) { result.skipped++; continue }

    const trackingId = newTrackingId()
    let sendDoc
    try {
      sendDoc = await MarketingSend.create({
        triggerId: trigger._id,
        userId,
        email: (u as any).email,
        trackingId,
      })
    } catch (e: any) {
      if (e?.code === 11000) { result.skipped++; continue }
      result.failed++
      continue
    }

    try {
      const unsubToken = await ensureUnsubToken(userId)
      const finalHtml = injectMarketingFooter(trigger.html, unsubToken, trackingId)
      const r = await mailer.send({
        from: { address: from, name: "WeCollably" },
        to: (u as any).email,
        subject: trigger.subject,
        html: finalHtml,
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
