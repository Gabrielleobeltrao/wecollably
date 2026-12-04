import type { Request, Response } from "express"
import { randomBytes } from "node:crypto"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { auth } from "../lib/auth.js"
import { AdminEmailMailbox } from "../models/adminEmail.js"
import { BusinessConversation } from "../models/businessConversation.js"
import { BusinessInboxCategory } from "../models/businessInboxCategory.js"
import { BusinessInvitation } from "../models/businessInvitation.js"
import { BusinessMembership, resolveBusinessAccessPermissions, type BusinessAccessPermissions, type BusinessMailboxPermission } from "../models/businessMembership.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessMessage } from "../models/businessMessage.js"
import { BUSINESS_CATEGORIES, BusinessWorkspace } from "../models/businessWorkspace.js"
import { Brand } from "../models/brand.js"
import { ensurePlatformEmailUsername, makeUniqueUsername, slugifyToUsername } from "../lib/username.js"
import { hashBusinessInvitationToken } from "../lib/businessInvitation.js"
import { getMailDomain } from "../services/adminEmail.js"
import { getMailer } from "../services/mailer/index.js"
import { sendSystemEmail } from "../services/mailer/system.js"
import { deliverInternalEmail, isPlatformEmailAddress } from "../services/internalEmail.js"
import { getAttachmentInfo, openDownloadStream } from "../services/attachmentStorage.js"
import { processImageUpload } from "../services/imageUpload.js"
import { PUBLIC_CREATOR_ROLES, serializePublicCreatorProfile } from "./creatorProfile.controller.js"
import { businessCanAccessMailbox, businessCanManageMailbox, businessCanSendFromMailbox } from "../middleware/requireBusiness.js"
import { syncWorkspaceBrand } from "../services/businessBrandSync.js"

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const INVITABLE_ROLES = ["admin", "sender", "viewer"] as const
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ALIAS_PATTERN = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/
const RESERVED_ALIASES = new Set(["noreply", "no-reply", "postmaster", "abuse", "mailer-daemon"])
const CREATOR_DIRECTORY_PLATFORMS = [
  { id: "instagram", visibilityKey: "showInstagram" },
  { id: "tiktok", visibilityKey: "showTikTok" },
  { id: "youtube", visibilityKey: "showYouTube" },
] as const

function currentUserId(req: Request) {
  return String(req.user?._id || "")
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char))
}

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase()
}

function emailNamePart(value: unknown, maxLength: number) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, maxLength)
}

function businessLoginCandidates(firstName: string, lastName: string, businessName: string) {
  const first = emailNamePart(firstName, 16)
  const last = emailNamePart(lastName, 15)
  const business = emailNamePart(businessName, 24)
  if (!first || !last || !business) throw new Error("business_member_name_invalid")

  const candidates = [`${first}.${business}`, `${first}.${last}.${business}`, `${first}${last[0]}.${business}`]
  for (let suffix = 2; suffix <= 100; suffix += 1) {
    candidates.push(`${first}${suffix}.${last}.${business}`)
  }
  return [...new Set(candidates)]
}

async function businessLoginCandidateAvailability(localParts: string[], domain: string) {
  const addresses = localParts.map((localPart) => `${localPart}@${domain}`)
  const [users, pendingInvites, adminMailboxes, businessMailboxes] = await Promise.all([
    User.find({ $or: [{ email: { $in: addresses } }, { username: { $in: localParts } }] }).select("email username").lean() as any,
    BusinessInvitation.distinct("email", { email: { $in: addresses }, status: "pending", expiresAt: { $gt: new Date() } }),
    AdminEmailMailbox.distinct("localPart", { localPart: { $in: localParts } }),
    BusinessMailbox.distinct("address", { address: { $in: addresses } }),
  ])
  const usedAddresses = new Set<string>([
    ...users.map((user: any) => normalizeEmail(user.email)),
    ...pendingInvites.map((email: unknown) => normalizeEmail(email)),
    ...businessMailboxes.map((email: unknown) => normalizeEmail(email)),
  ])
  const usedLocalParts = new Set<string>([
    ...users.map((user: any) => String(user.username || "").toLowerCase()),
    ...adminMailboxes.map((localPart: unknown) => String(localPart || "").toLowerCase()),
  ])
  return new Map(localParts.map((localPart, index) => [localPart, !usedAddresses.has(addresses[index]) && !usedLocalParts.has(localPart)]))
}

async function listAvailableBusinessLoginEmails(firstName: string, lastName: string, businessName: string, domain: string) {
  const candidates = businessLoginCandidates(firstName, lastName, businessName)
  const available = await businessLoginCandidateAvailability(candidates, domain)
  return candidates.filter((localPart) => available.get(localPart)).slice(0, 4).map((localPart) => `${localPart}@${domain}`)
}

