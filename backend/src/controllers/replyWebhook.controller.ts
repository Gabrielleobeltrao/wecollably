import { Request, Response } from "express"
import mongoose from "mongoose"
import { EmailLog } from "../models/emailLog.js"
import { User } from "../models/user.js"
import { getOAuthClient, isInvalidGrant, sendHtmlEmail, sendSystemEmail } from "./google.controller.js"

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
 * Extrai o ObjectId do EmailLog a partir do endereço pra qual o reply foi enviado.
 * Suporta:
 *   - <id>@reply.dominio.com         (formato preferido)
 *   - reply+<id>@dominio.com         (formato plus-addressing, fallback)
 *   - Postmark MailboxHash (quando configurado com wildcard)
 */
function extractLogId(payload: InboundPayload): string | null {
  // 1) MailboxHash explícito (config Postmark com `hash@inbound.postmarkapp.com`)
  if (payload.MailboxHash && /^[a-f0-9]{24}$/i.test(payload.MailboxHash)) {
    return payload.MailboxHash.toLowerCase()
  }
  // 2) ToFull[].MailboxHash
  if (Array.isArray(payload.ToFull)) {
    for (const t of payload.ToFull) {
      if (t?.MailboxHash && /^[a-f0-9]{24}$/i.test(t.MailboxHash)) {
        return t.MailboxHash.toLowerCase()
      }
    }
  }
  // 3) Parse manual em OriginalRecipient/To
  const candidates: string[] = []
  if (payload.OriginalRecipient) candidates.push(payload.OriginalRecipient)
  if (payload.To) candidates.push(payload.To)
  if (Array.isArray(payload.ToFull)) {
    for (const t of payload.ToFull) if (t?.Email) candidates.push(t.Email)
  }
  for (const addr of candidates) {
    const local = String(addr).toLowerCase().match(/<?([^<>@\s]+)@/)?.[1] || ""
    // <id>@dominio
    if (/^[a-f0-9]{24}$/.test(local)) return local
    // reply+<id>@dominio
    const plus = local.match(/^reply\+([a-f0-9]{24})$/)
    if (plus) return plus[1]
  }
  return null
}

function extractEmail(raw?: string | null): string | null {
  if (!raw) return null
  const m = raw.match(/<([^>]+)>/)
  const v = (m ? m[1] : raw).trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null
}

function buildForwardHtml(opts: {
  brandEmail: string
  brandName?: string
  originalSubject: string
  htmlBody?: string
  textBody?: string
}) {
  const safeName = (opts.brandName || opts.brandEmail).replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const safeEmail = opts.brandEmail.replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const safeSubject = (opts.originalSubject || "").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const body = opts.htmlBody && opts.htmlBody.trim().length > 0
    ? opts.htmlBody
    : `<pre style="font-family:inherit;white-space:pre-wrap;margin:0;">${(opts.textBody || "").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</pre>`
  return `
    <div style="font-family:Inter,Arial,sans-serif;color:#222;">
      <div style="background:#f5f5f5;border-left:3px solid #bf2d99;padding:12px 14px;margin-bottom:16px;font-size:13px;color:#444;">
        <strong>${safeName}</strong> replied to <em>${safeSubject}</em><br/>
        <span style="color:#777;">${safeEmail} via WeCollably</span>
      </div>
      ${body}
    </div>
  `
}

/**
 * POST /webhooks/inbound-reply
 * Autenticação: header `Authorization: Bearer <INBOUND_WEBHOOK_TOKEN>` OU `?token=<...>` na query.
 */
