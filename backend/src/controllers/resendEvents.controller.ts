import { Request, Response } from "express"
import { Types } from "mongoose"
import { Resend } from "resend"
import { Message } from "../models/message.js"
import { Brand } from "../models/brand.js"
import { suppressBouncedHunterEmails } from "./hunter.controller.js"
import { MarketingSend, MarketingCampaign, EmailTrigger } from "../models/marketing.js"
import { releaseEmailQuotaAddonReservation } from "../services/emailQuotaUsage.js"
import { recordAcceptedFollowupUsage } from "../services/followupSendAccounting.js"

// Resend webhook payload (event types: email.sent, email.delivered,
// email.delivery_delayed, email.bounced, email.complained, email.opened,
// email.clicked). Docs: https://resend.com/docs/dashboard/webhooks/event-types
type ResendEvent = {
  type: string
  created_at?: string
  data?: {
    email_id?: string        // Resend's message id
    message_id?: string      // SMTP Message-ID for thread/reply matching
    created_at?: string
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

function isInternalPlatformAddress(value: unknown) {
  const address = String(value || "").trim().toLowerCase()
  const domain = String(process.env.MAIL_FROM_DOMAIN || "wecollably.com").trim().toLowerCase().replace(/^@/, "")
  return address.endsWith(`@${domain}`) || address.endsWith("@wecollably.com")
}

function brandEmailVerificationPipeline(
  targets: string[],
  kind: "delivered" | "bounced",
  at: Date,
  reason = "",
) {
  const events = targets.map((email) => kind === "delivered"
    ? { email, lastDeliveredAt: at }
    : { email, bouncedAt: at, bounceReason: reason, bounceCount: 1 })
  const targetEmails = { $literal: targets }
  const history = {
    $reduce: {
      input: { $literal: events },
      initialValue: { $ifNull: ["$emailVerificationHistory", []] },
      in: {
        $let: {
          vars: { incoming: "$$this", key: "$$this.email" },
          in: {
            $cond: [
              { $in: ["$$key", { $map: { input: "$$value", as: "saved", in: "$$saved.email" } }] },
              {
                $map: {
                  input: "$$value",
                  as: "saved",
                  in: {
                    $cond: [
                      { $eq: ["$$saved.email", "$$key"] },
                      kind === "bounced"
                        ? {
                          $mergeObjects: [
                            "$$saved",
                            "$$incoming",
                            { bounceCount: { $add: [{ $ifNull: ["$$saved.bounceCount", 0] }, 1] } },
                          ],
                        }
                        : { $mergeObjects: ["$$saved", "$$incoming"] },
                      "$$saved",
                    ],
                  },
                },
              },
              {
                $concatArrays: [
                  "$$value",
                  [{ $mergeObjects: [{ email: "$$incoming.email", lastDeliveredAt: null, bouncedAt: null, bounceCount: 0, bounceReason: null }, "$$incoming"] }],
                ],
              },
            ],
          },
        },
      },
    },
  }
  const emailList = {
    $map: {
      input: { $ifNull: ["$emailList", []] },
      as: "row",
      in: {
        $cond: [
          { $in: [{ $toLower: "$$row.email" }, targetEmails] },
          kind === "delivered"
            ? { $mergeObjects: ["$$row", { lastDeliveredAt: at }] }
            : {
              $mergeObjects: [
                "$$row",
                {
                  bouncedAt: at,
                  bounceReason: reason,
                  bounceCount: { $add: [{ $ifNull: ["$$row.bounceCount", 0] }, 1] },
                },
              ],
            },
          "$$row",
        ],
      },
    },
  }

  return [{ $set: { emailList, emailVerificationHistory: history } }]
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
  // Provider ID é a lookup principal. A tag messageId recupera follow-ups
  // persistidos antes do send quando o worker perdeu a resposta do Resend.
  const [msgByProviderId, mktSendByProviderId] = await Promise.all([
    Message.findOne({ providerMsgId: emailId })
      .select("_id status userId conversationId toAddress provider providerMsgId messageId providerIdempotencyKey isFollowup followupIndex").lean(),
    MarketingSend.findOne({ providerMsgId: emailId })
      .select("_id bouncedAt firstOpenAt firstClickAt campaignId triggerId").lean(),
  ]) as any
  const taggedMessageId = String(evt.data?.tags?.messageId || "")
  const taggedMessage = !msgByProviderId && Types.ObjectId.isValid(taggedMessageId)
    ? await Message.findOne({
      _id: new Types.ObjectId(taggedMessageId),
      provider: "resend",
      providerIdempotencyKey: { $type: "string" },
      providerMsgId: { $in: [null, emailId] },
    }).select("_id status userId conversationId toAddress provider providerMsgId messageId providerIdempotencyKey isFollowup followupIndex").lean()
    : null
  const msg = msgByProviderId || taggedMessage as any

  // Tags identify marketing sends too, including before their provider ID was
  // recorded locally.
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
    "email.sent":      "sent",
    "email.delivered":  "delivered",
    "email.bounced":    "bounced",
    "email.complained": "bounced",   // tratamos como bounce pra fins de exclusão
    "email.failed":     "failed",
  }
  const newStatus = STATUS_FROM_TYPE[type]
  if (msg && newStatus) {
    const acceptedAt = evt.created_at || evt.data?.created_at
    const providerFields = {
      providerMsgId: emailId,
      ...(evt.data?.message_id ? { messageId: evt.data.message_id } : {}),
    }
    const statusFields = {
      status: newStatus,
      ...(newStatus === "sent" || newStatus === "delivered"
        ? { sentAt: acceptedAt ? new Date(acceptedAt) : new Date() }
        : {}),
      ...(newStatus === "bounced" ? { error: evt.data?.bounce?.message || type } : {}),
      ...(newStatus === "failed" ? { error: type } : {}),
    }
    const statusFilter = newStatus === "sent"
      ? { _id: msg._id, status: { $in: ["queued", "uncertain"] } }
      : { _id: msg._id }
    const statusWrite = await Message.updateOne(statusFilter, { $set: { ...providerFields, ...statusFields } })
    // A late `email.sent` event must not downgrade delivered/bounced state, but
    // it can still fill provider identifiers missing from that earlier event.
    if (newStatus === "sent" && statusWrite.matchedCount === 0) {
      await Message.updateOne(
        { _id: msg._id, providerMsgId: { $in: [null, emailId] } },
        { $set: providerFields },
      )
    }
    if (["sent", "delivered", "bounced"].includes(newStatus)
      && msg.isFollowup === true && Boolean(msg.providerIdempotencyKey)) {
      await recordAcceptedFollowupUsage(msg._id)
    }
    // A definitive provider failure releases an add-on reservation; uncertain
    // network outcomes keep it until the provider resolves the event.
    if (newStatus === "failed") await releaseEmailQuotaAddonReservation(msg._id).catch(() => {})
  }

  // ===== Targets do evento =====
  // Prefere toAddress da Message (autoritativo), fallback pro recipients
  // do payload. Brand é catálogo global → 1 evento atualiza pra todos os creators.
  const targets = (msg?.toAddress ? [String(msg.toAddress)] : recipients)
    .map((e: string) => String(e).toLowerCase().trim())
    // WeCollably addresses are routed into product inboxes, not delivered by
    // Resend. They have no provider delivery/bounce verification state.
    .filter((email: string) => Boolean(email) && !isInternalPlatformAddress(email))

  // ===== Delivery/bounce status for brand contacts =====
  // Keep the current contact row and a private, durable history in sync. The
  // latter survives Business contact visibility changes and directory syncs.
  if (type === "email.delivered" && targets.length > 0) {
    const deliveredAt = evt.created_at ? new Date(evt.created_at) : new Date()
    const r = await Brand.updateMany(
      { $or: [{ "emailList.email": { $in: targets } }, { "emailVerificationHistory.email": { $in: targets } }] },
      brandEmailVerificationPipeline(targets, "delivered", deliveredAt) as any,
    )
    console.log(`[resendEvents] delivered ${targets.join(",")} — touched ${r.modifiedCount} brand(s)`)
  }

  // ===== Bounce/complaint → mark the address as bounced =====
  if ((type === "email.bounced" || type === "email.complained") && targets.length > 0) {
    // Preserve a one-way suppression fingerprint for Hunter contacts, so an
    // expired/bounced address cannot be reintroduced by a future search.
    await suppressBouncedHunterEmails(targets)
    const reason = evt.data?.bounce?.message || evt.data?.bounce?.subType || type
    const bouncedAt = evt.created_at ? new Date(evt.created_at) : new Date()
    const r = await Brand.updateMany(
      { $or: [{ "emailList.email": { $in: targets } }, { "emailVerificationHistory.email": { $in: targets } }] },
      brandEmailVerificationPipeline(targets, "bounced", bouncedAt, reason) as any,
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