async function allocateBusinessLoginEmail(firstName: string, lastName: string, businessName: string, domain: string, requestedEmail?: unknown) {
  const candidates = businessLoginCandidates(firstName, lastName, businessName)
  if (requestedEmail !== undefined) {
    const email = normalizeEmail(requestedEmail)
    const localPart = email.endsWith(`@${domain}`) ? email.slice(0, -(domain.length + 1)) : ""
    if (!localPart || !candidates.includes(localPart)) throw new Error("business_member_login_email_invalid")
    const availability = await businessLoginCandidateAvailability([localPart], domain)
    if (!availability.get(localPart)) throw new Error("business_member_login_email_unavailable")
    return email
  }
  const available = await listAvailableBusinessLoginEmails(firstName, lastName, businessName, domain)
  if (!available.length) throw new Error("business_member_login_email_unavailable")
  return available[0]
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function safeTextHtml(value: string) {
  return `<div style="font-family:Arial,sans-serif;white-space:pre-wrap;line-height:1.6">${escapeHtml(value)}</div>`
}

function sanitizeBusinessEmailHtml(value: unknown) {
  return String(value || "")
    .slice(0, 100_000)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\s*(script|iframe|object|embed|form|input|button|textarea|select|option|svg|math|video|audio|source|meta|base|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|iframe|object|embed|form|input|button|textarea|select|option|svg|math|video|audio|source|meta|base|link)\b[^>]*\/?\s*>/gi, "")
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+(href|src|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript|file|data):[^"']*\2/gi, " $1=$2#$2")
    .replace(/url\(\s*(['"]?)\s*(?:javascript|vbscript|file|data):[^)]*\)/gi, "none")
}

function businessHtmlToText(value: string) {
  return value
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/(p|div|li|h[1-6]|tr)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function serializeBusinessDirectoryCreator(user: any) {
  const domain = getMailDomain()
  return {
    ...serializePublicCreatorProfile(user),
    platformEmail: user.username && domain ? `${String(user.username).toLowerCase()}@${domain}` : "",
  }
}

function publicCreatorPlatformQuery(
  platform: typeof CREATOR_DIRECTORY_PLATFORMS[number]["id"],
  metricField: string,
  metricRange: Record<string, number> = {},
) {
  const visibilityKey = CREATOR_DIRECTORY_PLATFORMS.find((item) => item.id === platform)!.visibilityKey
  const clauses: any[] = [
    { [`socialAccounts.${platform}.handle`]: { $type: "string", $ne: "" } },
    { $or: [
      { "publicProfile.socialVisibilityConfigured": { $ne: true } },
      { [`publicProfile.${visibilityKey}`]: true },
    ] },
  ]
  if (Object.keys(metricRange).length) clauses.push({ [`socialAccounts.${platform}.${metricField}`]: metricRange })
  return { $and: clauses }
}

function messagePreview(value: string) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180)
}

function serializeBusinessMessage(message: any) {
  return {
    id: String(message._id), direction: message.direction, fromAddress: message.fromAddress,
    fromName: message.fromName || "", toAddress: message.toAddress, subject: message.subject || "",
    html: message.html || "", text: message.text || "", status: message.status,
    sentAt: message.createdAt, messageId: message.messageId || null,
    attachments: Array.isArray(message.attachments) ? message.attachments.map((attachment: any, index: number) => ({
      filename: attachment.filename,
      size: attachment.size || 0,
      contentType: attachment.contentType || "application/octet-stream",
      downloadIndex: index,
      downloadable: !!attachment.gridfsId,
    })) : [],
  }
}

function serializeBusinessConversation(conversation: any, contactPhotoUrl: string | null = null) {
  return {
    id: String(conversation._id), mailboxId: String(conversation.mailboxId),
    contactEmail: conversation.contactEmail, contactName: conversation.contactName || "",
    subject: conversation.subject || "", lastMessageAt: conversation.lastMessageAt,
    lastDirection: conversation.lastDirection, lastPreview: conversation.lastPreview || "",
    unreadCount: Number(conversation.unreadCount || 0), status: conversation.status,
    categoryId: conversation.categoryId ? String(conversation.categoryId) : null,
    contactPhotoUrl,
  }
}

async function getBusinessContactPhotoUrls(emails: Array<unknown>) {
  const normalized = [...new Set(emails.map((email) => normalizeEmail(email)).filter(Boolean))]
  const domain = getMailDomain().toLowerCase()
  const usernames = normalized
    .filter((email) => domain && email.endsWith(`@${domain}`))
    .map((email) => email.slice(0, email.lastIndexOf("@")))
  if (!normalized.length) return new Map<string, string>()
  const users = await User.find({
    role: { $in: [...PUBLIC_CREATOR_ROLES] },
    $or: [
      ...(normalized.length ? [{ email: { $in: normalized } }] : []),
      ...(usernames.length ? [{ username: { $in: usernames } }] : []),
    ],
  }).select("email username profilePhotoMime publicProfile.slug updatedAt").lean() as any[]
  const result = new Map<string, string>()
  for (const user of users) {
    if (!user.profilePhotoMime) continue
    const slug = String(user.publicProfile?.slug || user.username || "").trim().toLowerCase()
    if (!slug) continue
    const url = `/user/public-profile/${encodeURIComponent(slug)}/photo?v=${encodeURIComponent(String(user.updatedAt?.getTime?.() || Date.now()))}`
    if (user.email) result.set(normalizeEmail(user.email), url)
    if (user.username && domain) result.set(`${String(user.username).toLowerCase()}@${domain}`, url)
  }
  return result
}

function serializeBusinessInboxCategory(category: any) {
  return {
    id: String(category._id), name: category.name, color: category.color,
    icon: category.icon || "tag",
  }
}

function makeWorkspaceSlug(value: string) {
  const base = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "business"
  return `${base}-${randomBytes(3).toString("hex")}`
}

function serializeWorkspace(workspace: any) {
  const workspaceId = String(workspace._id)
  const version = encodeURIComponent(String(workspace.updatedAt?.getTime?.() || Date.now()))
  return {
    id: workspaceId,
    name: workspace.name,
    slug: workspace.slug,
    description: workspace.description || "",
    category: BUSINESS_CATEGORIES.includes(workspace.category) ? workspace.category : "Other",
    categories: Array.isArray(workspace.categories)
      ? [...new Set(workspace.categories.filter((value: unknown): value is string => typeof value === "string" && (BUSINESS_CATEGORIES as readonly string[]).includes(value)))].slice(0, 2)
      : [],
    tags: Array.isArray(workspace.tags) ? workspace.tags : [],
    website: workspace.website || "",
    contactEmail: workspace.contactEmail || "",
    contactEmailVisible: workspace.contactEmailVisible !== false,
    city: workspace.city || "",
    country: workspace.country || "",
    bannerUrl: workspace.hasBanner ? `/business/public/workspaces/${workspaceId}/banner?v=${version}` : "",
    logoUrl: workspace.hasLogo ? `/business/public/workspaces/${workspaceId}/logo?v=${version}` : workspace.logoUrl || "",
    contacts: (workspace.contacts || []).map((contact: any) => ({
      id: String(contact._id), name: contact.name || "", email: contact.email || "", visible: contact.visible !== false,
    })),
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  }
}

function serializeMailbox(mailbox: any) {
  return {
    id: String(mailbox._id), localPart: mailbox.localPart, address: mailbox.address,
    displayName: mailbox.displayName || "", isPrimary: mailbox.isPrimary === true,
    isActive: mailbox.isActive !== false, createdAt: mailbox.createdAt,
  }
}

function memberMailboxIds(req: Request): string[] | null {
  if (["owner", "admin"].includes(String(req.businessMembership?.role))) return null
  return resolveBusinessAccessPermissions(req.businessMembership).mailboxIds
}

async function businessOverview(req: Request) {
  const workspace: any = req.businessWorkspace
  const membership: any = req.businessMembership
  const [memberships, invitations] = await Promise.all([
    BusinessMembership.find({ workspaceId: workspace._id, status: "active" }).sort({ role: 1, createdAt: 1 }).lean(),
    BusinessInvitation.find({ workspaceId: workspace._id, status: "pending", expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean(),
  ])
  const users = await User.find({ _id: { $in: memberships.map((item: any) => item.userId) } })
    .select("firstName lastName name email username role").lean() as any[]
  const userById = new Map(users.map((user: any) => [String(user._id), user]))
  const fromUser = req.user as any
  const domain = getMailDomain()
  const permissions = resolveBusinessAccessPermissions(membership)
  const mayManage = ["owner", "admin"].includes(String(membership.role))
  // Every Business team account owns an internal inbox, even when its address
  // is hidden from the public Creator directory. Backfill older memberships
  // while preserving mailboxes intentionally archived.
  if (domain) {
    await Promise.all(memberships.map(async (item: any) => {
      if (String(item.userId) === String(workspace.ownerUserId)) return
      const user: any = userById.get(String(item.userId))
      const address = normalizeEmail(user?.email)
      if (!address.endsWith(`@${domain.toLowerCase()}`)) return
      try {
        await ensureBusinessTeamMailbox(workspace, item.userId, String(workspace.ownerUserId), { reactivate: false })
      } catch (error) {
        console.error("[businessOverview] could not ensure team inbox mailbox:", error)
      }
    }))
  }

  // Keep archived addresses visible so their inbox history is still reachable.
  const mailboxes = await BusinessMailbox.find({ workspaceId: workspace._id }).sort({ isActive: -1, isPrimary: -1, createdAt: 1 }).lean()
  const visibleMailboxes = mayManage || (permissions.canReadInbox && permissions.mailboxIds === null)
    ? mailboxes
    : permissions.canReadInbox
      ? mailboxes.filter((item: any) => permissions.mailboxIds?.includes(String(item._id)))
      : []

  return {
    workspace: serializeWorkspace(workspace),
    membership: {
      userId: currentUserId(req), role: membership.role, permissions,
      firstName: String(fromUser?.firstName || fromUser?.name || "").trim().split(/\s+/)[0] || "",
    },
    team: mayManage ? memberships.map((item: any) => {
      const user = userById.get(String(item.userId)) || {}
      // The workspace creator remains Owner even if an older/manual membership
      // record has a stale role. This matches the authority enforced in the
      // business middleware and keeps the UI consistent with backend access.
      const role = String(item.userId) === String(workspace.ownerUserId) ? "owner" : item.role
      return {
        userId: String(item.userId), role, permissions: resolveBusinessAccessPermissions({ ...item, role }), status: item.status,
        showEmailToCreators: item.showEmailToCreators === true,
        name: [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.name || "Business team member",
        email: user.email || "", platformEmail: user.role === "Business" && domain && String(user.email || "").toLowerCase().endsWith(`@${domain}`)
          ? user.email
          : user.username && domain ? `${user.username}@${domain}` : "",
        joinedAt: item.joinedAt || item.createdAt,
      }
    }) : [],
    invitations: mayManage ? invitations.map((item: any) => ({
      id: String(item._id), email: item.email, recoveryEmail: item.recoveryEmail || "",
      firstName: item.firstName || "", lastName: item.lastName || "", role: item.role,
      permissions: resolveBusinessAccessPermissions({ role: item.role, permissions: item.permissions }),
      showEmailToCreators: item.showEmailToCreators === true,
      expiresAt: item.expiresAt, createdAt: item.createdAt,
    })) : [],
    mailboxes: visibleMailboxes.map(serializeMailbox),
    platformEmail: fromUser?.role === "Business" && domain && normalizeEmail(fromUser?.email).endsWith(`@${domain}`)
      ? normalizeEmail(fromUser.email)
      : fromUser?.username && domain ? `${fromUser.username}@${domain}` : "",
    mailDomain: domain,
  }
}

function normalizeContacts(raw: unknown, primaryEmail: unknown) {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw) || raw.length > 30) throw new Error("contacts_invalid")
  const seen = new Set([normalizeEmail(primaryEmail)])
  const contacts: Array<{ name: string; email: string; visible: boolean }> = []
  for (const item of raw as any[]) {
    const name = String(item?.name || "").trim().slice(0, 120)
    const email = normalizeEmail(item?.email)
    if (!name || !EMAIL_PATTERN.test(email)) throw new Error("contact_invalid")
    if (seen.has(email)) continue
    seen.add(email)
    contacts.push({ name, email, visible: item?.visible !== false })
  }
  return contacts
}

function normalizeBusinessPermissions(raw: any, role: string, workspaceId: unknown): BusinessAccessPermissions {
  if (!raw || typeof raw !== "object") throw new Error("business_permissions_required")
  if (role === "admin") return { canReadInbox: true, canManageInbox: true, canSendEmail: true, canSearchCreators: true, mailboxIds: null }

  if (Array.isArray(raw.mailboxPermissions)) {
    if (raw.mailboxPermissions.length > 100) throw new Error("business_mailbox_access_invalid")
    const permissionsByMailbox = new Map<string, BusinessMailboxPermission>()
    for (const item of raw.mailboxPermissions) {
      const mailboxId = String(item?.mailboxId || "")
      if (!mongoose.isValidObjectId(mailboxId)) throw new Error("business_mailbox_id_invalid")
      if (permissionsByMailbox.has(mailboxId)) throw new Error("business_mailbox_access_invalid")
      const canReadInbox = item?.canReadInbox === true
      const canManageInbox = item?.canManageInbox === true
      const canSendEmail = item?.canSendEmail === true
      if ((canManageInbox || canSendEmail) && !canReadInbox) throw new Error("inbox_read_required_for_manage_or_send")
      permissionsByMailbox.set(mailboxId, { mailboxId, canReadInbox, canManageInbox, canSendEmail })
    }
    const mailboxPermissions = [...permissionsByMailbox.values()]
    const mailboxIds = mailboxPermissions.filter((item) => item.canReadInbox).map((item) => item.mailboxId)
    return {
      canReadInbox: mailboxPermissions.some((item) => item.canReadInbox),
      canManageInbox: mailboxPermissions.some((item) => item.canManageInbox),
      canSendEmail: mailboxPermissions.some((item) => item.canSendEmail),
      canSearchCreators: raw.canSearchCreators === true,
      mailboxIds,
      mailboxPermissions,
    }
  }

  const canReadInbox = raw.canReadInbox === true
  const canManageInbox = raw.canManageInbox === true
  const canSendEmail = raw.canSendEmail === true
  const canSearchCreators = raw.canSearchCreators === true
  if ((canManageInbox || canSendEmail) && !canReadInbox) throw new Error("inbox_read_required_for_manage_or_send")
  let mailboxIds: string[] | null
  if (raw.mailboxIds === null) mailboxIds = null
  else if (Array.isArray(raw.mailboxIds) && raw.mailboxIds.length <= 100) {
    mailboxIds = [...new Set<string>((raw.mailboxIds as unknown[]).map((id) => String(id)))]
    if (mailboxIds.some((id) => !mongoose.isValidObjectId(id))) throw new Error("business_mailbox_id_invalid")
  } else throw new Error("business_mailbox_access_invalid")
  if (!canReadInbox) mailboxIds = []
  return { canReadInbox, canManageInbox, canSendEmail, canSearchCreators, mailboxIds }
}

async function validateWorkspaceMailboxIds(workspaceId: unknown, mailboxIds: string[] | null) {
  if (mailboxIds === null || mailboxIds.length === 0) return true
  const count = await BusinessMailbox.countDocuments({ workspaceId, _id: { $in: mailboxIds } })
  return count === mailboxIds.length
}

async function validateWorkspaceMailboxPermissions(workspaceId: unknown, permissions: BusinessAccessPermissions) {
  if (!permissions.mailboxPermissions) return validateWorkspaceMailboxIds(workspaceId, permissions.mailboxIds)
  const ids = permissions.mailboxPermissions.map((permission) => permission.mailboxId)
  if (ids.length === 0) return true
  const count = await BusinessMailbox.countDocuments({ workspaceId, _id: { $in: ids } })
  return count === ids.length
}

async function ensureBusinessTeamMailbox(
  workspace: any,
  memberUserId: string,
  createdByUserId: string,
  { reactivate = true }: { reactivate?: boolean } = {},
) {
  const user: any = await User.findById(memberUserId).select("email firstName lastName").lean()
  if (!user) throw new Error("business_member_not_found")
  const domain = getMailDomain() || "wecollably.com"
  const address = normalizeEmail(user.email)
  if (!EMAIL_PATTERN.test(address) || !address.endsWith(`@${domain}`)) {
    throw new Error("business_member_platform_email_required")
  }
  const localPart = address.slice(0, address.lastIndexOf("@"))
  const existing: any = await BusinessMailbox.findOne({ address }).lean()
  if (existing) {
    if (String(existing.workspaceId) !== String(workspace._id)) throw new Error("business_member_mailbox_conflict")
    if (existing.isActive || !reactivate) return existing
    const reactivated = await BusinessMailbox.findOneAndUpdate(
      { _id: existing._id, workspaceId: workspace._id },
      { $set: { isActive: true } },
      { new: true },
    )
    if (reactivated) return reactivated
  }

  try {
    return await BusinessMailbox.create({
      workspaceId: workspace._id,
      localPart,
      address,
      displayName: [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || workspace.name,
      isPrimary: false,
      isActive: true,
      createdByUserId,
    })
  } catch (error: any) {
    if (error?.code !== 11000) throw error
    const raced: any = await BusinessMailbox.findOne({ address }).lean()
    if (raced && String(raced.workspaceId) === String(workspace._id)) {
      if (raced.isActive) return raced
      const reactivated = await BusinessMailbox.findOneAndUpdate(
        { _id: raced._id, workspaceId: workspace._id },
        { $set: { isActive: true } },
        { new: true },
      )
      if (reactivated) return reactivated
    }
    throw new Error("business_member_mailbox_conflict")
  }
}

async function sendBusinessTeamPasswordSetup(userEmail: string) {
  const result = await auth.api.requestPasswordReset({
    body: { email: userEmail, redirectTo: `${String(process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "")}/reset-password?business=1` },
    headers: { origin: String(process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "") },
  })
  return result.status === true
}

export async function createBusinessTeamMember(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const creatorId = currentUserId(req)
  const firstName = String(req.body?.firstName || "").trim().slice(0, 80)
  const lastName = String(req.body?.lastName || "").trim().slice(0, 80)
  const recoveryEmail = normalizeEmail(req.body?.recoveryEmail)
  const role = String(req.body?.role || "sender")
  const showEmailToCreators = req.body?.showEmailToCreators === true

  if (firstName.length < 2 || lastName.length < 2) return res.status(400).json({ error: "business_member_first_and_last_name_required" })
  if (req.body?.showEmailToCreators !== undefined && typeof req.body.showEmailToCreators !== "boolean") {
    return res.status(400).json({ error: "business_member_creator_email_visibility_invalid" })
  }
  const domain = getMailDomain() || "wecollably.com"
  if (!EMAIL_PATTERN.test(recoveryEmail) || recoveryEmail.endsWith(`@${domain}`)) {
    return res.status(400).json({ error: "external_recovery_email_required" })
  }
  if (!(INVITABLE_ROLES as readonly string[]).includes(role)) return res.status(400).json({ error: "business_member_role_invalid" })

  let permissions: BusinessAccessPermissions
  try { permissions = normalizeBusinessPermissions(req.body?.permissions, role, workspace._id) }
  catch (error: any) { return res.status(400).json({ error: error?.message || "business_permissions_invalid" }) }
  if (!await validateWorkspaceMailboxPermissions(workspace._id, permissions)) {
    return res.status(400).json({ error: "business_mailbox_access_invalid" })
  }

  let loginEmail: string
  try { loginEmail = await allocateBusinessLoginEmail(firstName, lastName, workspace.name, domain, req.body?.loginEmail) }
  catch (error: any) {
    if (error?.message === "business_member_name_invalid") return res.status(400).json({ error: error.message })
    if (error?.message === "business_member_login_email_invalid") return res.status(400).json({ error: error.message })
    return res.status(409).json({ error: error?.message || "business_member_login_email_unavailable" })
  }

  const authContext = await auth.$context
  let createdUserId = ""
  let membershipCreated = false
  try {
    const username = await makeUniqueUsername(slugifyToUsername(firstName, lastName, loginEmail.split("@")[0]))
    const temporaryPassword = randomBytes(48).toString("base64url")
    const passwordHash = await authContext.password.hash(temporaryPassword)
    const createdUser: any = await authContext.internalAdapter.createUser({
      name: `${firstName} ${lastName}`.trim(),
      email: loginEmail,
      emailVerified: false,
      firstName,
      lastName,
      recoveryEmail,
      role: "Business",
      username,
    }, { method: "email-password" })
    createdUserId = String(createdUser.id || createdUser._id || "")
    if (!createdUserId) throw new Error("business_member_account_creation_failed")

    await authContext.internalAdapter.createAccount({
      accountId: createdUserId,
      userId: createdUserId,
      providerId: "credential",
      password: passwordHash,
    })
    await BusinessMembership.create({
      workspaceId: workspace._id,
      userId: createdUserId,
      role,
      permissions,
      showEmailToCreators,
      status: "active",
      invitedByUserId: creatorId,
      joinedAt: new Date(),
    })
    membershipCreated = true
    // The internal team inbox exists independently from public Creator visibility.
    await ensureBusinessTeamMailbox(workspace, createdUserId, creatorId)
    await syncWorkspaceBrand(workspace)

    let setupEmailSent = false
    try { setupEmailSent = await sendBusinessTeamPasswordSetup(loginEmail) }
    catch (error: any) { console.error("[createBusinessTeamMember] password setup email could not be sent:", error?.message || error) }

    return res.status(201).json({
      member: { userId: createdUserId, name: `${firstName} ${lastName}`.trim(), platformEmail: loginEmail, recoveryEmail },
      setupEmailSent,
    })
  } catch (error: any) {
    if (membershipCreated && createdUserId) await BusinessMembership.deleteOne({ workspaceId: workspace._id, userId: createdUserId }).catch(() => {})
    if (createdUserId) {
      await BusinessMailbox.deleteOne({ workspaceId: workspace._id, address: loginEmail, isPrimary: false }).catch(() => {})
      await authContext.internalAdapter.deleteAccounts(createdUserId).catch(() => {})
      await authContext.internalAdapter.deleteUser(createdUserId).catch(() => {})
      await syncWorkspaceBrand(workspace).catch(() => {})
    }
    if (error?.code === 11000 || /already exists|duplicate/i.test(String(error?.message || ""))) {
      return res.status(409).json({ error: "business_member_login_email_unavailable" })
    }
    console.error("[createBusinessTeamMember] account provisioning failed:", error?.message || error)
    return res.status(500).json({ error: error?.message || "business_member_account_creation_failed" })
  }
}

export async function listBusinessTeamLoginOptions(req: Request, res: Response) {
  const firstName = String(req.body?.firstName || "").trim().slice(0, 80)
  const lastName = String(req.body?.lastName || "").trim().slice(0, 80)
  if (firstName.length < 2 || lastName.length < 2) {
    return res.status(400).json({ error: "business_member_first_and_last_name_required" })
  }
  const domain = getMailDomain() || "wecollably.com"
  try {
    const options = await listAvailableBusinessLoginEmails(firstName, lastName, String(req.businessWorkspace?.name || ""), domain)
    return res.json({ options })
  } catch (error: any) {
    if (error?.message === "business_member_name_invalid") return res.status(400).json({ error: error.message })
    console.error("[listBusinessTeamLoginOptions] error:", error?.message || error)
    return res.status(500).json({ error: "business_team_login_options_failed" })
  }
}

export async function resendBusinessTeamSetupEmail(req: Request, res: Response) {
  const userId = String(req.params.userId || "")
  const membership = await BusinessMembership.findOne({ workspaceId: req.businessWorkspace?._id, userId, status: "active" }).select("userId").lean()
  if (!membership) return res.status(404).json({ error: "business_member_not_found" })
  const user: any = await User.findById(userId).select("email role +recoveryEmail").lean()
  if (!user || user.role !== "Business" || !user.recoveryEmail) return res.status(404).json({ error: "business_member_recovery_email_not_found" })
  try {
    const emailSent = await sendBusinessTeamPasswordSetup(String(user.email))
    return res.json({ ok: true, emailSent, recoveryEmail: user.recoveryEmail })
  } catch (error: any) {
    console.error("[resendBusinessTeamSetupEmail] setup email could not be sent:", error?.message || error)
    return res.status(502).json({ error: "business_team_setup_email_failed" })
  }
}

export async function createBusinessWorkspace(req: Request, res: Response) {
  const user = req.user as any
  const userId = currentUserId(req)
  if (!userId || !user) return res.status(401).json({ error: "unauthorized" })
  if (user.role === "Adm") return res.status(403).json({ error: "business_workspace_not_available_for_admin" })

  const name = String(req.body?.name || "").trim().slice(0, 120)
  const contactEmail = normalizeEmail(req.body?.contactEmail || user.email)
  const domain = getMailDomain()
  if (!domain) return res.status(503).json({ error: "business_mail_domain_not_configured" })
  if (name.length < 2) return res.status(400).json({ error: "business_name_required" })
  if (!EMAIL_PATTERN.test(contactEmail)) return res.status(400).json({ error: "valid_business_contact_email_required" })

  const membershipAlreadyExists = await BusinessMembership.exists({ userId, status: "active" })
  if (membershipAlreadyExists) return res.status(409).json({ error: "business_workspace_already_exists" })

  let platformUsername = String(user.username || "").trim().toLowerCase()
  try {
    if (!platformUsername) platformUsername = await ensurePlatformEmailUsername(user)
  } catch (error: any) {
    console.error("[createBusinessWorkspace] platform email setup failed:", error?.message || error)
    return res.status(503).json({ error: "business_platform_email_setup_failed" })
  }

  let workspace: any
  const previousRole = user.role
  let roleWasChanged = false
  try {
    workspace = await BusinessWorkspace.create({
      name,
      slug: makeWorkspaceSlug(name),
      contactEmail,
      category: "Other",
      categories: ["Other"],
      ownerUserId: userId,
    })
    await BusinessMembership.create({ workspaceId: workspace._id, userId, role: "owner", status: "active" })

    if (!platformUsername) throw new Error("platform_email_username_missing")
    user.username = platformUsername
    await BusinessMailbox.create({
      workspaceId: workspace._id,
      localPart: platformUsername,
      address: `${platformUsername}@${domain}`,
      displayName: name,
      isPrimary: true,
      createdByUserId: userId,
    })

    // Business signup is a separate account type. Ordinary Creator signups
    // and invited Creator teammates keep their existing role and features.
    const roleUpdate = await User.updateOne({ _id: user._id }, { $set: { role: "Business" } })
    if (roleUpdate.matchedCount !== 1) throw new Error("business_owner_user_not_found")
    roleWasChanged = true
    user.role = "Business"

    const membership = await BusinessMembership.findOne({ workspaceId: workspace._id, userId, status: "active" })
    req.businessWorkspace = workspace
    req.businessMembership = membership
    await syncWorkspaceBrand(workspace)
    return res.status(201).json(await businessOverview(req))
  } catch (error: any) {
    if (roleWasChanged) await User.updateOne({ _id: user._id }, { $set: { role: previousRole } }).catch(() => {})
    if (workspace?._id) {
      await Promise.all([
        BusinessMailbox.deleteMany({ workspaceId: workspace._id }),
        BusinessMembership.deleteMany({ workspaceId: workspace._id }),
        BusinessWorkspace.deleteOne({ _id: workspace._id }),
        Brand.deleteOne({ _id: workspace._id, sourceWorkspaceId: workspace._id }),
      ]).catch(() => {})
    }
    if (error?.code === 11000) return res.status(409).json({ error: "business_workspace_conflict" })
    if (error?.message === "platform_email_username_missing") return res.status(503).json({ error: "business_platform_email_setup_failed" })
    console.error("[createBusinessWorkspace] error:", error)
    return res.status(500).json({ error: "could_not_create_business_workspace" })
  }
}

export async function getMyBusinessWorkspace(req: Request, res: Response) {
  return res.json(await businessOverview(req))
}

export async function getBusinessDashboardStats(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const allowedMailboxIds = memberMailboxIds(req)
  const mailboxScope = allowedMailboxIds === null
    ? {}
    : { mailboxId: { $in: allowedMailboxIds.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id)) } }
  const messageScope = { workspaceId, ...mailboxScope }
  const conversationScope = { workspaceId, ...mailboxScope }
  const firstDate = new Date("9999-12-31T23:59:59.999Z")
  const zeroDate = new Date(0)

  const [emailsReceived, contactEmails, conversationStats] = await Promise.all([
    BusinessMessage.countDocuments({ ...messageScope, direction: "inbound" }),
    BusinessConversation.distinct("contactEmail", conversationScope),
    BusinessMessage.aggregate([
      { $match: messageScope },
      { $group: {
        _id: "$conversationId",
        inboundCount: { $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] } },
        firstInboundAt: { $min: { $cond: [{ $eq: ["$direction", "inbound"] }, "$createdAt", firstDate] } },
        lastOutboundAt: { $max: { $cond: [{ $eq: ["$direction", "outbound"] }, "$createdAt", zeroDate] } },
      } },
      { $match: { inboundCount: { $gt: 0 } } },
      { $group: {
        _id: null,
        inboundConversations: { $sum: 1 },
        repliedConversations: { $sum: { $cond: [{ $gt: ["$lastOutboundAt", "$firstInboundAt"] }, 1, 0] } },
      } },
    ]),
  ])

  const inboundConversations = Number(conversationStats[0]?.inboundConversations || 0)
  const repliedConversations = Number(conversationStats[0]?.repliedConversations || 0)
  return res.json({
    emailsReceived,
    contacts: contactEmails.length,
    inboundConversations,
    repliedConversations,
    responseRate: inboundConversations ? Math.round((repliedConversations / inboundConversations) * 1000) / 10 : null,
    scope: allowedMailboxIds === null ? "all" : "assigned",
  })
}

export async function listBusinessCreators(req: Request, res: Response) {
  try {
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1))
    const limit = Math.min(30, Math.max(1, Math.floor(Number(req.query.limit) || 12)))
    const search = String(req.query.q || "").trim().slice(0, 100)
    const region = String(req.query.region || "").trim().slice(0, 100)
    const platformParam = String(req.query.platform || "all").trim().toLowerCase()
    const platform = CREATOR_DIRECTORY_PLATFORMS.some((item) => item.id === platformParam)
      ? platformParam as typeof CREATOR_DIRECTORY_PLATFORMS[number]["id"]
      : "all"
    const metricParam = String(req.query.metric || "audience").trim()
    const metricFields: Record<string, string> = {
      audience: "followers",
      mediaCount: "mediaCount",
      avgViews: "avgViews",
      engagementRate: "engagementRate",
      avgLikes: "avgLikes",
      avgComments: "avgComments",
    }
    if (!Object.prototype.hasOwnProperty.call(metricFields, metricParam)) {
      return res.status(400).json({ error: "invalid_creator_metric" })
    }
    const metricField = metricFields[metricParam]
    const parseMetricBound = (value: unknown) => {
      if (value === undefined || String(value).trim() === "") return null
      const parsed = Number(value)
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : Number.NaN
    }
    const minMetric = parseMetricBound(req.query.minMetric ?? (metricParam === "audience" ? req.query.minFollowers : undefined))
    const maxMetric = parseMetricBound(req.query.maxMetric ?? (metricParam === "audience" ? req.query.maxFollowers : undefined))
    if (Number.isNaN(minMetric) || Number.isNaN(maxMetric)) {
      return res.status(400).json({ error: "invalid_metric_range" })
    }
    if (minMetric !== null && maxMetric !== null && maxMetric < minMetric) {
      return res.status(400).json({ error: "invalid_metric_range" })
    }
    const requestedNiches = String(req.query.niches || "").split(",")
      .map((value) => value.trim().slice(0, 80)).filter(Boolean).slice(0, 20)
    const filter: any = { role: { $in: PUBLIC_CREATOR_ROLES } }
    const clauses: any[] = []

    if (search) {
      const terms = search.split(/\s+/).filter(Boolean).slice(0, 6)
      for (const term of terms) {
        const matcher = new RegExp(escapeRegex(term), "i")
        clauses.push({ $or: [
          { firstName: matcher },
          { lastName: matcher },
          { username: matcher },
          { "creatorProfile.niche": matcher },
          ...CREATOR_DIRECTORY_PLATFORMS.map(({ id, visibilityKey }) => ({
            $and: [
              { [`socialAccounts.${id}.handle`]: matcher },
              { $or: [
                { "publicProfile.socialVisibilityConfigured": { $ne: true } },
                { [`publicProfile.${visibilityKey}`]: true },
              ] },
            ],
          })),
        ] })
      }
    }

    if (requestedNiches.length) {
      clauses.push({ $or: requestedNiches.map((niche) => ({ "creatorProfile.niche": { $regex: escapeRegex(niche), $options: "i" } })) })
    }

    if (region) {
      const matcher = { $regex: escapeRegex(region), $options: "i" }
      clauses.push({ $or: [
        { addresses: { $elemMatch: { showOnProfile: true, $or: [{ city: matcher }, { country: matcher }] } } },
        { $and: [
          { $or: [{ addresses: { $exists: false } }, { "addresses.0": { $exists: false } }] },
          { "publicProfile.showLocation": true },
          { $or: [{ city: matcher }, { country: matcher }] },
        ] },
      ] })
    }

    const metricRange: Record<string, number> = {}
    if (minMetric !== null) metricRange.$gte = minMetric
    if (maxMetric !== null) metricRange.$lte = maxMetric
    if (platform !== "all") {
      clauses.push(publicCreatorPlatformQuery(platform, metricField, metricRange))
    } else if (Object.keys(metricRange).length) {
      clauses.push({ $or: CREATOR_DIRECTORY_PLATFORMS.map(({ id }) => publicCreatorPlatformQuery(id, metricField, metricRange)) })
    }
    if (clauses.length) filter.$and = clauses

    const projection = [
      "firstName", "lastName", "username", "birthday", "city", "country", "addresses.city",
      "addresses.country", "addresses.showOnProfile", "creatorProfile.niche", "creatorProfile.bio",
      "creatorProfile.contentStyle", "creatorProfile.languages", "publicProfile", "plan", "profilePhotoMime",
      "updatedAt",
      "socialAccounts.instagram.handle", "socialAccounts.instagram.followers", "socialAccounts.instagram.avgViews",
      "socialAccounts.instagram.engagementRate", "socialAccounts.instagram.mediaCount", "socialAccounts.instagram.avgLikes",
      "socialAccounts.instagram.avgComments", "socialAccounts.instagram.topCountry", "socialAccounts.instagram.ageRange",
      "socialAccounts.instagram.genderSplit", "socialAccounts.instagram.accountType", "socialAccounts.instagram.bio",
      "socialAccounts.instagram.connected", "socialAccounts.instagram.platformVerified", "socialAccounts.instagram.source",
      "socialAccounts.tiktok.handle", "socialAccounts.tiktok.followers", "socialAccounts.tiktok.avgViews",
      "socialAccounts.tiktok.engagementRate", "socialAccounts.tiktok.mediaCount", "socialAccounts.tiktok.avgLikes",
      "socialAccounts.tiktok.avgComments", "socialAccounts.tiktok.topCountry", "socialAccounts.tiktok.ageRange",
      "socialAccounts.tiktok.genderSplit", "socialAccounts.tiktok.accountType", "socialAccounts.tiktok.bio",
      "socialAccounts.tiktok.connected", "socialAccounts.tiktok.platformVerified", "socialAccounts.tiktok.source",
      "socialAccounts.youtube.handle", "socialAccounts.youtube.followers", "socialAccounts.youtube.avgViews",
      "socialAccounts.youtube.engagementRate", "socialAccounts.youtube.mediaCount", "socialAccounts.youtube.avgLikes",
      "socialAccounts.youtube.avgComments", "socialAccounts.youtube.topCountry", "socialAccounts.youtube.ageRange",
      "socialAccounts.youtube.genderSplit", "socialAccounts.youtube.accountType", "socialAccounts.youtube.bio",
      "socialAccounts.youtube.connected", "socialAccounts.youtube.platformVerified", "socialAccounts.youtube.source",
    ].join(" ")

    const [users, total, storedNiches] = await Promise.all([
      User.find(filter)
        .select(projection)
        .sort({ firstName: 1, lastName: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean() as any,
      User.countDocuments(filter),
      User.distinct("creatorProfile.niche", { role: { $in: [...PUBLIC_CREATOR_ROLES] } }),
    ])

    const niches = [...new Set((storedNiches as unknown[]).flatMap((value) => String(value || "").split(",").map((item) => item.trim()).filter(Boolean)))].sort((a, b) => a.localeCompare(b))

    return res.json({
      creators: users.map(serializeBusinessDirectoryCreator),
      niches,
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
    })
  } catch (error) {
    console.error("listBusinessCreators error:", error)
    return res.status(500).json({ error: "could_not_load_creator_directory" })
  }
}

export async function updateBusinessWorkspace(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const patch: Record<string, unknown> = {}
  const body = req.body || {}
  if (body.name !== undefined) {
    const value = String(body.name || "").trim().slice(0, 120)
    if (value.length < 2) return res.status(400).json({ error: "business_name_required" })
    patch.name = value
  }
  if (body.description !== undefined) patch.description = String(body.description || "").trim().slice(0, 3000)
  if (body.categories !== undefined) {
    if (!Array.isArray(body.categories) || body.categories.length !== 2 || body.categories.some((value: unknown) => typeof value !== "string" || !(BUSINESS_CATEGORIES as readonly string[]).includes(value)) || new Set(body.categories).size !== 2) {
      return res.status(400).json({ error: "business_categories_must_select_two_distinct_categories" })
    }
    patch.categories = body.categories
    patch.category = body.categories[0]
  }
  if (body.category !== undefined) {
    const value = String(body.category || "").trim()
    if (!(BUSINESS_CATEGORIES as readonly string[]).includes(value)) return res.status(400).json({ error: "business_category_invalid" })
    if (body.categories === undefined) {
      const currentCategories = Array.isArray(workspace.categories) ? workspace.categories.filter((item: string) => (BUSINESS_CATEGORIES as readonly string[]).includes(item)) : []
      if (currentCategories.length === 2 && currentCategories[1] === value) return res.status(400).json({ error: "business_categories_must_be_distinct" })
      patch.category = value
      patch.categories = currentCategories.length === 2 ? [value, currentCategories[1]] : [value]
    }
  }
  if (body.website !== undefined) {
    const value = String(body.website || "").trim().slice(0, 500)
    if (value) {
      try { if (!["http:", "https:"].includes(new URL(value).protocol)) throw new Error() }
      catch { return res.status(400).json({ error: "invalid_website_url" }) }
    }
    patch.website = value
  }
  if (body.contactEmail !== undefined) {
    const value = normalizeEmail(body.contactEmail)
    if (!EMAIL_PATTERN.test(value)) return res.status(400).json({ error: "valid_business_contact_email_required" })
    patch.contactEmail = value
  }
  if (body.contactEmailVisible !== undefined) {
    if (typeof body.contactEmailVisible !== "boolean") return res.status(400).json({ error: "business_contact_visibility_invalid" })
    patch.contactEmailVisible = body.contactEmailVisible
  }
  if (body.city !== undefined) patch.city = String(body.city || "").trim().slice(0, 100)
  if (body.country !== undefined) patch.country = String(body.country || "").trim().slice(0, 100)
  if (body.logoUrl !== undefined) {
    const value = String(body.logoUrl || "").trim().slice(0, 1000)
    if (value) {
      try { if (!["http:", "https:"].includes(new URL(value).protocol)) throw new Error() }
      catch { return res.status(400).json({ error: "invalid_logo_url" }) }
    }
    patch.logoUrl = value
    patch.hasLogo = false
    patch.logoData = undefined
    patch.logoMime = null
  }
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags) || body.tags.length > 5 || body.tags.some((tag: unknown) => typeof tag !== "string")) {
      return res.status(400).json({ error: "business_tags_invalid" })
    }
    patch.tags = [...new Set(body.tags.map((tag: string) => tag.trim().slice(0, 40)).filter(Boolean))]
  }
  if (body.contacts !== undefined) {
    try { patch.contacts = normalizeContacts(body.contacts, body.contactEmail ?? workspace.contactEmail) }
    catch (error: any) { return res.status(400).json({ error: error?.message || "contacts_invalid" }) }
  }

  Object.assign(workspace, patch)
  await workspace.save()
  await syncWorkspaceBrand(workspace)
  req.businessWorkspace = workspace
  return res.json(await businessOverview(req))
}

