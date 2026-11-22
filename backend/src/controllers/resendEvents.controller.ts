import { Request, Response } from "express"
import { Types } from "mongoose"
import { Resend } from "resend"
import { Message } from "../models/message.js"
import { Brand } from "../models/brand.js"
import { MarketingSend, MarketingCampaign, EmailTrigger } from "../models/marketing.js"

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
    tags?: Record<string, string>
    click?: {
      ipAddress?: string
      link?: string
      timestamp?: string
      userAgent?: string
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
 * Auth: assinatura Svix enviada pelo Resend, validada com
 * RESEND_WEBHOOK_SECRET (webhook signing secret do painel do Resend).
 */
export async function resendEventsWebhook(req: Request, res: Response) {
  const expected = process.env.RESEND_WEBHOOK_SECRET
  if (!expected) {
    console.error("[resendEvents] RESEND_WEBHOOK_SECRET not configured")
    return res.status(503).json({ ok: false, error: "webhook_not_configured" })
  }
  const rawBody = (req as Request & { rawBody?: string }).rawBody
  const svixId = req.header("svix-id") || ""
  const svixTimestamp = req.header("svix-timestamp") || ""
  const svixSignature = req.header("svix-signature") || ""
  if (!rawBody || !svixId || !svixTimestamp || !svixSignature) {
    return res.status(401).json({ ok: false, error: "unauthorized" })
  }

  let evt: ResendEvent
  try {
    evt = new Resend().webhooks.verify({
      payload: rawBody,
      headers: { id: svixId, timestamp: svixTimestamp, signature: svixSignature },
      webhookSecret: expected,
    }) as ResendEvent
  } catch (error) {
    console.warn("[resendEvents] invalid webhook signature", error)
    return res.status(401).json({ ok: false, error: "invalid_signature" })
  }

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
  const [msg, mktSendByProviderId] = await Promise.all([
    Message.findOne({ providerMsgId: emailId })
      .select("_id status userId conversationId toAddress").lean(),
    MarketingSend.findOne({ providerMsgId: emailId })
      .select("_id bouncedAt firstOpenAt firstClickAt campaignId triggerId").lean(),
  ]) as any
  // Tags também identificam o envio e cobrem eventos que chegam antes de
  // salvarmos o providerMsgId retornado pelo Resend.
  const taggedSendId = evt.data?.tags?.marketingSendId
  const mktSend = mktSendByProviderId || (
    taggedSendId && Types.ObjectId.isValid(taggedSendId)
      ? await MarketingSend.findById(taggedSendId)
          .select("_id bouncedAt firstOpenAt firstClickAt campaignId triggerId").lean()
      : null
  ) as any

  // Abertura/clique são únicos por destinatário no resumo da campanha.
  // O endpoint de pixel/clique continua registrando eventos detalhados; o
  // webhook do Resend cobre casos em que proxies de imagem/link não chamam
  // nossos endpoints diretamente.
  if (mktSend && type === "email.opened") {
    const marked = await MarketingSend.updateOne(
      { _id: mktSend._id, firstOpenAt: null },
      { $set: { firstOpenAt: evt.created_at ? new Date(evt.created_at) : new Date() } },
    )
    if (marked.modifiedCount === 1) {
      if (mktSend.campaignId) {
        await MarketingCampaign.updateOne(
          { _id: mktSend.campaignId },
          { $inc: { "stats.opened": 1 } },
        ).catch(() => {})
      } else if (mktSend.triggerId) {
        await EmailTrigger.updateOne(
          { _id: mktSend.triggerId },
          { $inc: { "stats.totalOpened": 1 } },
        ).catch(() => {})
      }
    }
  }

  if (mktSend && type === "email.clicked") {
    const marked = await MarketingSend.updateOne(
      { _id: mktSend._id, firstClickAt: null },
      { $set: { firstClickAt: evt.data?.click?.timestamp ? new Date(evt.data.click.timestamp) : new Date() } },
    )
    if (marked.modifiedCount === 1) {
      if (mktSend.campaignId) {
        await MarketingCampaign.updateOne(
          { _id: mktSend.campaignId },
          { $inc: { "stats.clicked": 1 } },
        ).catch(() => {})
      } else if (mktSend.triggerId) {
        await EmailTrigger.updateOne(
          { _id: mktSend.triggerId },
          { $inc: { "stats.totalClicked": 1 } },
        ).catch(() => {})
      }
    }
  }

  if ((type === "email.opened" || type === "email.clicked") && !mktSend && evt.data?.tags?.marketingSendId) {
    console.warn(`[resendEvents] ${type} could not match marketingSendId=${evt.data.tags.marketingSendId} email_id=${emailId}`)
  }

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
    const marked = await MarketingSend.updateOne(
      { _id: mktSend._id, bouncedAt: null },
      { $set: { bouncedAt: new Date(), error: evt.data?.bounce?.message || type } },
    )
    if (marked.modifiedCount === 1) {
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
