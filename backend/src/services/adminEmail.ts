import { AdminEmailMailbox } from "../models/adminEmail.js"
import crypto from "crypto"

export function getMailDomain(): string {
  return (process.env.MAIL_FROM_DOMAIN || "").trim().toLowerCase().replace(/^@/, "")
}

export function getNoReplyAddress(): string {
  const domain = getMailDomain() || "wecollably.com"
  return `noreply@${domain}`
}

/** Stable conversation identity for a mailbox and the person on the other side. */
export function getAdminEmailThreadId(mailboxId: unknown, contactEmail: unknown): string {
  const mailbox = String(mailboxId || "").trim()
  const contact = String(contactEmail || "").trim().toLowerCase()
  return crypto.createHash("sha256").update(`${mailbox}:${contact}`).digest("hex").slice(0, 32)
}

export function getAdminEmailThreadReplyAddress(threadId: string): string {
  const domain = getMailDomain() || "wecollably.com"
  return `company-${threadId}@${domain}`
}

/** Impede que um admin salve um remetente externo ou um alias não cadastrado. */
export async function resolveAdminSenderAddress(raw?: unknown): Promise<string> {
  const domain = getMailDomain()
  if (!domain) throw new Error("MAIL_FROM_DOMAIN not configured")
  const fallback = `noreply@${domain}`
  const address = String(raw || fallback).trim().toLowerCase()
  if (address === fallback) return fallback
  const match = address.match(/^([a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?)@([^@]+)$/)
  if (!match || match[2] !== domain || match[1] === "noreply") {
    throw new Error("invalid_sender_address")
  }
  const mailbox = await AdminEmailMailbox.findOne({ localPart: match[1], isActive: true }).select("_id").lean()
  if (!mailbox) throw new Error("sender_address_not_registered")
  return address
}

export async function getAdminSenderName(address: string): Promise<string> {
  if (address.toLowerCase() === getNoReplyAddress()) return "WeCollably"
  const localPart = address.split("@")[0]?.toLowerCase()
  if (!localPart) return "WeCollably"
  const mailbox: any = await AdminEmailMailbox.findOne({ localPart }).select("displayName").lean()
  return String(mailbox?.displayName || "WeCollably")
}

export function serializeAdminMailbox(mailbox: any) {
  const domain = getMailDomain()
  return {
    id: String(mailbox._id),
    localPart: mailbox.localPart,
    address: `${mailbox.localPart}@${domain}`,
    displayName: mailbox.displayName || "WeCollably",
    isActive: mailbox.isActive !== false,
    createdAt: mailbox.createdAt,
    updatedAt: mailbox.updatedAt,
  }
}