export async function uploadBusinessWorkspaceLogo(req: Request, res: Response) {
  const file = req.file
  if (!file?.buffer) return res.status(400).json({ error: "business_logo_image_required" })
  try {
    const processed = await processImageUpload(file.buffer, file.mimetype)
    const workspace: any = req.businessWorkspace
    workspace.logoData = processed.buffer
    workspace.logoMime = processed.mime
    workspace.hasLogo = true
    await workspace.save()
    await syncWorkspaceBrand(workspace, { data: processed.buffer, mime: processed.mime })
    return res.json({ logoUrl: serializeWorkspace(workspace).logoUrl })
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || "business_logo_upload_failed" })
  }
}

export async function getBusinessWorkspaceLogo(req: Request, res: Response) {
  try {
    const workspace: any = await BusinessWorkspace.findOne({ _id: req.businessWorkspace?._id, status: "active" })
      .select("+logoData +logoMime")
      .lean()
    if (!workspace?.logoData || !workspace.hasLogo) return res.status(404).send("No business logo")

    const raw = workspace.logoData
    const image = Buffer.isBuffer(raw)
      ? raw
      : raw?.buffer && Buffer.isBuffer(raw.buffer)
        ? raw.buffer
        : Array.isArray(raw?.data)
          ? Buffer.from(raw.data)
          : Buffer.from(raw)
    res.setHeader("Content-Type", workspace.logoMime || "application/octet-stream")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Cache-Control", "private, max-age=3600")
    return res.status(200).end(image)
  } catch (error) {
    console.error("[getBusinessWorkspaceLogo] failed:", error)
    return res.status(500).send("Could not load business logo")
  }
}

