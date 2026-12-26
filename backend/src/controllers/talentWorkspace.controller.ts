import { Request, Response } from "express"
import mongoose from "mongoose"
import sharp from "sharp"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { TalentManager } from "../models/talentManager.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { TalentPeerConversation } from "../models/talentPeerConversation.js"
import { TalentProfileEditEvent } from "../models/talentProfileEditEvent.js"
import { TalentOffer } from "../models/talentOffer.js"
import { InboxCategory } from "../models/inboxCategory.js"
import { TalentInboxCategory } from "../models/talentInboxCategory.js"
import { Brand } from "../models/brand.js"
import { User } from "../models/user.js"
import { serializePublicCreatorProfile, uploadCreatorProfilePhotoMiddleware } from "./creatorProfile.controller.js"
import { sendCustomEmailHandler, sendOutreachBatchHandler } from "./outreach.controller.js"
import { replyToConversationHandler } from "./inbox.controller.js"
import { sendPushOnce } from "../services/webPush.js"
import { CREATOR_WORKSPACE_ROLES, isCreatorWorkspaceAccount } from "../services/creatorPlanEntitlement.js"
import { normalizeUsername, validateUsername, isUsernameAvailable } from "../lib/username.js"
import { parseCreatorFeaturedVideoUrl, resolveCreatorFeaturedVideoUrl } from "../lib/creatorFeaturedWork.js"
import { PROFILE_BANNER_THEMES, getMinimumPlanForProfileBanner, isTalentProfileBannerTheme, normalizeTalentProfileBannerTheme, planMeetsMinimum } from "../config/planCatalog.js"
import { hasActiveTalentUserEmailAccess } from "../services/emailQuotaUsage.js"
import { getCooldownFor, MANUAL_COOLDOWN_HOURS } from "../services/manualCooldown.js"
import { isPlatformEmailAddress } from "../services/internalEmail.js"
import { getAttachmentInfo, openDownloadStream } from "../services/attachmentStorage.js"