export async function inboundReplyWebhook(req: Request, res: Response) {
  // ---- Auth ----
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
  const logId = extractLogId(payload)
  if (!logId) {
    console.warn("[inboundReply] missing/invalid log id in payload", {
      to: payload.To, original: payload.OriginalRecipient, hash: payload.MailboxHash,
    })
    // 200 para o provider não tentar re-entregar — não é falha transitória.
    return res.json({ ok: true, ignored: "no_log_id" })
  }

  let originalLog: any = null
  try {
    originalLog = await EmailLog.findById(new mongoose.Types.ObjectId(logId)).lean()
  } catch {
    return res.json({ ok: true, ignored: "invalid_id" })
  }
  if (!originalLog) return res.json({ ok: true, ignored: "log_not_found" })

  const brandEmail =
    extractEmail(payload.FromFull?.Email || payload.From) ||
    String(originalLog.to || "").toLowerCase()
  const brandName = payload.FromFull?.Name || payload.FromName || undefined

  // ---- Marca replied + cancela followups da thread inteira ----
  const now = new Date()
  await EmailLog.updateOne(
    { _id: originalLog._id },
    { $set: { replied: true, replyAt: now } }
  )
  if (originalLog.threadId) {
    await EmailLog.updateMany(
      { threadId: originalLog.threadId, userId: originalLog.userId },
      {
        $set: {
          replied: true,
          replyAt: now,
          nextFollowupAt: null,
          stopReason: "replied_via_webhook",
        },
      }
    )
  }

  // ---- Encaminha pro criador, threadando via In-Reply-To/References ----
  // Estratégia: tenta usar Gmail do próprio criador (cai na thread original dele).
  // Se falhar (token revogado, etc.), faz fallback pro mailer de sistema.
  try {
    const user = await User.findById(originalLog.userId).lean()
    const creatorEmail =
      (user as any)?.google?.email ||
      (user as any)?.email ||
      ""

    if (!creatorEmail) {
      console.warn("[inboundReply] creator email not available", { userId: originalLog.userId })
      return res.json({ ok: true, replied: true, forwarded: false })
    }

    const originalMsgId = (originalLog as any).messageId as string | null
    const inReplyToHdr = pickHeader(payload.Headers, "Message-Id") || payload.MessageID || undefined

    // References deve encadear: original Message-ID + reply Message-ID (se houver).
    const refs = [originalMsgId, inReplyToHdr].filter(Boolean).join(" ") || undefined

    const subject = (originalLog.subject || "").startsWith("Re:")
      ? originalLog.subject
      : `Re: ${originalLog.subject || ""}`.trim()

    const html = buildForwardHtml({
      brandEmail,
      brandName,
      originalSubject: originalLog.subject || "",
      htmlBody: payload.HtmlBody,
      textBody: payload.StrippedTextReply || payload.TextBody,
    })

    const refreshToken = (user as any)?.google?.refreshToken
    if (refreshToken) {
      const oauth2 = getOAuthClient()
      oauth2.setCredentials({ refresh_token: refreshToken })
      try {
        await oauth2.getAccessToken()
        await sendHtmlEmail({
          auth: oauth2,
          from: creatorEmail,
          to: creatorEmail,
          subject,
          html,
          threadId: originalLog.threadId || undefined,
          inReplyTo: originalMsgId || inReplyToHdr,
          references: refs,
          replyTo: brandEmail,
        })
        return res.json({ ok: true, replied: true, forwarded: "gmail" })
      } catch (e: any) {
        if (!isInvalidGrant(e)) {
          console.error("[inboundReply] gmail forward failed, falling back:", e?.message || e)
        }
        // cai para fallback abaixo
      }
    }

    // Fallback: mailer de sistema (noreply@seudominio)
    try {
      await sendSystemEmail(creatorEmail, subject, html)
      return res.json({ ok: true, replied: true, forwarded: "system" })
    } catch (e: any) {
      console.error("[inboundReply] system forward failed:", e?.message || e)
      return res.json({ ok: true, replied: true, forwarded: false })
    }
  } catch (e: any) {
    console.error("[inboundReply] forward block error:", e?.message || e)
    return res.json({ ok: true, replied: true, forwarded: false })
  }
}