export async function uploadBusinessWorkspaceBanner(req: Request, res: Response) {
  const file = req.file
  if (!file?.buffer) return res.status(400).json({ error: "business_banner_image_required" })
  try {
    const processed = await processImageUpload(file.buffer, file.mimetype)
    const workspace: any = req.businessWorkspace
    workspace.bannerData = processed.buffer
    workspace.bannerMime = processed.mime
    workspace.hasBanner = true
    await workspace.save()
    await syncWorkspaceBrand(workspace)
    return res.json({ bannerUrl: serializeWorkspace(workspace).bannerUrl })
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || "business_banner_upload_failed" })
  }
}

export async function getBusinessWorkspaceBanner(req: Request, res: Response) {
  try {
    const workspace: any = await BusinessWorkspace.findOne({ _id: req.businessWorkspace?._id, status: "active" })
      .select("+bannerData +bannerMime")
      .lean()
    if (!workspace?.bannerData || !workspace.hasBanner) return res.status(404).send("No business banner")

    const raw = workspace.bannerData
    const image = Buffer.isBuffer(raw)
      ? raw
      : raw?.buffer && Buffer.isBuffer(raw.buffer)
        ? raw.buffer
        : Array.isArray(raw?.data)
          ? Buffer.from(raw.data)
          : Buffer.from(raw)
    res.setHeader("Content-Type", workspace.bannerMime || "application/octet-stream")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Cache-Control", "private, max-age=3600")
    return res.status(200).end(image)
  } catch (error) {
    console.error("[getBusinessWorkspaceBanner] failed:", error)
    return res.status(500).send("Could not load business banner")
  }
}

