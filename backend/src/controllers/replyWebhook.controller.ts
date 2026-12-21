import { Request, Response } from "express"
import mongoose from "mongoose"
import crypto from "crypto"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { EmailLog } from "../models/emailLog.js"
import { User } from "../models/user.js"
import { Brand, computeBrandScore } from "../models/brand.js"
import { stripQuotedHtml, stripQuotedText } from "../services/emailParser.js"
import { uploadAttachment } from "../services/attachmentStorage.js"
import { invalidateInboxSummary } from "../services/inboxSummary.js"
import { sendPushOnce } from "../services/webPush.js"
import { AdminEmailMailbox, AdminEmailMessage } from "../models/adminEmail.js"
import { getAdminEmailThreadId } from "../services/adminEmail.js"
import { BusinessConversation } from "../models/businessConversation.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessMessage } from "../models/businessMessage.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { TalentManager } from "../models/talentManager.js"
import { isBusinessFeatureEnabled } from "../middleware/requireBusinessFeature.js"
import { enqueueAiInboxCategorizationJob } from "../services/aiInboxCategorizationQueue.js"

// Payload normalizado — internamente trabalhamos na shape PascalCase do
// Postmark (histórico), mas o handler aceita tanto Postmark quanto Resend
// Inbound via `adaptToInternal` no topo. Pra trocar de provider basta
// apontar os MX records — código não muda.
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
  Attachments?: Array<{
    Name?: string
    Content?: string          // base64
    ContentType?: string
    ContentLength?: number
    ContentID?: string
    ContentDisposition?: string
    Id?: string               // id do anexo no provider (usado pra fetch separado)
  }>
}

/**
 * Detecta se o body é Resend Inbound e converte pra shape interna.
 * Resend envelopa em `{ type, data }` enquanto Postmark joga os campos
 * direto na raiz com PascalCase. Se não for Resend, retorna o body como
 * já está (Postmark passa direto).
 */
function adaptToInternal(body: any): InboundPayload {
  if (!body || typeof body !== "object") return {} as InboundPayload

  // Detecção:
  //   - Resend tem 2 formatos: enveloped `{ type, data: {...} }` OU flat
  //     `{ object: "email", html, text, from, to, last_event: "received" }`.
  //   - Postmark é flat com PascalCase (From, To, Subject, HtmlBody...).
  const hasResendEnvelope =
    body?.type === "email.inbound.received" ||
    body?.type === "email.received" ||
    body?.type === "inbound.email.received" ||
    (body?.data && typeof body.data === "object" && !!(body.data.from || body.data.to))
  const hasResendFlat =
    body?.object === "email" ||
    body?.last_event === "received" ||
    // heurística: lowercase top-level fields tipicos do Resend que não existem no Postmark
    (typeof body.from === "string" && (Array.isArray(body.to) || typeof body.to === "string") && (body.html || body.text))

  if (!hasResendEnvelope && !hasResendFlat) {
    return body as InboundPayload  // assume Postmark
  }

  // Resend enveloped: d = body.data. Flat: d = body diretamente.
  const d = hasResendEnvelope ? (body.data || {}) : body
  // `from`/`to` no Resend podem vir como string "Name <email>", objeto, ou array.
  const fromRaw = typeof d.from === "string"
    ? d.from
    : (d.from?.email || d.from?.address || d.from?.value || "")
  const fromMatch = String(fromRaw).match(/^(.*?)\s*<([^>]+)>\s*$/)
  const fromEmail = (fromMatch ? fromMatch[2] : fromRaw).trim()
  const fromName  = fromMatch
    ? fromMatch[1].trim().replace(/^"|"$/g, "")
    : (typeof d.from === "object" ? (d.from?.name || "") : "")
  const toRaw = d.to || d.recipient || d.recipients
  const toList: string[] = Array.isArray(toRaw)
    ? toRaw.map((x: any) => typeof x === "string" ? x : (x?.email || x?.address || "")).filter(Boolean)
    : (toRaw ? [typeof toRaw === "string" ? toRaw : (toRaw?.email || toRaw?.address || "")].filter(Boolean) : [])
  // Headers no Resend vêm como objeto plano `{ "name": "value", ... }`.
  // No Postmark/Resend antigo vinham como array. Tratamos ambos.
  const headers: Array<{ Name: string; Value: string }> = Array.isArray(d.headers)
    ? d.headers.map((h: any) => ({
        Name: String(h.name || h.Name || ""),
        Value: String(h.value || h.Value || ""),
      }))
    : (d.headers && typeof d.headers === "object"
        ? Object.entries(d.headers).map(([k, v]) => ({
            Name:  String(k),
            Value: typeof v === "string" ? v : JSON.stringify(v),
          }))
        : [])
  const attachments = Array.isArray(d.attachments)
    ? d.attachments.map((a: any) => ({
        Name:               String(a.filename || a.name || a.file_name || ""),
        Content:            String(a.content || a.Content || a.data || ""),
        ContentType:        String(a.content_type || a.contentType || a.ContentType || a.mime_type || ""),
        ContentLength:      Number(a.content_length || a.contentLength || a.size || 0) || 0,
        ContentID:          a.content_id || a.cid || a.contentId || undefined,
        ContentDisposition: String(a.content_disposition || a.contentDisposition || "").toLowerCase(),
        Id:                 String(a.id || a.attachment_id || ""),
      }))
    : undefined

  // Body — tenta várias convenções. Resend pode mudar de `html`/`text` pra
  // `html_body`/`text_body`/`body`/etc. dependendo da versão do webhook.
  const html = d.html || d.html_body || d.htmlBody || d.body_html || d.bodyHtml || d.HtmlBody || ""
  const text = d.text || d.text_body || d.textBody || d.body_text || d.bodyText || d.body || d.TextBody || d.plain || ""
  const subject = d.subject || d.Subject || ""
  const messageId = d.message_id || d.messageId || d.MessageID || d.id || null

  // Diagnóstico — se ainda assim não veio nada, loga as chaves disponíveis
  // pra ajudar a debugar sem expor conteúdo do email.
  if (!html && !text) {
    console.warn(
      "[adaptToInternal] Resend payload missing html/text body — data keys:",
      Object.keys(d).join(", "),
    )
  }

  return {
    From:              fromEmail,
    FromName:          fromName,
    FromFull:          { Email: fromEmail, Name: fromName },
    To:                toList[0],
    ToFull:            toList.map(e => ({ Email: e })),
    OriginalRecipient: toList[0],
    Subject:           subject,
    TextBody:          text,
    HtmlBody:          html,
    StrippedTextReply: text,
    MessageID:         messageId,
    Headers:           headers,
    Attachments:       attachments,
  }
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

function extractRecipientLocalParts(payload: InboundPayload, configuredDomain: string): string[] {
  const candidates: string[] = []
  if (payload.OriginalRecipient) candidates.push(payload.OriginalRecipient)
  if (payload.To) candidates.push(payload.To)
  if (Array.isArray(payload.ToFull)) {
    for (const recipient of payload.ToFull) if (recipient?.Email) candidates.push(recipient.Email)
  }
  const locals = new Set<string>()
  for (const candidate of candidates) {
    const address = extractEmail(candidate)
    if (!address) continue
    const [local, domain] = address.split("@")
    if (domain === configuredDomain.toLowerCase()) locals.add(local)
  }
  return [...locals]
}

function extractEmail(raw?: string | null): string | null {
  if (!raw) return null
  const m = raw.match(/<([^>]+)>/)
  const v = (m ? m[1] : raw).trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null
}

function businessMessagePreview(value?: string | null) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180)
}

