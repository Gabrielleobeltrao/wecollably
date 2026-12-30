import crypto from "crypto"
import mongoose from "mongoose"
import { Brand, computeBrandScore } from "../models/brand.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"
import { isExpiredHunterContact } from "../lib/hunterContacts.js"
import { BusinessMembership } from "../models/businessMembership.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { User, hasFollowups, hasOpenedNoReply, hasProContacts } from "../models/user.js"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { getMailer } from "./mailer/index.js"
import { invalidateInboxSummary } from "./inboxSummary.js"
import { deliverInternalEmail, isPlatformEmailAddress, stripInternalOpenPixel } from "./internalEmail.js"
import { uploadAttachment } from "./attachmentStorage.js"
import { isCreatorWorkspaceAccount } from "./creatorPlanEntitlement.js"
import { conversationWorkspaceFields, outboundMessageActorFields } from "./emailContext.js"
import { normalizeEmailPlaceholderSyntax } from "../lib/emailTemplateVariables.js"
import {
  assertEmailQuotaAvailable,
  assertQueuedEmailWithinQuota,
  releaseEmailQuotaAddonReservation,
  EMAIL_MONTH_QUOTA_EXCEEDED,
} from "./emailQuotaUsage.js"

// ===== Helpers (template placeholders, tracking) =====

/**
 * Substitui `{{nome}}` no template pelos valores em `vars`. Se a variável
 * estiver vazia/ausente, o placeholder E o espaço anterior são removidos,
 * pra não deixar lixo como "Hi , " em vez de "Hi,". Funciona pra qualquer
 * `{{xxx}}` (case-insensitive na primeira letra: firstName / FirstName / firstname).
 */
export function fillPlaceholders(
  tpl: string,
  vars: Record<string, string | undefined>,
): string {
  return normalizeEmailPlaceholderSyntax(tpl || "", Object.keys(vars)).replace(
    /([ \t])?\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g,
    (_m, leadingWs, rawKey) => {
      const key = String(rawKey)
      const val =
        vars[key] ??
        vars[key.toLowerCase()] ??
        vars[key[0].toLowerCase() + key.slice(1)]
      if (val && String(val).trim()) {
        return (leadingWs || "") + String(val).trim()
      }
      return "" // engole o placeholder + o whitespace anterior, se houve
    },
  )
}

/** Expand account-owned email signature variables at the final send boundary.
 * The lookup is scoped to the authenticated User already loaded by the send
 * flow, so a signature token can never resolve against another account. */
export function fillCreatorSignatureVariables(
  content: string,
  user: any,
  format: "html" | "text" = "html",
): string {
  const signatures = new Map<string, string>()
  for (const template of Array.isArray(user?.templates) ? user.templates : []) {
    if (template?.type !== "signature") continue
    const key = String(template.signatureKey || "").trim().toLowerCase()
    if (!/^[a-z0-9_]{1,60}$/.test(key)) continue
    const body = String(template.body || "").trim()
    if (!body) continue
    signatures.set(key, format === "text" ? signatureHtmlToText(body) : body)
  }

  return String(content || "").replace(/\{\{\s*signature_([a-z0-9_]{1,60})\s*\}\}/gi, (_match, rawKey) =>
    signatures.get(String(rawKey).toLowerCase()) || "",
  )
}