async function getPublicBusinessImage(workspaceId: string, kind: "logo" | "banner", res: Response) {
  if (!mongoose.isValidObjectId(workspaceId)) return res.status(404).send("Business image not found")
  const dataField = kind === "logo" ? "logoData" : "bannerData"
  const mimeField = kind === "logo" ? "logoMime" : "bannerMime"
  const hasField = kind === "logo" ? "hasLogo" : "hasBanner"
  const workspace: any = await BusinessWorkspace.findOne({ _id: workspaceId, status: "active" })
    .select(`+${dataField} +${mimeField} ${hasField} ${kind === "logo" ? "logoUrl" : ""}`)
    .lean()
  if (!workspace || workspace[hasField] !== true) {
    if (kind === "logo" && workspace?.logoUrl && /^https:\/\//i.test(workspace.logoUrl)) return res.redirect(302, workspace.logoUrl)
    return res.status(404).send("Business image not found")
  }
  const raw = workspace[dataField]
  if (!raw) return res.status(404).send("Business image not found")
  const image = Buffer.isBuffer(raw)
    ? raw
    : raw?.buffer && Buffer.isBuffer(raw.buffer)
      ? raw.buffer
      : Array.isArray(raw?.data)
        ? Buffer.from(raw.data)
        : Buffer.from(raw)
  res.setHeader("Content-Type", workspace[mimeField] || "application/octet-stream")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "public, max-age=3600")
  return res.status(200).end(image)
}

export async function getPublicBusinessWorkspaceLogo(req: Request, res: Response) {
  try { return await getPublicBusinessImage(String(req.params.workspaceId || ""), "logo", res) }
  catch (error) { console.error("[getPublicBusinessWorkspaceLogo] failed:", error); return res.status(404).send("Business logo not found") }
}

export async function getPublicBusinessWorkspaceBanner(req: Request, res: Response) {
  try { return await getPublicBusinessImage(String(req.params.workspaceId || ""), "banner", res) }
  catch (error) { console.error("[getPublicBusinessWorkspaceBanner] failed:", error); return res.status(404).send("Business banner not found") }
}

export async function createBusinessMailbox(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const userId = currentUserId(req)
  const localPart = String(req.body?.localPart || "").trim().toLowerCase()
  const displayName = String(req.body?.displayName || workspace.name).trim().slice(0, 120)
  const domain = getMailDomain()
  if (!domain) return res.status(503).json({ error: "business_mail_domain_not_configured" })
  if (!ALIAS_PATTERN.test(localPart) || localPart.includes("..") || RESERVED_ALIASES.has(localPart)) {
    return res.status(400).json({ error: "business_email_address_invalid" })
  }

  const address = `${localPart}@${domain}`
  const [existingUser, existingAdminMailbox, existingBusinessMailbox] = await Promise.all([
    User.findOne({ username: localPart }).select("_id").lean(),
    AdminEmailMailbox.findOne({ localPart }).select("_id").lean(),
    BusinessMailbox.findOne({ address }).select("_id").lean(),
  ])
  // The owner’s pre-provisioned WeCollably address is already represented as
  // the default business mailbox; it cannot be claimed by another workspace.
  const isOwnAddress = String(req.user?.username || "").toLowerCase() === localPart
  if ((existingUser && !isOwnAddress) || existingAdminMailbox || existingBusinessMailbox) {
    return res.status(409).json({ error: "business_email_address_unavailable" })
  }

  try {
    const mailbox = await BusinessMailbox.create({
      workspaceId: workspace._id, localPart, address, displayName, isPrimary: false, createdByUserId: userId,
    })
    return res.status(201).json({ mailbox: serializeMailbox(mailbox) })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "business_email_address_unavailable" })
    console.error("[createBusinessMailbox] error:", error)
    return res.status(500).json({ error: "could_not_create_business_email_address" })
  }
}

export async function deleteBusinessMailbox(req: Request, res: Response) {
  const mailbox: any = await BusinessMailbox.findOne({ _id: req.params.mailboxId, workspaceId: req.businessWorkspace?._id })
  if (!mailbox) return res.status(404).json({ error: "business_email_address_not_found" })
  if (mailbox.isPrimary) return res.status(400).json({ error: "primary_business_email_address_protected" })
  mailbox.isActive = false
  await mailbox.save()
  return res.json({ ok: true })
}