function normalizeReplySubject(value?: string | null) {
  return String(value || "").replace(/^(\s*(re|fwd?)\s*:\s*)+/i, "").replace(/\s+/g, " ").trim().toLowerCase()
}

function generateReplyToken() {
  return crypto.randomBytes(8).toString("hex")
}

/**
 * Busca o conteúdo completo de um email recebido via Resend API.
 * O webhook do Resend só manda metadata (from/to/subject/email_id) — o html,
 * text e binário dos anexos precisam ser puxados separado.
 * Doc: https://resend.com/docs/api-reference/emails/inbound/retrieve
 */
async function fetchResendEmail(emailId: string): Promise<any | null> {
  // RESEND_INBOUND_API_KEY = key Full Access dedicada pra leitura (recomendado).
  // Fallback no RESEND_API_KEY se a mesma key for usada pra send + read.
  const apiKey = (process.env.RESEND_INBOUND_API_KEY || process.env.RESEND_API_KEY)?.trim()
  if (!apiKey) {
    console.error("[fetchResendEmail] no API key configured (RESEND_INBOUND_API_KEY or RESEND_API_KEY)")
    return null
  }
  // Endpoint descoberto via probing — Resend não documenta publicamente
  // (jun/2026). Resend internamente usa `type: "receiving"` pra inbound
  // (visto no JWT do shared URL). Se um dia eles publicarem doc oficial e
  // mudarem a URL, basta atualizar aqui.
  const url = `https://api.resend.com/emails/receiving/${emailId}`
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } })
    if (res.ok) return await res.json()
    console.warn(`[fetchResendEmail] ${url} returned ${res.status}`)
  } catch (err) {
    console.error(`[fetchResendEmail] ${url} threw:`, err)
  }
  return null
}

/**
 * Baixa o binário de um anexo do Resend Inbound. Tenta múltiplos padrões
 * de URL — o que retornar 200 vence; loga o status de cada um. Retorna
 * o Buffer + contentType, ou null se nenhum funcionar.
 */