function signatureHtmlToText(html: string): string {
  return String(html || "")
    .replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function inferFirstNameFromEmail(email: string) {
  const local = (email || "").split("@")[0] || ""
  const token = local.split(/[.\-_]/)[0] || local
  return token ? token.charAt(0).toUpperCase() + token.slice(1) : ""
}

export function newTrackingId() {
  return crypto.randomBytes(16).toString("hex")
}

export function injectOpenPixel(html: string, baseUrl: string, trackingId: string) {
  const pixelUrl = `${baseUrl}/t/open.gif?tid=${trackingId}`
  const pixel = `<img src="${pixelUrl}" alt="" width="1" height="1" style="display:block;width:1px;height:1px;border:0;outline:0;" />`
  return html.includes("</body>")
    ? html.replace(/<\/body>/i, `${pixel}</body>`)
    : html + pixel
}

/** Keep the Free/PRO contact rule on the server for manually typed internal
 * addresses too. Replies in an existing conversation use a separate route and
 * remain available, while new Creator outreach to a Business mailbox follows
 * the same visibility and plan rules as the brand directory. */
async function assertCreatorCanContactBusinessMailbox(user: any, toEmail: string) {
  if (!isCreatorWorkspaceAccount(user)) return
  const [mailbox, listedBusinessBrand]: any[] = await Promise.all([
    BusinessMailbox.findOne({ address: toEmail, isActive: true })
      .select({ workspaceId: 1 })
      .lean(),
    Brand.findOne({ "emailList.email": toEmail, sourceWorkspaceId: { $exists: true, $ne: null } })
      .select({ sourceWorkspaceId: 1 })
      .lean(),
  ])
  const workspaceId = mailbox?.workspaceId || listedBusinessBrand?.sourceWorkspaceId
  if (!workspaceId) return

  const [workspace, brand]: any[] = await Promise.all([
    BusinessWorkspace.findOne({ _id: workspaceId, status: "active" })
      .select({ contactEmail: 1, contactEmailVisible: 1, contacts: 1 })
      .lean(),
    Brand.findOne({ sourceWorkspaceId: workspaceId })
      .select({ emailList: 1 })
      .lean(),
  ])
  const listedContact = (Array.isArray(brand?.emailList) ? brand.emailList : []).find((item: any) =>
    String(typeof item === "string" ? item : item?.email || "").trim().toLowerCase() === toEmail,
  )
  const primaryEmail = String(workspace?.contactEmail || "").trim().toLowerCase()
  let isProContact = false
  let currentlyVisible = Boolean(listedContact)

  if (primaryEmail === toEmail) {
    currentlyVisible = currentlyVisible && workspace?.contactEmailVisible !== false
  } else {
    const profileContact = (Array.isArray(workspace?.contacts) ? workspace.contacts : []).find((item: any) =>
      String(item?.email || "").trim().toLowerCase() === toEmail,
    )
    if (profileContact) {
      isProContact = true
      currentlyVisible = currentlyVisible && profileContact.visible !== false
    } else {
      const memberships: any[] = await BusinessMembership.find({
        workspaceId,
        status: "active",
        showEmailToCreators: true,
      }).select({ userId: 1 }).lean() as any[]
      const visibleTeamUser = memberships.length
        ? await User.findOne({ _id: { $in: memberships.map((member) => member.userId) }, role: "Business", email: toEmail }).select({ _id: 1 }).lean()
        : null
      isProContact = true
      currentlyVisible = currentlyVisible && Boolean(visibleTeamUser)
    }
  }

  if (!currentlyVisible) throw new Error("business_contact_not_available")
  if (isProContact && !hasProContacts(user?.plan)) {
    throw Object.assign(new Error("pro_contact_required"), { code: "pro_contact_required" })
  }
}

/** Apply the directory's Pro-contact gate when a Creator types an address
 * manually. Add-on email balance must not turn a Pro directory contact into a
 * Free-plan contact. Unlisted external addresses remain governed by the
 * account's normal send quota. */
async function assertCreatorCanContactProDirectoryEmail(user: any, toEmail: string) {
  if (!isCreatorWorkspaceAccount(user) || hasProContacts(user?.plan)) return
  const escapedEmail = toEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const proContact = await Brand.exists({
    emailList: {
      $elemMatch: {
        email: new RegExp(`^${escapedEmail}$`, "i"),
        pro: true,
      },
    },
  })
  if (proContact) {
    throw Object.assign(new Error("pro_contact_required"), { code: "pro_contact_required" })
  }
}

/**
 * Token de 10 chars base36 (a-z 0-9) — local-part curto e legível pro Reply-To VERP.
 * 36^10 ≈ 3.6e15 combinações: chance de colisão desprezível em qualquer escala realista.
 */
function generateReplyToken(): string {
  // crypto.randomBytes(8) ≈ 13 chars base36; cortamos pra 10.
  const buf = crypto.randomBytes(8)
  let n = 0n
  for (const b of buf) n = (n << 8n) | BigInt(b)
  return n.toString(36).slice(0, 10).padStart(10, "0")
}

/**
 * Envia email custom (compose manual no Inbox) — destinatário arbitrário,
 * sem brandId. Cria Conversation com brandId=null, sem follow-up, sem cooldown
 * e sem update de brand stats. Subject + body + (anexos opcionais).
 *
 * Replies do destinatário usam um endereço de resposta exclusivo da conversa.
 * Esse roteamento continua funcionando mesmo quando o provider não expõe o
 * Message-ID SMTP no retorno do envio.
 */
export async function startCustomEmail(input: {
  userId: string
  sentByTalentManagerUserId?: string
  toEmail: string
  subject: string
  html: string
  text?: string
  trackingId?: string
  attachments?: Array<{ filename: string; content: string; contentType?: string }>
}) {
  const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "").trim()
  if (!MAIL_FROM_DOMAIN) throw new Error("MAIL_FROM_DOMAIN not configured")

  const user = await User.findById(input.userId).lean()
  if (!user) throw new Error("user_not_found")
  const outgoingHtml = fillCreatorSignatureVariables(input.html, user)
  const outgoingText = fillCreatorSignatureVariables(input.text || "", user, "text")

  const toEmail = input.toEmail.toLowerCase().trim()
  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    throw new Error("invalid_recipient_email")
  }
  const internal = isPlatformEmailAddress(toEmail)
  if (internal) {
    await assertCreatorCanContactBusinessMailbox(user, toEmail)
  } else {
    await assertCreatorCanContactProDirectoryEmail(user, toEmail)
    await assertEmailQuotaAvailable(input.userId, user)
  }

  const replyToken = generateReplyToken()
  const localPart = (user as any).username
    || slugifyName((user as any).firstName, (user as any).lastName)
  const fromAddress = `${localPart}@${MAIL_FROM_DOMAIN}`
  const fromName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()
  const replyAddress = `creator-${replyToken}@${MAIL_FROM_DOMAIN}`
  const ownership = conversationWorkspaceFields(input.sentByTalentManagerUserId)

  // brandId: null indica conv manual. UI mostra `brandEmail` como display.
  const now = new Date()
  const talentPrivateFilter = input.sentByTalentManagerUserId
    ? { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(input.sentByTalentManagerUserId) }
    : { talentManagerPrivate: { $ne: true } }
  let conv: any = await Conversation.findOne({ userId: input.userId, brandEmail: toEmail, deletedAt: null, ...talentPrivateFilter }).sort({ lastMessageAt: -1 })
  let createdConversation = false
  if (!conv) {
    conv = await Conversation.create({
      userId:        input.userId,
      ...ownership,
      brandId:       null,
      brandEmail:    toEmail,
      replyAddress,
      replyToken,
      subject:       input.subject,
      lastMessageAt: now,
      status:        "open",
      followupIndex: 0,
      followupMax:   0,
    })
    createdConversation = true
  }
  void invalidateInboxSummary(String(input.userId))

  const msg = await Message.create({
    conversationId: conv._id,
    userId:         input.userId,
    ...outboundMessageActorFields(input.userId, input.sentByTalentManagerUserId),
    direction:      "outbound",
    fromAddress,
    fromName,
    toAddress:      toEmail,
    subject:        input.subject,
    html:           internal ? stripInternalOpenPixel(outgoingHtml) : outgoingHtml,
    text:           outgoingText,
    provider:       internal ? "internal" : "resend",
    status:         "queued",
    trackingId:     internal ? null : (input.trackingId || null),
    // Internal platform conversations are tracked in the inbox, not against
    // the creator's email allowance.
    countsTowardEmailQuota: !internal,
  })

  try {
    if (!createdConversation) {
      conv.replyToken = conv.replyToken || replyToken
      conv.replyAddress = `creator-${conv.replyToken}@${MAIL_FROM_DOMAIN}`
      conv.subject = input.subject
      conv.lastMessageAt = now
      conv.status = "open"
      conv.followupIndex = 0
      conv.followupMax = 0
      conv.nextFollowupAt = null
      conv.repliedAt = null
      await conv.save()
    }

    if (internal) {
      const attachments: Array<{ filename: string; size: number; contentType: string; gridfsId: mongoose.Types.ObjectId }> = []
      for (const attachment of input.attachments || []) {
        const content = String(attachment.content || "").replace(/^data:[^;]+;base64,/i, "")
        const buffer = Buffer.from(content, "base64")
        if (!buffer.length) continue
        const contentType = attachment.contentType || "application/octet-stream"
        const gridfsId = await uploadAttachment({
          buffer,
          filename: attachment.filename,
          contentType,
          userId: input.userId,
          messageId: String(msg._id),
        })
        attachments.push({ filename: attachment.filename, size: buffer.length, contentType, gridfsId })
      }
      if (attachments.length) {
        msg.set("attachments", attachments)
        await msg.save()
      }
      const delivered = await deliverInternalEmail({
        deliveryId: `creator:${String(msg._id)}`,
        fromAddress,
        fromName,
        toAddress: toEmail,
        subject: input.subject,
        html: stripInternalOpenPixel(outgoingHtml),
        text: outgoingText,
        attachments,
      })
      if (!delivered.handled || !delivered.delivered) {
        throw Object.assign(new Error(delivered.error || "internal_delivery_failed"), {
          code: delivered.error || "internal_delivery_failed",
        })
      }
      await Message.updateOne({ _id: msg._id }, { $set: { status: "sent", sentAt: new Date(), provider: "internal", trackingId: null } })
      await Conversation.updateOne({ _id: conv._id }, { $set: { lastMessageAt: new Date(), status: "open" } })
      void invalidateInboxSummary(String(input.userId))
      return { conversationId: conv._id.toString(), messageId: msg._id.toString(), internal: true }
    }

    if (!internal) await assertQueuedEmailWithinQuota(msg._id, input.userId, user)
    const mailer = getMailer()
    const result = await mailer.send({
      from:    { address: fromAddress, name: fromName || undefined },
      to:      toEmail,
      replyTo: conv.replyAddress || replyAddress,
      subject: input.subject,
      html:    outgoingHtml,
      text:    outgoingText,
      tags: {
        conversationId: conv._id.toString(),
        messageId:      msg._id.toString(),
      },
      ...(input.attachments && input.attachments.length > 0 ? { attachments: input.attachments } : {}),
    })
    await Message.updateOne(
      { _id: msg._id },
      { $set: {
        status:        "sent",
        sentAt:        new Date(),
        providerMsgId: result.providerMsgId,
        messageId:     result.messageId,
      } },
    )
    return { conversationId: conv._id.toString(), messageId: msg._id.toString(), internal: false }
  } catch (e: any) {
    await releaseEmailQuotaAddonReservation(msg._id).catch(() => {})
    if (e?.code === EMAIL_MONTH_QUOTA_EXCEEDED) {
      await Message.deleteOne({ _id: msg._id })
      if (createdConversation) await Conversation.deleteOne({ _id: conv._id })
      void invalidateInboxSummary(String(input.userId))
      throw e
    }
    await Message.updateOne(
      { _id: msg._id },
      { $set: { status: "failed", error: e?.message || String(e) } },
    )
    throw e
  }
}

