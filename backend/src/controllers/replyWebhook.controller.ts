import { Request, Response } from "express"
import mongoose from "mongoose"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { EmailLog } from "../models/emailLog.js"
import { User } from "../models/user.js"
import { Brand } from "../models/brand.js"
import { stripQuotedHtml, stripQuotedText } from "../services/emailParser.js"
import { sendSystemEmail } from "../services/mailer/system.js"

// Payload simplificado (compatível com Postmark Inbound; ajustar parser se trocar provider).
type InboundPayload = {
  From?: string
  FromName?: string
  FromFull?: { Email?: string; Name?: string }
  To?: string
  ToFull?: Array<{ Email?: string; MailboxHash?: string }>
  OriginalRecipient?: string
  MailboxHash?: string
  Subject?: string
  TextBody?: string
  HtmlBody?: string
  StrippedTextReply?: string
  MessageID?: string
  Headers?: Array<{ Name: string; Value: string }>
}

function pickHeader(headers: InboundPayload["Headers"], name: string): string | null {
  if (!headers) return null
  const found = headers.find(h => (h?.Name || "").toLowerCase() === name.toLowerCase())
  return found?.Value || null
}

/**
 * Extrai o local-part do email destino. Pode ser:
 *   - username (gabriel@wecollably.com — fluxo novo)
 *   - replyToken curto (8x3k9pq2nm@reply.wecollably.com — fluxo recente)
 *   - ObjectId 24 chars (legacy migração inicial)
 *   - Postmark MailboxHash (algum setup com wildcard)
 */
function extractLocalPart(payload: InboundPayload): string | null {
  if (payload.MailboxHash) return String(payload.MailboxHash).toLowerCase()
  if (Array.isArray(payload.ToFull)) {
    for (const t of payload.ToFull) {
      if (t?.MailboxHash) return String(t.MailboxHash).toLowerCase()
    }
  }
  const candidates: string[] = []
  if (payload.OriginalRecipient) candidates.push(payload.OriginalRecipient)
  if (payload.To) candidates.push(payload.To)
  if (Array.isArray(payload.ToFull)) {
    for (const t of payload.ToFull) if (t?.Email) candidates.push(t.Email)
  }
  for (const addr of candidates) {
    const local = String(addr).toLowerCase().match(/<?([^<>@\s]+)@/)?.[1] || ""
    if (local) return local
  }
  return null
}

function extractEmail(raw?: string | null): string | null {
  if (!raw) return null
  const m = raw.match(/<([^>]+)>/)
  const v = (m ? m[1] : raw).trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null
}

/**
 * POST /webhooks/inbound-reply
 * Autenticação: header `Authorization: Bearer <INBOUND_WEBHOOK_TOKEN>` OU `?token=<...>` na query.
 *
 * Roteamento:
 *   1) Tenta resolver como Conversation (caminho novo, Resend-based outreach).
 *   2) Se não achar, cai no caminho legado (EmailLog) — mantido só pra threads
 *      iniciadas pelo Gmail antes da migração concluir.
 */