async function fetchResendAttachment(
  emailId: string,
  attachmentId: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const apiKey = (process.env.RESEND_INBOUND_API_KEY || process.env.RESEND_API_KEY)?.trim()
  if (!apiKey) return null

  // Endpoint travado via probing — retorna JSON com `download_url` (URL S3
  // pré-assinada que expira em `expires_at`). Schema visto em jun/2026:
  //   { object, id, filename, content_type, content_id,
  //     content_disposition, size, download_url, expires_at }
  const url = `https://api.resend.com/emails/receiving/${emailId}/attachments/${attachmentId}`
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } })
    if (!res.ok) {
      console.warn(`[fetchResendAttachment] meta endpoint returned ${res.status}`)
      return null
    }
    const j: any = await res.json()
    const downloadUrl = j?.download_url
    if (typeof downloadUrl !== "string" || !/^https?:\/\//.test(downloadUrl)) {
      console.warn(`[fetchResendAttachment] missing download_url; keys: ${Object.keys(j || {}).join(", ")}`)
      return null
    }
    // S3 pré-assinada → fetch sem Bearer
    const r2 = await fetch(downloadUrl)
    if (!r2.ok) {
      console.warn(`[fetchResendAttachment] signed URL fetch returned ${r2.status}`)
      return null
    }
    const ab = await r2.arrayBuffer()
    return {
      buffer:      Buffer.from(ab),
      contentType: r2.headers.get("content-type") || String(j?.content_type || "application/octet-stream"),
    }
  } catch (err) {
    console.error(`[fetchResendAttachment] threw:`, err)
    return null
  }
}