const idOf = (value: unknown) => String(value || "")
const currentUserId = (req: Request) => idOf((req.user as any)?._id)
const accountName = (user: any) => [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || String(user?.email || "Creator")
const safeAccount = (user: any) => {
  const slug = String(user?.publicProfile?.slug || user?.username || "").trim().toLowerCase()
  const profilePhotoUrl = user?.profilePhotoMime && slug
    ? `/user/public-profile/${encodeURIComponent(slug)}/photo?v=${encodeURIComponent(String(user.updatedAt?.getTime?.() || Date.now()))}`
    : null
  return { id: idOf(user?._id), name: accountName(user), username: String(user?.username || ""), profilePhotoUrl }
}
const TALENT_MANAGER_COMMISSION_PERCENT = 20

function serializeTalentOffer(offer: any) {
  const brand = offer.brandId && typeof offer.brandId === "object" ? offer.brandId : null
  const brandId = brand ? idOf(brand._id || brand) : idOf(offer.brandId)
  const brandImageVersion = brand?.imageUpdatedAt || brand?.updatedAt || brand?.createdAt
  const brandImageUrl = brandId && brand?.imageMime
    ? `/brands/${brandId}/image/file?v=${encodeURIComponent(String(brandImageVersion ? new Date(brandImageVersion).getTime() : 0))}`
    : null
  return {
    id: idOf(offer._id), creatorId: idOf(offer.creatorUserId), managerId: idOf(offer.managerUserId),
    kind: offer.kind, brandId: brandId || null, brandName: offer.brandName,
    brandImageUrl,
    title: offer.title, briefing: offer.briefing, deliverables: offer.deliverables,
    grossAmount: offer.grossAmount, currency: offer.currency,
    managerCommissionPercent: offer.managerCommissionPercent, managerCommissionAmount: offer.managerCommissionAmount,
    creatorNetAmount: offer.creatorNetAmount, payoutStatus: offer.payoutStatus || (offer.kind === "paid" ? "unpaid" : "not_applicable"),
    paidAt: offer.paidAt || null, paidByManagerUserId: offer.paidByManagerUserId ? idOf(offer.paidByManagerUserId) : null,
    status: offer.status, creatorDecisionAt: offer.creatorDecisionAt,
    creatorDecisionNote: offer.creatorDecisionNote, decisionByManagerUserId: offer.decisionByManagerUserId ? idOf(offer.decisionByManagerUserId) : null,
    managerDecisionSeenAt: offer.managerDecisionSeenAt || null,
    managerNeedsReview: (offer.status === "approved" || offer.status === "declined") && !offer.decisionByManagerUserId && !offer.managerDecisionSeenAt,
    responseDueAt: offer.responseDueAt || null, expectedDeliveryAt: offer.expectedDeliveryAt,
    deliveryDateStatus: offer.deliveryDateStatus, shippingCarrier: offer.shippingCarrier,
    trackingNumber: offer.trackingNumber, trackingUrl: offer.trackingUrl, shippedAt: offer.shippedAt,
    deliveryNotes: offer.deliveryNotes, managerUpdateAt: offer.managerUpdateAt,
    createdAt: offer.createdAt, updatedAt: offer.updatedAt,
  }
}

function legacyTalentOfferEvents(offer: any) {
  if (Array.isArray(offer?.adminEvents) && offer.adminEvents.length) return []
  return [
    { action: "created", actorUserId: offer.managerUserId, actorType: "manager", at: offer.createdAt || new Date() },
    ...(offer.creatorDecisionAt ? [{ action: offer.status, actorUserId: offer.decisionByManagerUserId || offer.creatorUserId, actorType: offer.decisionByManagerUserId ? "manager" : "creator", at: offer.creatorDecisionAt, note: offer.creatorDecisionNote || "" }] : []),
    ...(offer.paidAt ? [{ action: "paid", actorUserId: offer.paidByManagerUserId || offer.managerUserId, actorType: "manager", at: offer.paidAt }] : []),
  ]
}

function parseOptionalDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === "") return null
  const raw = String(value)
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00.000Z` : raw)
  return Number.isNaN(date.getTime()) ? undefined : date
}

async function getActivityByCreator(creatorIds: string[], managerId?: string | string[]) {
  const objectIds = creatorIds.filter(mongoose.isValidObjectId).map((id) => new mongoose.Types.ObjectId(id))
  const empty = new Map<string, any>()
  for (const id of creatorIds) empty.set(id, { sent: 0, received: 0, sentByManager: 0, activeConversations: 0, unreadConversations: 0, lastActivityAt: null })
  if (!objectIds.length) return empty
  const managerIds = (managerId === undefined ? [] : Array.isArray(managerId) ? managerId : [managerId])
    .filter(mongoose.isValidObjectId)
    .map((id) => new mongoose.Types.ObjectId(id))
  const managerScoped = managerId !== undefined
  if (managerScoped && !managerIds.length) return empty
  const talentConversationIds = managerScoped ? [...new Map((await Promise.all([
    Conversation.distinct("_id", { userId: { $in: objectIds }, talentManagerPrivate: true, talentManagerUserId: { $in: managerIds }, deletedAt: null }),
    Message.distinct("conversationId", { userId: { $in: objectIds }, sentByTalentManagerUserId: { $in: managerIds }, direction: "outbound" }),
  ])).flat().map((id: any) => [idOf(id), id])).values()] : []
  const messagePipeline: any[] = [
    { $match: { userId: { $in: objectIds }, direction: { $in: ["inbound", "outbound"] }, status: { $nin: ["failed", "bounced"] }, ...(managerScoped ? { conversationId: { $in: talentConversationIds } } : {}) } },
  ]
  messagePipeline.push(
    { $group: { _id: { userId: "$userId", direction: "$direction" }, count: { $sum: 1 }, lastAt: { $max: "$createdAt" } } },
  )
  const [messages, conversations, delegatedSends] = await Promise.all([
    Message.aggregate(messagePipeline),
    Conversation.aggregate([
      { $match: { userId: { $in: objectIds }, deletedAt: null, ...(managerScoped ? { _id: { $in: talentConversationIds } } : {}) } },
      { $group: { _id: "$userId", activeConversations: { $sum: { $cond: [{ $in: ["$status", ["open", "replied"]] }, 1, 0] } }, unreadConversations: { $sum: { $cond: [{ $gt: ["$unreadCount", 0] }, 1, 0] } }, lastAt: { $max: "$lastMessageAt" } } },
    ]),
    managerScoped ? Message.aggregate([
      { $match: { userId: { $in: objectIds }, sentByTalentManagerUserId: { $in: managerIds }, direction: "outbound", status: { $in: ["sent", "delivered"] } } },
      { $group: { _id: "$userId", count: { $sum: 1 } } },
    ]) : Promise.resolve([]),
  ])
  for (const row of messages as any[]) {
    const item = empty.get(idOf(row._id.userId))
    if (!item) continue
    if (row._id.direction === "outbound") item.sent = Number(row.count || 0)
    else item.received = Number(row.count || 0)
    if (row.lastAt && (!item.lastActivityAt || new Date(row.lastAt).getTime() > new Date(item.lastActivityAt).getTime())) item.lastActivityAt = row.lastAt
  }
  for (const row of conversations as any[]) {
    const item = empty.get(idOf(row._id))
    if (!item) continue
    item.activeConversations = Number(row.activeConversations || 0)
    item.unreadConversations = Number(row.unreadConversations || 0)
    if (row.lastAt && (!item.lastActivityAt || new Date(row.lastAt).getTime() > new Date(item.lastActivityAt).getTime())) item.lastActivityAt = row.lastAt
  }
  for (const row of delegatedSends as any[]) {
    const item = empty.get(idOf(row._id))
    if (item) item.sentByManager = Number(row.count || 0)
  }
  return empty
}

async function getTalentBrandContacts(creatorId: string, managerIds: string[]) {
  if (!mongoose.isValidObjectId(creatorId)) return []
  const creatorObjectId = new mongoose.Types.ObjectId(creatorId)
  const managerObjectIds = managerIds.filter(mongoose.isValidObjectId).map((id) => new mongoose.Types.ObjectId(id))
  if (!managerObjectIds.length) return []

  const contacts = await Message.aggregate([
    { $match: {
      userId: creatorObjectId,
      direction: "outbound",
      status: { $in: ["sent", "delivered"] },
    } },
    { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "conversation" } },
    { $unwind: "$conversation" },
    { $match: { "conversation.userId": creatorObjectId, "conversation.deletedAt": null, "conversation.brandId": { $ne: null }, $or: [
      { "conversation.talentManagerPrivate": true, "conversation.talentManagerUserId": { $in: managerObjectIds } },
      { sentByTalentManagerUserId: { $in: managerObjectIds } },
    ] } },
    { $group: {
      _id: "$conversation.brandId",
      firstContactAt: { $min: { $ifNull: ["$sentAt", "$createdAt"] } },
      latestContactAt: { $max: { $ifNull: ["$sentAt", "$createdAt"] } },
    } },
    { $sort: { latestContactAt: -1 } },
    { $limit: 500 },
  ])
  if (!contacts.length) return []

  const brands = await Brand.find({ _id: { $in: contacts.map((contact: any) => contact._id) } }).select({ name: 1, imageMime: 1, updatedAt: 1 }).lean()
  const nameById = new Map((brands as any[]).map((brand) => [idOf(brand._id), String(brand.name || "Brand")]))
  const brandById = new Map((brands as any[]).map((brand) => [idOf(brand._id), brand]))
  return contacts.map((contact: any) => {
    const brand: any = brandById.get(idOf(contact._id))
    const imageVersion = brand?.updatedAt ? new Date(brand.updatedAt).getTime() : 0
    return {
      brandId: idOf(contact._id),
      brandName: nameById.get(idOf(contact._id)) || "Brand",
      firstContactAt: contact.firstContactAt,
      latestContactAt: contact.latestContactAt,
      brandImageUrl: brand?.imageMime ? `/brands/${idOf(contact._id)}/image/file?v=${imageVersion}` : null,
    }
  })
}

async function authorizeTalentManagerCreator(managerId: string, creatorId: string) {
  const [manager, relationship, creator] = await Promise.all([
    TalentManager.findOne({ managerUserId: managerId, status: "active" }).select({ _id: 1 }).lean(),
    TalentRelationship.findOne({ managerUserId: managerId, creatorUserId: creatorId, status: "active" }).select({ _id: 1 }).lean(),
    User.findOne({ _id: creatorId, role: { $in: CREATOR_WORKSPACE_ROLES } }),
  ])
  return manager && relationship && creator ? creator : null
}

function talentManagedCreatorAccount(creator: any) {
  const data = creator.toJSON ? creator.toJSON() : creator
  const slug = String(data.publicProfile?.slug || data.username || "").trim().toLowerCase()
  const profilePhotoUrl = data.profilePhotoMime && slug
    ? `/user/public-profile/${encodeURIComponent(slug)}/photo?v=${encodeURIComponent(String(data.updatedAt?.getTime?.() || Date.now()))}`
    : null
  const platforms = ["instagram", "tiktok", "youtube"] as const
  const socialAccounts = Object.fromEntries(platforms.map((platform) => {
    const account = data.socialAccounts?.[platform] || {}
    return [platform, {
      source: account.source || null, connected: Boolean(account.connected), verified: Boolean(account.verified),
      handle: account.handle || "", followers: account.followers || 0, avgViews: account.avgViews || 0,
      engagementRate: account.engagementRate || 0, topCountry: account.topCountry || "", ageRange: account.ageRange || "",
      genderSplit: account.genderSplit || "", bio: account.bio || "", mediaCount: account.mediaCount || 0,
      avgLikes: account.avgLikes || 0, avgComments: account.avgComments || 0, platformVerified: Boolean(account.platformVerified),
      accountType: account.accountType || "",
    }]
  }))
  return {
    id: idOf(data._id), firstName: String(data.firstName || ""), lastName: String(data.lastName || ""), isTalent: true,
    username: String(data.username || ""), role: String(data.role || "Creator"), plan: String(data.plan || "free"),
    planFeatures: data.planFeatures || {}, platformEmailChangeCount: Number(data.platformEmailChangeCount || 0),
    platformEmailChangesRemaining: Math.max(0, 2 - Number(data.platformEmailChangeCount || 0)),
    birthday: String(data.birthday || ""), profilePhotoMime: data.profilePhotoMime || null, profilePhotoUrl,
    city: String(data.city || ""), country: String(data.country || ""),
    addresses: Array.isArray(data.addresses) ? data.addresses.map((address: any) => ({
      _id: idOf(address._id), label: String(address.label || ""), country: String(address.country || ""), city: String(address.city || ""),
      street: String(address.street || ""), number: String(address.number || ""), complement: String(address.complement || ""),
      neighborhood: String(address.neighborhood || ""), state: String(address.state || ""), zipCode: String(address.zipCode || ""),
      isPrimary: Boolean(address.isPrimary), showOnProfile: Boolean(address.showOnProfile),
    })) : [],
    creatorProfile: {
      niche: String(data.creatorProfile?.niche || ""), bio: String(data.creatorProfile?.bio || ""),
      contentStyle: String(data.creatorProfile?.contentStyle || ""), languages: Array.isArray(data.creatorProfile?.languages) ? data.creatorProfile.languages : [],
      featuredWork: Array.isArray(data.creatorProfile?.featuredWork) ? data.creatorProfile.featuredWork : [],
      featuredWorkPlatformOrder: Array.isArray(data.creatorProfile?.featuredWorkPlatformOrder) ? data.creatorProfile.featuredWorkPlatformOrder : [],
      featuredWorkPlatformVisibility: data.creatorProfile?.featuredWorkPlatformVisibility || { youtube: true, tiktok: true, instagram: true },
    },
    publicProfile: {
      ...(data.publicProfile?.toObject?.() || data.publicProfile || {}), slug,
    },
    socialAccounts,
    updatedAt: data.updatedAt,
  }
}

function talentManagedCreatorResponse(creator: any) {
  return { ok: true, profile: serializePublicCreatorProfile(creator, true), account: talentManagedCreatorAccount(creator) }
}

export async function getTalentManagedCreatorProfile(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  try {
    const creator = await authorizeTalentManagerCreator(currentUserId(req), creatorId)
    if (!creator) return res.status(404).json({ error: "active_managed_creator_required" })
    return res.json(talentManagedCreatorResponse(creator))
  } catch (error) {
    console.error("[talent/profile] load failed:", error)
    return res.status(500).json({ error: "could_not_load_creator_profile" })
  }
}

export async function updateTalentManagedCreatorProfile(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  const body = req.body && typeof req.body === "object" ? req.body : {}
  const allowedFields = new Set(["firstName", "lastName", "username", "birthday", "creatorProfile", "publicProfile", "socialAccounts", "addresses"])
  const fields = Object.keys(body)
  if (!fields.length || fields.some((field) => !allowedFields.has(field))) {
    return res.status(400).json({ error: "invalid_profile_fields", allowed: [...allowedFields] })
  }

  try {
    const creator = await authorizeTalentManagerCreator(managerId, creatorId)
    if (!creator) return res.status(404).json({ error: "active_managed_creator_required" })
    const updates: Record<string, unknown> = {}
    const changedFields = new Set<string>()
    const setString = (key: "firstName" | "lastName", min: number, max: number) => {
      if (body[key] === undefined) return
      if (typeof body[key] !== "string" || body[key].trim().length < min || body[key].trim().length > max) throw new Error(`invalid_${key}`)
      updates[key] = body[key].trim()
      changedFields.add(key)
    }
    setString("firstName", 2, 80)
    setString("lastName", 2, 80)

    let usernameToSet = ""
    const currentHandle = normalizeUsername(String(creator.username || ""))
    if (body.username !== undefined) {
      if (typeof body.username !== "string") return res.status(400).json({ error: "invalid_username" })
      const nextHandle = normalizeUsername(body.username)
      const valid = validateUsername(nextHandle)
      if (!valid.ok) return res.status(400).json({ error: "invalid_username", reason: valid.reason })
      if (nextHandle !== currentHandle) {
        if (!currentHandle) return res.status(409).json({ error: "platform_email_not_ready" })
        if (Number(creator.platformEmailChangeCount || 0) >= 2) return res.status(403).json({ error: "platform_email_change_limit_reached" })
        if (!await isUsernameAvailable(nextHandle, creatorId)) return res.status(409).json({ error: "username_taken" })
        usernameToSet = nextHandle
        updates.username = nextHandle
        changedFields.add("username")
      }
    }

    if (body.birthday !== undefined) {
      if (typeof body.birthday !== "string" || (body.birthday && !/^\d{4}-\d{2}-\d{2}$/.test(body.birthday))) return res.status(400).json({ error: "invalid_birthday" })
      updates.birthday = body.birthday
      changedFields.add("birthday")
    }

    if (body.creatorProfile !== undefined) {
      if (!body.creatorProfile || typeof body.creatorProfile !== "object" || Array.isArray(body.creatorProfile)) return res.status(400).json({ error: "invalid_creator_profile" })
      const cp = body.creatorProfile as Record<string, unknown>
      const allowed = new Set(["bio", "niche", "contentStyle", "languages", "featuredWork", "featuredWorkPlatformOrder", "featuredWorkPlatformVisibility"])
      if (Object.keys(cp).some((key) => !allowed.has(key))) return res.status(400).json({ error: "invalid_creator_profile_fields" })
      for (const [key, max] of [["bio", 1200], ["niche", 120], ["contentStyle", 500]] as const) {
        if (cp[key] === undefined) continue
        if (typeof cp[key] !== "string" || cp[key].trim().length > max) return res.status(400).json({ error: `invalid_${key}`, maxLength: max })
        updates[`creatorProfile.${key}`] = cp[key].trim()
        changedFields.add(key)
      }
      if (cp.languages !== undefined) {
        if (!Array.isArray(cp.languages) || cp.languages.length > 12 || cp.languages.some((language: unknown) => typeof language !== "string" || language.trim().length > 60)) return res.status(400).json({ error: "invalid_languages" })
        updates["creatorProfile.languages"] = [...new Set(cp.languages.map((language: string) => language.trim()).filter(Boolean))]
        changedFields.add("languages")
      }
      const workPlatforms = ["youtube", "tiktok", "instagram"] as const
      if (cp.featuredWorkPlatformOrder !== undefined) {
        const order = cp.featuredWorkPlatformOrder
        if (!Array.isArray(order) || order.length > 3 || order.some((platform) => !workPlatforms.includes(platform as typeof workPlatforms[number])) || new Set(order).size !== order.length) return res.status(400).json({ error: "invalid_featured_work_order" })
        updates["creatorProfile.featuredWorkPlatformOrder"] = [...order, ...workPlatforms.filter((platform) => !order.includes(platform as never))]
        changedFields.add("featuredWorkPlatformOrder")
      }
      if (cp.featuredWorkPlatformVisibility !== undefined) {
        const visibility = cp.featuredWorkPlatformVisibility as Record<string, unknown>
        if (!visibility || typeof visibility !== "object" || Array.isArray(visibility) || workPlatforms.some((platform) => typeof visibility[platform] !== "boolean")) return res.status(400).json({ error: "invalid_featured_work_visibility" })
        updates["creatorProfile.featuredWorkPlatformVisibility"] = { youtube: visibility.youtube, tiktok: visibility.tiktok, instagram: visibility.instagram }
        changedFields.add("featuredWorkPlatformVisibility")
      }
      if (cp.featuredWork !== undefined) {
        if (!Array.isArray(cp.featuredWork) || cp.featuredWork.length > 6) return res.status(400).json({ error: "invalid_featured_work" })
        const existingByUrl = new Map<string, any>()
        for (const item of creator.creatorProfile?.featuredWork || []) {
          const parsed = parseCreatorFeaturedVideoUrl(item?.url)
          if (parsed) existingByUrl.set(parsed.url, item)
        }
        const seen = new Set<string>()
        const featuredWork = []
        for (const item of cp.featuredWork) {
          const parsed = await resolveCreatorFeaturedVideoUrl((item as any)?.url)
          if (!parsed) return res.status(400).json({ error: "invalid_featured_work_url" })
          if (seen.has(parsed.url)) return res.status(400).json({ error: "duplicate_featured_work_url" })
          seen.add(parsed.url)
          const existing = existingByUrl.get(parsed.url)
          const source = existing?.source === "official_connection" ? "official_connection" : "creator_link"
          featuredWork.push({ ...parsed, visible: typeof (item as any)?.visible === "boolean" ? (item as any).visible : existing?.visible !== false, source, verified: source === "official_connection" && existing?.verified === true })
        }
        const verticalCount = featuredWork.filter((item: any) => item.platform === "tiktok" || item.platform === "instagram").length
        const youtubeCount = featuredWork.filter((item: any) => item.platform === "youtube").length
        const addsNew = featuredWork.some((item: any) => !existingByUrl.has(item.url))
        if ((verticalCount > 3 || youtubeCount > 2) && addsNew) return res.status(400).json({ error: "featured_work_platform_limit" })
        updates["creatorProfile.featuredWork"] = featuredWork
        changedFields.add("featuredWork")
      }
    }

    if (body.publicProfile !== undefined) {
      if (!body.publicProfile || typeof body.publicProfile !== "object" || Array.isArray(body.publicProfile)) return res.status(400).json({ error: "invalid_public_profile" })
      const pp = body.publicProfile as Record<string, unknown>
      const booleanFields = ["showLocation", "showBirthday", "showContentStyle", "showLanguages", "socialVisibilityConfigured", "showInstagram", "showTikTok", "showYouTube"]
      const allowed = new Set([...booleanFields, "socialOrder", "bannerTheme"])
      if (Object.keys(pp).some((key) => !allowed.has(key))) return res.status(400).json({ error: "invalid_public_profile_fields" })
      for (const key of booleanFields) {
        if (pp[key] === undefined) continue
        if (typeof pp[key] !== "boolean") return res.status(400).json({ error: "invalid_public_profile_setting", field: key })
        updates[`publicProfile.${key}`] = pp[key]
        changedFields.add(key)
      }
      if (pp.socialOrder !== undefined) {
        const allowedOrder = ["instagram", "tiktok", "youtube"]
        if (!Array.isArray(pp.socialOrder) || pp.socialOrder.length > 3 || pp.socialOrder.some((platform) => !allowedOrder.includes(String(platform))) || new Set(pp.socialOrder).size !== pp.socialOrder.length) return res.status(400).json({ error: "invalid_public_profile_social_order" })
        updates["publicProfile.socialOrder"] = pp.socialOrder
        changedFields.add("socialOrder")
      }
      if (pp.bannerTheme !== undefined) {
        if (typeof pp.bannerTheme !== "string" || !(PROFILE_BANNER_THEMES as readonly string[]).includes(pp.bannerTheme)) return res.status(400).json({ error: "invalid_public_profile_banner" })
        const requiredPlan = getMinimumPlanForProfileBanner(pp.bannerTheme)
        const requiresTalentAccess = isTalentProfileBannerTheme(pp.bannerTheme)
        if (requiresTalentAccess && !await hasActiveTalentUserEmailAccess(creator._id)) return res.status(403).json({ error: "talent_access_required_for_banner" })
        if (requiredPlan && !planMeetsMinimum(creator.plan, requiredPlan)) return res.status(403).json({ error: "plan_required_for_banner", requiredPlan })
        updates["publicProfile.bannerTheme"] = normalizeTalentProfileBannerTheme(pp.bannerTheme)
        changedFields.add("bannerTheme")
      }
    }

    if (body.socialAccounts !== undefined) {
      if (!body.socialAccounts || typeof body.socialAccounts !== "object" || Array.isArray(body.socialAccounts)) return res.status(400).json({ error: "invalid_social_accounts" })
      const socials = body.socialAccounts as Record<string, any>
      const allowedPlatforms = ["instagram", "tiktok", "youtube"] as const
      const manualFields = ["handle", "followers", "avgViews", "engagementRate", "topCountry", "ageRange", "genderSplit", "bio"]
      if (Object.keys(socials).some((platform) => !allowedPlatforms.includes(platform as typeof allowedPlatforms[number]))) return res.status(400).json({ error: "invalid_social_platform" })
      for (const platform of allowedPlatforms) {
        const account = socials[platform]
        if (account === undefined) continue
        if (!account || typeof account !== "object" || Array.isArray(account) || Object.keys(account).some((key) => !manualFields.includes(key))) return res.status(400).json({ error: "invalid_social_account_fields" })
        if (creator.socialAccounts?.[platform]?.source === "oauth" && creator.socialAccounts?.[platform]?.connected) continue
        for (const field of manualFields) {
          if (account[field] === undefined) continue
          const path = `socialAccounts.${platform}.${field}`
          if (["followers", "avgViews"].includes(field)) {
            const number = Number(account[field])
            if (!Number.isFinite(number) || number < 0) return res.status(400).json({ error: "invalid_social_metric", field })
            updates[path] = Math.floor(number)
          } else if (field === "engagementRate") {
            const number = Number(account[field])
            if (!Number.isFinite(number) || number < 0 || number > 100) return res.status(400).json({ error: "invalid_social_metric", field })
            updates[path] = number
          } else {
            if (typeof account[field] !== "string" || account[field].length > 500) return res.status(400).json({ error: "invalid_social_text", field })
            updates[path] = account[field].trim().slice(0, field === "bio" ? 500 : 200) || null
          }
        }
        if (typeof account.handle === "string") {
          updates[`socialAccounts.${platform}.connected`] = Boolean(account.handle.trim())
          updates[`socialAccounts.${platform}.source`] = account.handle.trim() ? "manual" : null
        }
        changedFields.add(`social:${platform}`)
      }
    }

    if (body.addresses !== undefined) {
      if (!Array.isArray(body.addresses) || body.addresses.length > 10) return res.status(400).json({ error: "invalid_addresses" })
      const stringFields = ["label", "country", "city", "street", "number", "complement", "neighborhood", "state", "zipCode"]
      const addresses = body.addresses.map((entry: any) => {
        const cleaned: Record<string, unknown> = {}
        for (const field of stringFields) {
          if (entry?.[field] !== undefined && typeof entry[field] !== "string") throw new Error("invalid_address_field")
          cleaned[field] = String(entry?.[field] || "").trim().slice(0, 200)
        }
        if (entry?._id && mongoose.isValidObjectId(entry._id)) cleaned._id = entry._id
        cleaned.isPrimary = entry?.isPrimary === true
        cleaned.showOnProfile = entry?.showOnProfile === true
        return cleaned
      })
      let primaryFound = false
      for (const address of addresses) {
        if (address.isPrimary && !primaryFound) primaryFound = true
        else address.isPrimary = false
      }
      if (!primaryFound && addresses.length) addresses[0].isPrimary = true
      updates.addresses = addresses
      changedFields.add("addresses")
    }

    if (!Object.keys(updates).length && !usernameToSet) return res.status(400).json({ error: "no_profile_changes" })
    const update: Record<string, any> = { $set: updates }
    const filter: Record<string, any> = { _id: creatorId, role: { $in: CREATOR_WORKSPACE_ROLES } }
    if (usernameToSet) {
      const latest = await User.findById(creatorId).select("+reservedPlatformEmailHandles").lean() as any
      const reserved = Array.isArray(latest?.reservedPlatformEmailHandles) ? latest.reservedPlatformEmailHandles : []
      update.$addToSet = { reservedPlatformEmailHandles: { $each: [...new Set([...reserved, currentHandle, usernameToSet])] } }
      update.$inc = { platformEmailChangeCount: 1 }
      filter.username = currentHandle
      filter.$or = [
        { platformEmailChangeCount: { $lt: 2 } },
        { platformEmailChangeCount: { $exists: false } },
      ]
    }
    let updatedCreator: any
    try {
      updatedCreator = await User.findOneAndUpdate(filter, update, { new: true, runValidators: true })
    } catch (error: any) {
      if (error?.code === 11000 && usernameToSet) return res.status(409).json({ error: "username_taken" })
      throw error
    }
    if (!updatedCreator && usernameToSet) {
      const latest: any = await User.findById(creatorId).select("platformEmailChangeCount").lean()
      if (Number(latest?.platformEmailChangeCount || 0) >= 2) return res.status(403).json({ error: "platform_email_change_limit_reached" })
      return res.status(409).json({ error: "platform_email_change_conflict" })
    }
    if (!updatedCreator) return res.status(404).json({ error: "active_managed_creator_required" })
    await TalentProfileEditEvent.create({ managerUserId: managerId, creatorUserId: creatorId, changedFields: [...changedFields] }).catch((error) => {
      console.error("[talent/profile] could not record edit event:", error)
    })
    return res.json(talentManagedCreatorResponse(updatedCreator))
  } catch (error: any) {
    console.error("[talent/profile] update failed:", error)
    if (error?.code === 11000) return res.status(409).json({ error: "username_taken" })
    if (error?.message?.startsWith("invalid_")) return res.status(400).json({ error: error.message })
    return res.status(500).json({ error: "could_not_update_creator_profile" })
  }
}

export async function uploadTalentManagedCreatorProfilePhoto(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  if (!req.file) return res.status(400).json({ error: "profile_photo_required" })
  try {
    const creator = await authorizeTalentManagerCreator(currentUserId(req), creatorId)
    if (!creator) return res.status(404).json({ error: "active_managed_creator_required" })
    const metadata = await sharp(req.file.buffer, { limitInputPixels: 20_000_000 }).metadata()
    const actualMime = metadata.format === "jpeg" ? "image/jpeg" : metadata.format === "png" ? "image/png" : metadata.format === "webp" ? "image/webp" : null
    if (!actualMime || actualMime !== req.file.mimetype.toLowerCase() || !metadata.width || !metadata.height) return res.status(400).json({ error: "invalid_profile_photo" })
    const optimized = await sharp(req.file.buffer, { limitInputPixels: 20_000_000 }).rotate().resize({ width: 900, height: 900, fit: "cover", withoutEnlargement: true }).webp({ quality: 84 }).toBuffer()
    creator.profilePhotoData = optimized
    creator.profilePhotoMime = "image/webp"
    await creator.save()
    const profile = talentManagedCreatorResponse(creator)
    await TalentProfileEditEvent.create({ managerUserId: currentUserId(req), creatorUserId: creatorId, changedFields: ["profilePhoto"] }).catch(() => undefined)
    return res.json(profile)
  } catch (error) {
    console.error("[talent/profile] photo upload failed:", error)
    return res.status(400).json({ error: "could_not_upload_profile_photo" })
  }
}

export async function deleteTalentManagedCreatorProfilePhoto(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  try {
    const creator = await authorizeTalentManagerCreator(currentUserId(req), creatorId)
    if (!creator) return res.status(404).json({ error: "active_managed_creator_required" })
    creator.profilePhotoData = undefined
    creator.profilePhotoMime = null
    await creator.save()
    await TalentProfileEditEvent.create({ managerUserId: currentUserId(req), creatorUserId: creatorId, changedFields: ["profilePhoto"] }).catch(() => undefined)
    return res.json(talentManagedCreatorResponse(creator))
  } catch (error) {
    console.error("[talent/profile] photo delete failed:", error)
    return res.status(500).json({ error: "could_not_delete_profile_photo" })
  }
}

async function resolveTalentPeerRelationship(currentUserId: string, creatorId?: string) {
  const managerLink = creatorId && mongoose.isValidObjectId(creatorId)
    ? await authorizeTalentManagerCreator(currentUserId, creatorId)
    : null
  if (managerLink) {
    const relationship = await TalentRelationship.findOne({ managerUserId: currentUserId, creatorUserId: creatorId, status: "active" }).lean() as any
    const manager = await TalentManager.findOne({ managerUserId: currentUserId, status: "active" }).select({ _id: 1 }).lean()
    if (relationship && manager) return { relationship, managerUserId: currentUserId, creatorUserId: String(creatorId) }
    return null
  }
  const relationship: any = await TalentRelationship.findOne({ creatorUserId: currentUserId, status: "active" }).sort({ updatedAt: -1 }).lean()
  if (!relationship) return null
  const [manager, creator] = await Promise.all([
    TalentManager.findOne({ managerUserId: relationship.managerUserId, status: "active" }).select({ _id: 1 }).lean(),
    User.findOne({ _id: relationship.creatorUserId, role: { $in: CREATOR_WORKSPACE_ROLES } }).select({ _id: 1 }).lean(),
  ])
  if (!manager || !creator) return null
  if (String(relationship.creatorUserId) !== currentUserId) return null
  return { relationship, managerUserId: String(relationship.managerUserId), creatorUserId: String(relationship.creatorUserId) }
}

function serializeTalentPeerConversation(conversation: any, currentUserId: string, currentUser: any, partner: any) {
  const ownSide = currentUserId === String(conversation.managerUserId) ? "manager" : "creator"
  const unreadCount = ownSide === "manager" ? conversation.managerUnreadCount : conversation.creatorUnreadCount
  return {
    ok: true,
    conversation: {
      id: idOf(conversation._id), title: "Talent conversation", updatedAt: conversation.lastMessageAt,
      partner: safeAccount(partner), unreadCount: Number(unreadCount || 0),
      messages: (conversation.messages || []).map((message: any) => ({
        id: idOf(message._id), role: idOf(message.senderUserId) === currentUserId ? "user" : "assistant",
        content: String(message.content || ""), createdAt: new Date(message.createdAt || Date.now()).toISOString(),
        senderName: idOf(message.senderUserId) === currentUserId ? accountName(currentUser) : accountName(partner),
      })),
    },
  }
}

export async function getTalentPeerConversation(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const currentId = currentUserId(req)
  const requestedCreatorId = String(req.query.creatorId || "")
  try {
    const access = await resolveTalentPeerRelationship(currentId, requestedCreatorId || undefined)
    if (!access) return res.status(404).json({ error: "active_talent_relationship_required" })
    const [currentUser, partner] = await Promise.all([
      User.findById(currentId).select({ firstName: 1, lastName: 1, username: 1, email: 1 }).lean(),
      User.findById(currentId === access.managerUserId ? access.creatorUserId : access.managerUserId).select({ firstName: 1, lastName: 1, username: 1, email: 1 }).lean(),
    ])
    if (!currentUser || !partner) return res.status(404).json({ error: "talent_participant_unavailable" })
    let conversation: any
    try {
      conversation = await TalentPeerConversation.findOneAndUpdate(
        { relationshipId: access.relationship._id },
        { $setOnInsert: { relationshipId: access.relationship._id, managerUserId: access.managerUserId, creatorUserId: access.creatorUserId, messages: [], managerUnreadCount: 0, creatorUnreadCount: 0, lastMessageAt: new Date() } },
        { new: true, upsert: true, setDefaultsOnInsert: true },
      )
    } catch (error: any) {
      if (Number(error?.code) !== 11000) throw error
      conversation = await TalentPeerConversation.findOne({ relationshipId: access.relationship._id })
    }
    if (!conversation) return res.status(503).json({ error: "could_not_create_talent_chat" })
    const unreadField = currentId === access.managerUserId ? "managerUnreadCount" : "creatorUnreadCount"
    await TalentPeerConversation.updateOne({ _id: conversation._id, relationshipId: access.relationship._id }, { $set: { [unreadField]: 0 } })
    conversation[unreadField] = 0
    return res.json(serializeTalentPeerConversation(conversation, currentId, currentUser, partner))
  } catch (error) {
    console.error("[talent/peer-chat] load failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_chat" })
  }
}

/** Lists only Talent relationships where someone has actually sent a chat message. */
export async function listTalentPeerConversations(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const currentId = currentUserId(req)
  try {
    const relationships: any[] = await TalentRelationship.find({
      status: "active",
      $or: [{ managerUserId: currentId }, { creatorUserId: currentId }],
    }).select({ _id: 1, managerUserId: 1, creatorUserId: 1 }).lean()
    if (!relationships.length) return res.json({ ok: true, conversations: [] })

    const managerIds = [...new Set(relationships.map((row) => idOf(row.managerUserId)))]
    const activeManagers: any[] = await TalentManager.find({ managerUserId: { $in: managerIds }, status: "active" }).select({ managerUserId: 1 }).lean()
    const activeManagerIds = new Set(activeManagers.map((row) => idOf(row.managerUserId)))
    const activeRelationships = relationships.filter((row) => activeManagerIds.has(idOf(row.managerUserId)))
    if (!activeRelationships.length) return res.json({ ok: true, conversations: [] })

    const chats: any[] = await TalentPeerConversation.find({
      relationshipId: { $in: activeRelationships.map((row) => row._id) },
      "messages.0": { $exists: true },
    }).select({ relationshipId: 1, managerUserId: 1, creatorUserId: 1, managerUnreadCount: 1, creatorUnreadCount: 1, lastMessageAt: 1, messages: { $slice: -1 } }).sort({ lastMessageAt: -1 }).lean()
    if (!chats.length) return res.json({ ok: true, conversations: [] })

    const partnerIds = [...new Set(chats.map((chat) => currentId === idOf(chat.managerUserId) ? idOf(chat.creatorUserId) : idOf(chat.managerUserId)))]
    const partners: any[] = await User.find({ _id: { $in: partnerIds }, role: { $in: CREATOR_WORKSPACE_ROLES } }).select({ firstName: 1, lastName: 1, username: 1, email: 1 }).lean()
    const partnerById = new Map(partners.map((partner) => [idOf(partner._id), partner]))
    const conversations = chats.flatMap((chat) => {
      const managerSide = currentId === idOf(chat.managerUserId)
      const partner = partnerById.get(managerSide ? idOf(chat.creatorUserId) : idOf(chat.managerUserId))
      if (!partner) return []
      const latest = chat.messages?.[chat.messages.length - 1]
      return [{
        id: idOf(chat._id), relationshipId: idOf(chat.relationshipId), creatorId: idOf(chat.creatorUserId),
        partner: safeAccount(partner), unreadCount: Number(managerSide ? chat.managerUnreadCount : chat.creatorUnreadCount) || 0,
        lastMessageAt: chat.lastMessageAt, preview: String(latest?.content || ""),
      }]
    })
    return res.json({ ok: true, conversations })
  } catch (error) {
    console.error("[talent/peer-chat] list failed:", error)
    return res.status(500).json({ error: "could_not_list_talent_chats" })
  }
}

export async function sendTalentPeerMessage(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const currentId = currentUserId(req)
  const conversationId = String(req.params.conversationId || "")
  const content = String(req.body?.content || "").trim()
  if (!mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: "invalid_conversation_id" })
  if (!content) return res.status(400).json({ error: "talent_message_required" })
  if (content.length > 4000) return res.status(400).json({ error: "talent_message_too_long", max: 4000 })
  try {
    const conversation: any = await TalentPeerConversation.findOne({ _id: conversationId, $or: [{ managerUserId: currentId }, { creatorUserId: currentId }] })
    if (!conversation) return res.status(404).json({ error: "talent_conversation_not_found" })
    const access: any = await TalentRelationship.findOne({ _id: conversation.relationshipId, managerUserId: conversation.managerUserId, creatorUserId: conversation.creatorUserId, status: "active" }).lean()
    const manager = await TalentManager.exists({ managerUserId: conversation.managerUserId, status: "active" })
    const users = await User.find({ _id: { $in: [conversation.managerUserId, conversation.creatorUserId] }, role: { $in: CREATOR_WORKSPACE_ROLES } }).select({ _id: 1, firstName: 1, lastName: 1, username: 1, email: 1 }).lean() as any[]
    if (!access || !manager || users.length !== 2) return res.status(403).json({ error: "active_talent_relationship_required" })
    const currentUser = users.find((user) => idOf(user._id) === currentId)
    const recipient = users.find((user) => idOf(user._id) !== currentId)
    if (!currentUser || !recipient) return res.status(403).json({ error: "talent_participant_unavailable" })
    const isManager = currentId === idOf(conversation.managerUserId)
    const unreadField = isManager ? "creatorUnreadCount" : "managerUnreadCount"
    const message = { senderUserId: new mongoose.Types.ObjectId(currentId), content, createdAt: new Date() }
    await TalentPeerConversation.updateOne({ _id: conversation._id, relationshipId: access._id }, {
      $push: { messages: message }, $inc: { [unreadField]: 1 }, $set: { lastMessageAt: message.createdAt },
    })
    const fresh: any = await TalentPeerConversation.findById(conversation._id).lean()
    const eventKey = `talent:peer-message:${String(fresh.messages[fresh.messages.length - 1]._id)}`
    void sendPushOnce(idOf(recipient._id), eventKey, "collabs", {
      title: `${accountName(currentUser)} sent you a message`,
      body: content.slice(0, 150),
      url: "/talent?openTalentChat=1",
    }).catch((error) => console.warn("[talent/peer-chat] push notification failed:", error?.message || error))
    const response = serializeTalentPeerConversation(fresh, currentId, currentUser, recipient)
    const sentMessage = (response as any).conversation.messages[(response as any).conversation.messages.length - 1]
    return res.json({ ...response, message: sentMessage })
  } catch (error) {
    console.error("[talent/peer-chat] send failed:", error)
    return res.status(500).json({ error: "could_not_send_talent_message" })
  }
}

/** Talent identity is derived from admin-owned assignments; it never changes the platform role. */
export async function getMyTalentWorkspace(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  try {
    const userId = currentUserId(req)
    const [managerDoc, managerLinks, creatorLinks] = await Promise.all([
      TalentManager.findOne({ managerUserId: userId }).lean() as any,
      TalentRelationship.find({ managerUserId: userId, status: { $in: ["active", "paused"] } }).sort({ updatedAt: -1 }).lean() as any,
      TalentRelationship.find({ creatorUserId: userId, status: { $in: ["active", "paused"] } }).sort({ updatedAt: -1 }).lean() as any,
    ])
    const managerActive = managerDoc?.status === "active"
    const visibleLinks = managerActive ? managerLinks.filter((link: any) => link.status === "active") : []
    const ids = [...new Set([...visibleLinks.map((link: any) => idOf(link.creatorUserId)), ...creatorLinks.map((link: any) => idOf(link.managerUserId))])]
    const managerIds = [...new Set(creatorLinks.map((link: any) => idOf(link.managerUserId)))].filter((id): id is string => mongoose.isValidObjectId(id))
    const [users, managerStatuses] = await Promise.all([
      ids.length ? User.find({ _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } }).select({ firstName: 1, lastName: 1, username: 1, email: 1, status: 1, profilePhotoMime: 1, updatedAt: 1, "publicProfile.slug": 1 }).lean() : [],
      managerIds.length ? TalentManager.find({ managerUserId: { $in: managerIds.map((id) => new mongoose.Types.ObjectId(id)) } }).select({ managerUserId: 1, status: 1 }).lean() : [],
    ])
    const userById = new Map((users as any[]).map((user) => [idOf(user._id), user]))
    const managerStatusById = new Map((managerStatuses as any[]).map((manager: any) => [idOf(manager.managerUserId), manager.status]))
    const activity = await getActivityByCreator(visibleLinks.map((link: any) => idOf(link.creatorUserId)), userId)
    const manager = managerDoc ? {
      status: managerDoc.status,
      creators: visibleLinks.flatMap((link: any) => {
        const creator = userById.get(idOf(link.creatorUserId))
        if (!creator) return []
        return [{ relationshipId: idOf(link._id), linkedAt: link.createdAt, creator: safeAccount(creator), activity: activity.get(idOf(link.creatorUserId)) }]
      }),
    } : null
    const creatorViews = creatorLinks.flatMap((link: any) => {
      const managerAccount = userById.get(idOf(link.managerUserId))
      return [{ status: link.status, linkedAt: link.createdAt, managerStatus: managerStatusById.get(idOf(link.managerUserId)) === "active" ? "active" : "paused", manager: managerAccount ? safeAccount(managerAccount) : null }]
    })
    const activeManagerIds: string[] = [...new Set<string>(creatorLinks
      .filter((link: any) => link.status === "active" && managerStatusById.get(idOf(link.managerUserId)) === "active")
      .map((link: any) => idOf(link.managerUserId)))]
    await TalentOffer.updateMany({ creatorUserId: userId, status: "pending", responseDueAt: { $ne: null, $lte: new Date() } }, { $set: { status: "expired" } })
    const [ownActivity, brandContacts, pendingOffersCount, managerOfferNotificationsCount] = await Promise.all([
      // Talent User activity belongs to manager-assigned Talent threads, not
      // the creator's personal inbox. Use internal account IDs so changing a
      // platform sender address/username cannot detach the metrics.
      getActivityByCreator([userId], activeManagerIds).then((activity) => activity.get(userId)),
      getTalentBrandContacts(userId, activeManagerIds),
      TalentOffer.countDocuments({ creatorUserId: userId, status: "pending" }),
      TalentOffer.countDocuments({ managerUserId: userId, status: { $in: ["approved", "declined"] }, decisionByManagerUserId: null, managerDecisionSeenAt: null }),
    ])
    return res.json({ ok: true, platformRole: String((req.user as any)?.role || "Creator"), creatorWorkspace: true, talentRoles: [ ...(managerDoc ? ["manager"] : []), ...(creatorLinks.length ? ["creator"] : []) ], manager, creatorViews, ownActivity, brandContacts, pendingOffersCount, managerOfferNotificationsCount })
  } catch (error) {
    console.error("[talent/workspace] overview failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_workspace" })
  }
}

/** Period-filtered summary for the Manager Overview, sourced from Talent threads and offers. */
export async function getTalentManagerOverviewMetrics(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const period = String(req.query.period || "lifetime")
  if (!["lifetime", "month", "week"].includes(period)) return res.status(400).json({ error: "invalid_overview_period" })
  try {
    const manager = await TalentManager.findOne({ managerUserId: managerId, status: "active" }).select({ _id: 1 }).lean()
    if (!manager) return res.status(403).json({ error: "active_talent_manager_required" })
    const links: any[] = await TalentRelationship.find({ managerUserId: managerId, status: "active" }).select({ creatorUserId: 1 }).lean()
    const creatorIds = links.map((row) => row.creatorUserId).filter(mongoose.isValidObjectId)
    if (!creatorIds.length) return res.json({ ok: true, period, sent: 0, openConversations: 0, unreadConversations: 0, offersWaiting: 0, offersAccepted: 0, finance: { creatorPending: {}, creatorReceived: {}, feePending: {}, feeReceived: {} } })

    const since = period === "lifetime" ? null : new Date(Date.now() - (period === "week" ? 7 : 30) * 24 * 60 * 60 * 1000)
    const managerObjectId = new mongoose.Types.ObjectId(managerId)
    const creatorObjectIds = creatorIds.map((id) => new mongoose.Types.ObjectId(id))
    const messageMatch: any = { userId: { $in: creatorObjectIds }, direction: "outbound", status: { $nin: ["failed", "bounced"] }, ...(since ? { createdAt: { $gte: since } } : {}) }
    const conversationMatch: any = { userId: { $in: creatorObjectIds }, deletedAt: null, $or: [
      { talentManagerPrivate: { $ne: true } },
      { talentManagerPrivate: true, talentManagerUserId: managerObjectId },
    ], ...(since ? { lastMessageAt: { $gte: since } } : {}) }
    const offerMatch: any = { managerUserId: managerObjectId, creatorUserId: { $in: creatorObjectIds } }
    const [sentRows, conversationRows, offerRows] = await Promise.all([
      Message.aggregate([
        { $match: messageMatch },
        { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "conversation" } },
        { $unwind: "$conversation" },
        { $match: { "conversation.talentManagerPrivate": true, "conversation.talentManagerUserId": managerObjectId, "conversation.deletedAt": null } },
        { $count: "count" },
      ]),
      Conversation.aggregate([
        { $match: conversationMatch },
        { $group: { _id: null, openConversations: { $sum: { $cond: [{ $in: ["$status", ["open", "replied"]] }, 1, 0] } }, unreadConversations: { $sum: { $cond: [{ $gt: ["$unreadCount", 0] }, 1, 0] } } } },
      ]),
      TalentOffer.aggregate([
        { $match: offerMatch },
        { $addFields: { overviewActivityAt: { $cond: [{ $eq: ["$payoutStatus", "paid"] }, { $ifNull: ["$paidAt", "$updatedAt"] }, { $ifNull: ["$creatorDecisionAt", "$createdAt"] }] } } },
        ...(since ? [{ $match: { overviewActivityAt: { $gte: since } } }] : []),
        { $group: {
          _id: null,
          offersWaiting: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
          offersAccepted: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
        } },
      ]),
    ])
    const finance: Record<string, Record<string, number>> = { creatorPending: {}, creatorReceived: {}, feePending: {}, feeReceived: {} }
    const financeRows: any[] = await TalentOffer.aggregate([
      { $match: { ...offerMatch, kind: "paid", status: "approved" } },
      { $addFields: { overviewActivityAt: { $cond: [{ $eq: ["$payoutStatus", "paid"] }, { $ifNull: ["$paidAt", "$updatedAt"] }, { $ifNull: ["$creatorDecisionAt", "$createdAt"] }] } } },
      ...(since ? [{ $match: { overviewActivityAt: { $gte: since } } }] : []),
      { $group: { _id: { currency: "$currency", payoutStatus: "$payoutStatus" }, creatorAmount: { $sum: { $ifNull: ["$creatorNetAmount", 0] } }, feeAmount: { $sum: { $ifNull: ["$managerCommissionAmount", 0] } } } },
    ])
    for (const row of financeRows) {
      const isPaid = row._id.payoutStatus === "paid"
      const currency = String(row._id.currency || "USD").toUpperCase()
      finance[isPaid ? "creatorReceived" : "creatorPending"][currency] = Number(row.creatorAmount || 0)
      finance[isPaid ? "feeReceived" : "feePending"][currency] = Number(row.feeAmount || 0)
    }
    const offerSummary = offerRows[0] || {}
    const conversationSummary = conversationRows[0] || {}
    return res.json({ ok: true, period, sent: Number(sentRows[0]?.count || 0), openConversations: Number(conversationSummary.openConversations || 0), unreadConversations: Number(conversationSummary.unreadConversations || 0), offersWaiting: Number(offerSummary.offersWaiting || 0), offersAccepted: Number(offerSummary.offersAccepted || 0), finance })
  } catch (error) {
    console.error("[talent/manager-overview] summary failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_manager_overview" })
  }
}

/** Read-only brand outreach activity for the signed-in Talent creator. */
function maskTalentContactEmail(rawValue: unknown) {
  const email = String(rawValue || "").trim().toLowerCase()
  const at = email.lastIndexOf("@")
  if (at <= 0 || at === email.length - 1) return "Address unavailable"
  const local = email.slice(0, at)
  const domain = email.slice(at + 1)
  return `${local.slice(0, Math.min(3, local.length))}***@${domain}`
}

async function getTalentCreatorActiveManagerIds(creatorId: string) {
  const links: any[] = await TalentRelationship.find({ creatorUserId: creatorId, status: "active" }).select({ managerUserId: 1 }).lean()
  const linkedManagerIds = links.map((link) => idOf(link.managerUserId)).filter((id) => mongoose.isValidObjectId(id))
  const activeManagers: any[] = linkedManagerIds.length
    ? await TalentManager.find({ managerUserId: { $in: linkedManagerIds }, status: "active" }).select({ managerUserId: 1 }).lean()
    : []
  return activeManagers.map((manager) => new mongoose.Types.ObjectId(idOf(manager.managerUserId)))
}

/** Returns brand-level outreach and reply counts; no subjects or message contents are exposed. */
export async function listMyTalentBrandActivity(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const creatorId = currentUserId(req)
  try {
    const managerIds = await getTalentCreatorActiveManagerIds(creatorId)
    if (!managerIds.length) return res.json({ ok: true, brands: [] })
    const creatorObjectId = new mongoose.Types.ObjectId(creatorId)
    const stats: any[] = await Message.aggregate([
      { $match: { userId: creatorObjectId, direction: { $in: ["outbound", "inbound"] }, $or: [{ direction: "outbound", status: { $in: ["sent", "delivered"] } }, { direction: "inbound", status: "received" }] } },
      { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "conversation" } },
      { $unwind: "$conversation" },
      { $match: { "conversation.userId": creatorObjectId, "conversation.talentManagerPrivate": true, "conversation.talentManagerUserId": { $in: managerIds }, "conversation.brandId": { $ne: null }, "conversation.deletedAt": null } },
      { $group: {
        _id: { brandId: "$conversation.brandId", conversationId: "$conversationId" },
        contactCount: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $ne: ["$isFollowup", true] }] }, 1, 0] } },
        followupCount: { $sum: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $eq: ["$isFollowup", true] }] }, 1, 0] } },
        receivedCount: { $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] } },
        conversationCount: { $max: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] } },
        contactEntries: { $push: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $ne: ["$isFollowup", true] }] }, { contactedAt: { $ifNull: ["$sentAt", "$createdAt"] }, address: "$toAddress" }, null] } },
        recipientAddresses: { $addToSet: { $cond: [{ $eq: ["$direction", "outbound"] }, "$toAddress", null] } },
        followupDates: { $push: { $cond: [{ $and: [{ $eq: ["$direction", "outbound"] }, { $eq: ["$isFollowup", true] }] }, { $ifNull: ["$sentAt", "$createdAt"] }, null] } },
        receivedDates: { $push: { $cond: [{ $eq: ["$direction", "inbound"] }, "$createdAt", null] } },
        conversationDate: { $max: { $cond: [{ $eq: ["$direction", "inbound"] }, "$createdAt", null] } },
      } },
    ])
    if (!stats.length) return res.json({ ok: true, brands: [] })
    const grouped = new Map<string, any>()
    for (const row of stats) {
      const brandId = idOf(row._id.brandId)
      const contactEntries = (row.contactEntries || []).filter(Boolean)
      const entry = grouped.get(brandId) || { brandId, contactCount: 0, conversationCount: 0, receivedCount: 0, followupCount: 0, contactDates: [], contactEntries: [], recipientAddresses: new Set<string>(), followupDates: [], conversationDates: [], receivedDates: [] }
      entry.contactCount += Number(row.contactCount || 0)
      entry.conversationCount += Number(row.conversationCount || 0)
      entry.receivedCount += Number(row.receivedCount || 0)
      entry.followupCount += Number(row.followupCount || 0)
      entry.contactEntries.push(...contactEntries)
      for (const address of row.recipientAddresses || []) if (typeof address === "string" && address.trim()) entry.recipientAddresses.add(address.trim().toLowerCase())
      entry.contactDates.push(...contactEntries.map((contact: any) => contact.contactedAt))
      entry.followupDates.push(...(row.followupDates || []).filter(Boolean))
      if (row.conversationDate) entry.conversationDates.push(row.conversationDate)
      entry.receivedDates.push(...(row.receivedDates || []).filter(Boolean))
      grouped.set(brandId, entry)
    }
    const rows = [...grouped.values()].map((brand) => {
      brand.contactDates.sort((left: Date, right: Date) => new Date(left).getTime() - new Date(right).getTime())
      brand.contactEntries.sort((left: any, right: any) => new Date(left.contactedAt).getTime() - new Date(right.contactedAt).getTime())
      brand.followupDates.sort((left: Date, right: Date) => new Date(left).getTime() - new Date(right).getTime())
      brand.conversationDates.sort((left: Date, right: Date) => new Date(left).getTime() - new Date(right).getTime())
      brand.receivedDates.sort((left: Date, right: Date) => new Date(left).getTime() - new Date(right).getTime())
      brand.firstContactAt = brand.contactDates[0] || null
      brand.latestContactAt = brand.contactDates[brand.contactDates.length - 1] || null
      brand.latestContactMaskedAddress = brand.contactEntries.length ? maskTalentContactEmail(brand.contactEntries[brand.contactEntries.length - 1].address) : null
      brand.recipientCount = brand.recipientAddresses.size
      delete brand.recipientAddresses
      delete brand.contactEntries
      return brand
    })
    const brandDocs: any[] = await Brand.find({ _id: { $in: rows.map((brand) => new mongoose.Types.ObjectId(brand.brandId)) } }).select({ name: 1, imageMime: 1, updatedAt: 1 }).lean()
    const brandById = new Map(brandDocs.map((brand) => [idOf(brand._id), brand]))
    const result = rows.map((row) => {
      const brand = brandById.get(row.brandId)
      return { ...row, brandName: String(brand?.name || "Brand"), brandImageUrl: brand?.imageMime ? `/brands/${row.brandId}/image/file?v=${encodeURIComponent(String(brand.updatedAt?.getTime?.() || Date.now()))}` : null }
    }).sort((left, right) => new Date(right.latestContactAt || 0).getTime() - new Date(left.latestContactAt || 0).getTime())
    return res.json({ ok: true, brands: result })
  } catch (error) {
    console.error("[talent/brand-activity] list failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_brand_activity" })
  }
}

/** Returns a masked, metadata-only contact/reply log for one brand. */
export async function getMyTalentBrandContactLog(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const creatorId = currentUserId(req)
  const brandId = String(req.params.brandId || "")
  if (!mongoose.isValidObjectId(brandId)) return res.status(400).json({ error: "invalid_brand_id" })
  try {
    const managerIds = await getTalentCreatorActiveManagerIds(creatorId)
    if (!managerIds.length) return res.status(404).json({ error: "brand_contact_log_not_found" })
    const creatorObjectId = new mongoose.Types.ObjectId(creatorId)
    const conversations: any[] = await Conversation.find({ userId: creatorObjectId, talentManagerPrivate: true, talentManagerUserId: { $in: managerIds }, brandId: new mongoose.Types.ObjectId(brandId), deletedAt: null }).select({ _id: 1 }).limit(2000).lean()
    if (!conversations.length) return res.status(404).json({ error: "brand_contact_log_not_found" })
    const messages: any[] = await Message.find({
      userId: creatorObjectId,
      conversationId: { $in: conversations.map((conversation) => conversation._id) },
      $or: [
        { direction: "outbound", status: { $in: ["sent", "delivered"] } },
        { direction: "inbound", status: "received" },
      ],
    }).sort({ sentAt: 1, createdAt: 1, _id: 1 }).limit(1000).select({ direction: 1, toAddress: 1, fromAddress: 1, isFollowup: 1, status: 1, sentAt: 1, createdAt: 1 }).lean()
    const brand: any = await Brand.findById(brandId).select({ name: 1 }).lean()
    const events = messages.map((message) => ({
      id: idOf(message._id),
      conversationId: idOf(message.conversationId),
      type: message.direction === "inbound" ? "conversation" : message.isFollowup ? "followup" : "contact",
      maskedAddress: maskTalentContactEmail(message.direction === "inbound" ? message.fromAddress : message.toAddress),
      contactedAt: message.sentAt || message.createdAt,
      status: String(message.status || ""),
    }))
    return res.json({ ok: true, brandId, brandName: String(brand?.name || "Brand"), events })
  } catch (error) {
    console.error("[talent/brand-activity] log failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_brand_contact_log" })
  }
}

/** Lists only offers owned by the signed-in creator or their active Talent roster. */
export async function listTalentOffers(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const currentId = currentUserId(req)
  const creatorId = String(req.query.creatorId || "")
  const view = String(req.query.view || "")
  try {
    await TalentOffer.updateMany({ $or: [{ managerUserId: currentId }, { creatorUserId: currentId }], status: "pending", responseDueAt: { $ne: null, $lte: new Date() } }, { $set: { status: "expired" } })
    if (creatorId) {
      if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
      if (!await authorizeTalentManagerCreator(currentId, creatorId)) return res.status(404).json({ error: "active_talent_assignment_required" })
      const offers = await TalentOffer.find({ creatorUserId: creatorId }).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" }).sort({ updatedAt: -1, _id: -1 }).limit(500).lean()
      return res.json({ ok: true, offers: offers.map(serializeTalentOffer) })
    }

    if (view === "creator") {
      const offers = await TalentOffer.find({ creatorUserId: currentId }).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" }).sort({ updatedAt: -1, _id: -1 }).limit(500).lean()
      return res.json({ ok: true, offers: offers.map(serializeTalentOffer) })
    }
    const manager = await TalentManager.findOne({ managerUserId: currentId, status: "active" }).select({ _id: 1 }).lean()
    if (manager) {
      const links: any[] = await TalentRelationship.find({ managerUserId: currentId, status: "active" }).select({ creatorUserId: 1 }).lean()
      const creatorIds = links.map((link) => link.creatorUserId)
      const offers = creatorIds.length ? await TalentOffer.find({ managerUserId: currentId, creatorUserId: { $in: creatorIds } }).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" }).sort({ updatedAt: -1, _id: -1 }).limit(1000).lean() : []
      return res.json({ ok: true, offers: offers.map(serializeTalentOffer) })
    }

    const offers = await TalentOffer.find({ creatorUserId: currentId }).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" }).sort({ updatedAt: -1, _id: -1 }).limit(500).lean()
    return res.json({ ok: true, offers: offers.map(serializeTalentOffer) })
  } catch (error) {
    console.error("[talent/offers] list failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_offers" })
  }
}

async function getActiveManagerCreatorIds(managerId: string) {
  const manager = await TalentManager.exists({ managerUserId: managerId, status: "active" })
  if (!manager) return null
  const links: any[] = await TalentRelationship.find({ managerUserId: managerId, status: "active" }).select({ creatorUserId: 1 }).lean()
  const linkedIds = links.map((link) => link.creatorUserId).filter(mongoose.isValidObjectId).map((id: any) => new mongoose.Types.ObjectId(id))
  const creatorAccounts: any[] = linkedIds.length ? await User.find({ _id: { $in: linkedIds }, role: { $in: CREATOR_WORKSPACE_ROLES } }).select({ _id: 1 }).lean() : []
  const creatorIds = creatorAccounts.map((user) => user._id)
  return { creatorIds }
}

/** Brand-level summary for manager-sent outreach across their active creator roster. */
export async function listTalentBrandContactHistory(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const q = String(req.query.q || "").trim().slice(0, 100)
  try {
    const roster = await getActiveManagerCreatorIds(managerId)
    if (!roster) return res.status(403).json({ error: "active_talent_manager_required" })
    if (!roster.creatorIds.length) return res.json({ ok: true, brands: [] })
    const slash = String.fromCharCode(92)
    const escaped = Array.from(q, (char) => ".^$*+?()[]{}|".includes(char) || char === slash ? slash + char : char).join("")
    const brandNameFilter = q ? [{ $match: { "brand.name": { $regex: escaped, $options: "i" } } }] : []
    const rows: any[] = await Message.aggregate([
      { $match: { userId: { $in: roster.creatorIds }, direction: "outbound", status: { $in: ["sent", "delivered"] } } },
      { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "conversation" } },
      { $unwind: "$conversation" },
      { $match: { "conversation.userId": { $in: roster.creatorIds }, "conversation.talentManagerPrivate": true, "conversation.talentManagerUserId": new mongoose.Types.ObjectId(managerId), "conversation.brandId": { $ne: null } } },
      { $lookup: { from: "brands", localField: "conversation.brandId", foreignField: "_id", as: "brand" } },
      { $unwind: { path: "$brand", preserveNullAndEmptyArrays: true } },
      ...brandNameFilter,
      { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "creator" } },
      { $unwind: { path: "$creator", preserveNullAndEmptyArrays: true } },
      { $addFields: { contactAt: { $ifNull: ["$sentAt", "$createdAt"] } } },
      { $sort: { contactAt: -1, _id: -1 } },
      { $group: {
        _id: "$conversation.brandId",
        brandName: { $first: { $ifNull: ["$brand.name", "Brand"] } },
        latestContactAt: { $first: "$contactAt" },
        latestCreatorId: { $first: "$userId" },
        latestCreatorName: { $first: { $trim: { input: { $concat: [{ $ifNull: ["$creator.firstName", ""] }, " ", { $ifNull: ["$creator.lastName", ""] }] } } } },
        contactCount: { $sum: 1 },
      } },
      { $sort: { latestContactAt: -1 } },
    ])
    return res.json({ ok: true, brands: rows.map((row) => ({ brandId: idOf(row._id), brandName: String(row.brandName || "Brand"), latestContactAt: row.latestContactAt, latestCreatorId: idOf(row.latestCreatorId), latestCreatorName: String(row.latestCreatorName || "Creator"), contactCount: Number(row.contactCount || 0) })) })
  } catch (error) {
    console.error("[talent/brand-history] list failed:", error)
    return res.status(500).json({ error: "could_not_load_brand_contact_history" })
  }
}

/** Paged send history for one brand. The manager can only inspect their own messages on active creator accounts. */
export async function getTalentBrandContactHistory(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const brandId = String(req.params.brandId || "")
  const creatorId = String(req.query.creatorId || "")
  const recipient = String(req.query.email || "").trim().toLowerCase().slice(0, 254)
  if (!mongoose.isValidObjectId(brandId)) return res.status(400).json({ error: "invalid_brand_id" })
  if (creatorId && !mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  const page = Math.max(1, Math.min(10000, Number.parseInt(String(req.query.page || "1"), 10) || 1))
  const limit = Math.max(10, Math.min(100, Number.parseInt(String(req.query.limit || "50"), 10) || 50))
  try {
    const roster = await getActiveManagerCreatorIds(managerId)
    if (!roster) return res.status(403).json({ error: "active_talent_manager_required" })
    if (creatorId && !roster.creatorIds.some((id) => String(id) === creatorId)) return res.status(403).json({ error: "creator_not_managed_by_you" })
    if (!roster.creatorIds.length) return res.json({ ok: true, brandId, contacts: [], page, limit, total: 0, totalPages: 0 })
    const brand = await Brand.findById(brandId).select({ name: 1 }).lean() as any
    const result: any[] = await Message.aggregate([
      { $match: { userId: creatorId ? new mongoose.Types.ObjectId(creatorId) : { $in: roster.creatorIds }, direction: "outbound", status: { $in: ["sent", "delivered"] }, ...(recipient ? { toAddress: recipient } : {}) } },
      { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "conversation" } },
      { $unwind: "$conversation" },
      { $match: { "conversation.userId": { $in: roster.creatorIds }, "conversation.talentManagerPrivate": true, "conversation.talentManagerUserId": new mongoose.Types.ObjectId(managerId), "conversation.brandId": new mongoose.Types.ObjectId(brandId) } },
      { $addFields: { contactAt: { $ifNull: ["$sentAt", "$createdAt"] } } },
      { $sort: { contactAt: -1, _id: -1 } },
      { $facet: {
        metadata: [{ $count: "total" }],
        contacts: [
          { $skip: (page - 1) * limit }, { $limit: limit },
          { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "creator" } },
          { $unwind: { path: "$creator", preserveNullAndEmptyArrays: true } },
          { $project: { _id: 1, conversationId: 1, userId: 1, recipient: "$toAddress", subject: { $ifNull: ["$subject", "$conversation.subject"] }, contactAt: 1, status: 1, creatorName: { $trim: { input: { $concat: [{ $ifNull: ["$creator.firstName", ""] }, " ", { $ifNull: ["$creator.lastName", ""] }] } } } } },
        ],
      } },
    ])
    const total = Number(result[0]?.metadata?.[0]?.total || 0)
    return res.json({ ok: true, brandId, brandName: String(brand?.name || "Brand"), contacts: (result[0]?.contacts || []).map((row: any) => ({ id: idOf(row._id), conversationId: idOf(row.conversationId), creatorId: idOf(row.userId), creatorName: String(row.creatorName || "Creator"), recipient: String(row.recipient || ""), subject: String(row.subject || "(no subject)"), contactedAt: row.contactAt, status: String(row.status || "sent") })), page, limit, total, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[talent/brand-history] detail failed:", error)
    return res.status(500).json({ error: "could_not_load_brand_contact_history" })
  }
}

/** All manager-sent brand messages, with optional creator and brand filters. */
export async function listTalentBrandContactHistoryContacts(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.query.creatorId || "")
  const brandId = String(req.query.brandId || "")
  const q = String(req.query.q || "").trim().slice(0, 100)
  const page = Math.max(1, Math.min(10000, Number.parseInt(String(req.query.page || "1"), 10) || 1))
  const limit = Math.max(10, Math.min(100, Number.parseInt(String(req.query.limit || "50"), 10) || 50))
  if (creatorId && !mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  if (brandId && !mongoose.isValidObjectId(brandId)) return res.status(400).json({ error: "invalid_brand_id" })
  try {
    const roster = await getActiveManagerCreatorIds(managerId)
    if (!roster) return res.status(403).json({ error: "active_talent_manager_required" })
    if (creatorId && !roster.creatorIds.some((id) => String(id) === creatorId)) return res.status(403).json({ error: "creator_not_managed_by_you" })
    const slash = String.fromCharCode(92)
    const escaped = Array.from(q, (char) => ".^$*+?()[]{}|".includes(char) || char === slash ? slash + char : char).join("")
    const rosterIds = creatorId ? [new mongoose.Types.ObjectId(creatorId)] : roster.creatorIds
    if (!rosterIds.length) return res.json({ ok: true, contacts: [], page, limit, total: 0, totalPages: 0 })
    const rows: any[] = await Message.aggregate([
      { $match: { userId: { $in: rosterIds }, direction: "outbound", status: { $in: ["sent", "delivered"] } } },
      { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "conversation" } },
      { $unwind: "$conversation" },
      { $match: { "conversation.userId": { $in: rosterIds }, "conversation.talentManagerPrivate": true, "conversation.talentManagerUserId": new mongoose.Types.ObjectId(managerId), "conversation.brandId": { $ne: null }, ...(brandId ? { "conversation.brandId": new mongoose.Types.ObjectId(brandId) } : {}) } },
      { $lookup: { from: "brands", localField: "conversation.brandId", foreignField: "_id", as: "brand" } },
      { $unwind: { path: "$brand", preserveNullAndEmptyArrays: true } },
      { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "creator" } },
      { $unwind: { path: "$creator", preserveNullAndEmptyArrays: true } },
      ...(q ? [{ $match: { $or: [{ "brand.name": { $regex: escaped, $options: "i" } }, { "creator.firstName": { $regex: escaped, $options: "i" } }, { "creator.lastName": { $regex: escaped, $options: "i" } }, { toAddress: { $regex: escaped, $options: "i" } }, { subject: { $regex: escaped, $options: "i" } }] } }] : []),
      { $addFields: { contactAt: { $ifNull: ["$sentAt", "$createdAt"] } } },
      { $sort: { contactAt: -1, _id: -1 } },
      { $facet: {
        metadata: [{ $count: "total" }],
        contacts: [
          { $skip: (page - 1) * limit }, { $limit: limit },
          { $project: { _id: 1, conversationId: 1, userId: 1, recipient: "$toAddress", subject: { $ifNull: ["$subject", "$conversation.subject"] }, contactAt: 1, status: 1, brandId: "$conversation.brandId", brandName: { $ifNull: ["$brand.name", "Brand"] }, creatorName: { $trim: { input: { $concat: [{ $ifNull: ["$creator.firstName", ""] }, " ", { $ifNull: ["$creator.lastName", ""] }] } } } } },
        ],
      } },
    ])
    const total = Number(rows[0]?.metadata?.[0]?.total || 0)
    return res.json({ ok: true, contacts: (rows[0]?.contacts || []).map((row: any) => ({ id: idOf(row._id), conversationId: idOf(row.conversationId), creatorId: idOf(row.userId), creatorName: String(row.creatorName || "Creator"), brandId: idOf(row.brandId), brandName: String(row.brandName || "Brand"), recipient: String(row.recipient || ""), subject: String(row.subject || "(no subject)"), contactedAt: row.contactAt, status: String(row.status || "sent") })), page, limit, total, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[talent/brand-history] contact list failed:", error)
    return res.status(500).json({ error: "could_not_load_brand_contact_history" })
  }
}

/** A manager creates a paid-campaign or PR proposal for one actively assigned creator. */
export async function createTalentOffer(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  const body = req.body && typeof req.body === "object" ? req.body : {}
  const kind = body.kind === "paid" || body.kind === "pr" ? body.kind : null
  const brandId = body.brandId ? String(body.brandId) : ""
  let brandName = String(body.brandName || "").trim()
  const title = String(body.title || "").trim()
  const briefing = String(body.briefing || "").trim()
  const deliverables = String(body.deliverables || "").trim()
  const currency = String(body.currency || "USD").toUpperCase()
  const grossAmount = body.grossAmount === "" || body.grossAmount == null ? null : Number(body.grossAmount)
  const normalizedGrossAmount = grossAmount == null || !Number.isFinite(grossAmount) ? grossAmount : Math.round(grossAmount * 100) / 100
  if (!kind) return res.status(400).json({ error: "invalid_offer_kind" })
  if (brandId && !mongoose.isValidObjectId(brandId)) return res.status(400).json({ error: "invalid_brand_id" })
  if (brandName.length < 2 || brandName.length > 120) return res.status(400).json({ error: "invalid_brand_name" })
  if (title.length < 2 || title.length > 160) return res.status(400).json({ error: "invalid_offer_title" })
  if (!briefing || briefing.length > 12000) return res.status(400).json({ error: "invalid_offer_briefing" })
  if (deliverables.length > 6000) return res.status(400).json({ error: "offer_deliverables_too_long" })
  if (kind === "paid" && (!Number.isFinite(normalizedGrossAmount) || Number(normalizedGrossAmount) <= 0 || Number(normalizedGrossAmount) > 100000000)) return res.status(400).json({ error: "invalid_offer_amount" })
  if (kind === "pr" && grossAmount !== null) return res.status(400).json({ error: "pr_offer_cannot_include_payment" })
  if (!["USD", "EUR", "GBP", "BRL"].includes(currency)) return res.status(400).json({ error: "invalid_offer_currency" })
  const expectedDeliveryAt = parseOptionalDate(body.expectedDeliveryAt)
  if (expectedDeliveryAt === undefined) return res.status(400).json({ error: "invalid_expected_delivery_date" })
  const shippedAt = parseOptionalDate(body.shippedAt)
  if (shippedAt === undefined) return res.status(400).json({ error: "invalid_shipped_date" })
  const responseDueAt = parseOptionalDate(body.responseDueAt)
  if (!responseDueAt) return res.status(400).json({ error: "response_deadline_required" })
  if (responseDueAt.getTime() <= Date.now()) return res.status(400).json({ error: "response_deadline_must_be_future" })
  const trackingUrl = String(body.trackingUrl || "").trim()
  if (trackingUrl) {
    try { const parsed = new URL(trackingUrl); if (!["https:", "http:"].includes(parsed.protocol)) throw new Error() }
    catch { return res.status(400).json({ error: "invalid_tracking_url" }) }
  }
  try {
    const creator = await authorizeTalentManagerCreator(managerId, creatorId)
    if (!creator) return res.status(404).json({ error: "active_talent_assignment_required" })
    const linkedBrand: any = brandId ? await Brand.findById(brandId).select({ name: 1, imageMime: 1, imageUpdatedAt: 1, updatedAt: 1, createdAt: 1 }).lean() : null
    if (brandId && !linkedBrand) return res.status(404).json({ error: "brand_not_found" })
    if (linkedBrand) brandName = String(linkedBrand.name || brandName)
    const relationship: any = await TalentRelationship.findOne({ managerUserId: managerId, creatorUserId: creatorId, status: "active" }).select({ _id: 1 }).lean()
    if (!relationship) return res.status(404).json({ error: "active_talent_assignment_required" })
    const commissionAmount = kind === "paid" ? Math.round(Number(normalizedGrossAmount) * TALENT_MANAGER_COMMISSION_PERCENT) / 100 : null
    const creatorNetAmount = kind === "paid" ? Math.round((Number(normalizedGrossAmount) - Number(commissionAmount)) * 100) / 100 : null
    const offer = await TalentOffer.create({
      managerUserId: managerId, creatorUserId: creatorId, relationshipId: relationship._id,
      kind, brandId: linkedBrand?._id || null, brandName, title, briefing, deliverables,
      grossAmount: kind === "paid" ? Number(normalizedGrossAmount) : null,
      currency: kind === "paid" ? currency : "USD",
      managerCommissionPercent: kind === "paid" ? TALENT_MANAGER_COMMISSION_PERCENT : 0,
      managerCommissionAmount: commissionAmount, creatorNetAmount,
      payoutStatus: kind === "paid" ? "unpaid" : "not_applicable",
      responseDueAt,
      expectedDeliveryAt,
      deliveryDateStatus: expectedDeliveryAt ? "provided" : kind === "pr" ? "not_provided" : "not_applicable",
      shippingCarrier: String(body.shippingCarrier || "").trim().slice(0, 120),
      trackingNumber: String(body.trackingNumber || "").trim().slice(0, 200),
      trackingUrl, shippedAt: shippedAt || null,
      deliveryNotes: String(body.deliveryNotes || "").trim().slice(0, 3000),
      managerUpdateAt: new Date(),
      adminEvents: [{ action: "created", actorUserId: managerId, actorType: "manager", at: new Date() }],
    })
    void sendPushOnce(creatorId, `talent:offer:new:${idOf(offer._id)}`, "talentOfferCreated", {
      title: kind === "paid" ? "A paid campaign is ready for your review" : "A PR offer is ready for your review",
      body: `${brandName}: ${title}`.slice(0, 150), url: "/talent/offers",
    }).catch((error) => console.warn("[talent/offers] creator notification failed:", error?.message || error))
    return res.status(201).json({ ok: true, offer: serializeTalentOffer({ ...offer.toObject(), brandId: linkedBrand }) })
  } catch (error) {
    console.error("[talent/offers] create failed:", error)
    return res.status(500).json({ error: "could_not_create_talent_offer" })
  }
}

/** The creator or their active Talent manager approves or declines a pending offer. */
export async function decideTalentOffer(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const actorId = currentUserId(req)
  const offerId = String(req.params.offerId || "")
  const decision = req.body?.decision
  if (!mongoose.isValidObjectId(offerId)) return res.status(400).json({ error: "invalid_offer_id" })
  if (decision !== "approved" && decision !== "declined" && decision !== "cancelled") return res.status(400).json({ error: "invalid_offer_decision" })
  const decisionNote = String(req.body?.note || "").trim()
  if (decisionNote.length > 2000) return res.status(400).json({ error: "offer_decision_note_too_long" })
  try {
    const existing: any = await TalentOffer.findById(offerId).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" }).lean()
    if (!existing) return res.status(404).json({ error: "talent_offer_not_found" })
    const isCreator = idOf(existing.creatorUserId) === actorId
    const isManager = idOf(existing.managerUserId) === actorId && !!await authorizeTalentManagerCreator(actorId, idOf(existing.creatorUserId))
    if (!isCreator && !isManager) return res.status(404).json({ error: "talent_offer_not_found" })
    if (isCreator && (decision === "cancelled" || existing.status !== "pending")) return res.status(decision === "cancelled" ? 403 : 409).json({ error: decision === "cancelled" ? "manager_action_required" : existing.status === "expired" ? "offer_expired" : "offer_already_decided" })
    if (isManager && existing.status === "expired") return res.status(409).json({ error: "edit_offer_to_reopen_expired_offer" })
    if (isManager && decision === "cancelled" && existing.status !== "pending" && existing.status !== "approved") return res.status(409).json({ error: "offer_cannot_be_cancelled" })
    const offerAccess = isManager ? { _id: offerId, managerUserId: actorId } : { _id: offerId, creatorUserId: actorId }
    if (existing.status === "pending") await TalentOffer.updateOne({ ...offerAccess, status: "pending", responseDueAt: { $ne: null, $lte: new Date() } }, { $set: { status: "expired" } })
    const decisionWindow = existing.status === "pending" ? { $or: [{ responseDueAt: null }, { responseDueAt: { $gt: new Date() } }] } : {}
    const offer: any = await TalentOffer.findOneAndUpdate(
      { ...offerAccess, status: existing.status, ...decisionWindow },
      { $set: { status: decision, creatorDecisionAt: new Date(), creatorDecisionNote: decisionNote, decisionByManagerUserId: isManager ? actorId : null, managerDecisionSeenAt: isManager ? new Date() : null }, $push: { adminEvents: { $each: [...legacyTalentOfferEvents(existing), { action: decision, actorUserId: actorId, actorType: isManager ? "manager" : "creator", at: new Date(), note: decisionNote }] } } },
      { new: true, runValidators: true },
    ).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" })
    if (!offer) {
      const latest: any = await TalentOffer.findOne(offerAccess).select({ status: 1 }).lean()
      return res.status(latest ? 409 : 404).json({ error: latest?.status === "expired" ? "offer_expired" : latest ? "offer_already_decided" : "talent_offer_not_found" })
    }
    if (isManager) {
      void sendPushOnce(idOf(offer.creatorUserId), `talent:offer:manager-decision:${idOf(offer._id)}:${decision}:${Date.now()}`, "talentOfferManagerDecision", {
        title: decision === "approved" ? "Your manager accepted an offer for you" : decision === "cancelled" ? "Your manager cancelled an accepted offer" : "Your manager declined an offer for you",
        body: `${offer.brandName}: ${offer.title}`.slice(0, 150), url: "/talent/offers",
      }, "talentOfferManagerDecision").catch((error) => console.warn("[talent/offers] creator notification failed:", error?.message || error))
    } else {
      void sendPushOnce(idOf(offer.managerUserId), `talent:offer:decision:${idOf(offer._id)}:${decision}:${Date.now()}`, "collabs", {
        title: decision === "approved" ? "Creator approved your offer" : "Creator declined your offer",
        body: `${offer.brandName}: ${offer.title}`.slice(0, 150), url: "/talent/offers",
      }).catch((error) => console.warn("[talent/offers] manager notification failed:", error?.message || error))
    }
    return res.json({ ok: true, offer: serializeTalentOffer(offer) })
  } catch (error) {
    console.error("[talent/offers] decision failed:", error)
    return res.status(500).json({ error: "could_not_decide_talent_offer" })
  }
}

/** Clears the manager's unread marker after they open a creator's decision. */
export async function markTalentOfferDecisionSeen(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const offerId = String(req.params.offerId || "")
  if (!mongoose.isValidObjectId(offerId)) return res.status(400).json({ error: "invalid_offer_id" })
  try {
    const offer: any = await TalentOffer.findOne({ _id: offerId, managerUserId: managerId }).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" })
    if (!offer || !await authorizeTalentManagerCreator(managerId, idOf(offer.creatorUserId))) return res.status(404).json({ error: "active_talent_offer_not_found" })
    if ((offer.status === "approved" || offer.status === "declined") && !offer.decisionByManagerUserId && !offer.managerDecisionSeenAt) {
      offer.managerDecisionSeenAt = new Date()
      await offer.save()
    }
    return res.json({ ok: true, offer: serializeTalentOffer(offer) })
  } catch (error) {
    console.error("[talent/offers] mark decision seen failed:", error)
    return res.status(500).json({ error: "could_not_mark_talent_offer_seen" })
  }
}

/** The manager can update delivery details or fully edit and reassign an offer. */
export async function updateTalentOfferDetails(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const offerId = String(req.params.offerId || "")
  if (!mongoose.isValidObjectId(offerId)) return res.status(400).json({ error: "invalid_offer_id" })
  const body = req.body && typeof req.body === "object" ? req.body : {}
  const allowed = new Set(["creatorId", "kind", "brandId", "brandName", "title", "briefing", "deliverables", "grossAmount", "currency", "responseDueAt", "expectedDeliveryAt", "shippingCarrier", "trackingNumber", "trackingUrl", "shippedAt", "deliveryNotes"])
  if (!Object.keys(body).length || Object.keys(body).some((key) => !allowed.has(key))) return res.status(400).json({ error: "invalid_offer_update_fields" })
  const fullEdit = body.creatorId !== undefined || body.kind !== undefined || body.responseDueAt !== undefined
  try {
    const offer: any = await TalentOffer.findOne({ _id: offerId, managerUserId: managerId }).lean()
    if (!offer || !await authorizeTalentManagerCreator(managerId, idOf(offer.creatorUserId))) return res.status(404).json({ error: "active_talent_offer_not_found" })

    const nextCreatorId = body.creatorId === undefined ? idOf(offer.creatorUserId) : String(body.creatorId)
    if (!mongoose.isValidObjectId(nextCreatorId)) return res.status(400).json({ error: "invalid_creator_id" })
    if (!await authorizeTalentManagerCreator(managerId, nextCreatorId)) return res.status(404).json({ error: "active_talent_assignment_required" })
    const nextKind = body.kind === undefined ? offer.kind : body.kind
    if (nextKind !== "paid" && nextKind !== "pr") return res.status(400).json({ error: "invalid_offer_kind" })

    const updates: Record<string, unknown> = {}
    if (fullEdit) {
      for (const [key, maxLength] of [["title", 160], ["briefing", 12000], ["deliverables", 6000], ["brandName", 120]] as const) {
        if (typeof body[key] !== "string" || body[key].length > maxLength) return res.status(400).json({ error: `invalid_${key}` })
        const value = String(body[key]).trim()
        if ((key === "title" || key === "brandName") && value.length < 2 || key === "briefing" && !value) return res.status(400).json({ error: `invalid_${key}` })
        updates[key] = value
      }
      const responseDueAt = parseOptionalDate(body.responseDueAt)
      if (!responseDueAt) return res.status(400).json({ error: "response_deadline_required" })
      if (responseDueAt.getTime() <= Date.now()) return res.status(400).json({ error: "response_deadline_must_be_future" })
      updates.responseDueAt = responseDueAt
      updates.creatorUserId = nextCreatorId
      updates.kind = nextKind
      const relationship: any = await TalentRelationship.findOne({ managerUserId: managerId, creatorUserId: nextCreatorId, status: "active" }).select({ _id: 1 }).lean()
      if (!relationship) return res.status(404).json({ error: "active_talent_assignment_required" })
      updates.relationshipId = relationship._id

      const rawBrandId = body.brandId == null || body.brandId === "" ? null : String(body.brandId)
      if (rawBrandId && !mongoose.isValidObjectId(rawBrandId)) return res.status(400).json({ error: "invalid_brand_id" })
      const linkedBrand: any = rawBrandId ? await Brand.findById(rawBrandId).select({ name: 1 }).lean() : null
      if (rawBrandId && !linkedBrand) return res.status(404).json({ error: "brand_not_found" })
      updates.brandId = linkedBrand?._id || null
      updates.brandName = linkedBrand ? String(linkedBrand.name || updates.brandName) : updates.brandName

      const expectedDeliveryAt = parseOptionalDate(body.expectedDeliveryAt)
      if (expectedDeliveryAt === undefined) return res.status(400).json({ error: "invalid_expected_delivery_date" })
      updates.expectedDeliveryAt = expectedDeliveryAt
      updates.deliveryDateStatus = expectedDeliveryAt ? "provided" : nextKind === "pr" ? "not_provided" : "not_applicable"
      for (const [key, maxLength] of [["shippingCarrier", 120], ["trackingNumber", 200], ["deliveryNotes", 3000]] as const) {
        if (body[key] !== undefined && (typeof body[key] !== "string" || body[key].length > maxLength)) return res.status(400).json({ error: `invalid_${key}` })
        updates[key] = String(body[key] || "").trim()
      }
      const trackingUrl = String(body.trackingUrl || "").trim()
      if (trackingUrl.length > 1000) return res.status(400).json({ error: "invalid_tracking_url" })
      if (trackingUrl) {
        try { const parsed = new URL(trackingUrl); if (!["https:", "http:"].includes(parsed.protocol)) throw new Error() }
        catch { return res.status(400).json({ error: "invalid_tracking_url" }) }
      }
      updates.trackingUrl = trackingUrl
      const shippedAt = parseOptionalDate(body.shippedAt)
      if (shippedAt === undefined) return res.status(400).json({ error: "invalid_shipped_date" })
      updates.shippedAt = shippedAt

      if (nextKind === "paid") {
        const grossAmount = Number(body.grossAmount)
        if (!Number.isFinite(grossAmount) || grossAmount <= 0 || grossAmount > 100000000) return res.status(400).json({ error: "invalid_offer_amount" })
        const currency = String(body.currency || "").toUpperCase()
        if (!["USD", "EUR", "GBP", "BRL"].includes(currency)) return res.status(400).json({ error: "invalid_offer_currency" })
        const normalizedGrossAmount = Math.round(grossAmount * 100) / 100
        const commissionAmount = Math.round(normalizedGrossAmount * TALENT_MANAGER_COMMISSION_PERCENT) / 100
        updates.grossAmount = normalizedGrossAmount
        updates.currency = currency
        updates.managerCommissionPercent = TALENT_MANAGER_COMMISSION_PERCENT
        updates.managerCommissionAmount = commissionAmount
        updates.creatorNetAmount = Math.round((normalizedGrossAmount - commissionAmount) * 100) / 100
        if (offer.kind !== "paid") {
          updates.payoutStatus = "unpaid"
          updates.paidAt = null
          updates.paidByManagerUserId = null
        }
      } else {
        updates.grossAmount = null
        updates.currency = "USD"
        updates.managerCommissionPercent = 0
        updates.managerCommissionAmount = null
        updates.creatorNetAmount = null
        updates.payoutStatus = "not_applicable"
        updates.paidAt = null
        updates.paidByManagerUserId = null
      }

      if (offer.status !== "pending") {
        updates.status = "pending"
        updates.creatorDecisionAt = null
        updates.creatorDecisionNote = ""
        updates.decisionByManagerUserId = null
      }
    } else {
      for (const [key, maxLength] of [["title", 160], ["briefing", 12000], ["deliverables", 6000], ["shippingCarrier", 120], ["trackingNumber", 200], ["deliveryNotes", 3000]] as const) {
        if (body[key] === undefined) continue
        if (typeof body[key] !== "string" || body[key].length > maxLength) return res.status(400).json({ error: `invalid_${key}` })
        updates[key] = String(body[key]).trim()
      }
      if (body.title !== undefined && String(updates.title).length < 2) return res.status(400).json({ error: "invalid_offer_title" })
      if (body.briefing !== undefined && !String(updates.briefing)) return res.status(400).json({ error: "invalid_offer_briefing" })
      for (const key of ["expectedDeliveryAt", "shippedAt"] as const) {
        if (body[key] === undefined) continue
        const date = parseOptionalDate(body[key])
        if (date === undefined) return res.status(400).json({ error: `invalid_${key}` })
        updates[key] = date
      }
      if (body.expectedDeliveryAt !== undefined) updates.deliveryDateStatus = body.expectedDeliveryAt ? "provided" : offer.kind === "pr" ? "not_provided" : "not_applicable"
      if (body.trackingUrl !== undefined) {
        const trackingUrl = String(body.trackingUrl || "").trim()
        if (trackingUrl.length > 1000) return res.status(400).json({ error: "invalid_tracking_url" })
        if (trackingUrl) {
          try { const parsed = new URL(trackingUrl); if (!["https:", "http:"].includes(parsed.protocol)) throw new Error() }
          catch { return res.status(400).json({ error: "invalid_tracking_url" }) }
        }
        updates.trackingUrl = trackingUrl
      }
      const shippingFields = ["shippingCarrier", "trackingNumber", "trackingUrl", "shippedAt"]
      const fulfillmentUpdate = shippingFields.some((key) => body[key] !== undefined) || body.expectedDeliveryAt !== undefined && offer.kind === "pr"
      if (offer.kind === "pr" && fulfillmentUpdate && offer.status !== "approved") return res.status(409).json({ error: "creator_approval_required_before_shipping_update" })
    }

    const updated = await TalentOffer.findOneAndUpdate({ _id: offerId, managerUserId: managerId }, { $set: { ...updates, managerUpdateAt: new Date() }, $push: { adminEvents: { $each: [...legacyTalentOfferEvents(offer), { action: fullEdit && offer.status !== "pending" ? "reopened" : fullEdit ? "updated" : "delivery_updated", actorUserId: managerId, actorType: "manager", at: new Date(), changes: Object.keys(updates) }] } } }, { new: true, runValidators: true }).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" }).lean()
    if (!updated) return res.status(404).json({ error: "talent_offer_not_found" })
    const creatorChanged = idOf(offer.creatorUserId) !== idOf(updated.creatorUserId)
    if (creatorChanged) {
      void sendPushOnce(idOf(offer.creatorUserId), `talent:offer:reassigned:${idOf(updated._id)}:${new Date(updated.updatedAt).getTime()}`, "talentOfferManagerDecision", {
        title: "An offer was reassigned by your manager", body: `${offer.brandName}: ${offer.title}`.slice(0, 150), url: "/talent/offers",
      }).catch((error) => console.warn("[talent/offers] previous creator notification failed:", error?.message || error))
    }
    void sendPushOnce(idOf(updated.creatorUserId), `talent:offer:update:${idOf(updated._id)}:${new Date(updated.updatedAt).getTime()}`, "talentOfferManagerDecision", {
      title: fullEdit ? "Your offer details were updated" : "Your delivery details were updated",
      body: `${updated.brandName}: ${updated.title}`.slice(0, 150), url: "/talent/offers",
    }).catch((error) => console.warn("[talent/offers] update notification failed:", error?.message || error))
    return res.json({ ok: true, offer: serializeTalentOffer(updated) })
  } catch (error) {
    console.error("[talent/offers] update failed:", error)
    return res.status(500).json({ error: "could_not_update_talent_offer" })
  }
}

/** Records a manual payout after the creator has accepted a paid offer. */
export async function markTalentOfferPaid(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const offerId = String(req.params.offerId || "")
  if (!mongoose.isValidObjectId(offerId)) return res.status(400).json({ error: "invalid_offer_id" })
  try {
    const offer: any = await TalentOffer.findOne({ _id: offerId, managerUserId: managerId }).populate({ path: "brandId", select: "name imageMime imageUpdatedAt updatedAt createdAt" })
    if (!offer || !await authorizeTalentManagerCreator(managerId, idOf(offer.creatorUserId))) return res.status(404).json({ error: "active_talent_offer_not_found" })
    if (offer.kind !== "paid") return res.status(409).json({ error: "payout_only_applies_to_paid_offers" })
    if (offer.status !== "approved") return res.status(409).json({ error: "creator_approval_required_before_payout" })
    if (offer.payoutStatus === "paid") return res.json({ ok: true, offer: serializeTalentOffer(offer) })
    offer.payoutStatus = "paid"
    offer.paidAt = new Date()
    offer.paidByManagerUserId = new mongoose.Types.ObjectId(managerId)
    offer.managerUpdateAt = new Date()
    offer.adminEvents.push(...legacyTalentOfferEvents(offer) as any, { action: "paid", actorUserId: new mongoose.Types.ObjectId(managerId), actorType: "manager", at: new Date() } as any)
    await offer.save()
    void sendPushOnce(idOf(offer.creatorUserId), `talent:offer:paid:${idOf(offer._id)}:${new Date(offer.updatedAt).getTime()}`, "talentOfferManagerDecision", {
      title: "Your campaign payment was marked as sent",
      body: `${offer.brandName}: ${offer.currency} ${Number(offer.creatorNetAmount || 0).toFixed(2)}`.slice(0, 150), url: "/talent/offers",
    }).catch((error) => console.warn("[talent/offers] payout notification failed:", error?.message || error))
    return res.json({ ok: true, offer: serializeTalentOffer(offer) })
  } catch (error) {
    console.error("[talent/offers] payout update failed:", error)
    return res.status(500).json({ error: "could_not_mark_talent_offer_paid" })
  }
}

/** Manager-authorized manual email. The existing sender applies the creator's identity, plan and quota. */
export async function sendTalentCreatorEmail(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  const rawRecipients = req.body?.toEmails
  const recipientCount = Array.isArray(rawRecipients) ? rawRecipients.length : typeof rawRecipients === "string" && rawRecipients.trim() ? 1 : 0
  if (recipientCount > 50) return res.status(400).json({ error: "too_many_recipients", max: 50 })
  if (String(req.body?.subject || "").length > 500 || String(req.body?.html || "").length > 50_000 || String(req.body?.text || "").length > 50_000) {
    return res.status(400).json({ error: "email_content_too_large" })
  }
  try {
    const creator = await authorizeTalentManagerCreator(managerId, creatorId)
    if (!creator) return res.status(404).json({ error: "active_talent_assignment_required" })

    // Proxy only the account identity used by the established send pipeline.
    // The authenticated actor remains separately attributed to the Message.
    const delegatedRequest: any = Object.create(req)
    delegatedRequest.user = creator
    delegatedRequest.talentActorUserId = managerId
    const originalJson = (res as any).json.bind(res)
    ;(res as any).json = (body: any) => {
      if (!body || typeof body !== "object") return originalJson(body)
      const { user: _creatorAccountPayload, ...safeBody } = body
      return originalJson(body.ok === true ? { ...safeBody, sentAsCreator: true, sentByTalentManager: true } : safeBody)
    }
    return await sendCustomEmailHandler(delegatedRequest as Request, res)
  } catch (error) {
    console.error("[talent/send] delegated email failed:", error)
    return res.status(500).json({ error: "could_not_send_talent_email" })
  }
}

/** Manager-authorized brand outreach uses the same cooldown, contact and quota checks as Creator outreach. */
export async function sendTalentCreatorBrandOutreach(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  const brandId = String(req.body?.brandId || "")
  const recipients = req.body?.brandEmails
  if (!mongoose.isValidObjectId(brandId)) return res.status(400).json({ error: "invalid_brand_id" })
  if (!Array.isArray(recipients) || recipients.length === 0) return res.status(400).json({ error: "missing_brand_emails" })
  if (recipients.length > 50) return res.status(400).json({ error: "too_many_recipients", max: 50 })
  if (String(req.body?.subject || "").length > 500 || String(req.body?.html || "").length > 50_000 || String(req.body?.text || "").length > 50_000) {
    return res.status(400).json({ error: "email_content_too_large" })
  }
  try {
    const creator = await authorizeTalentManagerCreator(managerId, creatorId)
    if (!creator) return res.status(404).json({ error: "active_talent_assignment_required" })

    const delegatedRequest: any = Object.create(req)
    delegatedRequest.user = creator
    delegatedRequest.talentActorUserId = managerId
    const originalJson = (res as any).json.bind(res)
    ;(res as any).json = (body: any) => {
      if (!body || typeof body !== "object") return originalJson(body)
      const { user: _creatorAccountPayload, ...safeBody } = body
      return originalJson(body.ok === true ? { ...safeBody, sentAsCreator: true, sentByTalentManager: true } : safeBody)
    }
    return await sendOutreachBatchHandler(delegatedRequest as Request, res)
  } catch (error) {
    console.error("[talent/brand-outreach] delegated send failed:", error)
    return res.status(500).json({ error: "could_not_send_talent_brand_outreach" })
  }
}

/** Returns per-recipient manual outreach cooldowns for creators linked to this manager. */
export async function getTalentBrandOutreachCooldown(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorIds = [...new Set(String(req.query.creatorIds || "").split(",").map((value) => value.trim()).filter(Boolean))]
  const emails = [...new Set(String(req.query.emails || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean))]
  if (creatorIds.length > 50 || emails.length > 50) return res.status(400).json({ error: "too_many_cooldown_targets" })
  if (creatorIds.some((creatorId) => !mongoose.isValidObjectId(creatorId))) return res.status(400).json({ error: "invalid_creator_id" })
  if (emails.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return res.status(400).json({ error: "invalid_brand_email" })
  try {
    const linked: any[] = await TalentRelationship.find({ managerUserId: managerId, status: "active", creatorUserId: { $in: creatorIds } }).select({ creatorUserId: 1 }).lean()
    const activeCreatorIds = linked.map((row) => idOf(row.creatorUserId))
    if (!activeCreatorIds.length || !emails.length) return res.json({ cooldowns: [] })
    const externalEmails = emails.filter((email) => !isPlatformEmailAddress(email))
    const perCreator = await Promise.all(activeCreatorIds.map(async (creatorId) => {
      const externalStatus = await getCooldownFor(creatorId, externalEmails)
      const byEmail = new Map(externalStatus.map((row) => [row.email, row]))
      return emails.map((email) => {
        if (isPlatformEmailAddress(email)) return { creatorId, email, allowed: true, lastSentAt: null, nextAllowedAt: null, remainingMs: 0, cooldownHours: MANUAL_COOLDOWN_HOURS }
        const status = byEmail.get(email)
        return { creatorId, email, allowed: status?.allowed ?? true, lastSentAt: status?.lastSentAt || null, nextAllowedAt: status?.nextAllowedAt || null, remainingMs: status?.remainingMs || 0, cooldownHours: status?.cooldownHours || MANUAL_COOLDOWN_HOURS }
      })
    }))
    return res.json({ cooldowns: perCreator.flat() })
  } catch (error) {
    console.error("[talent/brand-outreach] cooldown lookup failed:", error)
    return res.status(500).json({ error: "could_not_check_talent_outreach_cooldown" })
  }
}

export async function listTalentCreatorConversations(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  try {
    if (!await authorizeTalentManagerCreator(managerId, creatorId)) return res.status(404).json({ error: "active_talent_assignment_required" })
    const conversations: any[] = await Conversation.find({ userId: creatorId, deletedAt: null, $or: [
      { talentManagerPrivate: { $ne: true } },
      { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(managerId) },
    ] })
      .sort({ lastMessageAt: -1, _id: -1 }).limit(50)
      .select({ _id: 1, brandEmail: 1, subject: 1, status: 1, unreadCount: 1, lastMessageAt: 1, createdAt: 1 }).lean()
    const latestMessages: any[] = conversations.length ? await Conversation.aggregate([
      { $match: { _id: { $in: conversations.map((conversation) => conversation._id) } } },
      { $lookup: { from: Message.collection.name, let: { conversationId: "$_id" }, pipeline: [
        { $match: { $expr: { $eq: ["$conversationId", "$$conversationId"] }, userId: new mongoose.Types.ObjectId(creatorId) } },
        { $sort: { createdAt: -1, _id: -1 } }, { $limit: 1 },
        { $project: { direction: 1, text: 1, createdAt: 1, status: 1 } },
      ], as: "latest" } },
      { $project: { latest: { $arrayElemAt: ["$latest", 0] } } },
    ]) : []
    const latestByConversation = new Map(latestMessages.map((row) => [idOf(row._id), row.latest]))
    return res.json({ ok: true, conversations: conversations.map((conversation) => ({
      id: idOf(conversation._id), recipient: String(conversation.brandEmail || ""), subject: String(conversation.subject || ""), status: conversation.status,
      unreadCount: Number(conversation.unreadCount || 0), lastMessageAt: conversation.lastMessageAt, createdAt: conversation.createdAt,
      latest: latestByConversation.get(idOf(conversation._id)) || null,
    })) })
  } catch (error) {
    console.error("[talent/conversations] list failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_conversations" })
  }
}

/** Aggregated inbox across every creator currently assigned to this manager. */
export async function listTalentManagerInbox(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const requestedCreatorId = String(req.query.creatorId || "").trim()
  const q = String(req.query.q || "").trim().slice(0, 100)
  const unreadOnly = String(req.query.unread || "") === "true"
  const status = String(req.query.status || "")
  const direction = String(req.query.direction || "")
  const categoryId = String(req.query.categoryId || "").trim()
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1))
  const limit = Math.min(100, Math.max(10, Math.floor(Number(req.query.limit) || 50)))
  if (requestedCreatorId && !mongoose.isValidObjectId(requestedCreatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  if (status && !["open", "replied", "archived", "closed"].includes(status)) return res.status(400).json({ error: "invalid_conversation_status" })
  if (direction && !["inbound", "outbound"].includes(direction)) return res.status(400).json({ error: "invalid_inbox_direction" })
  if (categoryId && categoryId !== "uncategorized" && !mongoose.isValidObjectId(categoryId)) return res.status(400).json({ error: "invalid_category_id" })
  try {
    const manager = await TalentManager.findOne({ managerUserId: managerId, status: "active" }).select({ _id: 1 }).lean()
    if (!manager) return res.status(403).json({ error: "active_talent_manager_required" })
    const links: any[] = await TalentRelationship.find({ managerUserId: managerId, status: "active" }).sort({ createdAt: 1 }).lean()
    const linkedIds = links.map((link) => idOf(link.creatorUserId)).filter(mongoose.isValidObjectId)
    const accountIds = requestedCreatorId ? linkedIds.filter((id) => id === requestedCreatorId) : linkedIds
    if (requestedCreatorId && !accountIds.length) return res.status(404).json({ error: "active_talent_assignment_required" })
    if (!accountIds.length) return res.json({ ok: true, conversations: [], page, limit, total: 0, totalPages: 0, unreadThreads: 0, unreadThreadsByCreator: {}, creators: [], categories: [] })
    const objectIds = accountIds.map((id) => new mongoose.Types.ObjectId(id))
    const allLinkedObjectIds = linkedIds.map((id) => new mongoose.Types.ObjectId(id))
    const users: any[] = await User.find({ _id: { $in: objectIds }, role: { $in: CREATOR_WORKSPACE_ROLES } })
      .select({ firstName: 1, lastName: 1, username: 1, email: 1 }).lean()
    const userById = new Map(users.map((user) => [idOf(user._id), user]))
    const creatorIds = users.map((user) => new mongoose.Types.ObjectId(user._id))
    // Talent managers need the linked creator's regular inbox as well as
    // private Talent threads they created. Inbound mail to a creator username
    // is stored as a regular conversation, so a private-only query hides it.
    const managerObjectId = new mongoose.Types.ObjectId(managerId)
    const talentConversationAccess = { $or: [
      { talentManagerPrivate: { $ne: true } },
      { talentManagerPrivate: true, talentManagerUserId: managerObjectId },
    ] }
    const filter: any = { userId: { $in: creatorIds }, deletedAt: null, ...talentConversationAccess }
    if (categoryId === "uncategorized") filter.talentCategoryId = null
    else if (categoryId) {
      if (!await TalentInboxCategory.exists({ _id: categoryId, managerUserId: managerId })) return res.status(404).json({ error: "talent_category_not_found" })
      filter.talentCategoryId = new mongoose.Types.ObjectId(categoryId)
    }
    if (status) filter.status = status
    if (unreadOnly) filter.unreadCount = { $gt: 0 }
    if (q) {
      const slash = String.fromCharCode(92)
      const escaped = Array.from(q, (char) => ".^$*+?()[]{}|".includes(char) || char === slash ? slash + char : char).join("")
      const regex = new RegExp(escaped, "i")
      filter.$and = [...(filter.$and || []), { $or: [{ brandEmail: regex }, { subject: regex }] }]
    }
    if (direction) {
      // Apply creator, category, status, unread, and text filters before the
      // latest-message lookup so direction filtering touches fewer threads.
      const matchingRows: any[] = await Conversation.aggregate([
        { $match: filter },
        { $lookup: { from: Message.collection.name, let: { conversationId: "$_id" }, pipeline: [
          { $match: { $expr: { $eq: ["$conversationId", "$$conversationId"] } } },
          { $sort: { createdAt: -1, _id: -1 } }, { $limit: 1 }, { $project: { direction: 1 } },
        ], as: "latestMessage" } },
        { $match: { "latestMessage.0.direction": direction } },
        { $project: { _id: 1 } },
      ])
      filter._id = { $in: matchingRows.map((row) => row._id) }
    }
    const [conversations, total, unreadThreads, unreadByCreatorRows] = await Promise.all([
      Conversation.find(filter).sort({ lastMessageAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)
        .select({ userId: 1, brandId: 1, brandEmail: 1, subject: 1, status: 1, unreadCount: 1, lastMessageAt: 1, createdAt: 1, talentCategoryId: 1, hasAttachments: 1 })
        .lean(),
      Conversation.countDocuments(filter),
      Conversation.countDocuments({ ...filter, unreadCount: { $gt: 0 } }),
      Conversation.aggregate([
        { $match: { userId: { $in: allLinkedObjectIds }, deletedAt: null, ...talentConversationAccess, unreadCount: { $gt: 0 } } },
        { $group: { _id: "$userId", count: { $sum: 1 } } },
      ]),
    ])
    const conversationIds = conversations.map((conversation: any) => conversation._id)
    const [latestMessages, categories, actionableOpenRows, openSignalRows] = await Promise.all([
      conversationIds.length ? Conversation.aggregate([
        { $match: { _id: { $in: conversationIds } } },
        { $lookup: { from: Message.collection.name, let: { conversationId: "$_id" }, pipeline: [
          { $match: { $expr: { $eq: ["$conversationId", "$$conversationId"] }, userId: { $in: creatorIds } } },
          { $sort: { createdAt: -1, _id: -1 } }, { $limit: 1 },
          { $project: { direction: 1, text: 1, createdAt: 1, status: 1 } },
        ], as: "latest" } },
        { $project: { latest: { $arrayElemAt: ["$latest", 0] } } },
      ]) : [],
      TalentInboxCategory.find({ managerUserId: managerId }).select({ creatorUserId: 1, name: 1, color: 1, icon: 1 }).sort({ createdAt: 1, _id: 1 }).lean(),
      conversationIds.length ? Message.aggregate([
        { $match: { conversationId: { $in: conversationIds }, direction: "outbound", firstActionableOpenAt: { $ne: null } } },
        { $sort: { conversationId: 1, firstActionableOpenAt: -1, _id: -1 } },
        { $group: { _id: "$conversationId", openedAt: { $first: "$firstActionableOpenAt" } } },
      ]) : [],
      conversationIds.length ? Message.aggregate([
        { $match: { conversationId: { $in: conversationIds }, direction: "outbound", $or: [{ firstOpenAt: { $ne: null } }, { "openEvents.0": { $exists: true } }] } },
        { $sort: { conversationId: 1, firstOpenAt: -1, createdAt: -1, _id: -1 } },
        { $group: { _id: "$conversationId", firstOpenAt: { $first: "$firstOpenAt" }, openSignalCount: { $first: "$openSignalCount" }, openEvents: { $first: "$openEvents" } } },
      ]) : [],
    ])
    const latestByConversation = new Map((latestMessages as any[]).map((row) => [idOf(row._id), row.latest]))
    const actionableOpenedAtByConversation = new Map((actionableOpenRows as any[]).map((row) => [idOf(row._id), row.openedAt]))
    const openSignalByConversation = new Map((openSignalRows as any[]).map((row) => [idOf(row._id), row]))
    const legacyCategoryUsage = await Conversation.aggregate([
      { $match: { userId: { $in: objectIds }, deletedAt: null, ...talentConversationAccess, talentCategoryId: { $ne: null } } },
      { $group: { _id: { creatorUserId: "$userId", categoryId: "$talentCategoryId" } } },
    ])
    const legacyCreatorByCategory = new Map<string, Set<string>>()
    for (const usage of legacyCategoryUsage as any[]) {
      const categoryId = idOf(usage._id.categoryId)
      const creatorId = idOf(usage._id.creatorUserId)
      if (!legacyCreatorByCategory.has(categoryId)) legacyCreatorByCategory.set(categoryId, new Set())
      legacyCreatorByCategory.get(categoryId)!.add(creatorId)
    }
    const visibleCategories = (categories as any[]).flatMap((category) => {
      const scopedCreatorId = idOf(category.creatorUserId)
      if (scopedCreatorId) return linkedIds.includes(scopedCreatorId) && (!requestedCreatorId || scopedCreatorId === requestedCreatorId) ? [category] : []
      // Legacy manager-wide categories are represented per creator wherever
      // they were already used, so each email's picker can stay creator-scoped.
      return [...(legacyCreatorByCategory.get(idOf(category._id)) || [])]
        .filter((creatorId) => !requestedCreatorId || creatorId === requestedCreatorId)
        .map((creatorId) => ({ ...category, creatorUserId: creatorId }))
    })
    const categoryByConversationOwner = (categoryId: string, ownerId: string) => visibleCategories.find((category) =>
      idOf(category._id) === categoryId && idOf(category.creatorUserId) === ownerId,
    )
    const activeCreatorLinks = links.filter((link) => userById.has(idOf(link.creatorUserId)) && (!requestedCreatorId || idOf(link.creatorUserId) === requestedCreatorId))
    const unreadThreadsByCreator: Record<string, number> = Object.fromEntries(linkedIds.map((id) => [id, 0]))
    for (const row of unreadByCreatorRows as any[]) unreadThreadsByCreator[idOf(row._id)] = Number(row.count || 0)
    return res.json({
      ok: true,
      conversations: (conversations as any[]).map((conversation) => {
        const creatorId = idOf(conversation.userId)
        const creator = userById.get(creatorId)
        const category = conversation.talentCategoryId ? categoryByConversationOwner(idOf(conversation.talentCategoryId), creatorId) : null
        const latest = latestByConversation.get(idOf(conversation._id)) as any
        const openSignal = openSignalByConversation.get(idOf(conversation._id)) as any
        const latestOpenEvent = Array.isArray(openSignal?.openEvents) ? openSignal.openEvents[openSignal.openEvents.length - 1] : null
        const actionableOpenAt = actionableOpenedAtByConversation.get(idOf(conversation._id)) || null
        return {
          id: idOf(conversation._id), creatorId, creator: creator ? safeAccount(creator) : null,
          recipient: String(conversation.brandEmail || ""), subject: String(conversation.subject || ""), status: conversation.status,
          unreadCount: Number(conversation.unreadCount || 0), lastMessageAt: conversation.lastMessageAt, createdAt: conversation.createdAt,
          lastDirection: latest?.direction || null,
          hasAttachments: conversation.hasAttachments === true,
          lastOutboundOpenedAt: actionableOpenAt,
          lastOutboundOpenSignalAt: openSignal?.firstOpenAt || latestOpenEvent?.at || null,
          lastOutboundOpenClassification: latestOpenEvent?.classification || (openSignal?.firstOpenAt ? "unverified" : "none"),
          lastOutboundOpenCount: Number(openSignal?.openSignalCount ?? openSignal?.openEvents?.length ?? 0),
          category: category ? { id: idOf(conversation.talentCategoryId), name: category.name, color: category.color, icon: category.icon } : null,
          latest: latest || null,
        }
      }),
      page, limit, total, totalPages: Math.ceil(total / limit), unreadThreads, unreadThreadsByCreator,
      creators: activeCreatorLinks.map((link) => safeAccount(userById.get(idOf(link.creatorUserId)))),
      categories: visibleCategories.map((category) => {
        const categoryCreatorId = idOf(category.creatorUserId)
        const creator = categoryCreatorId ? userById.get(categoryCreatorId) : null
        return { id: idOf(category._id), creatorId: categoryCreatorId || null, creatorName: creator ? accountName(creator) : null, name: category.name, color: category.color, icon: category.icon }
      }),
    })
  } catch (error) {
    console.error("[talent/inbox] list failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_inbox" })
  }
}

/** Create a category scoped to one creator inbox. */
export async function createTalentInboxCategory(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const name = String(req.body?.name || "").trim().slice(0, 40)
  const creatorId = String(req.body?.creatorId || "")
  if (!name) return res.status(400).json({ error: "category_name_required" })
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "category_creator_required" })
  try {
    const active = await TalentManager.exists({ managerUserId: managerId, status: "active" })
    if (!active) return res.status(403).json({ error: "active_talent_manager_required" })
    if (!await TalentRelationship.exists({ managerUserId: managerId, creatorUserId: creatorId, status: "active" })) return res.status(404).json({ error: "active_talent_assignment_required" })
    const normalizedName = name.toLowerCase()
    if (await TalentInboxCategory.exists({ managerUserId: managerId, normalizedName })) return res.status(409).json({ error: "category_already_exists" })
    const color = /^#[0-9a-fA-F]{6}$/.test(String(req.body?.color || "")) ? String(req.body.color) : "#5e51a8"
    const allowedIcons = ["tag", "calendar", "gift", "briefcase", "users"]
    const icon = allowedIcons.includes(String(req.body?.icon)) ? String(req.body.icon) : "tag"
    const category = await TalentInboxCategory.create({ managerUserId: managerId, creatorUserId: creatorId, name, normalizedName, color, icon })
    const creator: any = await User.findById(creatorId).select({ firstName: 1, username: 1 }).lean()
    return res.status(201).json({ ok: true, category: { id: idOf(category._id), creatorId, creatorName: creator ? accountName(creator) : null, name: category.name, color: category.color, icon: category.icon } })
  } catch (error) {
    console.error("[talent/inbox] category create failed:", error)
    if (Number((error as any)?.code) === 11000) return res.status(409).json({ error: "category_already_exists" })
    return res.status(500).json({ error: "could_not_create_talent_category" })
  }
}

export async function updateTalentInboxCategory(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const categoryId = String(req.params.categoryId || "")
  const name = String(req.body?.name || "").trim().slice(0, 40)
  if (!mongoose.isValidObjectId(categoryId) || !name) return res.status(400).json({ error: "invalid_category" })
  try {
    const normalizedName = name.toLowerCase()
    if (await TalentInboxCategory.exists({ managerUserId: managerId, normalizedName, _id: { $ne: categoryId } })) return res.status(409).json({ error: "category_already_exists" })
    const color = /^#[0-9a-fA-F]{6}$/.test(String(req.body?.color || "")) ? String(req.body.color) : "#5e51a8"
    const allowedIcons = ["tag", "calendar", "gift", "briefcase"]
    const icon = allowedIcons.includes(String(req.body?.icon)) ? String(req.body.icon) : "tag"
    const category = await TalentInboxCategory.findOneAndUpdate({ _id: categoryId, managerUserId: managerId }, { $set: { name, normalizedName, color, icon } }, { new: true }).lean()
    if (!category) return res.status(404).json({ error: "talent_category_not_found" })
    return res.json({ ok: true, category: { id: idOf(category._id), creatorId: idOf(category.creatorUserId) || null, name: category.name, color: category.color, icon: category.icon } })
  } catch (error) {
    console.error("[talent/inbox] category update failed:", error)
    if (Number((error as any)?.code) === 11000) return res.status(409).json({ error: "category_already_exists" })
    return res.status(500).json({ error: "could_not_update_talent_category" })
  }
}

export async function deleteTalentInboxCategory(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const categoryId = String(req.params.categoryId || "")
  if (!mongoose.isValidObjectId(categoryId)) return res.status(400).json({ error: "invalid_category_id" })
  try {
    const category = await TalentInboxCategory.findOneAndDelete({ _id: categoryId, managerUserId: managerId }).lean()
    if (!category) return res.status(404).json({ error: "talent_category_not_found" })
    await Conversation.updateMany({ talentCategoryId: category._id, ...(category.creatorUserId ? { userId: category.creatorUserId } : {}) }, { $set: { talentCategoryId: null } })
    return res.json({ ok: true })
  } catch (error) {
    console.error("[talent/inbox] category delete failed:", error)
    return res.status(500).json({ error: "could_not_delete_talent_category" })
  }
}

/** Apply/remove a manager-owned shared category on any conversation in the roster. */
export async function setTalentInboxCategory(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const conversationId = String(req.params.conversationId || "")
  const rawCategoryId = req.body?.categoryId == null ? null : String(req.body.categoryId)
  if (!mongoose.isValidObjectId(conversationId) || (rawCategoryId && !mongoose.isValidObjectId(rawCategoryId))) return res.status(400).json({ error: "invalid_id" })
  try {
    const conversation: any = await Conversation.findOne({ _id: conversationId, deletedAt: null, $or: [
      { talentManagerPrivate: { $ne: true } },
      { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(managerId) },
    ] }).select({ userId: 1 }).lean()
    if (!conversation || !await authorizeTalentManagerCreator(managerId, idOf(conversation.userId))) return res.status(404).json({ error: "active_talent_assignment_required" })
    if (rawCategoryId && !await TalentInboxCategory.exists({ _id: rawCategoryId, managerUserId: managerId, $or: [{ creatorUserId: null }, { creatorUserId: conversation.userId }] })) return res.status(404).json({ error: "talent_category_not_found" })
    await Conversation.updateOne({ _id: conversationId, userId: conversation.userId }, { $set: { talentCategoryId: rawCategoryId ? new mongoose.Types.ObjectId(rawCategoryId) : null } })
    return res.json({ ok: true, categoryId: rawCategoryId })
  } catch (error) {
    console.error("[talent/inbox] category assignment failed:", error)
    return res.status(500).json({ error: "could_not_update_talent_category" })
  }
}

export async function getTalentCreatorConversation(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  const conversationId = String(req.params.conversationId || "")
  if (!mongoose.isValidObjectId(creatorId) || !mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: "invalid_id" })
  try {
    if (!await authorizeTalentManagerCreator(managerId, creatorId)) return res.status(404).json({ error: "active_talent_assignment_required" })
    const conversation: any = await Conversation.findOne({ _id: conversationId, userId: creatorId, deletedAt: null, $or: [
      { talentManagerPrivate: { $ne: true } },
      { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(managerId) },
    ] })
      .select({ _id: 1, brandEmail: 1, subject: 1, status: 1, unreadCount: 1, lastMessageAt: 1 }).lean()
    if (!conversation) return res.status(404).json({ error: "talent_conversation_not_found" })
    await Conversation.updateOne({ _id: conversation._id, userId: creatorId }, { $set: { unreadCount: 0 } })
    const messages: any[] = await Message.find({ conversationId: conversation._id, userId: creatorId }).sort({ createdAt: 1, _id: 1 })
      .select({ direction: 1, fromName: 1, fromAddress: 1, toAddress: 1, subject: 1, html: 1, text: 1, status: 1, sentByTalentManagerUserId: 1, sentAt: 1, createdAt: 1, isFollowup: 1, followupIndex: 1, firstOpenAt: 1, firstActionableOpenAt: 1, openSignalCount: 1, openEvents: 1, error: 1, attachments: 1 })
      .lean()
    return res.json({ ok: true, conversation: { id: idOf(conversation._id), recipient: conversation.brandEmail, subject: conversation.subject, status: conversation.status, messages: messages.map((message: any) => ({ id: idOf(message._id), direction: message.direction, fromName: message.fromName, fromAddress: message.direction === "outbound" ? message.fromAddress : null, subject: message.subject, html: message.html, text: message.text, status: message.status, sentByManager: idOf(message.sentByTalentManagerUserId) === managerId, sentByPreviousManager: message.direction === "outbound" && Boolean(message.sentByTalentManagerUserId) && idOf(message.sentByTalentManagerUserId) !== managerId, sentAt: message.sentAt, createdAt: message.createdAt, isFollowup: Boolean(message.isFollowup), followupIndex: message.followupIndex ?? null, firstOpenAt: message.firstOpenAt || null, firstActionableOpenAt: message.firstActionableOpenAt || null, openCount: Number(message.openSignalCount || 0), openSignalClassification: message.firstActionableOpenAt ? "open_signal" : message.openEvents?.some((event: any) => event.classification === "suspected_automated") ? "suspected_automated" : message.openSignalCount ? "unverified" : "none", error: message.error || null, attachments: Array.isArray(message.attachments) ? message.attachments.map((attachment: any, idx: number) => ({ idx, filename: attachment.filename, size: Number(attachment.size || 0), contentType: attachment.contentType || "", downloadable: Boolean(attachment.gridfsId) })) : [] })) } })
  } catch (error) {
    console.error("[talent/conversations] detail failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_conversation" })
  }
}

export async function downloadTalentCreatorAttachment(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  const messageId = String(req.params.messageId || "")
  const index = Number.parseInt(String(req.params.index || ""), 10)
  if (!mongoose.isValidObjectId(creatorId) || !mongoose.isValidObjectId(messageId) || !Number.isInteger(index) || index < 0) return res.status(400).json({ error: "invalid_id" })
  try {
    if (!await authorizeTalentManagerCreator(managerId, creatorId)) return res.status(404).json({ error: "not_found" })
    const message: any = await Message.findOne({ _id: messageId, userId: creatorId }).select({ conversationId: 1, attachments: 1 }).lean()
    if (!message) return res.status(404).json({ error: "not_found" })
    const conversation = await Conversation.exists({ _id: message.conversationId, userId: creatorId, deletedAt: null, $or: [
      { talentManagerPrivate: { $ne: true } },
      { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(managerId) },
    ] })
    if (!conversation) return res.status(404).json({ error: "not_found" })
    const attachment = (message.attachments || [])[index]
    if (!attachment?.gridfsId) return res.status(404).json({ error: "attachment_not_found" })
    const info = await getAttachmentInfo(attachment.gridfsId)
    if (!info) return res.status(404).json({ error: "binary_missing" })
    res.setHeader("Content-Type", attachment.contentType || info.contentType || "application/octet-stream")
    res.setHeader("Content-Length", String(info.length))
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(attachment.filename || info.filename)}"`)
    const stream = openDownloadStream(attachment.gridfsId)
    stream.on("error", (error) => {
      console.error("[talent/attachment:download] stream error:", error)
      if (!res.headersSent) res.status(500).json({ error: "stream_failed" })
    })
    stream.pipe(res)
  } catch (error) {
    console.error("[talent/attachment:download] failed:", error)
    return res.status(500).json({ error: "could_not_download_talent_attachment" })
  }
}