type StartOutreachInput = {
  userId: string
  sentByTalentManagerUserId?: string
  brandId: string
  brandEmail: string  // qual endereço da brand.emailList foi escolhido
  subject: string
  html: string
  text?: string
  trackingId?: string
  attachments?: Array<{ filename: string; content: string; contentType?: string }>
  // Config de follow-up POR ENVIO (substituiu o user.followupSettings global)
  followup?: {
    enabled: boolean
    delayDays: number
    templateIds: string[]   // ordem importa: [0] = FU#1, [1] = FU#2, etc.
    messages?: Array<{ mode: "manual" | "template"; templateId?: string; body?: string }>
    /**
     * Quantos follow-ups agendar. Omitido = templateIds.length (comportamento
     * padrão).
     */
    steps?: number
  }
  openedNoreply?: {
    enabled: boolean
    delayDays: number
    mode: "manual" | "template"
    templateId?: string
    body?: string
  }
}

export type BatchOutreachResult = {
  sent: number
  failed: Array<{ email: string; error: string }>
  conversationIds: string[]
}

export async function startOutreachBatch(opts: {
  userId: string
  brandId: string
  brandEmails: string[]
  subject: string
  html: string
  text?: string
}): Promise<BatchOutreachResult> {
  const result: BatchOutreachResult = { sent: 0, failed: [], conversationIds: [] }
  const seen = new Set<string>()
  for (const raw of opts.brandEmails) {
    const email = String(raw || "").trim().toLowerCase()
    if (!email || seen.has(email)) continue
    seen.add(email)
    try {
      const r = await startOutreach({
        userId:     opts.userId,
        brandId:    opts.brandId,
        brandEmail: email,
        subject:    opts.subject,
        html:       opts.html,
        text:       opts.text,
      })
      result.sent++
      result.conversationIds.push(r.conversationId)
    } catch (e: any) {
      result.failed.push({ email, error: e?.message || String(e) })
    }
  }
  return result
}