/**
 * POST /webhooks/inbound-reply
 * Autenticação: header `Authorization: Bearer <INBOUND_WEBHOOK_TOKEN>` OU `?token=<...>` na query.
 *
 * Aceita payload do Postmark OU do Resend Inbound (autodetectado via
 * `adaptToInternal`). Trocar de provider = trocar os MX records DNS, o
 * código continua funcionando em ambos sem flag.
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

  let payload = adaptToInternal(req.body)
  const provider = (req.body?.object === "email" || req.body?.last_event || req.body?.type?.startsWith?.("email")) ? "resend" : "postmark"

  // ⚠️ Resend Inbound só manda metadata no webhook (sem html/text). Pra pegar
  // o corpo precisamos chamar a API do Resend usando email_id. Faz uma única
  // chamada e mescla no payload antes de continuar a rotear.
  const emailId = req.body?.email_id || req.body?.id || req.body?.data?.email_id || req.body?.data?.id
  if (provider === "resend" && emailId && !payload.HtmlBody && !payload.TextBody) {
    const fetched = await fetchResendEmail(String(emailId))
    if (fetched) {
      payload = { ...payload, ...adaptToInternal(fetched) }
      console.log(`[inboundReply] fetched body via Resend API for ${emailId}`)
    }
  }

  const localPart = extractLocalPart(payload)
  const fromAddr = extractEmail(payload.FromFull?.Email || payload.From)
  console.log(`[inboundReply] ${provider} received from=${fromAddr} to=${payload.To} local=${localPart} subj="${(payload.Subject||"").slice(0,40)}"`)
  if (!localPart) {
    console.warn("[inboundReply] missing local part", {
      to: payload.To, original: payload.OriginalRecipient, hash: payload.MailboxHash,
    })
    return res.json({ ok: true, ignored: "no_local_part" })
  }

  // Alias administrativo: mesma entrada de inbound já usada pelos endereços
  // @MAIL_FROM_DOMAIN. Roteamos antes de procurar username/replyToken para
  // manter essas caixas separadas das inboxes dos creators.
  const configuredDomain = (process.env.MAIL_FROM_DOMAIN || "wecollably.com").trim().toLowerCase().replace(/^@/, "")
  const recipientLocalParts = extractRecipientLocalParts(payload, configuredDomain)
  if (localPart === "noreply" || recipientLocalParts.includes("noreply")) {
    return res.json({ ok: true, ignored: "no_reply_address" })
  }

  // Workspace mailbox routing runs before Creator username routing. A
  // Business mailbox is stored separately from creator conversations so
  // invited teammates share only their business inbox.
  const businessToken = localPart.match(/^business-([a-f0-9]{20})$/i)?.[1] || ""
  const tokenBusinessConversation: any = businessToken
    ? await BusinessConversation.findOne({ replyToken: businessToken }).lean()
    : null
  const creatorReplyMessageId = pickHeader(payload.Headers, "In-Reply-To")?.replace(/[<>]/g, "").trim()
  const isReplyToCreatorThread = creatorReplyMessageId
    ? await Message.exists({ messageId: creatorReplyMessageId, direction: "outbound" })
    : false
  const businessMailbox: any = tokenBusinessConversation
    ? await BusinessMailbox.findOne({ _id: tokenBusinessConversation.mailboxId, workspaceId: tokenBusinessConversation.workspaceId }).lean()
    : !isBusinessFeatureEnabled() || isReplyToCreatorThread ? null : await BusinessMailbox.findOne({
    localPart: { $in: recipientLocalParts.length ? recipientLocalParts : [localPart] },
    isActive: true,
  }).lean()
  if (businessMailbox) {
    const workspace: any = await BusinessWorkspace.findOne({ _id: businessMailbox.workspaceId, status: "active" }).lean()
    const fromAddress = extractEmail(payload.FromFull?.Email || payload.From)
    if (!workspace || !fromAddress) {
      return res.json({ ok: true, ignored: !workspace ? "business_workspace_inactive" : "invalid_sender" })
    }

    const inboundMessageId = pickHeader(payload.Headers, "Message-Id") || payload.MessageID || emailId || null
    if (inboundMessageId && await BusinessMessage.exists({ mailboxId: businessMailbox._id, messageId: inboundMessageId })) {
      return res.json({ ok: true, deduped: true, businessMailboxId: String(businessMailbox._id) })
    }

    const inReplyTo = pickHeader(payload.Headers, "In-Reply-To")?.replace(/[<>]/g, "").trim() || ""
    const referencesHeader = pickHeader(payload.Headers, "References") || ""
    const referenceIds = referencesHeader.match(/<[^>]+>/g)?.map((value) => value.replace(/[<>]/g, "")) || []
    let businessConversation: any = tokenBusinessConversation
      ? await BusinessConversation.findOne({ _id: tokenBusinessConversation._id, workspaceId: workspace._id })
      : null
    const threadedMessageIds = [inReplyTo, ...referenceIds].filter(Boolean)
    if (!businessConversation && threadedMessageIds.length) {
      const previous: any = await BusinessMessage.findOne({ mailboxId: businessMailbox._id, messageId: { $in: threadedMessageIds } })
        .select({ conversationId: 1 }).lean()
      if (previous) businessConversation = await BusinessConversation.findOne({ _id: previous.conversationId, workspaceId: workspace._id })
    }

    const subject = payload.Subject || "(no subject)"
    if (!businessConversation) {
      const candidates: any[] = await BusinessConversation.find({
        workspaceId: workspace._id,
        mailboxId: businessMailbox._id,
        contactEmail: fromAddress,
        status: { $ne: "trash" },
      }).sort({ lastMessageAt: -1 }).limit(20)
      const normalizedSubject = normalizeReplySubject(subject)
      businessConversation = candidates.find((candidate) => normalizeReplySubject(candidate.subject) === normalizedSubject) || candidates[0] || null
    }

    const bodyText = payload.StrippedTextReply || payload.TextBody || payload.HtmlBody || ""
    let createdBusinessConversation = false
    try {
      if (!businessConversation) {
        businessConversation = await BusinessConversation.create({
          workspaceId: workspace._id,
          mailboxId: businessMailbox._id,
          replyToken: crypto.randomBytes(10).toString("hex"),
          contactEmail: fromAddress,
          contactName: payload.FromFull?.Name || payload.FromName || "",
          subject,
          lastMessageAt: new Date(),
          lastDirection: "inbound",
          lastPreview: businessMessagePreview(bodyText),
          unreadCount: 0,
          status: "open",
        })
        createdBusinessConversation = true
      }

      await BusinessMessage.create({
        workspaceId: workspace._id,
        mailboxId: businessMailbox._id,
        conversationId: businessConversation._id,
        direction: "inbound",
        fromAddress,
        fromName: payload.FromFull?.Name || payload.FromName || "",
        toAddress: `${businessMailbox.localPart}@${configuredDomain}`,
        subject,
        html: payload.HtmlBody || "",
        text: payload.StrippedTextReply || payload.TextBody || "",
        messageId: inboundMessageId,
        inReplyTo: inReplyTo || null,
        references: referencesHeader || null,
        provider,
        providerMsgId: emailId ? String(emailId) : null,
        status: "received",
      })
      await BusinessConversation.updateOne({ _id: businessConversation._id, workspaceId: workspace._id }, {
        $set: {
          lastMessageAt: new Date(),
          lastDirection: "inbound",
          lastPreview: businessMessagePreview(bodyText),
          status: "open",
          ...(payload.FromFull?.Name || payload.FromName ? { contactName: payload.FromFull?.Name || payload.FromName } : {}),
        },
        $inc: { unreadCount: 1 },
      })
    } catch (error: any) {
      if (error?.code === 11000) {
        if (createdBusinessConversation) await BusinessConversation.deleteOne({ _id: businessConversation._id, workspaceId: workspace._id }).catch(() => {})
        return res.json({ ok: true, deduped: true, businessMailboxId: String(businessMailbox._id) })
      }
      console.error("[inboundReply] business inbox save failed:", error?.message || error)
      return res.status(500).json({ ok: false, error: "business_inbox_save_failed" })
    }
    if (!businessConversation.replyToken) {
      businessConversation.replyToken = crypto.randomBytes(10).toString("hex")
      await businessConversation.save()
    }
    return res.json({ ok: true, businessMailboxId: String(businessMailbox._id), businessConversationId: String(businessConversation._id) })
  }

  const companyThreadId = recipientLocalParts.find((candidate) => /^company-[a-f0-9]{32}$/i.test(candidate))?.slice("company-".length) || ""
  const companyThreadMessage: any = companyThreadId
    ? await AdminEmailMessage.findOne({ threadId: companyThreadId }).select({ mailboxId: 1 }).lean()
    : null
  let adminMailbox: any = companyThreadMessage
    ? await AdminEmailMailbox.findById(companyThreadMessage.mailboxId).lean()
    : companyThreadId ? null : await AdminEmailMailbox.findOne({
        localPart: { $in: recipientLocalParts.length ? recipientLocalParts : [localPart] },
      }).lean()
  if (!adminMailbox && companyThreadId) {
    const sender = extractEmail(payload.FromFull?.Email || payload.From)
    if (sender) {
      const mailboxes = await AdminEmailMailbox.find().lean()
      adminMailbox = mailboxes.find((candidate: any) => getAdminEmailThreadId(candidate._id, sender) === companyThreadId) || null
    }
  }
  if (adminMailbox) {
    const messageId = pickHeader(payload.Headers, "Message-Id") || payload.MessageID || null
    const inboundFrom = extractEmail(payload.FromFull?.Email || payload.From) || "unknown@unknown.invalid"
    if (messageId) {
      const duplicate = await AdminEmailMessage.exists({ mailboxId: adminMailbox._id, messageId })
      if (duplicate) return res.json({ ok: true, deduped: true })
    }
    try {
      const savedMessage: any = await AdminEmailMessage.create({
        mailboxId: adminMailbox._id,
        threadId: companyThreadId || getAdminEmailThreadId(adminMailbox._id, inboundFrom),
        direction: "inbound",
        fromAddress: inboundFrom,
        fromName: payload.FromFull?.Name || payload.FromName || "",
        toAddress: `${adminMailbox.localPart}@${configuredDomain}`,
        subject: payload.Subject || "(no subject)",
        html: payload.HtmlBody || "",
        text: payload.StrippedTextReply || payload.TextBody || "",
        messageId,
        inReplyTo: pickHeader(payload.Headers, "In-Reply-To"),
        references: pickHeader(payload.Headers, "References"),
        provider,
        providerMsgId: emailId ? String(emailId) : null,
        status: "received",
        receivedAt: new Date(),
      })
      const inboundAttachments = (Array.isArray(payload.Attachments) ? payload.Attachments : [])
        .filter((attachment) => attachment?.Name && !(attachment.ContentDisposition === "inline" && attachment.ContentID))
        .slice(0, 5)
      const stored: any[] = []
      let attachmentBytes = 0
      for (const attachment of inboundAttachments) {
        try {
          let buffer = attachment.Content ? Buffer.from(attachment.Content, "base64") : Buffer.alloc(0)
          let contentType = attachment.ContentType || "application/octet-stream"
          if (!buffer.length && provider === "resend" && attachment.Id && emailId) {
            const downloaded = await fetchResendAttachment(String(emailId), attachment.Id)
            if (downloaded) {
              buffer = Buffer.from(downloaded.buffer)
              contentType = downloaded.contentType || contentType
            }
          }
          attachmentBytes += buffer.length
          const gridfsId = buffer.length && attachmentBytes <= 25 * 1024 * 1024
            ? await uploadAttachment({
                buffer,
                filename: String(attachment.Name).slice(0, 200),
                contentType,
                userId: String(adminMailbox._id),
                messageId: String(savedMessage._id),
              })
            : null
          stored.push({
            filename: String(attachment.Name).slice(0, 200),
            size: buffer.length || Number(attachment.ContentLength) || 0,
            contentType,
            gridfsId,
          })
        } catch (attachmentError) {
          console.warn("[inboundReply] admin mailbox attachment save failed:", attachmentError)
          stored.push({ filename: String(attachment.Name).slice(0, 200), size: Number(attachment.ContentLength) || 0, contentType: attachment.ContentType || "", gridfsId: null })
        }
      }
      if (stored.length) {
        savedMessage.attachments = stored
        await savedMessage.save()
      }
    } catch (e: any) {
      if (e?.code !== 11000) {
        console.error("[inboundReply] admin mailbox message save failed:", e?.message || e)
        return res.status(500).json({ ok: false, error: "admin_mailbox_save_failed" })
      }
    }
    return res.json({ ok: true, adminMailboxId: String(adminMailbox._id) })
  }

  const inReplyToHeader = pickHeader(payload.Headers, "In-Reply-To")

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
    const explicitCreatorToken = localPart.match(/^creator-([a-z0-9]{10,32})$/i)?.[1] || ""
    conv = await Conversation.findOne({ replyToken: explicitCreatorToken || localPart })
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
  // Regra: cada email recebido = um chat novo (a menos que seja reply via header).
  // Sender desconhecido: brandId fica null, display vira o próprio email do sender.
  if (!conv && fromAddr) {
    const explicitCreatorToken = localPart.match(/^creator-([a-z0-9]{10,32})$/i)?.[1] || ""
    const user = explicitCreatorToken ? null : await User.findOne({
      $or: [{ username: localPart }, { reservedPlatformEmailHandles: localPart }],
    }).select({ _id: 1 }).lean() as any
    if (!user) {
      if (!explicitCreatorToken) console.warn(`[inboundReply] Tier 4: no user with username="${localPart}"`)
    }
    if (user) {
      const legacyCandidates: any[] = await Conversation.find({
        userId: user._id,
        brandEmail: fromAddr,
        deletedAt: null,
      }).sort({ lastMessageAt: -1 }).limit(20).lean()
      const normalizedSubject = normalizeReplySubject(payload.Subject)
      conv = legacyCandidates.find((candidate) => normalizeReplySubject(candidate.subject) === normalizedSubject)
        || legacyCandidates[0]
        || null
      if (conv) routingTier = "legacy-contact-thread"

      // Tenta achar brand existente pelo email (não cria nova se não achar)
      const brand = await Brand.findOne({
        "emailList.email": fromAddr,
      }).select({ _id: 1, name: 1 }).lean() as any

      const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "").trim() || "wecollably.com"
      if (!conv) {
        const newConvId = new mongoose.Types.ObjectId()
        const replyToken = generateReplyToken()
        const newReplyAddress = `creator-${replyToken}@${MAIL_FROM_DOMAIN}`
        try {
          conv = await Conversation.create({
            _id:           newConvId,
            userId:        user._id,
            brandId:       brand?._id || null,   // null = sender desconhecido (mostra email no UI)
            brandEmail:    fromAddr,
            replyAddress:  newReplyAddress,
            replyToken,
            subject:       payload.Subject || "(no subject)",
            lastMessageAt: new Date(),
            status:        "replied",
            unreadCount:   0,
            followupIndex: 0,
            followupMax:   0,
            followupDelayDays: 7,
            nextFollowupAt: null,
          }) as any
          routingTier = brand ? "new-thread-known-brand" : "new-thread-unknown-sender"
          console.log(`[inboundReply] Tier 4 created conv ${conv._id} (brandId=${brand?._id || "null"})`)
        } catch (e: any) {
          console.error(`[inboundReply] Tier 4 create failed:`, e?.message || e, e?.errors)
        }
      }
    }
  }

  if (conv) {
    let categorizationEnqueueFailed = false
    if (routingTier) console.log(`[inboundReply] routed via ${routingTier}: conv=${conv._id}`)
    if (!conv.replyToken) {
      const replyToken = generateReplyToken()
      const replyAddress = `creator-${replyToken}@${(process.env.MAIL_FROM_DOMAIN || "wecollably.com").trim().replace(/^@/, "")}`
      await Conversation.updateOne({ _id: conv._id, replyToken: { $in: [null, undefined] } }, { $set: { replyToken, replyAddress } })
      const persistedThread: any = await Conversation.findById(conv._id).select({ replyToken: 1, replyAddress: 1 }).lean()
      conv.replyToken = persistedThread?.replyToken || replyToken
      conv.replyAddress = persistedThread?.replyAddress || replyAddress
    }
    const inboundMsgId = pickHeader(payload.Headers, "Message-Id") || payload.MessageID || null

    // Idempotência: se já gravamos esse Message-Id pra essa conversa, ignora.
    if (inboundMsgId) {
      const dup = await Message.findOne({
        conversationId: conv._id,
        direction: "inbound",
        messageId: inboundMsgId,
      }).select({ _id: 1, createdAt: 1 }).lean()
      if (dup) {
        if (!conv.talentManagerPrivate) {
          try {
            await enqueueAiInboxCategorizationJob({
              userId: String(conv.userId), conversationId: String(conv._id), messageId: String(dup._id),
              queuedAt: (dup as any).createdAt ? new Date((dup as any).createdAt) : new Date(),
            })
          } catch (error: any) {
            console.warn("[inboundReply] inbox categorization enqueue failed:", error?.message || error)
            // Acknowledge only after the durable queue write succeeds. The provider
            // can retry this idempotent delivery and the duplicate branch will enqueue it.
            return res.status(503).json({ ok: false, error: "inbox_categorization_enqueue_failed" })
          }
        }
        return res.json({ ok: true, deduped: true })
      }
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

    // Limites de segurança — anexos do Postmark podem ser grandes
    const MAX_INBOUND_ATTACHMENTS = 10
    const MAX_INBOUND_SIZE        = 25 * 1024 * 1024 // 25MB total

    // Filtra entradas inválidas; pula só inline images embutidas no HTML body
    // (content_disposition: "inline" + content_id setado). Anexos normais com
    // disposition: "attachment" passam mesmo que tenham content_id (Gmail às
    // vezes seta pra ambos).
    const rawAttachments = Array.isArray(payload.Attachments)
      ? payload.Attachments.filter(a => {
          if (!a?.Name) return false
          const isInlineImage = a.ContentDisposition === "inline" && !!a.ContentID
          return !isInlineImage
        }).slice(0, MAX_INBOUND_ATTACHMENTS)
      : []
    if (Array.isArray(payload.Attachments) && payload.Attachments.length > 0) {
      console.log(`[inboundReply] attachments: total=${payload.Attachments.length} kept=${rawAttachments.length}`,
        payload.Attachments.map(a => `${a.Name}[${a.ContentDisposition || "?"}]`).join(", "))
    }

    const newMsg = await Message.create({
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
      provider,
      status:         "received",
    })

    // Sobe anexos pro GridFS — se algum falhar, ainda registra metadata sem gridfsId.
    const inboundAttachments: Array<{ filename: string; size: number; contentType: string; gridfsId: mongoose.Types.ObjectId | null }> = []
    let totalSize = 0
    for (const a of rawAttachments) {
      const filename = String(a.Name).slice(0, 200)
      const declaredCT = (a.ContentType || "").slice(0, 120)
      try {
        // 1) Tenta usar o `Content` se já veio inline (Postmark sempre manda,
        //    Resend não — sempre vem vazio aqui).
        let buf: Buffer = a.Content ? Buffer.from(a.Content, "base64") : Buffer.alloc(0)
        let contentType = declaredCT
        // 2) Resend: o binário não vem no payload, busca via API usando o id.
        if (buf.length === 0 && provider === "resend" && a.Id && emailId) {
          const fetched = await fetchResendAttachment(String(emailId), a.Id)
          if (fetched) {
            buf = Buffer.from(fetched.buffer)
            if (!contentType) contentType = fetched.contentType
            console.log(`[inboundReply] fetched attachment ${filename} (${buf.length} bytes) via Resend API`)
          } else {
            console.warn(`[inboundReply] failed to fetch attachment ${filename} (id=${a.Id})`)
          }
        }
        totalSize += buf.length
        if (totalSize > MAX_INBOUND_SIZE) {
          inboundAttachments.push({ filename, size: buf.length, contentType, gridfsId: null })
          continue
        }
        const gridfsId = buf.length > 0
          ? await uploadAttachment({
              buffer: buf, filename, contentType,
              userId: String(conv.userId), messageId: String(newMsg._id),
            })
          : null
        inboundAttachments.push({ filename, size: buf.length, contentType, gridfsId })
      } catch (err) {
        console.error("[replyWebhook] gridfs upload failed:", err)
        inboundAttachments.push({ filename, size: Number(a.ContentLength) || 0, contentType: declaredCT, gridfsId: null })
      }
    }
    if (inboundAttachments.length > 0) {
      await Message.updateOne({ _id: newMsg._id }, { $set: { attachments: inboundAttachments } })
    }

    // Marque a primeira reply com uma atualização condicional atômica. A
    // consulta inicial `conv` pode estar desatualizada se duas mensagens
    // chegarem quase ao mesmo tempo.
    const firstReplyUpdate = await Conversation.updateOne(
      { _id: conv._id, repliedAt: null },
      { $set: { repliedAt: new Date() } },
    )
    const isFirstReply = firstReplyUpdate.modifiedCount === 1
    // E-mails recebidos que abriram um chat novo (Tier 4) não são respostas
    // a outreach e não entram no reply rate da marca.
    const isReplyToOutreach = Boolean(lastOutbound)
    const managerCategoryStillOwned = Boolean(
      conv.managerAutoCategorizedMessageId
      && (conv.categoryId == null
        || (conv.managerAutoCategorizedCategoryId && String(conv.managerAutoCategorizedCategoryId) === String(conv.categoryId))),
    )

    await Conversation.updateOne(
      { _id: conv._id },
      {
        $set: {
          status: "replied",
          lastMessageAt: new Date(),
          // Regra: brand respondeu → cancela todos os follow-ups (regular + ONR)
          nextFollowupAt:    null,
          nextOnrFollowupAt: null,
          stopReason:        "replied_by_brand",
          ...(managerCategoryStillOwned ? { managerAutoCategoryNeedsReview: true } : {}),
          ...(inboundAttachments.length > 0 ? { hasAttachments: true } : {}),
        },
        $inc: { unreadCount: 1 },
      },
    )
    if (!conv.talentManagerPrivate) {
      try {
        await enqueueAiInboxCategorizationJob({
          userId: String(conv.userId),
          conversationId: String(conv._id),
          messageId: String(newMsg._id),
          queuedAt: new Date((newMsg as any).createdAt || Date.now()),
        })
      } catch (error: any) {
        categorizationEnqueueFailed = true
        console.warn("[inboundReply] inbox categorization enqueue failed:", error?.message || error)
      }
    }
    await invalidateInboxSummary(String(conv.userId))
    const notificationBrandQuery = conv.brandId
      ? Brand.findById(conv.brandId).select({ name: 1, emailList: 1 }).lean().catch(() => null)
      : Brand.findOne({ "emailList.email": fromAddress }).select({ name: 1, emailList: 1 }).lean().catch(() => null)
    void notificationBrandQuery.then(brand => {
      const rawBrandName = String(brand?.name || "").trim()
      const brandName = rawBrandName && !rawBrandName.includes("@") ? rawBrandName : "Brand"
      const matchingContact = (brand?.emailList || []).find((contact: any) =>
        String(contact.email || "").trim().toLowerCase() === fromAddress.trim().toLowerCase(),
      )
      const firstNameCandidate = String(matchingContact?.firstname || fromName).trim().split(/\s+/)[0] || ""
      const firstName = firstNameCandidate && !firstNameCandidate.includes("@") && firstNameCandidate.toLowerCase() !== brandName.toLowerCase()
        ? firstNameCandidate
        : ""
      const title = `${brandName}${firstName ? ` - ${firstName}` : ""}`.slice(0, 70)
      // Provider retries may race before the inbound-message lookup sees the
      // first insert. Use the provider's stable message id so only one alert
      // can be recorded and sent for that email, even if duplicate Message
      // documents are created by concurrent webhook deliveries.
      const stableInboundId = String(inboundMsgId || emailId || newMsg._id)
        .trim()
        .toLowerCase()
        .replace(/[<>]/g, "")
      const talentPrivate = conv.talentManagerPrivate === true && conv.talentManagerUserId
      const notificationRecipientId = talentPrivate ? String(conv.talentManagerUserId) : String(conv.userId)
      const notificationId = `${talentPrivate ? "talent" : "inbox"}-${stableInboundId}`
      const creatorNotification = sendPushOnce(notificationRecipientId, `${talentPrivate ? "talent" : "inbox"}:brand-reply:${stableInboundId}`, "inbox", {
        title,
        body: talentPrivate ? "A reply arrived in a creator conversation you manage." : "New message waiting in your inbox. Tap to view it in WeCollably.",
        url: talentPrivate ? "/talent" : "/inbox",
        notificationId,
      })
      if (talentPrivate) return creatorNotification
      return TalentRelationship.findOne({ creatorUserId: conv.userId, status: "active" })
        .select({ managerUserId: 1 }).lean()
        .then(async (relationship: any) => {
          if (!relationship) return creatorNotification
          const activeManager = await TalentManager.exists({ managerUserId: relationship.managerUserId, status: "active" })
          if (!activeManager) return creatorNotification
          return Promise.all([
            creatorNotification,
            sendPushOnce(String(relationship.managerUserId), `talent:brand-reply:${stableInboundId}`, "inbox", {
              title,
              body: "A new email arrived in a creator inbox you manage.",
              url: "/talent/inbox",
              notificationId: `talent-${stableInboundId}`,
            }),
          ])
        })
    }).catch(error => console.warn("[inboundReply] creator inbox push failed:", error?.message || error))

    // User.firstReplyAt: seta no PRIMEIRO reply que o criador recebe na vida.
    // Idempotente — filter { firstReplyAt: null } garante que o update só vinga
    // se ainda não tiver sido setado. Trigger `first_reply_received` depende disso.
    if (isFirstReply && isReplyToOutreach) {
      User.updateOne(
        { _id: conv.userId, firstReplyAt: null },
        { $set: { firstReplyAt: new Date() } },
      ).catch((err) => console.error("[replyWebhook] firstReplyAt set failed:", err))
    }

    // Stats: incrementa replyCount na brand SÓ na primeira reply dessa conv.
    if (isFirstReply && isReplyToOutreach && conv.brandId) {
      Brand.findByIdAndUpdate(conv.brandId, {
        $inc: { "stats.replyCount": 1 },
        $set: { "stats.updatedAt": new Date() },
      }, { new: true }).then((b) => {
        if (!b) return
        const newScore = computeBrandScore({
          conversationCount: b.stats?.conversationCount,
          replyCount:        b.stats?.replyCount,
          openCount:         b.stats?.openCount,
        })
        return Brand.updateOne({ _id: b._id }, { $set: { "stats.score": newScore } })
      }).catch((err) => console.error("[replyWebhook] brand stats update failed:", err))
    }

    if (categorizationEnqueueFailed) {
      // The message is already safely stored; a provider retry is idempotent and
      // can recover the missing queue item through the duplicate-message path.
      return res.status(503).json({ ok: false, error: "inbox_categorization_enqueue_failed" })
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