export async function inboundReplyWebhook(req: Request, res: Response) {
  const expected = process.env.INBOUND_WEBHOOK_TOKEN
  if (!expected) {
    console.error("[inboundReply] INBOUND_WEBHOOK_TOKEN not configured")
    return res.status(503).json({ ok: false, error: "webhook_not_configured" })
  }
  const bearer = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim()
  const tokenQuery = typeof req.query.token === "string" ? req.query.token : ""
  if (bearer !== expected && tokenQuery !== expected) {
    return res.status(401).json({ ok: false, error: "unauthorized" })
  }

  const payload = (req.body || {}) as InboundPayload
  const localPart = extractLocalPart(payload)
  if (!localPart) {
    console.warn("[inboundReply] missing local part", {
      to: payload.To, original: payload.OriginalRecipient, hash: payload.MailboxHash,
    })
    return res.json({ ok: true, ignored: "no_local_part" })
  }

  const inReplyToHeader = pickHeader(payload.Headers, "In-Reply-To")
  const fromAddr = extractEmail(payload.FromFull?.Email || payload.From)

  // ===== Tier 1: In-Reply-To header → Message → Conversation (mais preciso) =====
  let conv: any = null
  let routingTier = ""
  if (inReplyToHeader) {
    // Header pode vir com <...> ao redor
    const cleanMsgId = inReplyToHeader.replace(/[<>]/g, "").trim()
    if (cleanMsgId) {
      const origMsg = await Message.findOne({ messageId: cleanMsgId, direction: "outbound" }).select({ conversationId: 1 }).lean() as any
      if (origMsg) {
        conv = await Conversation.findById(origMsg.conversationId)
        if (conv) routingTier = "in-reply-to-header"
      }
    }
  }

  // ===== Tier 2: replyToken curto (convos do meio do caminho) =====
  let oid: mongoose.Types.ObjectId | null = null
  if (!conv) {
    conv = await Conversation.findOne({ replyToken: localPart })
    if (conv) routingTier = "reply-token"
  }

  // ===== Tier 3: ObjectId legacy (convos iniciais pré-migration) =====
  if (!conv && /^[a-f0-9]{24}$/i.test(localPart)) {
    try {
      oid = new mongoose.Types.ObjectId(localPart)
      conv = await Conversation.findById(oid)
      if (conv) routingTier = "legacy-objectid"
    } catch { /* ignore */ }
  }

  // ===== Tier 4: local-part é username → CRIA nova conversa =====
  // Regra: cada email recebido = um chat novo (a menos que seja reply de uma thread).
  // Se a brand não existir no DB ainda, auto-cria pra que o email apareça no inbox.
  if (!conv && fromAddr) {
    const user = await User.findOne({ username: localPart }).select({ _id: 1 }).lean() as any
    if (user) {
      // Tenta achar brand existente pelo email
      let brand = await Brand.findOne({
        "emailList.email": fromAddr,
      }).select({ _id: 1, name: 1 }).lean() as any

      // Se não existe, auto-cria com nome derivado do sender
      if (!brand) {
        const fromName = (payload.FromFull?.Name || payload.FromName || "").trim()
        const domain = fromAddr.split("@")[1] || ""
        // Nome de display: prioridade -- FromName > domain capitalizado > "Unknown sender"
        const inferredName = fromName
          || (domain ? domain.split(".")[0].replace(/^\w/, c => c.toUpperCase()) : "Unknown sender")
        const created = await Brand.create({
          name:        inferredName,
          description: `Auto-added from inbound email (${fromAddr})`,
          tags:        ["inbound", "auto-added"],
          emailList:   [{ email: fromAddr, firstname: fromName || undefined, pro: false }],
        })
        brand = { _id: created._id, name: created.name }
        console.log(`[inboundReply] auto-created brand "${inferredName}" for sender ${fromAddr}`)
      }

      const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "").trim() || "wecollably.com"
      const newConvId = new mongoose.Types.ObjectId()
      const newReplyAddress = `${localPart}@${MAIL_FROM_DOMAIN}`
      conv = await Conversation.create({
        _id:           newConvId,
        userId:        user._id,
        brandId:       brand._id,
        brandEmail:    fromAddr,
        replyAddress:  newReplyAddress,
        subject:       payload.Subject || "(no subject)",
        lastMessageAt: new Date(),
        // status "replied" = aguardando ação do creator (brand iniciou)
        status:        "replied",
        unreadCount:   0, // será incrementado no fluxo abaixo
        followupIndex: 0,
        followupMax:   0,           // sem follow-up auto pra threads que NÓS não iniciamos
        followupDelayDays: 7,
        nextFollowupAt: null,
      }) as any
      routingTier = "new-thread"
    }
  }

  if (conv) {
    if (routingTier) console.log(`[inboundReply] routed via ${routingTier}: conv=${conv._id}`)
    const inboundMsgId = pickHeader(payload.Headers, "Message-Id") || payload.MessageID || null

    // Idempotência: se já gravamos esse Message-Id pra essa conversa, ignora.
    if (inboundMsgId) {
      const dup = await Message.findOne({
        conversationId: conv._id,
        direction: "inbound",
        messageId: inboundMsgId,
      }).select({ _id: 1 }).lean()
      if (dup) return res.json({ ok: true, deduped: true })
    }

    const fromAddress =
      extractEmail(payload.FromFull?.Email || payload.From) ||
      String(conv.brandEmail).toLowerCase()
    const fromName = payload.FromFull?.Name || payload.FromName || ""

    // Recupera a última outbound pra montar References (chain SMTP)
    const lastOutbound = await Message.findOne({
      conversationId: conv._id,
      direction: "outbound",
    }).sort({ createdAt: -1 }).lean()

    const refs = [
      (lastOutbound as any)?.references || null,
      (lastOutbound as any)?.messageId || null,
      inboundMsgId,
    ].filter(Boolean).join(" ") || null

    await Message.create({
      conversationId: conv._id,
      userId:         conv.userId,
      direction:      "inbound",
      fromAddress,
      fromName,
      toAddress:      conv.replyAddress,
      subject:        payload.Subject || conv.subject || "",
      html:           stripQuotedHtml(payload.HtmlBody || ""),
      text:           stripQuotedText(payload.StrippedTextReply || payload.TextBody || ""),
      messageId:      inboundMsgId,
      inReplyTo:      (lastOutbound as any)?.messageId || null,
      references:     refs,
      status:         "received",
    })

    await Conversation.updateOne(
      { _id: conv._id },
      {
        $set: { status: "replied", lastMessageAt: new Date() },
        $inc: { unreadCount: 1 },
      },
    )

    // ===== Forward opcional pro email pessoal do creator =====
    // Roda em fire-and-forget pra não atrasar a resposta do webhook.
    try {
      const user = await User.findById(conv.userId).lean() as any
      if (user?.notifications?.forwardReplies && user.email) {
        const brand = await Brand.findById(conv.brandId).select({ name: 1 }).lean() as any
        const brandName = brand?.name || "a brand"
        const cleanText = stripQuotedText(payload.StrippedTextReply || payload.TextBody || "")
        const cleanHtml = stripQuotedHtml(payload.HtmlBody || "")
        const previewBody = cleanHtml || `<pre style="font-family:inherit;white-space:pre-wrap;margin:0;">${cleanText.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</pre>`
        const fwdHtml = `
          <div style="font-family:Inter,Arial,sans-serif;color:#222;max-width:560px;">
            <div style="background:#f5f5f5;border-left:3px solid #bf2d99;padding:12px 14px;margin-bottom:16px;font-size:13px;color:#444;">
              <strong>${fromName || brandName}</strong> replied to your outreach to <em>${brandName}</em>.<br/>
              <span style="color:#777;">Reply visible in your WeCollably inbox.</span>
            </div>
            ${previewBody}
          </div>
        `
        // Não bloqueia a resposta do webhook
        sendSystemEmail(user.email, `New reply from ${brandName}`, fwdHtml).catch(err => {
          console.error("[inboundReply] forward failed:", err?.message || err)
        })
      }
    } catch (err: any) {
      console.error("[inboundReply] forward check failed:", err?.message || err)
    }

    return res.json({ ok: true, conversationId: conv._id.toString() })
  }

  // ===== Caminho legado: EmailLog (threads pré-migração Gmail) =====
  if (!oid) {
    console.warn("[inboundReply] unrouted message", {
      localPart, from: fromAddr, inReplyTo: inReplyToHeader, subject: payload.Subject,
    })
    return res.json({ ok: true, ignored: "unrouted" })
  }
  const originalLog = await EmailLog.findById(oid).lean() as any
  if (!originalLog) return res.json({ ok: true, ignored: "id_not_found" })

  const now = new Date()
  await EmailLog.updateOne({ _id: originalLog._id }, { $set: { replied: true, replyAt: now } })
  if ((originalLog as any).threadId) {
    await EmailLog.updateMany(
      { threadId: (originalLog as any).threadId, userId: (originalLog as any).userId },
      {
        $set: {
          replied: true,
          replyAt: now,
          nextFollowupAt: null,
          stopReason: "replied_via_webhook",
        },
      },
    )
  }
  return res.json({ ok: true, legacy: true })
}
