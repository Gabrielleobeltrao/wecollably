import type { Request, Response } from "express"
import { createHash, randomBytes } from "node:crypto"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { auth } from "../lib/auth.js"
import { AdminEmailMailbox } from "../models/adminEmail.js"
import { BusinessConversation } from "../models/businessConversation.js"
import { BusinessCampaign } from "../models/businessCampaign.js"
import { BusinessCampaignApplication } from "../models/businessCampaignApplication.js"
import { BusinessCustomRole } from "../models/businessCustomRole.js"
import { BusinessInboxCategory } from "../models/businessInboxCategory.js"
import { BusinessInvitation } from "../models/businessInvitation.js"
import { BusinessMembership, EMPTY_BUSINESS_PERMISSIONS, resolveBusinessAccessPermissions, type BusinessAccessPermissions, type BusinessMailboxPermission } from "../models/businessMembership.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { TalentManager } from "../models/talentManager.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { BusinessMessage } from "../models/businessMessage.js"
import { EmailForm } from "../models/emailForm.js"
import { issueEmailFormLink, setEmailFormLinkDelivery } from "../services/emailForms.js"
import { BUSINESS_CATEGORIES, BusinessWorkspace } from "../models/businessWorkspace.js"
import { Brand } from "../models/brand.js"
import { ensurePlatformEmailUsername, makeUniqueUsername, slugifyToUsername } from "../lib/username.js"
import { hashBusinessInvitationToken } from "../lib/businessInvitation.js"
import { getMailDomain } from "../services/adminEmail.js"
import { getMailer } from "../services/mailer/index.js"
import { sendSystemEmail } from "../services/mailer/system.js"
import { deliverInternalEmail, isPlatformEmailAddress } from "../services/internalEmail.js"
import { ensureBusinessTeamInboxCategory } from "../services/businessInboxCategories.js"
import { getAttachmentInfo, openDownloadStream } from "../services/attachmentStorage.js"
import { processImageUpload } from "../services/imageUpload.js"
import { PUBLIC_CREATOR_ROLES, serializePublicCreatorProfile } from "./creatorProfile.controller.js"
import { businessCanAccessMailbox, businessCanManageMailbox, businessCanSendFromMailbox, businessHasPermission } from "../middleware/requireBusiness.js"
import { syncWorkspaceBrand } from "../services/businessBrandSync.js"
import { BRAND_DESCRIPTION_MAX_LENGTH } from "../lib/brandDescription.js"
import { hasActiveTalentUserEmailAccess } from "../services/emailQuotaUsage.js"

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const ASSIGNABLE_ROLES = ["admin", "sender", "viewer", "custom"] as const
const INVITABLE_ROLES = ASSIGNABLE_ROLES
const BUSINESS_PERMISSION_KEYS = [
  "canReadInbox", "canManageInbox", "canSendEmail", "canSearchCreators", "canEditBusinessProfile",
  "canManageCreatorVisibility", "canManageTeam", "canManageRoles",
  "canViewCampaigns", "canCreateCampaigns", "canManageCampaignApplications",
  "canManageCampaigns",
] as const
const FULL_BUSINESS_PERMISSIONS: BusinessAccessPermissions = {
  canReadInbox: true, canManageInbox: true, canSendEmail: true, canSearchCreators: true,
  canEditBusinessProfile: true, canManageCreatorVisibility: true, canManageTeam: true, canManageRoles: true,
  canViewCampaigns: true, canCreateCampaigns: true, canManageCampaignApplications: true,
  canManageCampaigns: true,
  mailboxIds: null,
}

type BusinessInboxCounts = { inbox: number; archive: number; trash: number; categories: Record<string, number> }
const BUSINESS_INBOX_COUNTS_TTL_MS = 15_000
const businessInboxCountsCache = new Map<string, { expiresAt: number; value: BusinessInboxCounts }>()
const businessInboxCountsInFlight = new Map<string, Promise<BusinessInboxCounts>>()

async function getCachedBusinessInboxCounts(cacheKey: string, baseScope: Record<string, any>): Promise<BusinessInboxCounts> {
  const cached = businessInboxCountsCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  const pending = businessInboxCountsInFlight.get(cacheKey)
  if (pending) return pending

  const openScope = { ...baseScope, status: "open" }
  const request = Promise.all([
    BusinessConversation.countDocuments(openScope),
    BusinessConversation.countDocuments({ ...baseScope, status: "archived" }),
    BusinessConversation.countDocuments({ ...baseScope, status: "trash" }),
    BusinessConversation.aggregate([
      { $match: openScope },
      { $group: { _id: "$categoryId", count: { $sum: 1 } } },
    ]),
  ]).then(([inbox, archive, trash, categoryRows]) => {
    const categories = Object.fromEntries((categoryRows as any[]).filter((row) => row._id).map((row) => [String(row._id), row.count]))
    const value = { inbox, archive, trash, categories }
    businessInboxCountsCache.set(cacheKey, { expiresAt: Date.now() + BUSINESS_INBOX_COUNTS_TTL_MS, value })
    return value
  }).finally(() => businessInboxCountsInFlight.delete(cacheKey))
  businessInboxCountsInFlight.set(cacheKey, request)
  return request
}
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
    User.find({ $or: [{ email: { $in: addresses } }, { username: { $in: localParts } }, { reservedPlatformEmailHandles: { $in: localParts } }] })
      .select("email username +reservedPlatformEmailHandles").lean() as any,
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
    ...users.flatMap((user: any) => Array.isArray(user.reservedPlatformEmailHandles) ? user.reservedPlatformEmailHandles.map((handle: unknown) => String(handle || "").toLowerCase()) : []),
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
    if (!localPart || (!candidates.includes(localPart) && !ALIAS_PATTERN.test(localPart)) || localPart.includes("..") || RESERVED_ALIASES.has(localPart)) {
      throw new Error("business_member_login_email_invalid")
    }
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

function serializeBusinessDirectoryCreator(user: any, talentAccess = false) {
  const domain = getMailDomain()
  return {
    ...serializePublicCreatorProfile(user, talentAccess),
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
    internalDeliveryId: message.internalDeliveryId || null,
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
    campaignApplicationIds: Array.isArray(conversation.campaignApplicationIds) ? conversation.campaignApplicationIds.map((id: unknown) => String(id)) : [],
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
    isSystem: category.systemKey === "team",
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
    directoryVisible: workspace.directoryVisible !== false,
    contactEmail: workspace.contactEmail || "",
    contactEmailVisible: workspace.contactEmailVisible !== false,
    city: workspace.city || "",
    country: workspace.country || "",
    bannerUrl: workspace.hasBanner ? `/business/public/workspaces/${workspaceId}/banner?v=${version}` : "",
    profileBannerUrl: workspace.hasBanner ? `/business/public/workspaces/${workspaceId}/banner?v=${version}` : "",
    cardBannerUrl: workspace.hasCardBanner ? `/business/public/workspaces/${workspaceId}/card-banner?v=${version}` : "",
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
    displayName: mailbox.displayName || "", mailboxType: mailbox.mailboxType || "custom", isPrimary: mailbox.isPrimary === true,
    isActive: mailbox.isActive !== false, isVisible: mailbox.isVisible !== false, createdAt: mailbox.createdAt,
  }
}

function serializeBusinessCustomRole(role: any) {
  return {
    id: String(role._id), name: role.name, description: role.description || "",
    permissions: resolveBusinessAccessPermissions({ role: "custom", permissions: role.permissions }),
    createdAt: role.createdAt, updatedAt: role.updatedAt,
  }
}

function permissionForMailbox(permissions: BusinessAccessPermissions, mailboxId: string): BusinessMailboxPermission {
  if (permissions.mailboxPermissions) {
    return permissions.mailboxPermissions.find((permission) => permission.mailboxId === mailboxId)
      || { mailboxId, canReadInbox: false, canManageInbox: false, canSendEmail: false }
  }
  const canReadInbox = permissions.canReadInbox && (permissions.mailboxIds === null || permissions.mailboxIds.includes(mailboxId))
  return {
    mailboxId,
    canReadInbox,
    canManageInbox: canReadInbox && permissions.canManageInbox,
    canSendEmail: canReadInbox && permissions.canSendEmail,
  }
}

function permissionsForBusinessOverview(
  permissions: BusinessAccessPermissions,
  mailboxes: any[],
  ownMailboxId: string | null,
): BusinessAccessPermissions {
  const mailboxPermissions = mailboxes.map((mailbox) => {
    const mailboxId = String(mailbox._id)
    const rolePermission = permissionForMailbox(permissions, mailboxId)
    return mailboxId === ownMailboxId ? { ...rolePermission, canReadInbox: true } : rolePermission
  })
  const readableMailboxIds = mailboxPermissions.filter((permission) => permission.canReadInbox).map((permission) => permission.mailboxId)
  return {
    ...permissions,
    canReadInbox: readableMailboxIds.length > 0,
    canManageInbox: mailboxPermissions.some((permission) => permission.canManageInbox),
    canSendEmail: mailboxPermissions.some((permission) => permission.canSendEmail),
    mailboxIds: readableMailboxIds,
    mailboxPermissions,
  }
}

function permissionOverridesDiffer(base: BusinessAccessPermissions, effective: BusinessAccessPermissions) {
  if (BUSINESS_PERMISSION_KEYS.some((key) => base[key] !== effective[key])) return true
  if (base.mailboxIds === null !== (effective.mailboxIds === null)) return true
  const ids = new Set([
    ...(base.mailboxIds || []), ...(effective.mailboxIds || []),
    ...(base.mailboxPermissions || []).map((item) => item.mailboxId),
    ...(effective.mailboxPermissions || []).map((item) => item.mailboxId),
  ])
  for (const id of ids) {
    const original = permissionForMailbox(base, id)
    const current = permissionForMailbox(effective, id)
    if (original.canReadInbox !== current.canReadInbox || original.canSendEmail !== current.canSendEmail || original.canManageInbox !== current.canManageInbox) return true
  }
  return false
}

function memberMailboxIds(req: Request): string[] | null {
  if (["owner", "admin"].includes(String(req.businessMembership?.role))) return null
  const permissions = resolveBusinessAccessPermissions(req.businessMembership)
  if (permissions.mailboxIds === null) return null
  const ownMailboxId = String(req.businessMembership?.ownMailboxId || "")
  return [...new Set([...permissions.mailboxIds, ...(ownMailboxId ? [ownMailboxId] : [])])]
}

type BusinessTeamPageOptions = { page?: unknown; pageSize?: unknown; search?: unknown; role?: unknown }

