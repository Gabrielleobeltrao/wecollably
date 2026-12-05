import crypto from "node:crypto"
import mongoose from "mongoose"
import { AdminEmailMailbox, AdminEmailMessage } from "../models/adminEmail.js"
import { BusinessConversation } from "../models/businessConversation.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessMessage } from "../models/businessMessage.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { User } from "../models/user.js"
import { getAdminEmailThreadId } from "./adminEmail.js"
import { ensureBusinessTeamInboxCategory } from "./businessInboxCategories.js"
import { invalidateInboxSummary } from "./inboxSummary.js"

export type InternalAttachment = {
  filename: string
  size?: number
  contentType?: string
  gridfsId?: mongoose.Types.ObjectId | string | null
}

export type InternalEmailInput = {
  deliveryId: string
  fromAddress: string
  fromName?: string
  toAddress: string
  subject: string
  html?: string
  text?: string
  inReplyTo?: string | null
  references?: string | null
  attachments?: InternalAttachment[]
}

export type InternalEmailResult =
  | { handled: false; delivered: false; error?: undefined }
  | { handled: true; delivered: true; destination: "creator" | "admin" | "business"; conversationId?: string }
  | { handled: true; delivered: false; error: "internal_recipient_not_found" | "internal_recipient_ambiguous" | "internal_address_send_only" }

function mailDomain() {
  return (process.env.MAIL_FROM_DOMAIN || "").trim().toLowerCase().replace(/^@/, "")
}

export function isPlatformEmailAddress(value: unknown): boolean {
  const address = String(value || "").trim().toLowerCase()
  const domain = mailDomain()
  if (!domain || !/^[^\s@]+@[^\s@]+$/.test(address)) return false
  return address.slice(address.lastIndexOf("@") + 1) === domain
}

export function stripInternalOpenPixel(html: string): string {
  return String(html || "").replace(/<img\b[^>]*\bsrc\s*=\s*(["'])[^"']*\/t\/open\.gif\?tid=[^"']*\1[^>]*>/gi, "")
}

function makeCreatorReplyToken() {
  return crypto.randomBytes(8).toString("hex")
}

function preview(value: string) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180)
}

function usableAttachments(attachments: InternalAttachment[] = []) {
  return attachments
    .filter((attachment) => attachment?.filename && attachment.gridfsId)
    .map((attachment) => ({
      filename: String(attachment.filename).slice(0, 200),
      size: Math.max(0, Number(attachment.size) || 0),
      contentType: String(attachment.contentType || "application/octet-stream").slice(0, 120),
      gridfsId: attachment.gridfsId instanceof mongoose.Types.ObjectId
        ? attachment.gridfsId
        : new mongoose.Types.ObjectId(String(attachment.gridfsId)),
    }))
}

/**
 * Delivers an email addressed to the configured platform domain into the
 * matching product inbox. Internal-domain addresses never fall back to the
 * external provider, even when the alias is unknown or disabled.
 */