// Slug determinístico e simples a partir do nome do creator pra usar
// como local-part do From. Ex: "Sarah Smith" -> "sarah-smith".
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
 * Inicia (ou continua) uma conversa enviando um outbound.
 *
 * - O email real da marca é resolvido aqui, server-side; o caller pode passar
 *   só o `brandEmail` que escolheu dentre a `emailList` da brand (validamos).
 * - Cria/recupera a Conversation correspondente (1 por creator+brand+brandEmail).
 * - Cria Message outbound, dispara o provider e atualiza status.
 */
export async function startOutreach(input: StartOutreachInput) {
  const MAIL_FROM_DOMAIN = (process.env.MAIL_FROM_DOMAIN || "").trim()
  if (!MAIL_FROM_DOMAIN) throw new Error("MAIL_FROM_DOMAIN not configured")
  // REPLY_DOMAIN não é mais necessário: From e Reply-To compartilham MAIL_FROM_DOMAIN
  // (roteamento de reply vai por In-Reply-To header / username smart match).

  const [user, brand] = await Promise.all([
    User.findById(input.userId).lean(),
    Brand.findOne({ $and: [creatorVisibleBrandFilter(), { _id: input.brandId }] }).lean(),
  ])
  if (!user)  throw new Error("user_not_found")
  if (!brand) throw new Error("brand_not_found")
  const outgoingHtml = fillCreatorSignatureVariables(input.html, user)
  const outgoingText = fillCreatorSignatureVariables(input.text || "", user, "text")

  // Valida que o brandEmail informado realmente pertence à brand.
  const brandEmail = input.brandEmail.toLowerCase().trim()
  const emailList = Array.isArray((brand as any).emailList) ? (brand as any).emailList : []
  const match = emailList.find((e: any) => {
    const addr = typeof e === "string" ? e : e?.email
    return addr && String(addr).toLowerCase().trim() === brandEmail
  })
  if (!match) throw new Error("brand_email_not_in_list")
  if (isExpiredHunterContact(match)) throw Object.assign(new Error("hunter_contact_expired"), { code: "hunter_contact_expired" })
  const internal = isPlatformEmailAddress(brandEmail)
  if (match && typeof match === "object" && match.pro === true && !hasProContacts((user as any).plan)) {
    throw Object.assign(new Error("pro_contact_required"), { code: "pro_contact_required" })
  }
  if (!internal) await assertEmailQuotaAvailable(input.userId, user)

  // Pré-gera _id + token curto (mantido por compat — convos antigas usavam ele no Reply-To).
  const replyToken = generateReplyToken()

  // Username é a fonte de verdade do local-part. Se não tem (legacy), cai pro slug do nome.
  const localPart = (user as any).username
    || slugifyName((user as any).firstName, (user as any).lastName)
  const fromAddress = `${localPart}@${MAIL_FROM_DOMAIN}`
  const fromName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()

  // Cada conversa tem Reply-To próprio. Isso mantém os replies na thread certa
  // mesmo quando Resend não retorna o Message-ID SMTP da mensagem enviada.
  const replyAddress = `creator-${replyToken}@${MAIL_FROM_DOMAIN}`

  // ===== Follow-up snapshot =====
  // Config vem do popup de contato (por envio). Normalmente o número de
  // follow-ups é o número de mensagens/templates escolhidos.
  const fuInput = input.followup || { enabled: false, delayDays: 15, templateIds: [] }
  const fuTemplateIds = Array.isArray(fuInput.templateIds)
    ? fuInput.templateIds.map((id) => String(id || ""))
    : []
  const fuMessages = Array.isArray((fuInput as any).messages)
    ? (fuInput as any).messages.slice(0, 3).map((step: any) => ({
        mode: step?.mode === "template" ? "template" : "manual",
        templateId: String(step?.templateId || ""),
        body: String(step?.body || "").slice(0, 50_000),
      }))
    : fuTemplateIds.filter(Boolean).map((templateId) => ({ mode: "template" as const, templateId, body: "" }))
  const fuSteps = Number.isFinite((fuInput as any).steps)
    ? Math.max(0, Number((fuInput as any).steps))
    : fuMessages.length || fuTemplateIds.filter(Boolean).length
  const fuEnabled   = !internal && hasFollowups((user as any).plan) && !!fuInput.enabled && fuSteps > 0
  const fuDelayDays = Number.isFinite(fuInput.delayDays) ? Number(fuInput.delayDays) : 15
  const fuMax       = fuEnabled ? fuSteps : 0
  const firstFollowupAt = fuEnabled
    ? new Date(Date.now() + fuDelayDays * 86_400_000)
    : null
  const onrInput = input.openedNoreply
  const onrEnabled = !internal && hasOpenedNoReply((user as any).plan) && !!onrInput?.enabled
  const onrDelayDays = Math.max(0, Math.min(14, Math.floor(Number(onrInput?.delayDays) || 0)))

  // Cria a conversation antes do envio pra que mesmo se o provider falhar
  // a thread fique persistida com a Message em status "failed".
  const ownership = conversationWorkspaceFields(input.sentByTalentManagerUserId)
  // Keep query operators in the lookup only. `{$ne: true}` is valid in a
  // Mongo filter but cannot be assigned to the Boolean schema field when a
  // new Conversation document is created for the Creator workspace.
  const conversationScope: Record<string, unknown> = {
    userId: input.userId,
    brandEmail,
    deletedAt: null,
    ...(input.sentByTalentManagerUserId ? {
      talentManagerPrivate: true,
      talentManagerUserId: ownership.talentManagerUserId,
    } : { talentManagerPrivate: { $ne: true } }),
  }
  if (!internal) conversationScope.brandId = input.brandId
  let conv: any = await Conversation.findOne(conversationScope).sort({ lastMessageAt: -1 })
  // Reuse a legacy unassociated thread once, then attach it to the brand. This
  // keeps old conversations intact while preventing two directory brands that
  // share an agency mailbox from overwriting each other's brand association.
  if (!conv && !internal && !input.sentByTalentManagerUserId) {
    conv = await Conversation.findOne({ userId: input.userId, brandEmail, brandId: null, deletedAt: null, talentManagerPrivate: { $ne: true } }).sort({ lastMessageAt: -1 })
  }
  let createdConversation = false
  if (!conv) {
    conv = await Conversation.create({
      userId:        input.userId,
      brandEmail,
      ...ownership,
      brandId:       internal ? null : input.brandId,
      replyAddress,
      replyToken,
      subject:       input.subject,
      lastMessageAt: new Date(),
      status:        "open",
      followupIndex: 0,
      followupMax:   fuMax,
      followupDelayDays:   fuDelayDays,
      followupTemplateIds: fuTemplateIds,
      followupSteps:       fuMessages,
      nextFollowupAt:      firstFollowupAt,
      openedNoreplyEnabled: onrEnabled,
      openedNoreplyDelayDays: onrDelayDays,
      openedNoreplyMode: onrInput?.mode || "manual",
      openedNoreplyTemplateId: onrInput?.templateId || "",
      openedNoreplyBody: onrInput?.body || "",
      nextOnrFollowupAt: null,
      onrSent: false,
    })
    createdConversation = true
  }
  void invalidateInboxSummary(String(input.userId))

  const msg = await Message.create({
    conversationId: conv._id,
    userId:         input.userId,
    ...outboundMessageActorFields(input.userId, input.sentByTalentManagerUserId),
    direction:      "outbound",
    fromAddress,
    fromName,
    toAddress:      brandEmail,
    subject:        input.subject,
    html:           internal ? stripInternalOpenPixel(outgoingHtml) : outgoingHtml,
    text:           outgoingText,
    provider:       internal ? "internal" : "resend",
    status:         "queued",
    trackingId:     internal ? null : (input.trackingId || null),
    // Internal platform conversations do not use the creator's email quota.
    countsTowardEmailQuota: !internal,
  })

  try {
    if (!internal) await assertQueuedEmailWithinQuota(msg._id, input.userId, user)

    if (!createdConversation) {
      conv.replyToken = conv.replyToken || replyToken
      conv.replyAddress = `creator-${conv.replyToken}@${MAIL_FROM_DOMAIN}`
      conv.brandId = internal ? null : input.brandId
      conv.subject = input.subject
      conv.lastMessageAt = new Date()
      conv.status = "open"
      conv.followupIndex = 0
      conv.followupMax = fuMax
      conv.followupDelayDays = fuDelayDays
      conv.followupTemplateIds = fuTemplateIds
      conv.followupSteps = fuMessages
      conv.nextFollowupAt = firstFollowupAt
      conv.openedNoreplyEnabled = onrEnabled
      conv.openedNoreplyDelayDays = onrDelayDays
      conv.openedNoreplyMode = onrInput?.mode || "manual"
      conv.openedNoreplyTemplateId = onrInput?.templateId || ""
      conv.openedNoreplyBody = onrInput?.body || ""
      conv.nextOnrFollowupAt = null
      conv.onrSent = false
      conv.repliedAt = null
      conv.stopReason = null
      await conv.save()
    }

    if (internal) {
      const attachments: Array<{ filename: string; size: number; contentType: string; gridfsId: mongoose.Types.ObjectId }> = []
      for (const attachment of input.attachments || []) {
        const content = String(attachment.content || "").replace(/^data:[^;]+;base64,/i, "")
        const buffer = Buffer.from(content, "base64")
        if (!buffer.length) continue
        const contentType = attachment.contentType || "application/octet-stream"
        const gridfsId = await uploadAttachment({
          buffer,
          filename: attachment.filename,
          contentType,
          userId: input.userId,
          messageId: String(msg._id),
        })
        attachments.push({ filename: attachment.filename, size: buffer.length, contentType, gridfsId })
      }
      if (attachments.length) {
        msg.set("attachments", attachments)
        await msg.save()
      }
      const delivered = await deliverInternalEmail({
        deliveryId: `creator:${String(msg._id)}`,
        fromAddress,
        fromName,
        toAddress: brandEmail,
        subject: input.subject,
        html: stripInternalOpenPixel(outgoingHtml),
        text: outgoingText,
        attachments,
      })
      if (!delivered.handled || !delivered.delivered) {
        throw Object.assign(new Error(delivered.error || "internal_delivery_failed"), {
          code: delivered.error || "internal_delivery_failed",
        })
      }
      await Message.updateOne({ _id: msg._id }, { $set: { status: "sent", sentAt: new Date(), provider: "internal", trackingId: null } })
      await Conversation.updateOne({ _id: conv._id }, {
        $set: { lastMessageAt: new Date(), status: "open", nextFollowupAt: null, nextOnrFollowupAt: null },
      })
      void invalidateInboxSummary(String(input.userId))
      return { conversationId: conv._id.toString(), messageId: msg._id.toString(), internal: true }
    }

    // Stats: incrementa conversationCount da brand e recalcula score only
    // after the queued email has reserved a valid quota slot.
    Brand.findByIdAndUpdate(input.brandId, {
      $inc: { "stats.conversationCount": 1 },
      $set: { "stats.updatedAt": new Date() },
    }, { new: true }).then((b) => {
      if (!b) return
      const newScore = computeBrandScore({
        conversationCount: b.stats?.conversationCount,
        replyCount:        b.stats?.replyCount,
        openCount:         b.stats?.openCount,
      })
      return Brand.updateOne({ _id: b._id }, { $set: { "stats.score": newScore } })
    }).catch((err) => console.error("[outreach] brand stats update failed:", err))

    const mailer = getMailer()
    const result = await mailer.send({
      from:    { address: fromAddress, name: fromName || undefined },
      to:      brandEmail,
      replyTo: conv.replyAddress || replyAddress,
      subject: input.subject,
      html:    outgoingHtml,
      text:    outgoingText,
      tags: {
        conversationId: conv._id.toString(),
        messageId:      msg._id.toString(),
      },
      ...(input.attachments && input.attachments.length > 0 ? { attachments: input.attachments } : {}),
    })

    await Message.updateOne(
      { _id: msg._id },
      {
        $set: {
          status:        "sent",
          sentAt:        new Date(),
          providerMsgId: result.providerMsgId,
          messageId:     result.messageId,
        },
      },
    )

    return { conversationId: conv._id.toString(), messageId: msg._id.toString() }
  } catch (e: any) {
    await releaseEmailQuotaAddonReservation(msg._id).catch(() => {})
    if (e?.code === EMAIL_MONTH_QUOTA_EXCEEDED) {
      await Message.deleteOne({ _id: msg._id })
      if (createdConversation) await Conversation.deleteOne({ _id: conv._id })
      void invalidateInboxSummary(String(input.userId))
      throw e
    }
    await Message.updateOne(
      { _id: msg._id },
      { $set: { status: "failed", error: e?.message || String(e) } },
    )
    throw e
  }
}