export async function inviteBusinessMember(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const userId = currentUserId(req)
  const firstName = String(req.body?.firstName || "").trim().slice(0, 80)
  const lastName = String(req.body?.lastName || "").trim().slice(0, 80)
  const recoveryEmail = normalizeEmail(req.body?.recoveryEmail)
  const role = String(req.body?.role || "sender")
  if (req.body?.showEmailToCreators !== undefined && typeof req.body.showEmailToCreators !== "boolean") {
    return res.status(400).json({ error: "business_member_creator_email_visibility_invalid" })
  }
  const showEmailToCreators = req.body?.showEmailToCreators === true
  if (firstName.length < 2 || lastName.length < 2) return res.status(400).json({ error: "business_member_first_and_last_name_required" })
  const domain = getMailDomain() || "wecollably.com"
  if (!EMAIL_PATTERN.test(recoveryEmail) || recoveryEmail.endsWith(`@${domain}`)) {
    return res.status(400).json({ error: "external_recovery_email_required" })
  }
  let email: string
  try { email = await allocateBusinessLoginEmail(firstName, lastName, workspace.name, domain) }
  catch (error: any) {
    if (error?.message === "business_member_name_invalid") return res.status(400).json({ error: error.message })
    if (error?.message === "business_member_login_email_unavailable") return res.status(409).json({ error: error.message })
    throw error
  }
  if (!(INVITABLE_ROLES as readonly string[]).includes(role)) return res.status(400).json({ error: "business_invitation_role_invalid" })
  let permissions: BusinessAccessPermissions
  try { permissions = normalizeBusinessPermissions(req.body?.permissions, role, workspace._id) }
  catch (error: any) { return res.status(400).json({ error: error?.message || "business_permissions_invalid" }) }
  if (!await validateWorkspaceMailboxPermissions(workspace._id, permissions)) {
    return res.status(400).json({ error: "business_mailbox_access_invalid" })
  }

  const token = randomBytes(32).toString("base64url")
  const invite = await BusinessInvitation.create({
    workspaceId: workspace._id, firstName, lastName, email, recoveryEmail, role, permissions, showEmailToCreators,
    tokenHash: hashBusinessInvitationToken(token), invitedByUserId: userId,
    expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
  })
  const frontBase = String(process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "")
  const inviteUrl = `${frontBase}/business/register?invite=${encodeURIComponent(token)}`
  const safeName = escapeHtml(workspace.name)
  const safeUrl = escapeHtml(inviteUrl)
  const safeLoginEmail = escapeHtml(email)
  let emailSent = true
  try {
    await sendSystemEmail(recoveryEmail, `You're invited to ${workspace.name} on WeCollably`, `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;color:#2f2b54">
        <div style="font-size:24px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent">WeCollably for Business</div>
        <h1 style="font-size:22px;margin:28px 0 12px">Join ${safeName}</h1>
        <p style="font-size:14px;line-height:1.7;color:#615a8a">You were invited as a ${escapeHtml(role)}. Your WeCollably sign-in email will be <strong>${safeLoginEmail}</strong>. Accept the invitation to set a password and join the workspace.</p>
        <p style="margin:26px 0"><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);color:#fff;font-weight:700;text-decoration:none">Accept invitation</a></p>
        <p style="font-size:12px;line-height:1.6;color:#77718f">This invitation expires in 7 days. If you did not expect it, you can ignore this email.</p>
      </div>`)
  } catch (error) {
    emailSent = false
    console.error("[inviteBusinessMember] invitation email could not be sent:", error)
  }
  return res.status(201).json({
    invitation: {
      id: String(invite._id), firstName, lastName, email: invite.email, recoveryEmail,
      role: invite.role, permissions, showEmailToCreators, expiresAt: invite.expiresAt,
    },
    inviteUrl,
    emailSent,
  })
}

export async function getBusinessInvitation(req: Request, res: Response) {
  const token = String(req.params.token || "")
  if (token.length < 32 || token.length > 128) return res.status(400).json({ error: "business_invitation_invalid" })
  const invite: any = await BusinessInvitation.findOne({
    tokenHash: hashBusinessInvitationToken(token), status: "pending", expiresAt: { $gt: new Date() },
  }).lean()
  if (!invite) return res.status(404).json({ error: "business_invitation_expired_or_invalid" })
  const workspace: any = await BusinessWorkspace.findOne({ _id: invite.workspaceId, status: "active" }).select("name").lean()
  if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })
  return res.json({ invitation: {
    firstName: invite.firstName || "",
    lastName: invite.lastName || "",
    email: invite.email,
    platformLogin: normalizeEmail(invite.email).endsWith(`@${getMailDomain() || "wecollably.com"}`),
    workspaceName: workspace.name,
    expiresAt: invite.expiresAt,
  } })
}

export async function acceptBusinessInvitation(req: Request, res: Response) {
  const token = String(req.params.token || "")
  if (token.length < 32 || token.length > 128) return res.status(400).json({ error: "business_invitation_invalid" })
  const invite: any = await BusinessInvitation.findOne({
    tokenHash: hashBusinessInvitationToken(token), status: "pending", expiresAt: { $gt: new Date() },
  }).select("+tokenHash")
  if (!invite) return res.status(404).json({ error: "business_invitation_expired_or_invalid" })

  const user = req.user as any
  if (normalizeEmail(user?.email) !== invite.email) return res.status(403).json({ error: "business_invitation_email_mismatch" })
  const workspace = await BusinessWorkspace.findOne({ _id: invite.workspaceId, status: "active" })
  if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })
  const otherWorkspaceMembership = await BusinessMembership.exists({
    userId: currentUserId(req), status: "active", workspaceId: { $ne: invite.workspaceId },
  })
  if (otherWorkspaceMembership) return res.status(409).json({ error: "user_already_belongs_to_another_business_workspace" })
  const existingMembership = await BusinessMembership.exists({ userId: currentUserId(req), workspaceId: invite.workspaceId, status: "active" })
  if (existingMembership) return res.status(409).json({ error: "user_is_already_a_business_member" })

  const platformDomain = (getMailDomain() || "wecollably.com").toLowerCase()
  if (normalizeEmail(invite.email).endsWith(`@${platformDomain}`)) {
    try { await ensureBusinessTeamMailbox(workspace, currentUserId(req), invite.invitedByUserId) }
    catch (error: any) { return res.status(409).json({ error: error?.message || "business_member_mailbox_setup_failed" }) }
  }

  await BusinessMembership.updateOne(
    { workspaceId: invite.workspaceId, userId: currentUserId(req) },
    { $set: { role: invite.role, permissions: invite.permissions, showEmailToCreators: invite.showEmailToCreators === true, status: "active", invitedByUserId: invite.invitedByUserId, joinedAt: new Date() } },
    { upsert: true },
  )
  if (normalizeEmail(invite.email).endsWith(`@${getMailDomain() || "wecollably.com"}`)) {
    await User.updateOne({ _id: currentUserId(req) }, { $set: { role: "Business", recoveryEmail: invite.recoveryEmail || null } })
  }
  invite.status = "accepted"
  invite.acceptedByUserId = currentUserId(req)
  invite.acceptedAt = new Date()
  await invite.save()
  await syncWorkspaceBrand(workspace)
  return res.json({ ok: true, workspaceName: workspace.name })
}

export async function revokeBusinessInvitation(req: Request, res: Response) {
  const invite = await BusinessInvitation.findOneAndUpdate(
    { _id: req.params.invitationId, workspaceId: req.businessWorkspace?._id, status: "pending" },
    { $set: { status: "revoked" } }, { new: true },
  )
  if (!invite) return res.status(404).json({ error: "business_invitation_not_found" })
  return res.json({ ok: true })
}

export async function updateBusinessMemberRole(req: Request, res: Response) {
  const role = String(req.body?.role || "")
  if (!(INVITABLE_ROLES as readonly string[]).includes(role)) return res.status(400).json({ error: "business_member_role_invalid" })
  const member = await BusinessMembership.findOneAndUpdate(
    {
      workspaceId: req.businessWorkspace?._id,
      userId: { $eq: String(req.params.userId), $ne: String(req.businessWorkspace?.ownerUserId || "") },
      status: "active",
      role: { $ne: "owner" },
    },
    { $set: { role }, $unset: { permissions: 1 } }, { new: true },
  )
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  return res.json({ ok: true, role: member.role })
}

export async function updateBusinessMemberPermissions(req: Request, res: Response) {
  const role = String(req.body?.role || "sender")
  if (!(INVITABLE_ROLES as readonly string[]).includes(role)) return res.status(400).json({ error: "business_member_role_invalid" })
  let permissions: BusinessAccessPermissions
  try { permissions = normalizeBusinessPermissions(req.body?.permissions, role, req.businessWorkspace?._id) }
  catch (error: any) { return res.status(400).json({ error: error?.message || "business_permissions_invalid" }) }
  if (!await validateWorkspaceMailboxPermissions(req.businessWorkspace?._id, permissions)) {
    return res.status(400).json({ error: "business_mailbox_access_invalid" })
  }
  if (req.body?.showEmailToCreators !== undefined && typeof req.body.showEmailToCreators !== "boolean") {
    return res.status(400).json({ error: "business_member_creator_email_visibility_invalid" })
  }
  const member = await BusinessMembership.findOne({
    workspaceId: req.businessWorkspace?._id,
    userId: { $eq: String(req.params.userId), $ne: String(req.businessWorkspace?.ownerUserId || "") },
    status: "active",
    role: { $ne: "owner" },
  })
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  if (req.body?.showEmailToCreators === true) {
    try { await ensureBusinessTeamMailbox(req.businessWorkspace, member.userId, currentUserId(req)) }
    catch (error: any) { return res.status(409).json({ error: error?.message || "business_member_mailbox_setup_failed" }) }
  }
  member.role = role as any
  member.permissions = permissions
  if (typeof req.body?.showEmailToCreators === "boolean") member.showEmailToCreators = req.body.showEmailToCreators
  await member.save()
  await syncWorkspaceBrand(req.businessWorkspace)
  return res.json({ ok: true, permissions: resolveBusinessAccessPermissions(member) })
}

export async function updateBusinessMemberCreatorVisibility(req: Request, res: Response) {
  const visible = req.body?.visible
  if (typeof visible !== "boolean") return res.status(400).json({ error: "business_member_creator_email_visibility_invalid" })
  const member = await BusinessMembership.findOne({
    workspaceId: req.businessWorkspace?._id,
    userId: String(req.params.userId),
    status: "active",
  })
  if (!member) return res.status(404).json({ error: "business_member_not_found" })

  if (visible) {
    try { await ensureBusinessTeamMailbox(req.businessWorkspace, member.userId, currentUserId(req)) }
    catch (error: any) { return res.status(409).json({ error: error?.message || "business_member_mailbox_setup_failed" }) }
  }
  member.showEmailToCreators = visible
  await member.save()
  await syncWorkspaceBrand(req.businessWorkspace)
  return res.json({ ok: true, visible })
}

