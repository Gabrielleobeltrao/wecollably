import { Request, Response } from "express"
import { Message } from "../models/message.js"
import { Brand } from "../models/brand.js"
import { MarketingSend, MarketingCampaign } from "../models/marketing.js"

// Resend webhook payload (event types: email.sent, email.delivered,
// email.delivery_delayed, email.bounced, email.complained, email.opened,
// email.clicked). Docs: https://resend.com/docs/dashboard/webhooks/event-types
type ResendEvent = {
  type: string
  created_at?: string
  data?: {
    email_id?: string        // Resend's message id
    to?: string[]            // recipient addresses
    from?: string
    subject?: string
    bounce?: {
      message?: string
      subType?: string       // "General" | "MailboxFull" | "Suppressed" | ...
    }
  }
}

/**
 * POST /webhooks/resend-events
 *
 * Recebe eventos de delivery do Resend (bounce, complaint, delivered, etc).
 * Atualiza o Message correspondente E marca o email na BrandEmail como
 * bounced quando aplicável — aí o serializeBrand esconde da UI.
 *
 * Auth: Bearer token (RESEND_WEBHOOK_SECRET). Pra usar svix-style signature
 * é só trocar a verificação pra svix.verify().
 */
export async function resendEventsWebhook(req: Request, res: Response) {
  const expected = process.env.RESEND_WEBHOOK_SECRET
  if (!expected) {
    console.error("[resendEvents] RESEND_WEBHOOK_SECRET not configured")
    return res.status(503).json({ ok: false, error: "webhook_not_configured" })
  }
  const bearer = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim()
  const tokenQuery = typeof req.query.token === "string" ? req.query.token : ""
  if (bearer !== expected && tokenQuery !== expected) {
    return res.status(401).json({ ok: false, error: "unauthorized" })
  }

  const evt = (req.body || {}) as ResendEvent
  const type = String(evt.type || "")
  const emailId = evt.data?.email_id || null
  const recipients = Array.isArray(evt.data?.to) ? evt.data.to : []

  console.log(`[resendEvents] ${type} email_id=${emailId} to=${recipients.join(",")}`)

  if (!type || !emailId) {
    return res.json({ ok: true, ignored: "no_type_or_id" })
  }

  // ===== Lookup Message + MarketingSend =====
  // providerMsgId é o ID que o Resend retornou no send (mailer.send) e que
  // a gente salvou na Message (outreach) ou MarketingSend (broadcasts/triggers).
  const [msg, mktSend] = await Promise.all([
    Message.findOne({ providerMsgId: emailId })
      .select("_id status userId conversationId toAddress").lean(),
    MarketingSend.findOne({ providerMsgId: emailId })
      .select("_id bouncedAt campaignId").lean(),
  ]) as any

  // Atualiza status da Message se aplicável (mesmo se não temos brand match)
  const STATUS_FROM_TYPE: Record<string, string> = {
    "email.delivered":  "delivered",
    "email.bounced":    "bounced",
    "email.complained": "bounced",   // tratamos como bounce pra fins de exclusão
    "email.failed":     "failed",
  }
  const newStatus = STATUS_FROM_TYPE[type]
  if (msg && newStatus) {
    await Message.updateOne(
      { _id: msg._id },
      {
        $set: {
          status: newStatus,
          ...(newStatus === "bounced" ? { error: evt.data?.bounce?.message || type } : {}),
        },
      },
    )
  }

  // ===== Targets do evento =====
  // Prefere toAddress da Message (autoritativo), fallback pro recipients
  // do payload. Brand é catálogo global → 1 evento atualiza pra todos os creators.
  const targets = (msg?.toAddress ? [String(msg.toAddress)] : recipients)
    .map((e: string) => String(e).toLowerCase().trim())
    .filter(Boolean)

  // ===== email.delivered → marca lastDeliveredAt =====
  // Prova de que o email é VÁLIDO e funcional agora. UI mostra como "Verified".
  if (type === "email.delivered" && targets.length > 0) {
    const r = await Brand.updateMany(
      { "emailList.email": { $in: targets } },
      { $set: { "emailList.$[em].lastDeliveredAt": new Date() } },
      { arrayFilters: [{ "em.email": { $in: targets } }] },
    )
    console.log(`[resendEvents] delivered ${targets.join(",")} — touched ${r.modifiedCount} brand(s)`)
  }

  // ===== Bounce/complaint → marca BrandEmail como inválido =====
  if ((type === "email.bounced" || type === "email.complained") && targets.length > 0) {
    const reason = evt.data?.bounce?.message || evt.data?.bounce?.subType || type
    const r = await Brand.updateMany(
      { "emailList.email": { $in: targets } },
      {
        $set: {
          "emailList.$[em].bouncedAt":    new Date(),
          "emailList.$[em].bounceReason": reason,
        },
        $inc: { "emailList.$[em].bounceCount": 1 },
      },
      { arrayFilters: [{ "em.email": { $in: targets } }] },
    )
    console.log(`[resendEvents] bounced ${targets.join(",")} — touched ${r.modifiedCount} brand(s)`)
  }

  // ===== MarketingSend (broadcasts/triggers) — bounce/complain =====
  // Marca o send como bounced (apenas 1ª vez) e incrementa campaign.stats.bounced.
  // Não toca Brand stats — esses sends não são pra brand catálogo.
  if (mktSend && (type === "email.bounced" || type === "email.complained")) {
    const isFirstBounce = !mktSend.bouncedAt
    if (isFirstBounce) {
      await MarketingSend.updateOne(
        { _id: mktSend._id },
        { $set: { bouncedAt: new Date(), error: evt.data?.bounce?.message || type } },
      )
      if (mktSend.campaignId) {
        await MarketingCampaign.updateOne(
          { _id: mktSend.campaignId },
          { $inc: { "stats.bounced": 1 } },
        ).catch(() => {})
      }
    }
  }

  return res.json({ ok: true })
}