export async function deliverInternalEmail(input: InternalEmailInput): Promise<InternalEmailResult> {
  const toAddress = String(input.toAddress || "").trim().toLowerCase()
  if (!isPlatformEmailAddress(toAddress)) return { handled: false, delivered: false }

  const localPart = toAddress.slice(0, toAddress.lastIndexOf("@"))
  if (["noreply", "no-reply", "postmaster", "abuse", "mailer-daemon"].includes(localPart)
    || /^(?:creator-|company-|business-)/i.test(localPart)) {
    return { handled: true, delivered: false, error: "internal_address_send_only" }
  }

  const [matchingUsers, adminMailbox, businessMailbox] = await Promise.all([
    User.find({ $or: [{ username: localPart }, { reservedPlatformEmailHandles: localPart }, { email: toAddress }] }).select({ _id: 1, username: 1, email: 1, role: 1 }).lean() as any,
    AdminEmailMailbox.findOne({ localPart, isActive: true }).select({ _id: 1, localPart: 1 }).lean() as any,
    BusinessMailbox.findOne({ address: toAddress, isActive: true }).select({ _id: 1, workspaceId: 1, address: 1 }).lean() as any,
  ])
  const businessWorkspace = businessMailbox
    ? await BusinessWorkspace.findOne({ _id: businessMailbox.workspaceId, status: "active" }).select({ _id: 1, name: 1, ownerUserId: 1 }).lean() as any
    : null
  // Business platform accounts receive internal mail through their workspace
  // mailbox, not through the Creator inbox associated with ordinary users.
  const creators = matchingUsers.filter((user: any) => user.role !== "Business")
  const creatorOwnerOfBusinessMailbox = Boolean(
    businessWorkspace && creators.some((creator: any) => String(creator._id) === String(businessWorkspace.ownerUserId)),
  )
  const destinations = [
    ...(creatorOwnerOfBusinessMailbox ? [] : creators.map((creator: any) => ({ type: "creator" as const, value: creator }))),
    ...(adminMailbox ? [{ type: "admin" as const, value: adminMailbox }] : []),
    ...(businessMailbox && businessWorkspace ? [{ type: "business" as const, value: businessMailbox, workspace: businessWorkspace }] : []),
  ]
  if (destinations.length === 0) return { handled: true, delivered: false, error: "internal_recipient_not_found" }
  if (destinations.length > 1) return { handled: true, delivered: false, error: "internal_recipient_ambiguous" }

  const existing = await Promise.all([
    Message.exists({ internalDeliveryId: input.deliveryId }),
    AdminEmailMessage.exists({ internalDeliveryId: input.deliveryId }),
    BusinessMessage.exists({ internalDeliveryId: input.deliveryId }),
  ])
  if (existing.some(Boolean)) {
    const destination = destinations[0]
    return {
      handled: true,
      delivered: true,
      destination: destination.type,
      ...(destination.type === "creator" ? {} : {}),
    }
  }

  const now = new Date()
  const fromAddress = String(input.fromAddress || "").trim().toLowerCase()
  const fromName = String(input.fromName || "").trim().slice(0, 160)
  const subject = String(input.subject || "(no subject)").trim().slice(0, 300) || "(no subject)"
  const html = stripInternalOpenPixel(String(input.html || ""))
  const text = String(input.text || "")
  const attachments = usableAttachments(input.attachments)
  const destination = destinations[0]

  try {
    if (destination.type === "creator") {
      let conversation: any = await Conversation.findOne({
        userId: destination.value._id,
        brandEmail: fromAddress,
        deletedAt: null,
      }).sort({ lastMessageAt: -1 })
      if (!conversation) {
        const domain = mailDomain()
        const token = makeCreatorReplyToken()
        conversation = await Conversation.create({
          userId: destination.value._id,
          brandId: null,
          brandEmail: fromAddress,
          replyAddress: `creator-${token}@${domain}`,
          replyToken: token,
          subject,
          lastMessageAt: now,
          status: "open",
          followupIndex: 0,
          followupMax: 0,
        })
      }
      await Message.create({
        conversationId: conversation._id,
        userId: destination.value._id,
        direction: "inbound",
        fromAddress,
        fromName,
        toAddress,
        subject,
        html,
        text,
        provider: "internal",
        status: "received",
        inReplyTo: input.inReplyTo || null,
        references: input.references || null,
        internalDeliveryId: input.deliveryId,
        countsTowardEmailQuota: false,
        attachments,
      })
      await Conversation.updateOne({ _id: conversation._id }, {
        $set: {
          lastMessageAt: now,
          subject,
          status: "open",
          ...(attachments.length ? { hasAttachments: true } : {}),
        },
        $inc: { unreadCount: 1 },
      })
      void invalidateInboxSummary(String(destination.value._id))
      return { handled: true, delivered: true, destination: "creator", conversationId: String(conversation._id) }
    }

    if (destination.type === "admin") {
      const threadId = getAdminEmailThreadId(destination.value._id, fromAddress)
      await AdminEmailMessage.create({
        mailboxId: destination.value._id,
        threadId,
        direction: "inbound",
        fromAddress,
        fromName,
        toAddress,
        subject,
        html,
        text,
        provider: "internal",
        status: "received",
        receivedAt: now,
        inReplyTo: input.inReplyTo || null,
        references: input.references || null,
        internalDeliveryId: input.deliveryId,
        attachments,
      })
      return { handled: true, delivered: true, destination: "admin" }
    }

    let conversation: any = await BusinessConversation.findOne({
      workspaceId: destination.workspace._id,
      mailboxId: destination.value._id,
      contactEmail: fromAddress,
      status: { $ne: "trash" },
    }).sort({ lastMessageAt: -1 })
    if (!conversation) {
      const sentFromTeamMailbox = await BusinessMailbox.exists({ workspaceId: destination.workspace._id, address: fromAddress })
      const teamCategory = sentFromTeamMailbox
        ? await ensureBusinessTeamInboxCategory(destination.workspace._id)
        : null
      conversation = await BusinessConversation.create({
        workspaceId: destination.workspace._id,
        mailboxId: destination.value._id,
        replyToken: crypto.randomBytes(10).toString("hex"),
        contactEmail: fromAddress,
        contactName: fromName,
        subject,
        lastMessageAt: now,
        lastDirection: "inbound",
        lastPreview: preview(text || html),
        unreadCount: 0,
        status: "open",
        ...(teamCategory ? { categoryId: teamCategory._id } : {}),
      })
    }
    await BusinessMessage.create({
      workspaceId: destination.workspace._id,
      mailboxId: destination.value._id,
      conversationId: conversation._id,
      direction: "inbound",
      fromAddress,
      fromName,
      toAddress,
      subject,
      html,
      text,
      provider: "internal",
      status: "received",
      inReplyTo: input.inReplyTo || null,
      references: input.references || null,
      internalDeliveryId: input.deliveryId,
      attachments,
    })
    await BusinessConversation.updateOne({ _id: conversation._id, workspaceId: destination.workspace._id }, {
      $set: {
        lastMessageAt: now,
        lastDirection: "inbound",
        lastPreview: preview(text || html),
        subject,
        status: "open",
        ...(fromName ? { contactName: fromName } : {}),
      },
      $inc: { unreadCount: 1 },
    })
    return { handled: true, delivered: true, destination: "business", conversationId: String(conversation._id) }
  } catch (error: any) {
    if (error?.code === 11000) {
      const duplicates = await Promise.all([
        Message.exists({ internalDeliveryId: input.deliveryId }),
        AdminEmailMessage.exists({ internalDeliveryId: input.deliveryId }),
        BusinessMessage.exists({ internalDeliveryId: input.deliveryId }),
      ])
      if (duplicates.some(Boolean)) {
        return { handled: true, delivered: true, destination: destination.type }
      }
    }
    throw error
  }
}