function serializeBusinessTeamMember(item: any, workspace: any, domain: string, roleById: Map<string, any>) {
  const user = item.memberUser || {}
  const role = String(item.userId) === String(workspace.ownerUserId) ? "owner" : item.role
  const customRole = item.customRoleId ? roleById.get(String(item.customRoleId)) : null
  const effectivePermissions = resolveBusinessAccessPermissions({ ...item, role, rolePermissions: customRole?.permissions })
  const roleBasePermissions = customRole
    ? resolveBusinessAccessPermissions({ role: "custom", permissions: customRole.permissions })
    : item.roleBasePermissions
      ? resolveBusinessAccessPermissions({ role: "custom", permissions: item.roleBasePermissions })
      : role === "custom"
        ? effectivePermissions
        : resolveBusinessAccessPermissions({ role })
  const email = String(user.email || "")
  const normalizedEmail = normalizeEmail(email)
  const username = String(user.username || "")
  const ownMailboxAddress = normalizeEmail(item.ownMailbox?.address)
  const platformEmail = ownMailboxAddress || (user.role === "Business" && domain && normalizedEmail.endsWith(`@${domain.toLowerCase()}`)
    ? normalizedEmail
    : username && domain ? `${username}@${domain}` : "")

  return {
    userId: String(item.userId), role, customRoleId: item.customRoleId ? String(item.customRoleId) : null,
    customRoleName: customRole?.name || "", roleBasePermissions,
    permissions: effectivePermissions,
    permissionsCustomized: permissionOverridesDiffer(roleBasePermissions, effectivePermissions),
    status: item.status,
    accountStatus: user.mustChangePassword === true ? "pending_setup" : "active",
    showEmailToCreators: item.showEmailToCreators === true,
    name: String(item.memberName || [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.name || "Business team member"),
    email, platformEmail, joinedAt: item.joinedAt || item.createdAt,
  }
}

async function getBusinessTeamPage(workspace: any, options: BusinessTeamPageOptions, domain: string, customRoles: any[] = []) {
  const requestedPage = Math.max(1, Math.floor(Number(options.page) || 1))
  const pageSize = Math.min(50, Math.max(1, Math.floor(Number(options.pageSize) || 6)))
  const role = String(options.role || "all").trim().toLowerCase()
  const validRoles = new Set(["all", "owner", "admin", "sender", "viewer", "custom"])
  const selectedRole = validRoles.has(role) ? role : "all"
  const search = String(options.search || "").trim().slice(0, 120)
  const filters: any[] = []

  if (selectedRole !== "all") filters.push({ effectiveRole: selectedRole })
  if (search) {
    const regexSpecialChars = new Set([".", "*", "+", "?", "^", "$", "{", "}", "(", ")", "|", "[", "]", "\\"])
    const escapedSearch = [...search].map((character) => regexSpecialChars.has(character) ? `\\${character}` : character).join("")
    const searchExpression = new RegExp(escapedSearch, "i")
    filters.push({ $or: [
      { memberName: searchExpression },
      { "memberUser.email": searchExpression },
      { "memberUser.username": searchExpression },
    ] })
  }

  const pipeline: any[] = [
    { $match: { workspaceId: workspace._id, status: "active" } },
    { $addFields: { memberObjectId: { $convert: { input: "$userId", to: "objectId", onError: null, onNull: null } } } },
    { $lookup: { from: User.collection.name, localField: "memberObjectId", foreignField: "_id", as: "memberUser" } },
    { $unwind: { path: "$memberUser", preserveNullAndEmptyArrays: true } },
    { $lookup: { from: BusinessMailbox.collection.name, localField: "ownMailboxId", foreignField: "_id", as: "ownMailbox" } },
    { $unwind: { path: "$ownMailbox", preserveNullAndEmptyArrays: true } },
    { $addFields: {
      effectiveRole: { $cond: [{ $eq: ["$userId", String(workspace.ownerUserId)] }, "owner", "$role"] },
      memberName: {
        $let: {
          vars: { fullName: { $trim: { input: { $concat: [{ $ifNull: ["$memberUser.firstName", ""] }, " ", { $ifNull: ["$memberUser.lastName", ""] }] } } } },
          in: { $cond: [{ $ne: ["$$fullName", ""] }, "$$fullName", { $ifNull: ["$memberUser.name", "Business team member"] }] },
        },
      },
    } },
    ...(filters.length ? [{ $match: { $and: filters } }] : []),
    { $addFields: { memberSortName: { $toLower: "$memberName" } } },
  ]

  const [faceted = { members: [], totals: [] }] = await BusinessMembership.aggregate([
    ...pipeline,
    { $facet: {
      members: [{ $sort: { memberSortName: 1, userId: 1 } }, { $skip: (requestedPage - 1) * pageSize }, { $limit: pageSize }],
      totals: [{ $count: "value" }],
    } },
  ]).collation({ locale: "en", strength: 2 }) as any[]

  const total = Number(faceted.totals?.[0]?.value || 0)
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(requestedPage, totalPages)
  let rows = faceted.members || []
  if (page !== requestedPage) {
    rows = await BusinessMembership.aggregate([
      ...pipeline,
      { $sort: { memberSortName: 1, userId: 1 } },
      { $skip: (page - 1) * pageSize },
      { $limit: pageSize },
    ]).collation({ locale: "en", strength: 2 })
  }
  const roleById = new Map(customRoles.map((item: any) => [String(item._id), item]))
  return { members: rows.map((item: any) => serializeBusinessTeamMember(item, workspace, domain, roleById)), page, pageSize, total, totalPages }
}

async function businessOverview(req: Request) {
  const workspace: any = req.businessWorkspace
  const membership: any = req.businessMembership
  const [memberships, invitations, customRoles] = await Promise.all([
    BusinessMembership.find({ workspaceId: workspace._id, status: "active" }).sort({ role: 1, createdAt: 1 }).lean(),
    BusinessInvitation.find({ workspaceId: workspace._id, status: "pending", expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean(),
    BusinessCustomRole.find({ workspaceId: workspace._id }).sort({ name: 1 }).lean(),
  ])
  const fromUser = req.user as any
  const domain = getMailDomain()
  const rolePermissions = resolveBusinessAccessPermissions(membership)
  const mayManage = ["owner", "admin"].includes(String(membership.role))
  const mayManageTeam = mayManage || rolePermissions.canManageTeam
  const mayManageRoles = mayManage || rolePermissions.canManageRoles
  // Every workspace has a shared brand inbox and the owner has a personal
  // inbox. Backfill old workspaces as they are opened, then add each teammate's
  // inbox without reactivating addresses they intentionally archived.
  let addedBrandMailbox = false
  if (domain) {
    try {
      const sharedMailbox = await ensureBusinessWorkspaceMailbox(workspace, String(workspace.ownerUserId))
      addedBrandMailbox = sharedMailbox.created
      const ownerMailbox = await ensureBusinessOwnerMailbox(workspace, String(workspace.ownerUserId))
      membership.ownMailboxId = ownerMailbox.mailbox?._id ? String(ownerMailbox.mailbox._id) : null
      if (addedBrandMailbox) await syncWorkspaceBrand(workspace)
    } catch (error) {
      console.error("[businessOverview] could not ensure workspace inboxes:", error)
    }
    await Promise.all(memberships.map(async (item: any) => {
      if (String(item.userId) === String(workspace.ownerUserId)) return
      try {
        await ensureBusinessTeamMailbox(workspace, item.userId, String(workspace.ownerUserId), { reactivate: false })
      } catch (error) {
        console.error("[businessOverview] could not ensure team inbox mailbox:", error)
      }
    }))
  }

  // Keep archived addresses visible so their inbox history is still reachable.
  const mailboxes = await BusinessMailbox.find({ workspaceId: workspace._id }).sort({ isActive: -1, isPrimary: -1, createdAt: 1 }).lean()
  // Keep existing Brand Directory records aligned with the current tier rules:
  // only the shared workspace mailbox is Free; primary, member, and custom
  // contact addresses are Pro, regardless of their email domain.
  await syncWorkspaceBrand(workspace).catch((error) => {
    console.error("[businessOverview] could not sync Business contact tiers:", (error as any)?.message || error)
  })
  const currentPlatformEmail = String(fromUser?.role === "Business" && domain && normalizeEmail(fromUser?.email).endsWith(`@${domain.toLowerCase()}`)
    ? normalizeEmail(fromUser.email)
    : fromUser?.username && domain ? `${String(fromUser.username).trim().toLowerCase()}@${domain.toLowerCase()}` : "")
  const ownMailboxId = String(membership.ownMailboxId || mailboxes.find((mailbox: any) => normalizeEmail(mailbox.address) === currentPlatformEmail)?._id || "") || null
  membership.ownMailboxId = ownMailboxId
  const ownMailboxAddress = String(mailboxes.find((mailbox: any) => String(mailbox._id) === ownMailboxId)?.address || currentPlatformEmail)
  const permissions = permissionsForBusinessOverview(rolePermissions, mailboxes, ownMailboxId)
  const visibleMailboxes = mayManageTeam || mayManageRoles || (permissions.canReadInbox && permissions.mailboxIds === null)
    ? mailboxes
    : permissions.canReadInbox
      ? mailboxes.filter((item: any) => permissions.mailboxIds?.includes(String(item._id)))
      : []
  const teamPage = mayManageTeam
    ? await getBusinessTeamPage(workspace, { page: 1, pageSize: 6 }, domain, customRoles)
    : { members: [], page: 1, pageSize: 6, total: 0, totalPages: 1 }

  return {
    workspace: serializeWorkspace(workspace),
    sharedMailboxEmail: normalizeEmail(mailboxes.find((mailbox: any) => mailbox.mailboxType === "workspace")?.address || ""),
    membership: {
      userId: currentUserId(req), role: membership.role, customRoleId: membership.customRoleId ? String(membership.customRoleId) : null,
      customRoleName: membership.customRoleName || null,
      ownMailboxId, permissions, showEmailToCreators: membership.showEmailToCreators === true,
      firstName: String(fromUser?.firstName || fromUser?.name || "").trim().split(/\s+/)[0] || "",
    },
    team: teamPage.members,
    teamPagination: { page: teamPage.page, pageSize: teamPage.pageSize, total: teamPage.total, totalPages: teamPage.totalPages },
    invitations: mayManage ? invitations.map((item: any) => ({
      id: String(item._id), email: item.email, recoveryEmail: item.recoveryEmail || "",
      firstName: item.firstName || "", lastName: item.lastName || "", role: item.role,
      permissions: resolveBusinessAccessPermissions({ role: item.role, permissions: item.permissions }),
      showEmailToCreators: item.showEmailToCreators === true,
      expiresAt: item.expiresAt, createdAt: item.createdAt,
    })) : [],
    roles: mayManageTeam || mayManageRoles ? customRoles.map(serializeBusinessCustomRole) : [],
    mailboxes: visibleMailboxes.map(serializeMailbox),
    platformEmail: ownMailboxAddress,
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
  if (role === "admin") return { ...FULL_BUSINESS_PERMISSIONS }

  const hasGranularCampaignPermissions = ["canViewCampaigns", "canCreateCampaigns", "canManageCampaignApplications"]
    .some((key) => typeof raw[key] === "boolean")
  const campaignPermissions = {
    canViewCampaigns: hasGranularCampaignPermissions ? raw.canViewCampaigns === true : raw.canManageCampaigns === true,
    canCreateCampaigns: hasGranularCampaignPermissions ? raw.canCreateCampaigns === true : raw.canManageCampaigns === true,
    canManageCampaignApplications: hasGranularCampaignPermissions ? raw.canManageCampaignApplications === true : raw.canManageCampaigns === true,
  }
  const canManageCampaigns = Object.values(campaignPermissions).some(Boolean)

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
      canEditBusinessProfile: raw.canEditBusinessProfile === true,
      canManageCreatorVisibility: raw.canManageCreatorVisibility === true,
      canManageTeam: raw.canManageTeam === true,
      canManageRoles: raw.canManageRoles === true,
      ...campaignPermissions,
      canManageCampaigns,
      mailboxIds,
      mailboxPermissions,
    }
  }

  const canReadInbox = raw.canReadInbox === true
  const canManageInbox = raw.canManageInbox === true
  const canSendEmail = raw.canSendEmail === true
  const canSearchCreators = raw.canSearchCreators === true
  const canEditBusinessProfile = raw.canEditBusinessProfile === true
  const canManageCreatorVisibility = raw.canManageCreatorVisibility === true
  const canManageTeam = raw.canManageTeam === true
  const canManageRoles = raw.canManageRoles === true
  if ((canManageInbox || canSendEmail) && !canReadInbox) throw new Error("inbox_read_required_for_manage_or_send")
  let mailboxIds: string[] | null
  if (raw.mailboxIds === null) mailboxIds = null
  else if (Array.isArray(raw.mailboxIds) && raw.mailboxIds.length <= 100) {
    mailboxIds = [...new Set<string>((raw.mailboxIds as unknown[]).map((id) => String(id)))]
    if (mailboxIds.some((id) => !mongoose.isValidObjectId(id))) throw new Error("business_mailbox_id_invalid")
  } else throw new Error("business_mailbox_access_invalid")
  if (!canReadInbox) mailboxIds = []
  return { canReadInbox, canManageInbox, canSendEmail, canSearchCreators, canEditBusinessProfile, canManageCreatorVisibility, canManageTeam, canManageRoles, ...campaignPermissions, canManageCampaigns, mailboxIds }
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

function rolePermissionOverrides(base: BusinessAccessPermissions, effective: BusinessAccessPermissions) {
  const overrides: Record<string, any> = {}
  for (const key of BUSINESS_PERMISSION_KEYS) {
    if (base[key] !== effective[key]) overrides[key] = effective[key]
  }
  const mailboxIds = new Set([
    ...(base.mailboxIds || []), ...(effective.mailboxIds || []),
    ...(base.mailboxPermissions || []).map((item) => item.mailboxId),
    ...(effective.mailboxPermissions || []).map((item) => item.mailboxId),
  ])
  const mailboxOverrides = [...mailboxIds].flatMap((mailboxId) => {
    const original = permissionForMailbox(base, mailboxId)
    const current = permissionForMailbox(effective, mailboxId)
    const item: Record<string, unknown> = { mailboxId }
    for (const key of ["canReadInbox", "canManageInbox", "canSendEmail"] as const) {
      if (original[key] !== current[key]) item[key] = current[key]
    }
    return Object.keys(item).length > 1 ? [item] : []
  })
  if (mailboxOverrides.length) overrides.mailboxPermissions = mailboxOverrides
  return Object.keys(overrides).length ? overrides : undefined
}

function isWorkspaceAdmin(req: Request) {
  return String(req.businessWorkspace?.ownerUserId || "") === currentUserId(req)
    || ["owner", "admin"].includes(String(req.businessMembership?.role))
}

async function canGrantBusinessPermissions(req: Request, candidate: BusinessAccessPermissions) {
  if (isWorkspaceAdmin(req)) return true
  const actor = resolveBusinessAccessPermissions(req.businessMembership)
  for (const key of ["canSearchCreators", "canEditBusinessProfile", "canManageCreatorVisibility", "canManageTeam", "canManageRoles", "canViewCampaigns", "canCreateCampaigns", "canManageCampaignApplications"] as const) {
    if (candidate[key] && !actor[key]) return false
  }
  if (candidate.mailboxIds === null && !candidate.mailboxPermissions) {
    if (actor.mailboxIds !== null || actor.mailboxPermissions) return false
    if (candidate.canReadInbox && !actor.canReadInbox) return false
    if (candidate.canManageInbox && !actor.canManageInbox) return false
    if (candidate.canSendEmail && !actor.canSendEmail) return false
    return true
  }
  const mailboxIds = new Set([
    ...(candidate.mailboxIds || []), ...(candidate.mailboxPermissions || []).map((item) => item.mailboxId),
  ])
  for (const mailboxId of mailboxIds) {
    const wanted = permissionForMailbox(candidate, mailboxId)
    const available = businessCanAccessMailbox(req, mailboxId)
      ? {
          canReadInbox: true,
          canManageInbox: businessCanManageMailbox(req, mailboxId),
          canSendEmail: businessCanSendFromMailbox(req, mailboxId),
        }
      : { canReadInbox: false, canManageInbox: false, canSendEmail: false }
    if (wanted.canReadInbox && !available.canReadInbox) return false
    if (wanted.canManageInbox && !available.canManageInbox) return false
    if (wanted.canSendEmail && !available.canSendEmail) return false
  }
  if (!candidate.mailboxPermissions && candidate.mailboxIds === null) return false
  return true
}

async function resolveAssignableRole(workspaceId: unknown, role: string, customRoleId: unknown) {
  if (!ASSIGNABLE_ROLES.includes(role as any)) throw new Error("business_member_role_invalid")
  if (role === "custom" && customRoleId) {
    if (!mongoose.isValidObjectId(String(customRoleId))) throw new Error("business_custom_role_invalid")
    const customRole: any = await BusinessCustomRole.findOne({ _id: customRoleId, workspaceId }).lean()
    if (!customRole) throw new Error("business_custom_role_not_found")
    return { role: "custom", customRoleId: String(customRole._id), rolePermissions: customRole.permissions as BusinessAccessPermissions }
  }
  if (role !== "custom" && customRoleId) throw new Error("business_custom_role_invalid")
  return { role, customRoleId: null, rolePermissions: undefined }
}

function customRoleName(value: unknown) {
  const name = String(value || "").trim().replace(/\s+/g, " ").slice(0, 60)
  if (name.length < 2) throw new Error("business_custom_role_name_required")
  if (["owner", "admin", "business admin", "sender", "viewer", "custom", "custom access"].includes(name.toLowerCase())) {
    throw new Error("business_custom_role_name_reserved")
  }
  return name
}

function customRoleDescription(value: unknown) {
  return String(value || "").trim().slice(0, 240)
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
    if (existing.mailboxType === "workspace") throw new Error("business_member_mailbox_conflict")
    if (existing.isActive || !reactivate) {
      if (existing.mailboxType !== "member") {
        await BusinessMailbox.updateOne({ _id: existing._id, workspaceId: workspace._id }, { $set: { mailboxType: "member" } })
        existing.mailboxType = "member"
      }
      await BusinessMembership.updateOne({ workspaceId: workspace._id, userId: memberUserId, status: "active" }, { $set: { ownMailboxId: existing._id } })
      return existing
    }
    const reactivated = await BusinessMailbox.findOneAndUpdate(
      { _id: existing._id, workspaceId: workspace._id },
      { $set: { isActive: true, mailboxType: "member" } },
      { new: true },
    )
    if (reactivated) {
      await BusinessMembership.updateOne({ workspaceId: workspace._id, userId: memberUserId, status: "active" }, { $set: { ownMailboxId: reactivated._id } })
      return reactivated
    }
  }

  try {
    const mailbox = await BusinessMailbox.create({
      workspaceId: workspace._id,
      localPart,
      address,
      displayName: [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || workspace.name,
      mailboxType: "member",
      isPrimary: false,
      isActive: true,
      createdByUserId,
    })
    await BusinessMembership.updateOne({ workspaceId: workspace._id, userId: memberUserId, status: "active" }, { $set: { ownMailboxId: mailbox._id } })
    return mailbox
  } catch (error: any) {
    if (error?.code !== 11000) throw error
    const raced: any = await BusinessMailbox.findOne({ address }).lean()
    if (raced && String(raced.workspaceId) === String(workspace._id)) {
      if (raced.mailboxType === "workspace") throw new Error("business_member_mailbox_conflict")
      if (raced.isActive) {
        await BusinessMailbox.updateOne({ _id: raced._id }, { $set: { mailboxType: "member" } })
        await BusinessMembership.updateOne({ workspaceId: workspace._id, userId: memberUserId, status: "active" }, { $set: { ownMailboxId: raced._id } })
        return raced
      }
      const reactivated = await BusinessMailbox.findOneAndUpdate(
        { _id: raced._id, workspaceId: workspace._id },
        { $set: { isActive: true, mailboxType: "member" } },
        { new: true },
      )
      if (reactivated) {
        await BusinessMembership.updateOne({ workspaceId: workspace._id, userId: memberUserId, status: "active" }, { $set: { ownMailboxId: reactivated._id } })
        return reactivated
      }
    }
    throw new Error("business_member_mailbox_conflict")
  }
}

async function ensureBusinessWorkspaceMailbox(workspace: any, ownerUserId: string) {
  const domain = getMailDomain() || "wecollably.com"
  const base = emailNamePart(workspace.name, 50) || emailNamePart(workspace.slug, 50) || "business"
  const candidates = [base, ...Array.from({ length: 100 }, (_, index) => `${base}${index + 2}`)]
  const addresses = candidates.map((localPart) => `${localPart}@${domain}`)
  const existingRows: any[] = await BusinessMailbox.find({ address: { $in: addresses } }).lean()
  const currentWorkspaceMailbox = existingRows.find((mailbox) => String(mailbox.workspaceId) === String(workspace._id))
  let mailbox: any = currentWorkspaceMailbox || null
  if (!mailbox) {
    const available = await businessLoginCandidateAvailability(candidates, domain)
    const localPart = candidates.find((candidate) => available.get(candidate) === true)
    if (!localPart) throw new Error("business_workspace_email_unavailable")
    const address = `${localPart}@${domain}`
    try {
      mailbox = await BusinessMailbox.create({
        workspaceId: workspace._id,
        localPart,
        address,
        displayName: workspace.name,
        mailboxType: "workspace",
        isPrimary: true,
        isActive: true,
        createdByUserId: ownerUserId,
      })
    } catch (error: any) {
      if (error?.code !== 11000) throw error
      mailbox = await BusinessMailbox.findOne({ address, workspaceId: workspace._id }).lean()
      if (!mailbox) throw new Error("business_workspace_email_unavailable")
    }
  }
  const wasReady = mailbox.mailboxType === "workspace" && mailbox.isPrimary === true && mailbox.isActive !== false && mailbox.isVisible !== false
  await BusinessMailbox.updateMany(
    { workspaceId: workspace._id, isPrimary: true, _id: { $ne: mailbox._id } },
    { $set: { isPrimary: false } },
  )
  const updated = await BusinessMailbox.findOneAndUpdate(
    { _id: mailbox._id, workspaceId: workspace._id },
    { $set: { mailboxType: "workspace", displayName: workspace.name, isPrimary: true, isActive: true, isVisible: true } },
    { new: true },
  )
  return { mailbox: updated || mailbox, created: !wasReady }
}

async function ensureBusinessOwnerMailbox(workspace: any, ownerUserId: string) {
  const [owner, membership] = await Promise.all([
    User.findById(ownerUserId).select("email username firstName lastName +reservedPlatformEmailHandles").lean() as any,
    BusinessMembership.findOne({ workspaceId: workspace._id, userId: ownerUserId, status: "active" }).select("ownMailboxId").lean() as any,
  ])
  if (!owner) throw new Error("business_owner_user_not_found")
  const domain = getMailDomain() || "wecollably.com"
  let mailbox: any = membership?.ownMailboxId
    ? await BusinessMailbox.findOne({ _id: membership.ownMailboxId, workspaceId: workspace._id, mailboxType: "member" }).lean()
    : null

  if (!mailbox) {
    const first = String(owner.firstName || owner.name || "").trim().split(/\s+/)[0] || String(owner.username || "user")
    const last = String(owner.lastName || "").trim()
    const candidates = businessLoginCandidates(first, last || first, String(workspace.name || "business"))
    const addresses = candidates.map((localPart) => `${localPart}@${domain}`)
    const [existingRows, users, pendingInvites, adminMailboxes] = await Promise.all([
      BusinessMailbox.find({ address: { $in: addresses } }).lean() as any,
      User.find({ $or: [{ username: { $in: candidates } }, { reservedPlatformEmailHandles: { $in: candidates } }, { email: { $in: addresses } }] })
        .select("_id username email +reservedPlatformEmailHandles").lean() as any,
      BusinessInvitation.distinct("email", { email: { $in: addresses }, status: "pending", expiresAt: { $gt: new Date() } }),
      AdminEmailMailbox.distinct("localPart", { localPart: { $in: candidates } }),
    ])
    const existingByAddress = new Map(existingRows.map((item: any) => [normalizeEmail(item.address), item]))
    const ownerHandle = String(owner.username || "").toLowerCase()
    const ownerReserved = new Set((Array.isArray(owner.reservedPlatformEmailHandles) ? owner.reservedPlatformEmailHandles : []).map((value: unknown) => String(value || "").toLowerCase()))
    const pendingSet = new Set(pendingInvites.map((email: unknown) => normalizeEmail(email)))
    const adminSet = new Set(adminMailboxes.map((localPart: unknown) => String(localPart || "").toLowerCase()))
    const foreignUserHandles = new Set<string>()
    for (const account of users) {
      if (String(account._id) === ownerUserId) continue
      if (account.username) foreignUserHandles.add(String(account.username).toLowerCase())
      for (const handle of account.reservedPlatformEmailHandles || []) foreignUserHandles.add(String(handle).toLowerCase())
      if (account.email) foreignUserHandles.add(normalizeEmail(account.email).split("@")[0])
    }
    for (const localPart of candidates) {
      const address = `${localPart}@${domain}`
      const existing = existingByAddress.get(address) as any
      if (existing && String(existing.workspaceId) === String(workspace._id)
        && existing.mailboxType !== "workspace"
        && !foreignUserHandles.has(localPart)
        && (normalizeEmail(owner.email) === address || ownerHandle === localPart || ownerReserved.has(localPart) || String(existing.createdByUserId) === ownerUserId)) {
        mailbox = existing
        break
      }
      if (existing || pendingSet.has(address) || adminSet.has(localPart) || foreignUserHandles.has(localPart)) continue
      try {
        mailbox = await BusinessMailbox.create({
          workspaceId: workspace._id,
          localPart,
          address,
          displayName: [owner.firstName, owner.lastName].filter(Boolean).join(" ").trim() || first,
          mailboxType: "member",
          isPrimary: false,
          isActive: true,
          createdByUserId: ownerUserId,
        })
        break
      } catch (error: any) {
        if (error?.code !== 11000) throw error
        const raced: any = await BusinessMailbox.findOne({ address }).lean()
        if (raced && String(raced.workspaceId) === String(workspace._id)
          && raced.mailboxType !== "workspace"
          && !foreignUserHandles.has(localPart)
          && (normalizeEmail(owner.email) === address || ownerHandle === localPart || ownerReserved.has(localPart) || String(raced.createdByUserId) === ownerUserId)) {
          mailbox = raced
          break
        }
      }
    }
    if (!mailbox) {
      const legacyAddress = normalizeEmail(owner.email).endsWith(`@${domain}`)
        ? normalizeEmail(owner.email)
        : ownerHandle ? `${ownerHandle}@${domain}` : ""
      mailbox = legacyAddress
        ? await BusinessMailbox.findOne({ workspaceId: workspace._id, address: legacyAddress, mailboxType: { $ne: "workspace" } }).lean()
        : null
    }
    if (!mailbox) throw new Error("business_owner_mailbox_unavailable")
  }

  const address = normalizeEmail(mailbox.address)
  const localPart = address.endsWith(`@${domain}`) ? address.slice(0, -(domain.length + 1)) : ""
  if (localPart && owner.username !== localPart && !ownerReservedHandle(owner, localPart)) {
    await User.updateOne({ _id: ownerUserId }, { $addToSet: { reservedPlatformEmailHandles: localPart } })
  }
  await BusinessMailbox.updateOne({ _id: mailbox._id, workspaceId: workspace._id }, {
    $set: {
      mailboxType: "member",
      displayName: [owner.firstName, owner.lastName].filter(Boolean).join(" ").trim() || mailbox.displayName || workspace.name,
      isPrimary: false,
    },
  })
  await BusinessMembership.updateOne({ workspaceId: workspace._id, userId: ownerUserId, status: "active" }, { $set: { ownMailboxId: mailbox._id } })

  // Keep an older username-based address attached to the owner and its history,
  // but stop treating it as the new shared brand inbox.
  const legacyLocalPart = normalizeEmail(owner.email).endsWith(`@${domain}`)
    ? normalizeEmail(owner.email).slice(0, -(domain.length + 1))
    : String(owner.username || "").toLowerCase()
  if (legacyLocalPart && legacyLocalPart !== localPart) {
    await BusinessMailbox.updateOne(
      { workspaceId: workspace._id, localPart: legacyLocalPart, mailboxType: { $ne: "workspace" } },
      { $set: { mailboxType: "member", isPrimary: false, displayName: [owner.firstName, owner.lastName].filter(Boolean).join(" ").trim() || workspace.name } },
    )
  }
  return { mailbox }
}

function ownerReservedHandle(owner: any, localPart: string) {
  return Array.isArray(owner?.reservedPlatformEmailHandles)
    && owner.reservedPlatformEmailHandles.some((value: unknown) => String(value || "").toLowerCase() === localPart)
}

function digestInitialAccessCode(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

async function sendBusinessTeamAccessCode(recoveryEmail: string, loginEmail: string, code: string, firstName: string) {
  const subject = "Your WeCollably team sign-in code"
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;color:#302b4e">
      <h1 style="margin:0 0 18px;font-size:24px">WeCollably</h1>
      <p style="font-size:14px;line-height:1.7">Hi ${escapeHtml(firstName)}, your Business team account is ready.</p>
      <p style="font-size:14px;line-height:1.7">Sign in at WeCollably with this account address:</p>
      <p style="font-size:15px;font-weight:700;color:#5e51a8;word-break:break-all">${escapeHtml(loginEmail)}</p>
      <p style="font-size:14px;line-height:1.7">Use this temporary code as the password for your first sign-in:</p>
      <div style="margin:20px 0;padding:16px;border:1px solid #e6e1ee;border-radius:12px;background:#faf8fd;text-align:center;font-family:monospace;font-size:20px;font-weight:700;letter-spacing:2px;word-break:break-all">${escapeHtml(code)}</div>
      <p style="font-size:13px;line-height:1.7;color:#655d79">After signing in, you must create your own password before opening the workspace. This code is only for initial access. Keep it private.</p>
      <p style="font-size:12px;line-height:1.6;color:#89839a">This address receives account setup and recovery messages. It is separate from your WeCollably sign-in address.</p>
    </div>
  `
  await sendSystemEmail(recoveryEmail, subject, html)
}

export async function createBusinessCustomRole(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  let name: string
  let permissions: BusinessAccessPermissions
  try {
    name = customRoleName(req.body?.name)
    permissions = normalizeBusinessPermissions(req.body?.permissions, "custom", workspaceId)
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || "business_custom_role_invalid" })
  }
  if (!await validateWorkspaceMailboxPermissions(workspaceId, permissions)) return res.status(400).json({ error: "business_mailbox_access_invalid" })
  if (!await canGrantBusinessPermissions(req, permissions)) return res.status(403).json({ error: "business_role_permissions_exceed_actor_access" })
  try {
    const role = await BusinessCustomRole.create({
      workspaceId, name, normalizedName: name.toLowerCase(), description: customRoleDescription(req.body?.description),
      permissions, createdByUserId: currentUserId(req), updatedByUserId: currentUserId(req),
    })
    return res.status(201).json({ role: serializeBusinessCustomRole(role) })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "business_custom_role_name_taken" })
    throw error
  }
}

export async function updateBusinessCustomRole(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const role: any = await BusinessCustomRole.findOne({ _id: req.params.roleId, workspaceId })
  if (!role) return res.status(404).json({ error: "business_custom_role_not_found" })
  let name: string
  let permissions: BusinessAccessPermissions
  try {
    name = req.body?.name === undefined ? role.name : customRoleName(req.body.name)
    permissions = req.body?.permissions === undefined
      ? resolveBusinessAccessPermissions({ role: "custom", permissions: role.permissions })
      : normalizeBusinessPermissions(req.body.permissions, "custom", workspaceId)
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || "business_custom_role_invalid" })
  }
  if (!await validateWorkspaceMailboxPermissions(workspaceId, permissions)) return res.status(400).json({ error: "business_mailbox_access_invalid" })
  if (!await canGrantBusinessPermissions(req, permissions)) return res.status(403).json({ error: "business_role_permissions_exceed_actor_access" })
  role.name = name
  role.normalizedName = name.toLowerCase()
  role.description = req.body?.description === undefined ? role.description : customRoleDescription(req.body.description)
  role.permissions = permissions
  role.updatedByUserId = currentUserId(req)
  try {
    await role.save()
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "business_custom_role_name_taken" })
    throw error
  }
  return res.json({ role: serializeBusinessCustomRole(role) })
}

export async function deleteBusinessCustomRole(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const role: any = await BusinessCustomRole.findOne({ _id: req.params.roleId, workspaceId }).lean()
  if (!role) return res.status(404).json({ error: "business_custom_role_not_found" })
  const [members, invitations] = await Promise.all([
    BusinessMembership.countDocuments({ workspaceId, customRoleId: role._id, status: "active" }),
    BusinessInvitation.countDocuments({ workspaceId, customRoleId: role._id, status: "pending", expiresAt: { $gt: new Date() } }),
  ])
  if (members || invitations) return res.status(409).json({ error: "business_custom_role_in_use", members, invitations })
  await BusinessCustomRole.deleteOne({ _id: role._id, workspaceId })
  return res.json({ ok: true })
}

export async function createBusinessTeamMember(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const creatorId = currentUserId(req)
  const firstName = String(req.body?.firstName || "").trim().slice(0, 80)
  const lastName = String(req.body?.lastName || "").trim().slice(0, 80)
  const recoveryEmail = normalizeEmail(req.body?.recoveryEmail)
  const role = String(req.body?.role || "sender")
  const customRoleId = req.body?.customRoleId || null
  const showEmailToCreators = req.body?.showEmailToCreators === true

  if (firstName.length < 2 || lastName.length < 2) return res.status(400).json({ error: "business_member_first_and_last_name_required" })
  if (req.body?.showEmailToCreators !== undefined && typeof req.body.showEmailToCreators !== "boolean") {
    return res.status(400).json({ error: "business_member_creator_email_visibility_invalid" })
  }
  const domain = getMailDomain() || "wecollably.com"
  if (!EMAIL_PATTERN.test(recoveryEmail) || recoveryEmail.endsWith(`@${domain}`)) {
    return res.status(400).json({ error: "external_recovery_email_required" })
  }
  let assignment: Awaited<ReturnType<typeof resolveAssignableRole>>
  let permissions: BusinessAccessPermissions
  let roleBasePermissions: BusinessAccessPermissions | undefined
  try {
    assignment = await resolveAssignableRole(workspace._id, role, customRoleId)
    permissions = req.body?.permissions === undefined && assignment.rolePermissions
      ? assignment.rolePermissions
      : normalizeBusinessPermissions(req.body?.permissions || EMPTY_BUSINESS_PERMISSIONS, role, workspace._id)
    roleBasePermissions = assignment.customRoleId
      ? undefined
      : req.body?.roleBasePermissions === undefined
        ? permissions
        : normalizeBusinessPermissions(req.body.roleBasePermissions, role, workspace._id)
  }
  catch (error: any) { return res.status(400).json({ error: error?.message || "business_permissions_invalid" }) }
  if (!await validateWorkspaceMailboxPermissions(workspace._id, permissions)) {
    return res.status(400).json({ error: "business_mailbox_access_invalid" })
  }
  if (roleBasePermissions && !await validateWorkspaceMailboxPermissions(workspace._id, roleBasePermissions)) {
    return res.status(400).json({ error: "business_role_base_mailbox_access_invalid" })
  }
  if (role === "admin" && !isWorkspaceAdmin(req)) return res.status(403).json({ error: "business_admin_role_assignment_required" })
  if (!await canGrantBusinessPermissions(req, permissions)) return res.status(403).json({ error: "business_role_permissions_exceed_actor_access" })
  if (showEmailToCreators && !isWorkspaceAdmin(req) && !businessHasPermission(req, "canManageCreatorVisibility")) return res.status(403).json({ error: "business_creator_visibility_permission_required" })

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
    const temporaryPassword = randomBytes(12).toString("base64url")
    const passwordHash = await authContext.password.hash(temporaryPassword)
    // This endpoint is already behind the authenticated Business-owner/admin
    // checks above. Use the app's Mongo model for this server-provisioned user:
    // Better Auth's generic createUser hook intentionally rejects every
    // @wecollably.com address without a public invitation token, which is not
    // available in this owner-managed create-account flow.
    const createdUser: any = await User.create({
      name: `${firstName} ${lastName}`.trim(),
      email: loginEmail,
      emailVerified: false,
      firstName,
      lastName,
      recoveryEmail,
      mustChangePassword: true,
      initialAccessCodeDigest: digestInitialAccessCode(temporaryPassword),
      role: "Business",
      username,
      reservedPlatformEmailHandles: [username],
      unsubscribeToken: randomBytes(16).toString("hex"),
      status: "active",
    })
    createdUserId = String(createdUser._id || "")
    if (!createdUserId) throw new Error("business_member_account_creation_failed")

    // `name` is part of Better Auth's base user model but not declared in the
    // Mongoose creator schema. Preserve it in Mongo so Better Auth can return
    // a complete session user for Business teammates.
    await mongoose.connection.collection("users").updateOne(
      { _id: createdUser._id },
      { $set: { name: `${firstName} ${lastName}`.trim() } },
    )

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
      customRoleId: assignment.customRoleId,
      permissions: assignment.customRoleId ? undefined : permissions,
      roleBasePermissions,
      permissionOverrides: assignment.customRoleId ? rolePermissionOverrides(assignment.rolePermissions || EMPTY_BUSINESS_PERMISSIONS, permissions) : undefined,
      showEmailToCreators,
      status: "active",
      invitedByUserId: creatorId,
      joinedAt: new Date(),
    })
    membershipCreated = true
    // The internal team inbox exists independently from public Creator visibility.
    await ensureBusinessTeamMailbox(workspace, createdUserId, creatorId)
    await syncWorkspaceBrand(workspace)

    let accessCodeSent = false
    try { await sendBusinessTeamAccessCode(recoveryEmail, loginEmail, temporaryPassword, firstName); accessCodeSent = true }
    catch (error: any) { console.error("[createBusinessTeamMember] password setup email could not be sent:", error?.message || error) }

    return res.status(201).json({
      member: { userId: createdUserId, name: `${firstName} ${lastName}`.trim(), platformEmail: loginEmail, recoveryEmail },
      accessCodeSent,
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
  const user: any = await User.findById(userId).select("firstName email role mustChangePassword +recoveryEmail +initialAccessCodeDigest").lean()
  if (!user || user.role !== "Business" || !user.recoveryEmail) return res.status(404).json({ error: "business_member_recovery_email_not_found" })
  if (user.mustChangePassword !== true) return res.status(409).json({ error: "business_member_setup_already_completed" })
  try {
    const temporaryPassword = randomBytes(12).toString("base64url")
    const authContext = await auth.$context
    const credential = await authContext.internalAdapter.findCredentialAccount(userId)
    if (!credential) return res.status(404).json({ error: "business_member_credential_not_found" })
    const passwordHash = await authContext.password.hash(temporaryPassword)
    await authContext.internalAdapter.updateAccount(credential.id, { password: passwordHash })
    await User.updateOne({ _id: userId, role: "Business", mustChangePassword: true }, {
      $set: { initialAccessCodeDigest: digestInitialAccessCode(temporaryPassword) },
    })
    await authContext.internalAdapter.deleteUserSessions(userId)
    await sendBusinessTeamAccessCode(String(user.recoveryEmail), String(user.email), temporaryPassword, String(user.firstName || "team member"))
    return res.json({ ok: true, accessCodeSent: true, recoveryEmail: user.recoveryEmail })
  } catch (error: any) {
    console.error("[resendBusinessTeamSetupEmail] temporary access code could not be sent:", error?.message || error)
    return res.status(502).json({ error: "business_team_setup_email_failed" })
  }
}

export async function getBusinessFirstAccessStatus(req: Request, res: Response) {
  const user: any = await User.findById(currentUserId(req)).select("role mustChangePassword").lean()
  return res.json({ required: user?.role === "Business" && user.mustChangePassword === true })
}

export async function completeBusinessFirstAccess(req: Request, res: Response) {
  const userId = currentUserId(req)
  const newPassword = String(req.body?.newPassword || "")
  if (newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({ error: "business_password_length_invalid" })
  }

  const user: any = await User.findById(userId).select("role mustChangePassword +initialAccessCodeDigest").lean()
  if (!user || user.role !== "Business") return res.status(404).json({ error: "business_account_not_found" })
  if (user.mustChangePassword !== true || !user.initialAccessCodeDigest) {
    return res.status(409).json({ error: "business_first_access_not_pending" })
  }
  if (digestInitialAccessCode(newPassword) === user.initialAccessCodeDigest) {
    return res.status(400).json({ error: "business_temporary_password_cannot_be_reused" })
  }

  const authContext = await auth.$context
  const credential = await authContext.internalAdapter.findCredentialAccount(userId)
  if (!credential?.password || !await authContext.password.verify({ hash: credential.password, password: newPassword })) {
    return res.status(400).json({ error: "business_password_change_not_confirmed" })
  }

  const updated = await User.updateOne({
    _id: userId,
    role: "Business",
    mustChangePassword: true,
    initialAccessCodeDigest: user.initialAccessCodeDigest,
  }, { $set: { mustChangePassword: false }, $unset: { initialAccessCodeDigest: 1 } })
  if (updated.modifiedCount !== 1) return res.status(409).json({ error: "business_first_access_not_pending" })
  return res.json({ ok: true })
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
    await ensureBusinessWorkspaceMailbox(workspace, userId)
    await ensureBusinessOwnerMailbox(workspace, userId)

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

export async function listBusinessTeamMembers(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const customRoles = await BusinessCustomRole.find({ workspaceId: workspace._id }).select("name permissions").lean()
  const page = await getBusinessTeamPage(workspace, req.query, getMailDomain(), customRoles)
  return res.json(page)
}

export async function listBusinessTeamContacts(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const domain = getMailDomain()
  const memberships = await BusinessMembership.find({
    workspaceId: workspace._id,
    status: "active",
    userId: { $ne: String(workspace.ownerUserId) },
  }).select("userId showEmailToCreators").lean()
  const users = await User.find({ _id: { $in: memberships.map((item: any) => item.userId) } })
    .select("firstName lastName name email username role").lean() as any[]
  const userById = new Map(users.map((user: any) => [String(user._id), user]))
  const contacts = memberships.flatMap((item: any) => {
    const user: any = userById.get(String(item.userId))
    if (!user) return []
    const email = String(user.email || "")
    const platformEmail = user.role === "Business" && domain && normalizeEmail(email).endsWith(`@${domain.toLowerCase()}`)
      ? normalizeEmail(email)
      : user.username && domain ? `${user.username}@${domain}` : ""
    if (!platformEmail) return []
    return [{
      userId: String(item.userId),
      name: [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.name || "Business team member",
      platformEmail,
      showEmailToCreators: item.showEmailToCreators === true,
    }]
  })
  contacts.sort((a: any, b: any) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
  return res.json({ contacts })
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

export async function getBusinessTeamActivityStats(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const allowedMailboxIds = memberMailboxIds(req)
  const mailboxScope = allowedMailboxIds === null
    ? {}
    : { mailboxId: { $in: allowedMailboxIds.filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id)) } }
  const requestedPeriod = String(req.query.period || "")
  const period: "7d" | "30d" | "all" = requestedPeriod === "30d" || requestedPeriod === "all" ? requestedPeriod : "7d"
  const startDate = period === "all" ? null : new Date(Date.now() - (period === "30d" ? 30 : 7) * 24 * 60 * 60 * 1000)
  const dateScope = startDate ? { createdAt: { $gte: startDate } } : {}
  const messageScope = { workspaceId, ...mailboxScope, ...dateScope }

  const [emailsSent, emailsReceived] = await Promise.all([
    BusinessMessage.countDocuments({
      ...messageScope,
      direction: "outbound",
      status: { $in: ["sent", "delivered"] },
    }),
    BusinessMessage.countDocuments({ ...messageScope, direction: "inbound" }),
  ])

  return res.json({
    period,
    emailsSent,
    emailsReceived,
    emailsExchanged: emailsSent + emailsReceived,
    scope: allowedMailboxIds === null ? "all" : "assigned",
  })
}

/** Minimal feed for authenticated Business inbox toasts. Mailbox permissions
 * are checked per team member, and message bodies/addresses are never exposed. */
export async function listBusinessInAppInboxNotifications(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  if (!workspaceId) return res.status(404).json({ error: "business_workspace_not_found" })

  const now = Date.now()
  const requestedAfter = typeof req.query.after === "string" ? new Date(req.query.after) : null
  const after = requestedAfter && Number.isFinite(requestedAfter.getTime())
    ? new Date(Math.max(now - 24 * 60 * 60 * 1000, Math.min(now, requestedAfter.getTime())))
    : new Date(now)

  try {
    const mailboxRows: any[] = await BusinessMailbox.find({ workspaceId }).select({ _id: 1 }).lean()
    const allowedMailboxIds = mailboxRows
      .map((mailbox) => String(mailbox._id))
      .filter((mailboxId) => businessCanAccessMailbox(req, mailboxId))
      .map((mailboxId) => new mongoose.Types.ObjectId(mailboxId))
    if (!allowedMailboxIds.length) return res.json({ notifications: [] })

    const messages: any[] = await BusinessMessage.find({
      workspaceId,
      mailboxId: { $in: allowedMailboxIds },
      direction: "inbound",
      createdAt: { $gt: after },
    })
      .sort({ createdAt: 1, _id: 1 })
      .limit(30)
      .select({ _id: 1, conversationId: 1, fromName: 1, createdAt: 1 })
      .lean()
    if (!messages.length) return res.json({ notifications: [] })

    const conversations: any[] = await BusinessConversation.find({
      _id: { $in: messages.map((message) => message.conversationId) },
      workspaceId,
      status: { $ne: "trash" },
    })
      .select({ _id: 1, contactName: 1 })
      .lean()
    const conversationById = new Map(conversations.map((conversation) => [String(conversation._id), conversation]))
    const notifications = messages.flatMap((message) => {
      const conversation = conversationById.get(String(message.conversationId))
      if (!conversation) return []
      const displayName = String(conversation.contactName || message.fromName || "").trim().split(/\s+/)[0] || ""
      return [{
        id: String(message._id),
        title: displayName && !displayName.includes("@") ? displayName.slice(0, 70) : "New message",
        body: "A new message is waiting in your team inbox.",
        url: "/business/inbox",
        createdAt: message.createdAt,
      }]
    })

    return res.json({ notifications })
  } catch (error) {
    console.error("[businessInbox] in-app notification lookup failed:", error)
    return res.status(500).json({ error: "could_not_load_business_inbox_notifications" })
  }
}

export async function listBusinessCreators(req: Request, res: Response) {
  try {
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1))
    const limit = Math.min(30, Math.max(1, Math.floor(Number(req.query.limit) || 12)))
    const search = String(req.query.q || "").trim().slice(0, 100)
    const region = String(req.query.region || "").trim().slice(0, 100)
    const accountTypeParam = String(req.query.accountType || "all").trim().toLowerCase()
    if (!["all", "talent", "creator"].includes(accountTypeParam)) return res.status(400).json({ error: "invalid_account_type" })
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

    if (accountTypeParam !== "all") {
      const activeTalentAssignments = await TalentRelationship.aggregate([
        { $match: { status: "active" } },
        { $lookup: { from: TalentManager.collection.name, localField: "managerUserId", foreignField: "managerUserId", as: "manager" } },
        { $match: { "manager.status": "active" } },
        { $project: { creatorUserId: 1 } },
      ])
      const talentCreatorIds = activeTalentAssignments.map((assignment: any) => assignment.creatorUserId)
      filter._id = accountTypeParam === "talent" ? { $in: talentCreatorIds } : { $nin: talentCreatorIds }
    }

    if (search) {
      const terms = search.split(/\s+/).filter(Boolean).slice(0, 6)
      for (const term of terms) {
        // Match from the beginning of a name/handle token. Substring matching
        // made short queries such as "Fe" return unrelated creators whose
        // hidden social handle happened to contain those letters in the middle.
        const matcher = new RegExp(`^${escapeRegex(term)}`, "i")
        clauses.push({ $or: [
          { firstName: matcher },
          { lastName: matcher },
          { username: matcher },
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

    const activeTalentAssignments = users.length ? await TalentRelationship.aggregate([
      { $match: { creatorUserId: { $in: users.map((creator: any) => creator._id) }, status: "active" } },
      { $lookup: { from: TalentManager.collection.name, localField: "managerUserId", foreignField: "managerUserId", as: "manager" } },
      { $match: { "manager.status": "active" } },
      { $project: { creatorUserId: 1 } },
    ]) : []
    const talentCreatorIds = new Set(activeTalentAssignments.map((assignment: any) => String(assignment.creatorUserId)))

    return res.json({
      creators: users.map((creator: any) => serializeBusinessDirectoryCreator(creator, talentCreatorIds.has(String(creator._id)))),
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

const BUSINESS_CREATOR_NICHE_ALIASES: Record<string, string[]> = {
  "beauty & personal care": ["beauty", "skincare", "skin care", "makeup", "cosmetics", "haircare", "hair care", "personal care"],
  "fashion & apparel": ["fashion", "apparel", "clothing", "outfit", "style", "streetwear"],
  "food & beverage": ["food", "beverage", "cooking", "recipe", "restaurant", "baking"],
  "health & wellness": ["health", "wellness", "fitness", "nutrition", "mental health"],
  "home & lifestyle": ["home", "lifestyle", "interior", "decor", "diy"],
  "travel & hospitality": ["travel", "hospitality", "tourism", "hotel", "travel creator"],
  technology: ["technology", "tech", "gaming", "software", "gadgets"],
  entertainment: ["entertainment", "music", "film", "tv", "pop culture"],
  "retail & e-commerce": ["retail", "e-commerce", "ecommerce", "shopping", "product"],
}

function normalizeNicheSignal(value: unknown) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim()
}

function creatorNicheFitScore(nicheValue: unknown, signals: string[]) {
  const niche = normalizeNicheSignal(nicheValue)
  if (!niche) return 0
  const nicheTerms = new Set(niche.split(/\s+/).filter((term) => term.length > 2 && !["and", "the", "for", "with"].includes(term)))
  let best = 0
  for (const signal of signals) {
    if (!signal) continue
    const normalized = normalizeNicheSignal(signal)
    if (!normalized) continue
    if (niche === normalized || niche.includes(normalized) || normalized.includes(niche)) {
      best = Math.max(best, 100)
      continue
    }
    const signalTerms = new Set(normalized.split(/\s+/).filter((term) => term.length > 2 && !["and", "the", "for", "with"].includes(term)))
    const overlap = [...signalTerms].filter((term) => nicheTerms.has(term)).length
    if (overlap) best = Math.max(best, 55 + Math.round(35 * overlap / Math.max(1, Math.min(signalTerms.size, nicheTerms.size))))
  }
  return best
}

function newYorkDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date)
  const part = (type: string) => parts.find((item) => item.type === type)?.value || ""
  return `${part("year")}-${part("month")}-${part("day")}`
}

export async function getBusinessCreatorSpotlight(req: Request, res: Response) {
  try {
    const workspace: any = req.businessWorkspace
    if (!workspace?._id || workspace.status !== "active") return res.status(404).json({ error: "business_workspace_not_found" })
    const today = newYorkDateKey()

    const loadCreator = async (creatorUserId: string) => {
      if (!creatorUserId) return null
      const user: any = await User.findOne({ _id: creatorUserId, role: { $in: [...PUBLIC_CREATOR_ROLES] }, "publicProfile.published": { $ne: false } })
        .select([
          "firstName", "lastName", "username", "birthday", "creatorProfile.niche", "creatorProfile.bio",
          "creatorProfile.contentStyle", "creatorProfile.languages", "creatorProfile.featuredWork",
          "creatorProfile.featuredWorkPlatformOrder", "creatorProfile.featuredWorkPlatformVisibility",
          "publicProfile", "plan", "planExpiresAt", "profilePhotoMime", "updatedAt", "totalEmailsSent", "emailUsage.sent",
          "addresses.city", "addresses.country", "addresses.showOnProfile", "city", "country",
          "socialAccounts.instagram.handle", "socialAccounts.instagram.followers", "socialAccounts.instagram.avgViews", "socialAccounts.instagram.engagementRate", "socialAccounts.instagram.mediaCount", "socialAccounts.instagram.avgLikes", "socialAccounts.instagram.avgComments", "socialAccounts.instagram.topCountry", "socialAccounts.instagram.ageRange", "socialAccounts.instagram.genderSplit", "socialAccounts.instagram.accountType", "socialAccounts.instagram.bio", "socialAccounts.instagram.connected", "socialAccounts.instagram.platformVerified", "socialAccounts.instagram.source",
          "socialAccounts.tiktok.handle", "socialAccounts.tiktok.followers", "socialAccounts.tiktok.avgViews", "socialAccounts.tiktok.engagementRate", "socialAccounts.tiktok.mediaCount", "socialAccounts.tiktok.avgLikes", "socialAccounts.tiktok.avgComments", "socialAccounts.tiktok.topCountry", "socialAccounts.tiktok.ageRange", "socialAccounts.tiktok.genderSplit", "socialAccounts.tiktok.accountType", "socialAccounts.tiktok.bio", "socialAccounts.tiktok.connected", "socialAccounts.tiktok.platformVerified", "socialAccounts.tiktok.source",
          "socialAccounts.youtube.handle", "socialAccounts.youtube.followers", "socialAccounts.youtube.avgViews", "socialAccounts.youtube.engagementRate", "socialAccounts.youtube.mediaCount", "socialAccounts.youtube.avgLikes", "socialAccounts.youtube.avgComments", "socialAccounts.youtube.topCountry", "socialAccounts.youtube.ageRange", "socialAccounts.youtube.genderSplit", "socialAccounts.youtube.accountType", "socialAccounts.youtube.bio", "socialAccounts.youtube.connected", "socialAccounts.youtube.platformVerified", "socialAccounts.youtube.source",
        ].join(" ")).lean()
      if (!user) return null
      const talentAccess = await hasActiveTalentUserEmailAccess(user._id)
      const activitySignals = (Number(user.totalEmailsSent) || 0) + (Number(user.emailUsage?.sent) || 0)
      return {
        profile: serializeBusinessDirectoryCreator(user, talentAccess),
        tier: talentAccess ? "talent" : ["free", "pro", "plus", "max"].includes(String(user.plan).toLowerCase()) ? String(user.plan).toLowerCase() : "free",
        isTalent: talentAccess,
        activeOnPlatform: activitySignals >= 5,
      }
    }

    if (workspace.creatorSpotlightDate === today && workspace.creatorSpotlightUserId) {
      const current = await loadCreator(String(workspace.creatorSpotlightUserId))
      if (current) return res.json({ ...current, date: today, reason: "Daily creator spotlight", featuredFor: ["Business niche match", ...(current.activeOnPlatform ? ["Active on WeCollably"] : []), current.isTalent ? "Talent creator" : `${current.tier[0].toUpperCase()}${current.tier.slice(1)} plan`] })
    }

    const categories = [...new Set([
      ...(Array.isArray(workspace.categories) ? workspace.categories : []),
      workspace.category,
    ].map((value) => String(value || "").trim()).filter((value) => value && normalizeNicheSignal(value) !== "other"))]
    const tags = Array.isArray(workspace.tags) ? workspace.tags.map((value: unknown) => String(value || "").trim()).filter(Boolean) : []
    const signals = [...new Set([...categories.flatMap((category) => [category, ...(BUSINESS_CREATOR_NICHE_ALIASES[category.toLowerCase()] || [])]), ...tags])]
    const meaningfulSignals = signals.map(normalizeNicheSignal).filter((signal) => signal.length >= 3)
    const creatorFilter: any = {
      role: { $in: [...PUBLIC_CREATOR_ROLES] },
      "publicProfile.published": { $ne: false },
      "creatorProfile.niche": { $type: "string", $ne: "" },
      $or: [
        { "socialAccounts.instagram.handle": { $type: "string", $ne: "" } },
        { "socialAccounts.tiktok.handle": { $type: "string", $ne: "" } },
        { "socialAccounts.youtube.handle": { $type: "string", $ne: "" } },
      ],
    }
    if (meaningfulSignals.length) {
      creatorFilter["creatorProfile.niche"] = {
        $type: "string", $ne: "",
        $regex: meaningfulSignals.map(escapeRegex).join("|"),
        $options: "i",
      }
    }
    const candidates: any[] = await User.find(creatorFilter)
      .select("_id creatorProfile.niche plan totalEmailsSent emailUsage.sent updatedAt")
      .sort({ totalEmailsSent: -1, updatedAt: -1, _id: 1 })
      .limit(500)
      .lean()
    if (!candidates.length) return res.json({ profile: null, date: today, reason: "No matching creator yet" })

    const talentAssignments = await TalentRelationship.aggregate([
      { $match: { creatorUserId: { $in: candidates.map((creator: any) => creator._id) }, status: "active" } },
      { $lookup: { from: TalentManager.collection.name, localField: "managerUserId", foreignField: "managerUserId", as: "manager" } },
      { $match: { "manager.status": "active" } },
      { $project: { creatorUserId: 1 } },
    ])
    const talentIds = new Set(talentAssignments.map((item: any) => String(item.creatorUserId)))
    const ranked = candidates.map((creator: any) => {
      const isTalent = talentIds.has(String(creator._id))
      const nicheFit = meaningfulSignals.length ? creatorNicheFitScore(creator.creatorProfile?.niche, signals) : 72
      const tier = isTalent ? "talent" : String(creator.plan || "free").toLowerCase()
      const activity = Math.min(15, Math.log10(Math.max(0, Number(creator.totalEmailsSent) || 0) + 1) * 5)
        + Math.min(5, Math.log10(Math.max(0, Number(creator.emailUsage?.sent) || 0) + 1) * 2)
      const tierWeight: Record<string, number> = { talent: 30, max: 20, plus: 12, pro: 6, free: 0 }
      return { creator, isTalent, tier, nicheFit, activity, weight: 1 + nicheFit * 100 + activity * 50 + (tierWeight[tier] ?? 0) }
    }).filter((item) => !meaningfulSignals.length || item.nicheFit > 0)
    if (!ranked.length) return res.json({ profile: null, date: today, reason: "No creator matches your business categories yet" })

    const recent = (workspace.creatorSpotlightHistory || [])
      .filter((item: any) => item.dateKey && item.dateKey < today)
      .slice(-7)
      .map((item: any) => String(item.creatorUserId))
    const freshPool = ranked.filter((item) => !recent.includes(String(item.creator._id)))
    const pool = freshPool.length ? freshPool : ranked
    const seed = createHash("sha256").update(`${String(workspace._id)}:${today}`).digest().readUInt32BE(0) / 0xffffffff
    const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0)
    let cursor = seed * totalWeight
    let selected = pool[pool.length - 1]
    for (const item of pool) {
      cursor -= item.weight
      if (cursor <= 0) { selected = item; break }
    }

    const history = [...(workspace.creatorSpotlightHistory || [])
      .filter((item: any) => item.dateKey && item.dateKey >= today.slice(0, 4) + "-01-01")
      .map((item: any) => ({ creatorUserId: String(item.creatorUserId), dateKey: String(item.dateKey) })),
    { creatorUserId: String(selected.creator._id), dateKey: today }].slice(-32)
    await BusinessWorkspace.updateOne(
      { _id: workspace._id, creatorSpotlightDate: { $ne: today } },
      { $set: { creatorSpotlightDate: today, creatorSpotlightUserId: String(selected.creator._id), creatorSpotlightHistory: history } },
    )
    const storedWorkspace: any = await BusinessWorkspace.findById(workspace._id).select("creatorSpotlightDate creatorSpotlightUserId creatorSpotlightHistory").lean()
    const winner = await loadCreator(String(storedWorkspace?.creatorSpotlightUserId || selected.creator._id))
    if (!winner) return res.json({ profile: null, date: today, reason: "No matching creator yet" })
    return res.json({
      ...winner,
      date: today,
      reason: "Daily creator spotlight",
      featuredFor: [meaningfulSignals.length ? "Business niche match" : "Creator spotlight", ...(winner.activeOnPlatform ? ["Active on WeCollably"] : []), winner.isTalent ? "Talent creator" : `${winner.tier[0].toUpperCase()}${winner.tier.slice(1)} plan`],
    })
  } catch (error) {
    console.error("getBusinessCreatorSpotlight error:", error)
    return res.status(500).json({ error: "could_not_load_business_creator_spotlight" })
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
  if (body.description !== undefined) {
    const description = String(body.description || "").trim()
    if (description.length > BRAND_DESCRIPTION_MAX_LENGTH) {
      return res.status(400).json({ error: "business_description_too_long", maxLength: BRAND_DESCRIPTION_MAX_LENGTH })
    }
    patch.description = description
  }
  if (body.categories !== undefined) {
    if (!Array.isArray(body.categories) || body.categories.length < 1 || body.categories.length > 2 || body.categories.some((value: unknown) => typeof value !== "string" || !(BUSINESS_CATEGORIES as readonly string[]).includes(value)) || new Set(body.categories).size !== body.categories.length) {
      return res.status(400).json({ error: "business_categories_must_select_one_or_two_distinct_categories" })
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
  if (body.directoryVisible !== undefined) {
    if (typeof body.directoryVisible !== "boolean") return res.status(400).json({ error: "business_directory_visibility_invalid" })
    patch.directoryVisible = body.directoryVisible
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
    const serialized = serializeWorkspace(workspace)
    return res.json({ bannerUrl: serialized.bannerUrl, profileBannerUrl: serialized.profileBannerUrl })
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || "business_banner_upload_failed" })
  }
}

export async function uploadBusinessWorkspaceCardBanner(req: Request, res: Response) {
  const file = req.file
  if (!file?.buffer) return res.status(400).json({ error: "business_card_banner_image_required" })
  try {
    const processed = await processImageUpload(file.buffer, file.mimetype)
    const workspace: any = req.businessWorkspace
    workspace.cardBannerData = processed.buffer
    workspace.cardBannerMime = processed.mime
    workspace.hasCardBanner = true
    await workspace.save()
    await syncWorkspaceBrand(workspace)
    return res.json({ cardBannerUrl: serializeWorkspace(workspace).cardBannerUrl })
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || "business_card_banner_upload_failed" })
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

async function getPublicBusinessImage(workspaceId: string, kind: "logo" | "banner" | "card-banner", res: Response) {
  if (!mongoose.isValidObjectId(workspaceId)) return res.status(404).send("Business image not found")
  const dataField = kind === "logo" ? "logoData" : kind === "banner" ? "bannerData" : "cardBannerData"
  const mimeField = kind === "logo" ? "logoMime" : kind === "banner" ? "bannerMime" : "cardBannerMime"
  const hasField = kind === "logo" ? "hasLogo" : kind === "banner" ? "hasBanner" : "hasCardBanner"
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

export async function getPublicBusinessWorkspaceCardBanner(req: Request, res: Response) {
  try { return await getPublicBusinessImage(String(req.params.workspaceId || ""), "card-banner", res) }
  catch (error) { console.error("[getPublicBusinessWorkspaceCardBanner] failed:", error); return res.status(404).send("Business card banner not found") }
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
    User.findOne({ $or: [{ username: localPart }, { reservedPlatformEmailHandles: localPart }] }).select("_id").lean(),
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

export async function updateBusinessMailboxVisibility(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const isVisible = req.body?.isVisible
  if (typeof isVisible !== "boolean") return res.status(400).json({ error: "business_mailbox_visibility_invalid" })
  const mailbox: any = await BusinessMailbox.findOneAndUpdate(
    { _id: req.params.mailboxId, workspaceId: workspace?._id, mailboxType: { $ne: "workspace" } },
    { $set: { isVisible } },
    { new: true, runValidators: true },
  )
  if (!mailbox) {
    const existing = await BusinessMailbox.exists({ _id: req.params.mailboxId, workspaceId: workspace?._id, mailboxType: "workspace" })
    if (existing) return res.status(400).json({ error: "business_workspace_contact_visibility_locked" })
    return res.status(404).json({ error: "business_email_address_not_found" })
  }
  await syncWorkspaceBrand(workspace)
  return res.json({ mailbox: serializeMailbox(mailbox) })
}

export async function inviteBusinessMember(req: Request, res: Response) {
  const workspace: any = req.businessWorkspace
  const userId = currentUserId(req)
  const firstName = String(req.body?.firstName || "").trim().slice(0, 80)
  const lastName = String(req.body?.lastName || "").trim().slice(0, 80)
  const recoveryEmail = normalizeEmail(req.body?.recoveryEmail)
  const role = String(req.body?.role || "sender")
  const customRoleId = req.body?.customRoleId || null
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
  let assignment: Awaited<ReturnType<typeof resolveAssignableRole>>
  let permissions: BusinessAccessPermissions
  let roleBasePermissions: BusinessAccessPermissions | undefined
  try {
    assignment = await resolveAssignableRole(workspace._id, role, customRoleId)
    permissions = req.body?.permissions === undefined && assignment.rolePermissions
      ? assignment.rolePermissions
      : normalizeBusinessPermissions(req.body?.permissions || EMPTY_BUSINESS_PERMISSIONS, role, workspace._id)
    roleBasePermissions = assignment.customRoleId
      ? undefined
      : req.body?.roleBasePermissions === undefined
        ? permissions
        : normalizeBusinessPermissions(req.body.roleBasePermissions, role, workspace._id)
  }
  catch (error: any) { return res.status(400).json({ error: error?.message || "business_permissions_invalid" }) }
  if (role === "admin" && !isWorkspaceAdmin(req)) return res.status(403).json({ error: "business_admin_role_assignment_required" })
  if (!await canGrantBusinessPermissions(req, permissions)) return res.status(403).json({ error: "business_role_permissions_exceed_actor_access" })
  if (!await validateWorkspaceMailboxPermissions(workspace._id, permissions)) {
    return res.status(400).json({ error: "business_mailbox_access_invalid" })
  }
  if (roleBasePermissions && !await validateWorkspaceMailboxPermissions(workspace._id, roleBasePermissions)) {
    return res.status(400).json({ error: "business_role_base_mailbox_access_invalid" })
  }

  const token = randomBytes(32).toString("base64url")
  const invite = await BusinessInvitation.create({
    workspaceId: workspace._id, firstName, lastName, email, recoveryEmail, role,
    customRoleId: assignment.customRoleId,
    permissions: assignment.customRoleId ? undefined : permissions,
    roleBasePermissions,
    permissionOverrides: assignment.customRoleId ? rolePermissionOverrides(assignment.rolePermissions || EMPTY_BUSINESS_PERMISSIONS, permissions) : undefined,
    showEmailToCreators,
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
      role: invite.role, customRoleId: assignment.customRoleId, permissions, showEmailToCreators, expiresAt: invite.expiresAt,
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

  const invitationRole: any = invite.customRoleId
    ? await BusinessCustomRole.findOne({ _id: invite.customRoleId, workspaceId: invite.workspaceId }).lean()
    : null
  if (invite.customRoleId && !invitationRole) return res.status(409).json({ error: "business_custom_role_not_found" })
  await BusinessMembership.updateOne(
    { workspaceId: invite.workspaceId, userId: currentUserId(req) },
    {
      $set: {
        role: invite.role,
        customRoleId: invite.customRoleId || null,
        permissions: invite.customRoleId ? undefined : invite.permissions,
        roleBasePermissions: invite.customRoleId ? undefined : invite.roleBasePermissions || invite.permissions,
        permissionOverrides: invite.customRoleId ? invite.permissionOverrides : undefined,
        showEmailToCreators: invite.showEmailToCreators === true,
        status: "active", invitedByUserId: invite.invitedByUserId, joinedAt: new Date(),
      },
      $unset: invite.customRoleId ? { roleBasePermissions: 1 } : { permissionOverrides: 1 },
    },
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
  const targetUserId = String(req.params.userId)
  if (targetUserId === currentUserId(req)) return res.status(403).json({ error: "business_cannot_change_own_role" })
  let assignment: Awaited<ReturnType<typeof resolveAssignableRole>>
  try { assignment = await resolveAssignableRole(req.businessWorkspace?._id, role, req.body?.customRoleId) }
  catch (error: any) { return res.status(400).json({ error: error?.message || "business_member_role_invalid" }) }
  if (role === "admin" && !isWorkspaceAdmin(req)) return res.status(403).json({ error: "business_admin_role_assignment_required" })
  let permissions: BusinessAccessPermissions
  let roleBasePermissions: BusinessAccessPermissions | undefined
  try {
    permissions = req.body?.permissions === undefined
      ? assignment.rolePermissions || resolveBusinessAccessPermissions({ role })
      : normalizeBusinessPermissions(req.body.permissions, role, req.businessWorkspace?._id)
    roleBasePermissions = assignment.customRoleId
      ? undefined
      : req.body?.roleBasePermissions === undefined
        ? permissions
        : normalizeBusinessPermissions(req.body.roleBasePermissions, role, req.businessWorkspace?._id)
  } catch (error: any) { return res.status(400).json({ error: error?.message || "business_permissions_invalid" }) }
  if (!await validateWorkspaceMailboxPermissions(req.businessWorkspace?._id, permissions)) return res.status(400).json({ error: "business_mailbox_access_invalid" })
  if (roleBasePermissions && !await validateWorkspaceMailboxPermissions(req.businessWorkspace?._id, roleBasePermissions)) return res.status(400).json({ error: "business_role_base_mailbox_access_invalid" })
  if (!await canGrantBusinessPermissions(req, permissions)) return res.status(403).json({ error: "business_role_permissions_exceed_actor_access" })
  const member: any = await BusinessMembership.findOne({
    workspaceId: req.businessWorkspace?._id,
    userId: { $eq: targetUserId, $ne: String(req.businessWorkspace?.ownerUserId || "") },
    status: "active",
    role: { $ne: "owner" },
  })
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  if (member.role === "admin" && !isWorkspaceAdmin(req)) return res.status(403).json({ error: "business_admin_member_protected" })
  member.role = role
  member.customRoleId = assignment.customRoleId
  member.roleBasePermissions = roleBasePermissions
  if (assignment.customRoleId) {
    member.permissions = undefined
    member.permissionOverrides = rolePermissionOverrides(assignment.rolePermissions || EMPTY_BUSINESS_PERMISSIONS, permissions)
  } else if (role === "custom") {
    member.permissions = permissions
    member.permissionOverrides = undefined
  } else {
    member.permissions = req.body?.permissions === undefined ? undefined : permissions
    member.permissionOverrides = undefined
  }
  await member.save()
  return res.json({ ok: true, role: member.role, customRoleId: member.customRoleId ? String(member.customRoleId) : null, permissions: resolveBusinessAccessPermissions({ ...member.toObject(), rolePermissions: assignment.rolePermissions }) })
}

export async function updateBusinessMemberPermissions(req: Request, res: Response) {
  const targetUserId = String(req.params.userId)
  if (targetUserId === currentUserId(req)) return res.status(403).json({ error: "business_cannot_change_own_permissions" })
  const member: any = await BusinessMembership.findOne({
    workspaceId: req.businessWorkspace?._id,
    userId: { $eq: targetUserId, $ne: String(req.businessWorkspace?.ownerUserId || "") },
    status: "active",
    role: { $ne: "owner" },
  })
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  if (member.role === "admin" && !isWorkspaceAdmin(req)) return res.status(403).json({ error: "business_admin_member_protected" })
  const role = String(req.body?.role || member.role || "sender")
  const customRoleId = req.body?.customRoleId === undefined ? member.customRoleId : req.body.customRoleId
  let assignment: Awaited<ReturnType<typeof resolveAssignableRole>>
  try { assignment = await resolveAssignableRole(req.businessWorkspace?._id, role, customRoleId) }
  catch (error: any) { return res.status(400).json({ error: error?.message || "business_member_role_invalid" }) }
  if (role === "admin" && !isWorkspaceAdmin(req)) return res.status(403).json({ error: "business_admin_role_assignment_required" })
  let permissions: BusinessAccessPermissions
  try { permissions = normalizeBusinessPermissions(req.body?.permissions, role, req.businessWorkspace?._id) }
  catch (error: any) { return res.status(400).json({ error: error?.message || "business_permissions_invalid" }) }
  if (!await validateWorkspaceMailboxPermissions(req.businessWorkspace?._id, permissions)) {
    return res.status(400).json({ error: "business_mailbox_access_invalid" })
  }
  if (req.body?.showEmailToCreators !== undefined && typeof req.body.showEmailToCreators !== "boolean") {
    return res.status(400).json({ error: "business_member_creator_email_visibility_invalid" })
  }
  if (!await canGrantBusinessPermissions(req, permissions)) return res.status(403).json({ error: "business_role_permissions_exceed_actor_access" })
  if (req.body?.showEmailToCreators !== undefined && !isWorkspaceAdmin(req) && !businessHasPermission(req, "canManageCreatorVisibility")) {
    return res.status(403).json({ error: "business_creator_visibility_permission_required" })
  }
  if (req.body?.showEmailToCreators === true) {
    try { await ensureBusinessTeamMailbox(req.businessWorkspace, member.userId, currentUserId(req)) }
    catch (error: any) { return res.status(409).json({ error: error?.message || "business_member_mailbox_setup_failed" }) }
  }
  if (!member.customRoleId && !member.roleBasePermissions) {
    member.roleBasePermissions = member.role === "custom"
      ? resolveBusinessAccessPermissions({ role: "custom", permissions: member.permissions || EMPTY_BUSINESS_PERMISSIONS })
      : resolveBusinessAccessPermissions({ role: member.role })
  }
  member.role = role as any
  member.customRoleId = assignment.customRoleId
  if (assignment.customRoleId) {
    member.permissions = undefined
    member.permissionOverrides = rolePermissionOverrides(assignment.rolePermissions || EMPTY_BUSINESS_PERMISSIONS, permissions)
  } else {
    member.permissions = permissions
    member.permissionOverrides = undefined
  }
  if (typeof req.body?.showEmailToCreators === "boolean") member.showEmailToCreators = req.body.showEmailToCreators
  await member.save()
  await syncWorkspaceBrand(req.businessWorkspace)
  return res.json({ ok: true, permissions: resolveBusinessAccessPermissions({ ...member.toObject(), rolePermissions: assignment.rolePermissions }) })
}

export async function updateBusinessMemberCreatorVisibility(req: Request, res: Response) {
  const visible = req.body?.visible
  if (typeof visible !== "boolean") return res.status(400).json({ error: "business_member_creator_email_visibility_invalid" })
  const targetUserId = String(req.params.userId)
  const canManageSomeoneElse = businessHasPermission(req, "canManageTeam")
  if (!isWorkspaceAdmin(req) && !businessHasPermission(req, "canManageCreatorVisibility")) {
    return res.status(403).json({ error: "business_creator_visibility_permission_required" })
  }
  if (!isWorkspaceAdmin(req) && targetUserId !== currentUserId(req) && !canManageSomeoneElse) {
    return res.status(403).json({ error: "business_creator_visibility_self_only" })
  }
  const member = await BusinessMembership.findOne({
    workspaceId: req.businessWorkspace?._id,
    userId: targetUserId,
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
  const targetUserId = String(req.params.userId)
  if (targetUserId === currentUserId(req)) return res.status(403).json({ error: "business_cannot_remove_self" })
  const member = await BusinessMembership.findOne({
    workspaceId: req.businessWorkspace?._id,
    userId: { $eq: targetUserId, $ne: String(req.businessWorkspace?.ownerUserId || "") },
    status: "active",
    role: { $ne: "owner" },
  })
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  if (member.role === "admin" && !isWorkspaceAdmin(req)) return res.status(403).json({ error: "business_admin_member_protected" })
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
  const [rows, total] = await Promise.all([
    BusinessConversation.find(query).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    BusinessConversation.countDocuments(query),
  ])
  const contactPhotos = await getBusinessContactPhotoUrls(rows.map((row: any) => row.contactEmail))
  const scopeMailboxKey = mailboxId || (allowedMailboxIds === null ? "all-mailboxes" : allowedMailboxIds.slice().sort().join(","))
  const counts = await getCachedBusinessInboxCounts(`${String(workspaceId)}:${scopeMailboxKey}`, baseScope)
  return res.json({
    data: rows.map((row: any) => serializeBusinessConversation(row, contactPhotos.get(normalizeEmail(row.contactEmail)) || null)), total, page, limit,
    pages: Math.max(1, Math.ceil(total / limit)),
    counts,
  })
}

export async function getBusinessInboxUnreadSummary(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  if (!workspaceId) return res.status(404).json({ error: "business_workspace_not_found" })

  try {
    const mailboxRows: any[] = await BusinessMailbox.find({ workspaceId }).select({ _id: 1 }).lean()
    const readableMailboxIds = mailboxRows
      .map((mailbox) => String(mailbox._id))
      .filter((mailboxId) => businessCanAccessMailbox(req, mailboxId))
    if (!readableMailboxIds.length) return res.json({ unreadByMailbox: {}, totalUnread: 0 })

    const groups: any[] = await BusinessConversation.aggregate([
      {
        $match: {
          workspaceId,
          mailboxId: { $in: readableMailboxIds.map((id) => new mongoose.Types.ObjectId(id)) },
          status: "open",
        },
      },
      { $group: { _id: "$mailboxId", unreadCount: { $sum: { $ifNull: ["$unreadCount", 0] } } } },
    ])

    const unreadByMailbox: Record<string, number> = Object.fromEntries(readableMailboxIds.map((id) => [id, 0]))
    for (const group of groups) unreadByMailbox[String(group._id)] = Number(group.unreadCount || 0)
    return res.json({
      unreadByMailbox,
      totalUnread: Object.values(unreadByMailbox).reduce((total, count) => total + count, 0),
    })
  } catch (error) {
    console.error("[businessInbox] unread summary lookup failed:", error)
    return res.status(500).json({ error: "could_not_load_business_inbox_unread_summary" })
  }
}

export async function listBusinessInboxCategories(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  if (workspaceId) await ensureBusinessTeamInboxCategory(workspaceId)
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
  if (!["tag", "calendar", "gift", "briefcase", "users"].includes(icon)) return res.status(400).json({ error: "business_inbox_category_icon_invalid" })
  if (name.toLowerCase() === "team") return res.status(409).json({ error: "business_inbox_category_system_name_reserved" })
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
  if (!["tag", "calendar", "gift", "briefcase", "users"].includes(icon)) return res.status(400).json({ error: "business_inbox_category_icon_invalid" })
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
  const category = await BusinessInboxCategory.findOneAndDelete({ _id: categoryId, workspaceId, systemKey: { $ne: "team" } }).lean()
  if (!category) {
    const exists = await BusinessInboxCategory.exists({ _id: categoryId, workspaceId })
    return res.status(exists ? 400 : 404).json({ error: exists ? "business_inbox_category_protected" : "business_inbox_category_not_found" })
  }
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
  const campaignApplicationIds = Array.isArray(conversation.campaignApplicationIds) ? conversation.campaignApplicationIds : []
  const applications: any[] = campaignApplicationIds.length
    ? await BusinessCampaignApplication.find({ _id: { $in: campaignApplicationIds }, workspaceId: req.businessWorkspace?._id }).select("_id campaignId status creatorUserId notificationDeliveryId").lean()
    : []
  const campaignIds = [...new Set(applications.map((application) => String(application.campaignId)))].filter(mongoose.isValidObjectId).map((id) => new mongoose.Types.ObjectId(id))
  const campaigns: any[] = campaignIds.length
    ? await BusinessCampaign.find({ _id: { $in: campaignIds }, workspaceId: req.businessWorkspace?._id }).select("_id title").lean()
    : []
  const campaignTitles = new Map(campaigns.map((campaign) => [String(campaign._id), campaign.title]))
  const creatorIds = [...new Set(applications.map((application) => String(application.creatorUserId)))].filter(mongoose.isValidObjectId)
  const creators: any[] = creatorIds.length
    ? await User.find({ _id: { $in: creatorIds }, role: { $in: [...PUBLIC_CREATOR_ROLES] } }).select("_id firstName lastName username").lean() as any[]
    : []
  const creatorNames = new Map(creators.map((creator) => [String(creator._id), [creator.firstName, creator.lastName].filter(Boolean).join(" ").trim() || creator.username || "Creator"]))
  const campaignApplications = applications.map((application) => ({
    id: String(application._id), campaignId: String(application.campaignId),
    campaignTitle: campaignTitles.get(String(application.campaignId)) || "Campaign",
    status: application.status, creatorName: creatorNames.get(String(application.creatorUserId)) || "Creator",
    notificationDeliveryId: application.notificationDeliveryId || null,
  }))
  return res.json({ conversation: { ...serializeBusinessConversation({ ...conversation, unreadCount: 0 }, contactPhotos.get(normalizeEmail(conversation.contactEmail)) || null), campaignApplications }, messages: messages.map(serializeBusinessMessage) })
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
  const campaignApplicationId = String(req.body?.campaignApplicationId || "").trim()
  let campaignApplication: any = null
  if (campaignApplicationId) {
    if (!mongoose.isValidObjectId(campaignApplicationId)) return res.status(400).json({ error: "campaign_application_id_invalid" })
    campaignApplication = await BusinessCampaignApplication.findOne({ _id: campaignApplicationId, workspaceId }).select("_id creatorUserId").lean()
    if (!campaignApplication) return res.status(404).json({ error: "campaign_application_not_found" })
    const creator: any = await User.findById(campaignApplication.creatorUserId).select("username").lean()
    const expectedAddress = normalizeEmail(`${String(creator?.username || "").trim()}@${getMailDomain()}`)
    if (!creator?.username || !isPlatformEmailAddress(to) || to !== expectedAddress) {
      return res.status(400).json({ error: "campaign_application_recipient_mismatch" })
    }
  }
  const subject = String(replyToConversation?.subject || req.body?.subject || "").trim().slice(0, 250)
  const submittedHtml = sanitizeBusinessEmailHtml(req.body?.html)
  let text = String(req.body?.text || businessHtmlToText(submittedHtml)).trim().slice(0, 20_000)
  let html = submittedHtml || safeTextHtml(text)
  const formId = String(req.body?.formId || "").trim()
  let formResponseId = ""
  let selectedEmailForm: any = null
  if (formId) {
    if (!mongoose.isValidObjectId(formId)) return res.status(400).json({ error: "email_form_id_invalid" })
    selectedEmailForm = await EmailForm.findOne({ _id: formId, scope: "business", workspaceId, isActive: true }).lean()
    if (!selectedEmailForm) return res.status(404).json({ error: "email_form_not_found" })
    if (!text.includes("{{form_link}}") && !html.includes("{{form_link}}")) {
      text = `${text}\n\nComplete this form: {{form_link}}`.trim()
      html = `${html}<p>{{form_link}}</p>`
    }
  } else if (text.includes("{{form_link}}") || html.includes("{{form_link}}")) {
    return res.status(400).json({ error: "email_form_required_for_form_link" })
  }
  if (!subject) return res.status(400).json({ error: "business_email_subject_required" })
  if (!text) return res.status(400).json({ error: "business_email_body_required" })
  const idempotencyKey = String(req.body?.idempotencyKey || "").trim().slice(0, 100)
  if (!/^[a-zA-Z0-9_-]{12,100}$/.test(idempotencyKey)) return res.status(400).json({ error: "business_email_idempotency_key_required" })

  const existing = await BusinessMessage.findOne({ workspaceId, idempotencyKey })
  if (existing && String(existing.mailboxId) !== String(mailbox._id)) {
    return res.status(409).json({ error: "business_email_idempotency_key_conflict" })
  }
  if (existing?.status === "sent" || existing?.status === "delivered") {
    if (campaignApplication) {
      if (normalizeEmail(existing.toAddress) !== to) return res.status(409).json({ error: "business_email_idempotency_key_conflict" })
      await BusinessCampaignApplication.updateOne({ _id: campaignApplication._id, workspaceId }, { $set: { businessContactConversationId: existing.conversationId } })
      await BusinessConversation.updateOne({ _id: existing.conversationId, workspaceId }, { $addToSet: { campaignApplicationIds: campaignApplication._id } })
    }
    return res.json({ ok: true, conversationId: String(existing.conversationId), message: serializeBusinessMessage(existing) })
  }
  if (existing && existing.status !== "failed") return res.status(409).json({ error: "business_email_send_in_progress" })

  let conversation: any = replyToConversation
  let createdConversation = false
  if (!conversation) {
    conversation = await BusinessConversation.findOne({ workspaceId, mailboxId: mailbox._id, contactEmail: to }).sort({ lastMessageAt: -1 })
    if (!conversation) {
      const teamMailboxRecipient = isPlatformEmailAddress(to) && await BusinessMailbox.exists({ workspaceId, address: to })
      const teamCategory = teamMailboxRecipient ? await ensureBusinessTeamInboxCategory(workspaceId) : null
      conversation = await BusinessConversation.create({
        workspaceId, mailboxId, contactEmail: to,
        replyToken: randomBytes(10).toString("hex"),
        contactName: String(req.body?.contactName || "").trim().slice(0, 120),
        subject, lastMessageAt: new Date(), lastDirection: "outbound", lastPreview: messagePreview(text),
        unreadCount: 0, status: "open",
        ...(teamCategory ? { categoryId: teamCategory._id } : {}),
      })
      createdConversation = true
    }
  }
  if (!conversation.replyToken) {
    conversation.replyToken = randomBytes(10).toString("hex")
    await conversation.save()
  }

  if (selectedEmailForm) {
    const link = await issueEmailFormLink({ formId: selectedEmailForm._id, scope: "business", workspaceId, recipientEmail: to, recipientName: String(replyToConversation?.contactName || req.body?.contactName || "").trim().slice(0, 120), subject, conversationId: conversation._id, formName: selectedEmailForm.name, fields: selectedEmailForm.fields })
    formResponseId = String(link.response._id)
    const anchor = `<a href="${link.url}" style="color:#5e51a8;font-weight:700">Complete the form</a>`
    html = html.split("{{form_link}}").join(anchor)
    text = text.split("{{form_link}}").join(link.url)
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
    if (formResponseId) await setEmailFormLinkDelivery(formResponseId, "failed")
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
        if (formResponseId) await setEmailFormLinkDelivery(formResponseId, "failed")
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
    if (formResponseId) await setEmailFormLinkDelivery(formResponseId, "sent")
    conversation.lastMessageAt = new Date()
    conversation.lastDirection = "outbound"
    conversation.lastPreview = messagePreview(text)
    conversation.subject = subject
    conversation.status = "open"
    await conversation.save()
    if (campaignApplication) {
      await BusinessCampaignApplication.updateOne({ _id: campaignApplication._id, workspaceId }, { $set: { businessContactConversationId: conversation._id } })
      await BusinessConversation.updateOne({ _id: conversation._id, workspaceId }, { $addToSet: { campaignApplicationIds: campaignApplication._id } })
    }
    return res.json({ ok: true, conversationId: String(conversation._id), message: serializeBusinessMessage(message) })
  } catch (error: any) {
    message.status = "failed"
    message.error = String(error?.message || "business_email_send_failed").slice(0, 500)
    await message.save()
    if (formResponseId) await setEmailFormLinkDelivery(formResponseId, "failed")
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