export async function removeBusinessMember(req: Request, res: Response) {
  const member = await BusinessMembership.findOne({
    workspaceId: req.businessWorkspace?._id,
    userId: { $eq: String(req.params.userId), $ne: String(req.businessWorkspace?.ownerUserId || "") },
    status: "active",
    role: { $ne: "owner" },
  })
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  member.status = "removed"
  await member.save()
  await syncWorkspaceBrand(req.businessWorkspace)
  return res.json({ ok: true })
}

export async function listBusinessConversations(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const mailboxId = String(req.query.mailboxId || "")
  const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1)
  const limit = Math.min(50, Math.max(10, Number.parseInt(String(req.query.limit || "25"), 10) || 25))
  const folder = String(req.query.folder || "inbox")
  const query: Record<string, any> = { workspaceId }
  const allowedMailboxIds = memberMailboxIds(req)
  if (mailboxId) {
    if (!mongoose.isValidObjectId(mailboxId)) return res.status(400).json({ error: "business_mailbox_id_invalid" })
    const mailboxExists = await BusinessMailbox.exists({ _id: mailboxId, workspaceId })
    if (!mailboxExists) return res.status(404).json({ error: "business_mailbox_not_found" })
    if (!businessCanAccessMailbox(req, mailboxId)) return res.status(403).json({ error: "business_mailbox_permission_required" })
    query.mailboxId = mailboxId
  } else if (allowedMailboxIds !== null) query.mailboxId = { $in: allowedMailboxIds.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id)) }
  if (folder === "inbox") query.status = "open"
  else if (folder === "archive") query.status = "archived"
  else if (folder === "trash") query.status = "trash"
  else if (folder !== "all") return res.status(400).json({ error: "business_inbox_folder_invalid" })
  const search = String(req.query.search || "").trim().slice(0, 120)
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i")
    query.$or = [{ contactEmail: regex }, { contactName: regex }, { subject: regex }, { lastPreview: regex }]
  }
  const categoryId = String(req.query.categoryId || "")
  if (categoryId) {
    if (!mongoose.isValidObjectId(categoryId)) return res.status(400).json({ error: "business_inbox_category_id_invalid" })
    const categoryExists = await BusinessInboxCategory.exists({ _id: categoryId, workspaceId })
    if (!categoryExists) return res.status(404).json({ error: "business_inbox_category_not_found" })
    query.categoryId = new mongoose.Types.ObjectId(categoryId)
  }
  const direction = String(req.query.direction || "")
  if (direction) {
    if (!["inbound", "outbound"].includes(direction)) return res.status(400).json({ error: "business_inbox_direction_invalid" })
    query.lastDirection = direction
  }
  if (req.query.unreadOnly === "true") query.unreadCount = { $gt: 0 }
  const sortBy = String(req.query.sortBy || "newest")
  if (!["newest", "oldest", "unread"].includes(sortBy)) return res.status(400).json({ error: "business_inbox_sort_invalid" })
  const sort: Record<string, 1 | -1> = sortBy === "oldest" ? { lastMessageAt: 1, _id: 1 } : sortBy === "unread" ? { unreadCount: -1, lastMessageAt: -1, _id: -1 } : { lastMessageAt: -1, _id: -1 }
  const baseScope: Record<string, any> = { workspaceId }
  if (mailboxId) baseScope.mailboxId = new mongoose.Types.ObjectId(mailboxId)
  else if (allowedMailboxIds !== null) baseScope.mailboxId = { $in: allowedMailboxIds.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id)) }
  const openScope = { ...baseScope, status: "open" }
  const [rows, total] = await Promise.all([
    BusinessConversation.find(query).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    BusinessConversation.countDocuments(query),
  ])
  const contactPhotos = await getBusinessContactPhotoUrls(rows.map((row: any) => row.contactEmail))
  const [inboxCount, archivedCount, trashCount, categoryRows] = await Promise.all([
    BusinessConversation.countDocuments(openScope),
    BusinessConversation.countDocuments({ ...baseScope, status: "archived" }),
    BusinessConversation.countDocuments({ ...baseScope, status: "trash" }),
    BusinessConversation.aggregate([
      { $match: openScope },
      { $group: { _id: "$categoryId", count: { $sum: 1 } } },
    ]),
  ])
  const categoryCounts = Object.fromEntries(categoryRows.filter((row: any) => row._id).map((row: any) => [String(row._id), row.count]))
  return res.json({
    data: rows.map((row: any) => serializeBusinessConversation(row, contactPhotos.get(normalizeEmail(row.contactEmail)) || null)), total, page, limit,
    pages: Math.max(1, Math.ceil(total / limit)),
    counts: { inbox: inboxCount, archive: archivedCount, trash: trashCount, categories: categoryCounts },
  })
}

export async function listBusinessInboxCategories(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const categories = await BusinessInboxCategory.find({ workspaceId }).sort({ name: 1 }).lean()
  return res.json({ categories: categories.map(serializeBusinessInboxCategory) })
}

export async function createBusinessInboxCategory(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const name = String(req.body?.name || "").trim().slice(0, 40)
  const color = String(req.body?.color || "#5e51a8").trim()
  const icon = String(req.body?.icon || "tag")
  if (!name) return res.status(400).json({ error: "business_inbox_category_name_required" })
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return res.status(400).json({ error: "business_inbox_category_color_invalid" })
  if (!["tag", "calendar", "gift", "briefcase"].includes(icon)) return res.status(400).json({ error: "business_inbox_category_icon_invalid" })
  try {
    const category = await BusinessInboxCategory.create({ workspaceId, name, normalizedName: name.toLowerCase(), color, icon })
    return res.status(201).json({ category: serializeBusinessInboxCategory(category) })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "business_inbox_category_name_exists" })
    throw error
  }
}

export async function updateBusinessInboxCategory(req: Request, res: Response) {
  const { categoryId } = req.params
  const workspaceId = req.businessWorkspace?._id
  if (!mongoose.isValidObjectId(categoryId)) return res.status(400).json({ error: "business_inbox_category_id_invalid" })
  const name = String(req.body?.name || "").trim().slice(0, 40)
  const color = String(req.body?.color || "").trim()
  const icon = String(req.body?.icon || "")
  if (!name) return res.status(400).json({ error: "business_inbox_category_name_required" })
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return res.status(400).json({ error: "business_inbox_category_color_invalid" })
  if (!["tag", "calendar", "gift", "briefcase"].includes(icon)) return res.status(400).json({ error: "business_inbox_category_icon_invalid" })
  try {
    const category = await BusinessInboxCategory.findOneAndUpdate(
      { _id: categoryId, workspaceId }, { $set: { name, normalizedName: name.toLowerCase(), color, icon } }, { new: true, runValidators: true },
    ).lean()
    if (!category) return res.status(404).json({ error: "business_inbox_category_not_found" })
    return res.json({ category: serializeBusinessInboxCategory(category) })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "business_inbox_category_name_exists" })
    throw error
  }
}

export async function deleteBusinessInboxCategory(req: Request, res: Response) {
  const { categoryId } = req.params
  const workspaceId = req.businessWorkspace?._id
  if (!mongoose.isValidObjectId(categoryId)) return res.status(400).json({ error: "business_inbox_category_id_invalid" })
  const category = await BusinessInboxCategory.findOneAndDelete({ _id: categoryId, workspaceId }).lean()
  if (!category) return res.status(404).json({ error: "business_inbox_category_not_found" })
  await BusinessConversation.updateMany({ workspaceId, categoryId: category._id }, { $set: { categoryId: null } })
  return res.json({ ok: true })
}

export async function bulkUpdateBusinessConversations(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : []
  const ids = [...new Set(rawIds.map((id: unknown) => String(id)))].slice(0, 100)
  const action = String(req.body?.action || "")
  if (!ids.length || ids.some((id) => !mongoose.isValidObjectId(id))) return res.status(400).json({ error: "business_inbox_conversation_ids_invalid" })
  if (!["archive", "trash", "restore", "category"].includes(action)) return res.status(400).json({ error: "business_inbox_bulk_action_invalid" })
  const patch: Record<string, unknown> = {}
  if (action === "archive") patch.status = "archived"
  if (action === "trash") patch.status = "trash"
  if (action === "restore") patch.status = "open"
  if (action === "category") {
    const categoryId = req.body?.categoryId == null ? null : String(req.body.categoryId)
    if (categoryId && !mongoose.isValidObjectId(categoryId)) return res.status(400).json({ error: "business_inbox_category_id_invalid" })
    if (categoryId && !await BusinessInboxCategory.exists({ _id: categoryId, workspaceId })) return res.status(404).json({ error: "business_inbox_category_not_found" })
    patch.categoryId = categoryId ? new mongoose.Types.ObjectId(categoryId) : null
  }
  const conversations = await BusinessConversation.find({ workspaceId, _id: { $in: ids } }).select("_id mailboxId").lean()
  if (conversations.length !== ids.length || conversations.some((conversation: any) => !businessCanManageMailbox(req, String(conversation.mailboxId)))) {
    return res.status(404).json({ error: "business_conversation_not_found" })
  }
  const result = await BusinessConversation.updateMany({ workspaceId, _id: { $in: ids } }, { $set: patch })
  return res.json({ ok: true, modifiedCount: result.modifiedCount })
}

export async function emptyBusinessInboxTrash(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const conversations = await BusinessConversation.find({ workspaceId, status: "trash" }).select("_id mailboxId").lean()
  const manageable = conversations.filter((conversation: any) => businessCanManageMailbox(req, String(conversation.mailboxId)))
  const ids = manageable.map((conversation: any) => conversation._id)
  if (!ids.length) return res.json({ ok: true, deletedCount: 0 })
  await BusinessMessage.deleteMany({ workspaceId, conversationId: { $in: ids } })
  const result = await BusinessConversation.deleteMany({ workspaceId, status: "trash", _id: { $in: ids } })
  return res.json({ ok: true, deletedCount: result.deletedCount || 0 })
}

export async function getBusinessConversation(req: Request, res: Response) {
  const { conversationId } = req.params
  if (!mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: "business_conversation_id_invalid" })
  const conversation: any = await BusinessConversation.findOne({ _id: conversationId, workspaceId: req.businessWorkspace?._id }).lean()
  if (!conversation) return res.status(404).json({ error: "business_conversation_not_found" })
  if (!businessCanAccessMailbox(req, String(conversation.mailboxId))) return res.status(404).json({ error: "business_conversation_not_found" })
  const contactPhotos = await getBusinessContactPhotoUrls([conversation.contactEmail])
  await BusinessConversation.updateOne({ _id: conversation._id, workspaceId: req.businessWorkspace?._id }, { $set: { unreadCount: 0 } })
  const messages = await BusinessMessage.find({ conversationId: conversation._id, workspaceId: req.businessWorkspace?._id }).sort({ createdAt: 1 }).lean()
  return res.json({ conversation: serializeBusinessConversation({ ...conversation, unreadCount: 0 }, contactPhotos.get(normalizeEmail(conversation.contactEmail)) || null), messages: messages.map(serializeBusinessMessage) })
}

