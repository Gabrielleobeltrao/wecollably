import type { Request, Response } from "express"
import { createHash, randomBytes } from "node:crypto"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { AdminEmailMailbox } from "../models/adminEmail.js"
import { BusinessConversation } from "../models/businessConversation.js"
import { BusinessInboxCategory } from "../models/businessInboxCategory.js"
import { BusinessInvitation } from "../models/businessInvitation.js"
import { BUSINESS_MEMBER_ROLES, BusinessMembership } from "../models/businessMembership.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessMessage } from "../models/businessMessage.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { ensurePlatformEmailUsername } from "../lib/username.js"
import { getMailDomain } from "../services/adminEmail.js"
import { getMailer } from "../services/mailer/index.js"
import { sendSystemEmail } from "../services/mailer/system.js"
import { deliverInternalEmail, isPlatformEmailAddress } from "../services/internalEmail.js"
import { getAttachmentInfo, openDownloadStream } from "../services/attachmentStorage.js"
import { processImageUpload } from "../services/imageUpload.js"
import { PUBLIC_CREATOR_ROLES, serializePublicCreatorProfile } from "./creatorProfile.controller.js"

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

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex")
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char))
}

function normalizeEmail(value: unknown) {
  return String(value || "").trim().toLowerCase()
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function safeTextHtml(value: string) {
  return `<div style="font-family:Arial,sans-serif;white-space:pre-wrap;line-height:1.6">${escapeHtml(value)}</div>`
}

function publicCreatorPlatformQuery(
  platform: typeof CREATOR_DIRECTORY_PLATFORMS[number]["id"],
  followerRange: Record<string, number> = {},
) {
  const visibilityKey = CREATOR_DIRECTORY_PLATFORMS.find((item) => item.id === platform)!.visibilityKey
  const clauses: any[] = [
    { [`socialAccounts.${platform}.handle`]: { $type: "string", $ne: "" } },
    { $or: [
      { "publicProfile.socialVisibilityConfigured": { $ne: true } },
      { [`publicProfile.${visibilityKey}`]: true },
    ] },
  ]
  if (Object.keys(followerRange).length) clauses.push({ [`socialAccounts.${platform}.followers`]: followerRange })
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
    category: workspace.category || "",
    tags: Array.isArray(workspace.tags) ? workspace.tags : [],
    website: workspace.website || "",
    contactEmail: workspace.contactEmail || "",
    contactPhone: workspace.contactPhone || "",
    city: workspace.city || "",
    country: workspace.country || "",
    bannerUrl: workspace.hasBanner ? `/business/public/workspaces/${workspaceId}/banner?v=${version}` : "",
    logoUrl: workspace.hasLogo ? `/business/public/workspaces/${workspaceId}/logo?v=${version}` : workspace.logoUrl || "",
    contacts: (workspace.contacts || []).map((contact: any) => ({
      id: String(contact._id), name: contact.name || "", title: contact.title || "",
      email: contact.email || "", phone: contact.phone || "",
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

async function businessOverview(req: Request) {
  const workspace: any = req.businessWorkspace
  const membership: any = req.businessMembership
  const [memberships, invitations, mailboxes] = await Promise.all([
    BusinessMembership.find({ workspaceId: workspace._id, status: "active" }).sort({ role: 1, createdAt: 1 }).lean(),
    BusinessInvitation.find({ workspaceId: workspace._id, status: "pending", expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean(),
    // Keep archived addresses visible so their inbox history is still reachable.
    BusinessMailbox.find({ workspaceId: workspace._id }).sort({ isActive: -1, isPrimary: -1, createdAt: 1 }).lean(),
  ])
  const users = await User.find({ _id: { $in: memberships.map((item: any) => item.userId) } })
    .select("firstName lastName name email username").lean() as any[]
  const userById = new Map(users.map((user: any) => [String(user._id), user]))
  const fromUser = req.user as any
  const domain = getMailDomain()

  return {
    workspace: serializeWorkspace(workspace),
    membership: { userId: currentUserId(req), role: membership.role },
    team: memberships.map((item: any) => {
      const user = userById.get(String(item.userId)) || {}
      return {
        userId: String(item.userId), role: item.role, status: item.status,
        name: [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.name || "Business team member",
        email: user.email || "", platformEmail: user.username && domain ? `${user.username}@${domain}` : "",
        joinedAt: item.joinedAt || item.createdAt,
      }
    }),
    invitations: invitations.map((item: any) => ({
      id: String(item._id), email: item.email, role: item.role, expiresAt: item.expiresAt, createdAt: item.createdAt,
    })),
    mailboxes: mailboxes.map(serializeMailbox),
    platformEmail: fromUser?.username && domain ? `${fromUser.username}@${domain}` : "",
    mailDomain: domain,
  }
}

function normalizeContacts(raw: unknown) {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw) || raw.length > 30) throw new Error("contacts_invalid")
  return raw.map((item: any) => {
    const name = String(item?.name || "").trim().slice(0, 120)
    const email = normalizeEmail(item?.email)
    const title = String(item?.title || "").trim().slice(0, 120)
    const phone = String(item?.phone || "").trim().slice(0, 40)
    if (!name || !EMAIL_PATTERN.test(email)) throw new Error("contact_invalid")
    return { name, email, title, phone }
  })
}

export async function createBusinessWorkspace(req: Request, res: Response) {
  const user = req.user as any
  const userId = currentUserId(req)
  if (!userId || !user) return res.status(401).json({ error: "unauthorized" })
  if (user.role === "Adm") return res.status(403).json({ error: "business_workspace_not_available_for_admin" })

  const name = String(req.body?.name || "").trim().slice(0, 120)
  const contactEmail = normalizeEmail(req.body?.contactEmail || user.email)
  const contactPhone = String(req.body?.contactPhone || "").trim().slice(0, 40)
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
      contactPhone,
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
    return res.status(201).json(await businessOverview(req))
  } catch (error: any) {
    if (roleWasChanged) await User.updateOne({ _id: user._id }, { $set: { role: previousRole } }).catch(() => {})
    if (workspace?._id) {
      await Promise.all([
        BusinessMailbox.deleteMany({ workspaceId: workspace._id }),
        BusinessMembership.deleteMany({ workspaceId: workspace._id }),
        BusinessWorkspace.deleteOne({ _id: workspace._id }),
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
    const parseFollowerBound = (value: unknown) => {
      if (value === undefined || String(value).trim() === "") return null
      const parsed = Number(value)
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : Number.NaN
    }
    const minFollowers = parseFollowerBound(req.query.minFollowers)
    const maxFollowers = parseFollowerBound(req.query.maxFollowers)
    if (Number.isNaN(minFollowers) || Number.isNaN(maxFollowers)) {
      return res.status(400).json({ error: "invalid_follower_range" })
    }
    if (minFollowers !== null && maxFollowers !== null && maxFollowers < minFollowers) {
      return res.status(400).json({ error: "invalid_follower_range" })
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

    const followerRange: Record<string, number> = {}
    if (minFollowers !== null) followerRange.$gte = minFollowers
    if (maxFollowers !== null) followerRange.$lte = maxFollowers
    if (platform !== "all") {
      clauses.push(publicCreatorPlatformQuery(platform, followerRange))
    } else if (Object.keys(followerRange).length) {
      clauses.push({ $or: CREATOR_DIRECTORY_PLATFORMS.map(({ id }) => publicCreatorPlatformQuery(id, followerRange)) })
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
      creators: users.map(serializePublicCreatorProfile),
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
  if (body.category !== undefined) patch.category = String(body.category || "").trim().slice(0, 80)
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
  if (body.contactPhone !== undefined) patch.contactPhone = String(body.contactPhone || "").trim().slice(0, 40)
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
    try { patch.contacts = normalizeContacts(body.contacts) }
    catch (error: any) { return res.status(400).json({ error: error?.message || "contacts_invalid" }) }
  }

  Object.assign(workspace, patch)
  await workspace.save()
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
  const email = normalizeEmail(req.body?.email)
  const role = String(req.body?.role || "sender")
  if (!EMAIL_PATTERN.test(email)) return res.status(400).json({ error: "valid_invitation_email_required" })
  if (!(INVITABLE_ROLES as readonly string[]).includes(role)) return res.status(400).json({ error: "business_invitation_role_invalid" })

  const invitedUser = await User.findOne({ email }).select("_id").lean() as any
  if (invitedUser && await BusinessMembership.exists({ userId: String(invitedUser._id), status: "active" })) {
    return res.status(409).json({ error: "user_already_belongs_to_a_business_workspace" })
  }
  const existingInvite = await BusinessInvitation.findOne({ workspaceId: workspace._id, email, status: "pending", expiresAt: { $gt: new Date() } }).lean()
  if (existingInvite) return res.status(409).json({ error: "business_invitation_already_pending" })

  const token = randomBytes(32).toString("base64url")
  const invite = await BusinessInvitation.create({
    workspaceId: workspace._id, email, role, tokenHash: hashToken(token), invitedByUserId: userId,
    expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
  })
  const frontBase = String(process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "")
  const inviteUrl = `${frontBase}/business/register?invite=${encodeURIComponent(token)}`
  const safeName = escapeHtml(workspace.name)
  const safeUrl = escapeHtml(inviteUrl)
  let emailSent = true
  try {
    await sendSystemEmail(email, `You're invited to ${workspace.name} on WeCollably`, `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px;color:#2f2b54">
        <div style="font-size:24px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent">WeCollably for Business</div>
        <h1 style="font-size:22px;margin:28px 0 12px">Join ${safeName}</h1>
        <p style="font-size:14px;line-height:1.7;color:#615a8a">You were invited as a ${escapeHtml(role)}. Accept the invitation to join the business workspace and collaborate with the team.</p>
        <p style="margin:26px 0"><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);color:#fff;font-weight:700;text-decoration:none">Accept invitation</a></p>
        <p style="font-size:12px;line-height:1.6;color:#77718f">This invitation expires in 7 days. If you did not expect it, you can ignore this email.</p>
      </div>`)
  } catch (error) {
    emailSent = false
    console.error("[inviteBusinessMember] invitation email could not be sent:", error)
  }
  return res.status(201).json({
    invitation: { id: String(invite._id), email: invite.email, role: invite.role, expiresAt: invite.expiresAt },
    inviteUrl,
    emailSent,
  })
}

export async function acceptBusinessInvitation(req: Request, res: Response) {
  const token = String(req.params.token || "")
  if (token.length < 32 || token.length > 128) return res.status(400).json({ error: "business_invitation_invalid" })
  const invite: any = await BusinessInvitation.findOne({
    tokenHash: hashToken(token), status: "pending", expiresAt: { $gt: new Date() },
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

  await BusinessMembership.updateOne(
    { workspaceId: invite.workspaceId, userId: currentUserId(req) },
    { $set: { role: invite.role, status: "active", invitedByUserId: invite.invitedByUserId, joinedAt: new Date() } },
    { upsert: true },
  )
  invite.status = "accepted"
  invite.acceptedByUserId = currentUserId(req)
  invite.acceptedAt = new Date()
  await invite.save()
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
    { workspaceId: req.businessWorkspace?._id, userId: String(req.params.userId), status: "active", role: { $ne: "owner" } },
    { $set: { role } }, { new: true },
  )
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  return res.json({ ok: true, role: member.role })
}

export async function removeBusinessMember(req: Request, res: Response) {
  const member = await BusinessMembership.findOne({
    workspaceId: req.businessWorkspace?._id,
    userId: String(req.params.userId),
    status: "active",
    role: { $ne: "owner" },
  })
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  member.status = "removed"
  await member.save()
  return res.json({ ok: true })
}

export async function listBusinessConversations(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const mailboxId = String(req.query.mailboxId || "")
  const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1)
  const limit = Math.min(50, Math.max(10, Number.parseInt(String(req.query.limit || "25"), 10) || 25))
  const folder = String(req.query.folder || "inbox")
  const query: Record<string, any> = { workspaceId }
  if (mailboxId) {
    if (!mongoose.isValidObjectId(mailboxId)) return res.status(400).json({ error: "business_mailbox_id_invalid" })
    const mailboxExists = await BusinessMailbox.exists({ _id: mailboxId, workspaceId })
    if (!mailboxExists) return res.status(404).json({ error: "business_mailbox_not_found" })
    query.mailboxId = mailboxId
  }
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
  const result = await BusinessConversation.updateMany({ workspaceId, _id: { $in: ids } }, { $set: patch })
  return res.json({ ok: true, modifiedCount: result.modifiedCount })
}

export async function emptyBusinessInboxTrash(req: Request, res: Response) {
  const workspaceId = req.businessWorkspace?._id
  const conversations = await BusinessConversation.find({ workspaceId, status: "trash" }).select("_id").lean()
  const ids = conversations.map((conversation: any) => conversation._id)
  if (!ids.length) return res.json({ ok: true, deletedCount: 0 })
  await BusinessMessage.deleteMany({ workspaceId, conversationId: { $in: ids } })
  const result = await BusinessConversation.deleteMany({ workspaceId, _id: { $in: ids }, status: "trash" })
  return res.json({ ok: true, deletedCount: result.deletedCount || 0 })
}

export async function getBusinessConversation(req: Request, res: Response) {
  const { conversationId } = req.params
  if (!mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: "business_conversation_id_invalid" })
  const conversation: any = await BusinessConversation.findOne({ _id: conversationId, workspaceId: req.businessWorkspace?._id }).lean()
  if (!conversation) return res.status(404).json({ error: "business_conversation_not_found" })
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
  const message: any = await BusinessMessage.findOne({ _id: req.params.messageId, workspaceId }).select({ attachments: 1 }).lean()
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

  const to = normalizeEmail(replyToConversation?.contactEmail || req.body?.to)
  if (!EMAIL_PATTERN.test(to)) return res.status(400).json({ error: "business_recipient_email_invalid" })
  const subject = String(replyToConversation?.subject || req.body?.subject || "").trim().slice(0, 250)
  const text = String(req.body?.text || "").trim().slice(0, 20_000)
  if (!subject) return res.status(400).json({ error: "business_email_subject_required" })
  if (!text) return res.status(400).json({ error: "business_email_body_required" })
  const idempotencyKey = String(req.body?.idempotencyKey || "").trim().slice(0, 100)
  if (!/^[a-zA-Z0-9_-]{12,100}$/.test(idempotencyKey)) return res.status(400).json({ error: "business_email_idempotency_key_required" })

  const existing = await BusinessMessage.findOne({ workspaceId, idempotencyKey })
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
    message.html = safeTextHtml(text)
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
        subject, text, html: safeTextHtml(text), inReplyTo: latestMessage?.messageId || null,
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
  return sendBusinessMessage(req, res, conversation)
}

export async function updateBusinessConversation(req: Request, res: Response) {
  const { conversationId } = req.params
  if (!mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: "business_conversation_id_invalid" })
  const patch: Record<string, unknown> = {}
  if ((req.body?.status !== undefined || req.body?.categoryId !== undefined)
    && !["owner", "admin", "sender"].includes(String(req.businessMembership?.role))) {
    return res.status(403).json({ error: "business_sender_permission_required" })
  }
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
  const conversation = await BusinessConversation.findOneAndUpdate(
    { _id: conversationId, workspaceId: req.businessWorkspace?._id }, { $set: patch }, { new: true },
  ).lean()
  if (!conversation) return res.status(404).json({ error: "business_conversation_not_found" })
  return res.json({ conversation: serializeBusinessConversation(conversation) })
}