export async function replyToTalentCreatorConversation(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  const conversationId = String(req.params.conversationId || "")
  if (!mongoose.isValidObjectId(creatorId) || !mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: "invalid_id" })
  try {
    const creator = await authorizeTalentManagerCreator(managerId, creatorId)
    if (!creator) return res.status(404).json({ error: "active_talent_assignment_required" })
    const conversation = await Conversation.exists({ _id: conversationId, userId: creatorId, deletedAt: null, $or: [
      { talentManagerPrivate: { $ne: true } },
      { talentManagerPrivate: true, talentManagerUserId: new mongoose.Types.ObjectId(managerId) },
    ] })
    if (!conversation) return res.status(404).json({ error: "talent_conversation_not_found" })
    const delegatedRequest: any = Object.create(req)
    delegatedRequest.user = creator
    delegatedRequest.talentActorUserId = managerId
    // The shared reply handler reads req.params.id; the Talent route names
    // this segment conversationId. Adapt the route parameter before delegating.
    delegatedRequest.params = { ...(req.params || {}), id: conversationId }
    return await replyToConversationHandler(delegatedRequest as Request, res)
  } catch (error) {
    console.error("[talent/conversations] reply failed:", error)
    return res.status(500).json({ error: "could_not_reply_to_talent_conversation" })
  }
}