export async function downloadBusinessAttachment(req: Request, res: Response) {
  const workspaceId = String(req.businessWorkspace?._id || "")
  if (!mongoose.isValidObjectId(req.params.messageId)) return res.status(400).json({ error: "business_message_id_invalid" })
  const index = Number(req.params.index)
  if (!Number.isInteger(index) || index < 0) return res.status(400).json({ error: "business_attachment_index_invalid" })
  const message: any = await BusinessMessage.findOne({ _id: req.params.messageId, workspaceId }).select({ attachments: 1, mailboxId: 1 }).lean()
  if (message && !businessCanAccessMailbox(req, String(message.mailboxId))) return res.status(404).json({ error: "business_attachment_not_found" })
  const attachment = message?.attachments?.[index]
  if (!attachment?.gridfsId) return res.status(404).json({ error: "business_attachment_not_found" })
  const info = await getAttachmentInfo(attachment.gridfsId)
  if (!info) return res.status(404).json({ error: "business_attachment_not_found" })
  res.setHeader("Content-Type", attachment.contentType || info.contentType)
  res.setHeader("Content-Length", String(info.length))
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(attachment.filename || info.filename)}"`)
  const stream = openDownloadStream(attachment.gridfsId)
  stream.on("error", () => { if (!res.headersSent) res.status(500).json({ error: "business_attachment_stream_failed" }) })
  stream.pipe(res)
}

async function sendBusinessMessage(req: Request, res: Response, replyToConversation?: any) {
  const workspace: any = req.businessWorkspace
  const workspaceId = workspace?._id
  const mailboxId = String(req.body?.mailboxId || replyToConversation?.mailboxId || "")
  if (!mongoose.isValidObjectId(mailboxId)) return res.status(400).json({ error: "business_mailbox_id_invalid" })
  const mailbox: any = await BusinessMailbox.findOne({ _id: mailboxId, workspaceId, isActive: true }).lean()
  if (!mailbox) return res.status(404).json({ error: "business_mailbox_not_found" })
  if (!businessCanSendFromMailbox(req, mailboxId)) return res.status(403).json({ error: "business_send_permission_required" })

  const to = normalizeEmail(replyToConversation?.contactEmail || req.body?.to)
  if (!EMAIL_PATTERN.test(to)) return res.status(400).json({ error: "business_recipient_email_invalid" })
  const subject = String(replyToConversation?.subject || req.body?.subject || "").trim().slice(0, 250)
  const submittedHtml = sanitizeBusinessEmailHtml(req.body?.html)
  const text = String(req.body?.text || businessHtmlToText(submittedHtml)).trim().slice(0, 20_000)
  const html = submittedHtml || safeTextHtml(text)
  if (!subject) return res.status(400).json({ error: "business_email_subject_required" })
  if (!text) return res.status(400).json({ error: "business_email_body_required" })
  const idempotencyKey = String(req.body?.idempotencyKey || "").trim().slice(0, 100)
  if (!/^[a-zA-Z0-9_-]{12,100}$/.test(idempotencyKey)) return res.status(400).json({ error: "business_email_idempotency_key_required" })

  const existing = await BusinessMessage.findOne({ workspaceId, idempotencyKey })
  if (existing && String(existing.mailboxId) !== String(mailbox._id)) {
    return res.status(409).json({ error: "business_email_idempotency_key_conflict" })
  }
  if (existing?.status === "sent" || existing?.status === "delivered") {
    return res.json({ ok: true, conversationId: String(existing.conversationId), message: serializeBusinessMessage(existing) })
  }
  if (existing && existing.status !== "failed") return res.status(409).json({ error: "business_email_send_in_progress" })

  let conversation: any = replyToConversation
  let createdConversation = false
  if (!conversation) {
    conversation = await BusinessConversation.findOne({ workspaceId, mailboxId: mailbox._id, contactEmail: to }).sort({ lastMessageAt: -1 })
    if (!conversation) {
      conversation = await BusinessConversation.create({
        workspaceId, mailboxId, contactEmail: to,
        replyToken: randomBytes(10).toString("hex"),
        contactName: String(req.body?.contactName || "").trim().slice(0, 120),
        subject, lastMessageAt: new Date(), lastDirection: "outbound", lastPreview: messagePreview(text),
        unreadCount: 0, status: "open",
      })
      createdConversation = true
    }
  }
  if (!conversation.replyToken) {
    conversation.replyToken = randomBytes(10).toString("hex")
    await conversation.save()
  }

  const userId = currentUserId(req)
  const latestMessage: any = await BusinessMessage.findOne({ conversationId: conversation._id }).sort({ createdAt: -1 }).lean()
  const references = [latestMessage?.references, latestMessage?.messageId].filter(Boolean).join(" ").trim() || undefined
  let message: any = existing
  if (message) {
    message.status = "queued"
    message.error = null
    message.sentByUserId = userId
    message.fromAddress = mailbox.address
    message.fromName = mailbox.displayName || workspace.name
    message.toAddress = to
    message.subject = subject
    message.text = text
    message.html = html
    message.inReplyTo = latestMessage?.messageId || null
    message.references = references || null
    message.conversationId = conversation._id
    message.mailboxId = mailbox._id
    await message.save()
  } else {
    try {
      message = await BusinessMessage.create({
        workspaceId, mailboxId: mailbox._id, conversationId: conversation._id, direction: "outbound",
        fromAddress: mailbox.address, fromName: mailbox.displayName || workspace.name, toAddress: to,
        subject, text, html, inReplyTo: latestMessage?.messageId || null,
        references: references || null, status: "queued", sentByUserId: userId, idempotencyKey,
      })
    } catch (error: any) {
      if (error?.code === 11000) {
        if (createdConversation) await BusinessConversation.deleteOne({ _id: conversation._id, workspaceId }).catch(() => {})
        return res.status(409).json({ error: "business_email_send_in_progress" })
      }
      throw error
    }
  }

  const domain = getMailDomain()
  if (!domain || !String(mailbox.address).endsWith(`@${domain}`)) {
    message.status = "failed"
    message.error = "business_mail_domain_not_configured"
    await message.save()
    return res.status(503).json({ error: "business_mail_domain_not_configured" })
  }
  try {
    if (isPlatformEmailAddress(to)) {
      const delivered = await deliverInternalEmail({
        deliveryId: `business:${String(message._id)}`,
        fromAddress: mailbox.address,
        fromName: mailbox.displayName || workspace.name,
        toAddress: to,
        subject,
        text,
        html: message.html,
        inReplyTo: message.inReplyTo || null,
        references: message.references || null,
        attachments: message.attachments || [],
      })
      if (!delivered.handled || !delivered.delivered) {
        message.status = "failed"
        message.provider = "internal"
        message.error = delivered.error || "internal_delivery_failed"
        await message.save()
        return res.status(delivered.error === "internal_recipient_not_found" ? 404 : 400).json({ error: message.error })
      }
      message.status = "sent"
      message.provider = "internal"
      message.providerMsgId = null
      message.error = null
    } else {
      const sent = await getMailer().send({
        from: { address: mailbox.address, name: mailbox.displayName || workspace.name },
        replyTo: `business-${conversation.replyToken}@${domain}`,
        to,
        subject,
        text,
        html: message.html,
        ...(message.inReplyTo ? { inReplyTo: message.inReplyTo } : {}),
        ...(message.references ? { references: message.references } : {}),
        idempotencyKey: `business-${String(message._id)}`,
        tags: { source: "business-inbox", workspaceId: String(workspaceId), conversationId: String(conversation._id) },
      })
      message.status = "sent"
      message.provider = "resend"
      message.providerMsgId = sent.providerMsgId || null
      message.error = null
    }
    await message.save()
    conversation.lastMessageAt = new Date()
    conversation.lastDirection = "outbound"
    conversation.lastPreview = messagePreview(text)
    conversation.subject = subject
    conversation.status = "open"
    await conversation.save()
    return res.json({ ok: true, conversationId: String(conversation._id), message: serializeBusinessMessage(message) })
  } catch (error: any) {
    message.status = "failed"
    message.error = String(error?.message || "business_email_send_failed").slice(0, 500)
    await message.save()
    return res.status(502).json({ error: "business_email_send_failed", detail: message.error })
  }
}

export async function sendBusinessEmail(req: Request, res: Response) {
  return sendBusinessMessage(req, res)
}

export async function replyBusinessConversation(req: Request, res: Response) {
  const { conversationId } = req.params
  if (!mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: "business_conversation_id_invalid" })
  const conversation: any = await BusinessConversation.findOne({ _id: conversationId, workspaceId: req.businessWorkspace?._id, status: { $ne: "trash" } })
  if (!conversation) return res.status(404).json({ error: "business_conversation_not_found" })
  if (!businessCanAccessMailbox(req, String(conversation.mailboxId))) return res.status(404).json({ error: "business_conversation_not_found" })
  return sendBusinessMessage(req, res, conversation)
}

export async function updateBusinessConversation(req: Request, res: Response) {
  const { conversationId } = req.params
  if (!mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: "business_conversation_id_invalid" })
  const patch: Record<string, unknown> = {}
  if (req.body?.status !== undefined) {
    const status = String(req.body.status)
    if (!["open", "archived", "trash"].includes(status)) return res.status(400).json({ error: "business_conversation_status_invalid" })
    patch.status = status
  }
  if (req.body?.read === true) patch.unreadCount = 0
  if (req.body?.categoryId !== undefined) {
    const categoryId = req.body.categoryId == null ? null : String(req.body.categoryId)
    if (categoryId && !mongoose.isValidObjectId(categoryId)) return res.status(400).json({ error: "business_inbox_category_id_invalid" })
    if (categoryId && !await BusinessInboxCategory.exists({ _id: categoryId, workspaceId: req.businessWorkspace?._id })) {
      return res.status(404).json({ error: "business_inbox_category_not_found" })
    }
    patch.categoryId = categoryId ? new mongoose.Types.ObjectId(categoryId) : null
  }
  const existing: any = await BusinessConversation.findOne({ _id: conversationId, workspaceId: req.businessWorkspace?._id }).select("mailboxId").lean()
  if (!existing || !businessCanManageMailbox(req, String(existing.mailboxId))) return res.status(404).json({ error: "business_conversation_not_found" })
  const conversation = await BusinessConversation.findOneAndUpdate(
    { _id: conversationId, workspaceId: req.businessWorkspace?._id, mailboxId: existing.mailboxId }, { $set: patch }, { new: true },
  ).lean()
  if (!conversation) return res.status(404).json({ error: "business_conversation_not_found" })
  return res.json({ conversation: serializeBusinessConversation(conversation) })
}
