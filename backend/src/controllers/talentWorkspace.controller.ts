import { Request, Response } from "express"
import mongoose from "mongoose"
import sharp from "sharp"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"
import { TalentManager } from "../models/talentManager.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { TalentPeerConversation } from "../models/talentPeerConversation.js"
import { TalentProfileEditEvent } from "../models/talentProfileEditEvent.js"
import { InboxCategory } from "../models/inboxCategory.js"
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

const idOf = (value: unknown) => String(value || "")
const currentUserId = (req: Request) => idOf((req.user as any)?._id)
const accountName = (user: any) => [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || String(user?.email || "Creator")
const safeAccount = (user: any) => ({ id: idOf(user?._id), name: accountName(user), username: String(user?.username || "") })

async function getActivityByCreator(creatorIds: string[], managerId?: string) {
  const objectIds = creatorIds.filter(mongoose.isValidObjectId).map((id) => new mongoose.Types.ObjectId(id))
  const empty = new Map<string, any>()
  for (const id of creatorIds) empty.set(id, { sent: 0, received: 0, sentByManager: 0, activeConversations: 0, unreadConversations: 0, lastActivityAt: null })
  if (!objectIds.length) return empty
  const [messages, conversations, delegatedSends] = await Promise.all([
    Message.aggregate([
      { $match: { userId: { $in: objectIds }, direction: { $in: ["inbound", "outbound"] }, status: { $nin: ["failed", "bounced"] } } },
      { $group: { _id: { userId: "$userId", direction: "$direction" }, count: { $sum: 1 }, lastAt: { $max: "$createdAt" } } },
    ]),
    Conversation.aggregate([
      { $match: { userId: { $in: objectIds }, deletedAt: null } },
      { $group: { _id: "$userId", activeConversations: { $sum: { $cond: [{ $in: ["$status", ["open", "replied"]] }, 1, 0] } }, unreadConversations: { $sum: { $cond: [{ $gt: ["$unreadCount", 0] }, 1, 0] } }, lastAt: { $max: "$lastMessageAt" } } },
    ]),
    managerId && mongoose.isValidObjectId(managerId) ? Message.aggregate([
      { $match: { userId: { $in: objectIds }, sentByTalentManagerUserId: new mongoose.Types.ObjectId(managerId), direction: "outbound", status: { $in: ["sent", "delivered"] } } },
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

async function authorizeTalentManagerCreator(managerId: string, creatorId: string) {
  const [manager, relationship, creator] = await Promise.all([
    TalentManager.findOne({ managerUserId: managerId, status: "active" }).select({ _id: 1 }).lean(),
    TalentRelationship.findOne({ managerUserId: managerId, creatorUserId: creatorId, status: "active" }).select({ _id: 1 }).lean(),
    User.findOne({ _id: creatorId, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" }),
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
    const filter: Record<string, any> = { _id: creatorId, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" }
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
    User.findOne({ _id: relationship.creatorUserId, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" }).select({ _id: 1 }).lean(),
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
    const partners: any[] = await User.find({ _id: { $in: partnerIds }, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" }).select({ firstName: 1, lastName: 1, username: 1, email: 1 }).lean()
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
    const users = await User.find({ _id: { $in: [conversation.managerUserId, conversation.creatorUserId] }, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" }).select({ _id: 1, firstName: 1, lastName: 1, username: 1, email: 1 }).lean() as any[]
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
      ids.length ? User.find({ _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } }).select({ firstName: 1, lastName: 1, username: 1, email: 1, status: 1 }).lean() : [],
      managerIds.length ? TalentManager.find({ managerUserId: { $in: managerIds.map((id) => new mongoose.Types.ObjectId(id)) } }).select({ managerUserId: 1, status: 1 }).lean() : [],
    ])
    const userById = new Map((users as any[]).map((user) => [idOf(user._id), user]))
    const managerStatusById = new Map((managerStatuses as any[]).map((manager: any) => [idOf(manager.managerUserId), manager.status]))
    const activity = await getActivityByCreator(visibleLinks.map((link: any) => idOf(link.creatorUserId)), userId)
    const manager = managerDoc ? {
      status: managerDoc.status,
      creators: visibleLinks.flatMap((link: any) => {
        const creator = userById.get(idOf(link.creatorUserId))
        if (!creator || creator.status !== "active") return []
        return [{ relationshipId: idOf(link._id), linkedAt: link.createdAt, creator: safeAccount(creator), activity: activity.get(idOf(link.creatorUserId)) }]
      }),
    } : null
    const creatorViews = creatorLinks.flatMap((link: any) => {
      const managerAccount = userById.get(idOf(link.managerUserId))
      return [{ status: link.status, linkedAt: link.createdAt, managerStatus: managerStatusById.get(idOf(link.managerUserId)) === "active" ? "active" : "paused", manager: managerAccount ? safeAccount(managerAccount) : null }]
    })
    const ownActivity = (await getActivityByCreator([userId])).get(userId)
    return res.json({ ok: true, platformRole: String((req.user as any)?.role || "Creator"), creatorWorkspace: true, talentRoles: [ ...(managerDoc ? ["manager"] : []), ...(creatorLinks.length ? ["creator"] : []) ], manager, creatorViews, ownActivity })
  } catch (error) {
    console.error("[talent/workspace] overview failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_workspace" })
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

export async function listTalentCreatorConversations(req: Request, res: Response) {
  if (!isCreatorWorkspaceAccount(req.user)) return res.status(403).json({ error: "creator_account_required" })
  const managerId = currentUserId(req)
  const creatorId = String(req.params.creatorId || "")
  if (!mongoose.isValidObjectId(creatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  try {
    if (!await authorizeTalentManagerCreator(managerId, creatorId)) return res.status(404).json({ error: "active_talent_assignment_required" })
    const conversations: any[] = await Conversation.find({ userId: creatorId, deletedAt: null })
      .sort({ lastMessageAt: -1, _id: -1 }).limit(100)
      .select({ _id: 1, brandEmail: 1, subject: 1, status: 1, unreadCount: 1, lastMessageAt: 1, createdAt: 1 }).lean()
    const latestMessages: any[] = conversations.length ? await Message.aggregate([
      { $match: { conversationId: { $in: conversations.map((conversation) => conversation._id) }, userId: new mongoose.Types.ObjectId(creatorId) } },
      { $sort: { createdAt: -1, _id: -1 } },
      { $group: { _id: "$conversationId", message: { $first: "$$ROOT" } } },
      { $project: { _id: 0, conversationId: "$_id", direction: "$message.direction", text: "$message.text", createdAt: "$message.createdAt", status: "$message.status" } },
    ]) : []
    const latestByConversation = new Map(latestMessages.map((row) => [idOf(row.conversationId), row]))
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
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1))
  const limit = Math.min(100, Math.max(10, Math.floor(Number(req.query.limit) || 50)))
  if (requestedCreatorId && !mongoose.isValidObjectId(requestedCreatorId)) return res.status(400).json({ error: "invalid_creator_id" })
  if (status && !["open", "replied", "archived", "closed"].includes(status)) return res.status(400).json({ error: "invalid_conversation_status" })
  try {
    const manager = await TalentManager.findOne({ managerUserId: managerId, status: "active" }).select({ _id: 1 }).lean()
    if (!manager) return res.status(403).json({ error: "active_talent_manager_required" })
    const links: any[] = await TalentRelationship.find({ managerUserId: managerId, status: "active" }).sort({ createdAt: 1 }).lean()
    const linkedIds = links.map((link) => idOf(link.creatorUserId)).filter(mongoose.isValidObjectId)
    const accountIds = requestedCreatorId ? linkedIds.filter((id) => id === requestedCreatorId) : linkedIds
    if (requestedCreatorId && !accountIds.length) return res.status(404).json({ error: "active_talent_assignment_required" })
    if (!accountIds.length) return res.json({ ok: true, conversations: [], page, limit, total: 0, totalPages: 0, unreadThreads: 0, unreadThreadsByCreator: {}, creators: [] })
    const objectIds = accountIds.map((id) => new mongoose.Types.ObjectId(id))
    const allLinkedObjectIds = linkedIds.map((id) => new mongoose.Types.ObjectId(id))
    const users: any[] = await User.find({ _id: { $in: objectIds }, role: { $in: CREATOR_WORKSPACE_ROLES }, status: "active" })
      .select({ firstName: 1, lastName: 1, username: 1, email: 1 }).lean()
    const userById = new Map(users.map((user) => [idOf(user._id), user]))
    const creatorIds = users.map((user) => new mongoose.Types.ObjectId(user._id))
    const filter: any = { userId: { $in: creatorIds }, deletedAt: null }
    if (status) filter.status = status
    if (unreadOnly) filter.unreadCount = { $gt: 0 }
    if (q) {
      const slash = String.fromCharCode(92)
      const escaped = Array.from(q, (char) => ".^$*+?()[]{}|".includes(char) || char === slash ? slash + char : char).join("")
      const regex = new RegExp(escaped, "i")
      filter.$or = [{ brandEmail: regex }, { subject: regex }]
    }
    const [conversations, total, unreadThreads, unreadByCreatorRows] = await Promise.all([
      Conversation.find(filter).sort({ lastMessageAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)
        .select({ userId: 1, brandId: 1, brandEmail: 1, subject: 1, status: 1, unreadCount: 1, lastMessageAt: 1, createdAt: 1, categoryId: 1 })
        .lean(),
      Conversation.countDocuments(filter),
      Conversation.countDocuments({ ...filter, unreadCount: { $gt: 0 } }),
      Conversation.aggregate([
        { $match: { userId: { $in: allLinkedObjectIds }, deletedAt: null, unreadCount: { $gt: 0 } } },
        { $group: { _id: "$userId", count: { $sum: 1 } } },
      ]),
    ])
    const conversationIds = conversations.map((conversation: any) => conversation._id)
    const categoryIds = conversations.map((conversation: any) => conversation.categoryId).filter(Boolean)
    const [latestMessages, categories] = await Promise.all([
      conversationIds.length ? Message.aggregate([
        { $match: { conversationId: { $in: conversationIds }, userId: { $in: creatorIds } } },
        { $sort: { createdAt: -1, _id: -1 } },
        { $group: { _id: "$conversationId", message: { $first: "$$ROOT" } } },
        { $project: { _id: 0, conversationId: "$_id", direction: "$message.direction", text: "$message.text", createdAt: "$message.createdAt", status: "$message.status" } },
      ]) : [],
      categoryIds.length ? InboxCategory.find({ _id: { $in: categoryIds }, userId: { $in: creatorIds } }).select({ userId: 1, name: 1, color: 1, icon: 1 }).lean() : [],
    ])
    const latestByConversation = new Map((latestMessages as any[]).map((row) => [idOf(row.conversationId), row]))
    const categoryByUserAndId = new Map((categories as any[]).map((category) => [`${idOf(category.userId)}:${idOf(category._id)}`, category]))
    const activeCreatorLinks = links.filter((link) => userById.has(idOf(link.creatorUserId)) && (!requestedCreatorId || idOf(link.creatorUserId) === requestedCreatorId))
    const unreadThreadsByCreator: Record<string, number> = Object.fromEntries(linkedIds.map((id) => [id, 0]))
    for (const row of unreadByCreatorRows as any[]) unreadThreadsByCreator[idOf(row._id)] = Number(row.count || 0)
    return res.json({
      ok: true,
      conversations: (conversations as any[]).map((conversation) => {
        const creatorId = idOf(conversation.userId)
        const creator = userById.get(creatorId)
        const category = conversation.categoryId ? categoryByUserAndId.get(`${creatorId}:${idOf(conversation.categoryId)}`) : null
        const latest = latestByConversation.get(idOf(conversation._id)) as any
        return {
          id: idOf(conversation._id), creatorId, creator: creator ? safeAccount(creator) : null,
          recipient: String(conversation.brandEmail || ""), subject: String(conversation.subject || ""), status: conversation.status,
          unreadCount: Number(conversation.unreadCount || 0), lastMessageAt: conversation.lastMessageAt, createdAt: conversation.createdAt,
          category: category ? { id: idOf(category._id), name: category.name, color: category.color, icon: category.icon } : null,
          latest: latest || null,
        }
      }),
      page, limit, total, totalPages: Math.ceil(total / limit), unreadThreads, unreadThreadsByCreator,
      creators: activeCreatorLinks.map((link) => safeAccount(userById.get(idOf(link.creatorUserId)))),
    })
  } catch (error) {
    console.error("[talent/inbox] list failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_inbox" })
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
    const conversation: any = await Conversation.findOne({ _id: conversationId, userId: creatorId, deletedAt: null })
      .select({ _id: 1, brandEmail: 1, subject: 1, status: 1, unreadCount: 1, lastMessageAt: 1 }).lean()
    if (!conversation) return res.status(404).json({ error: "talent_conversation_not_found" })
    await Conversation.updateOne({ _id: conversation._id, userId: creatorId }, { $set: { unreadCount: 0 } })
    const messages: any[] = await Message.find({ conversationId: conversation._id, userId: creatorId }).sort({ createdAt: 1, _id: 1 })
      .select({ direction: 1, fromName: 1, fromAddress: 1, toAddress: 1, subject: 1, html: 1, text: 1, status: 1, sentByTalentManagerUserId: 1, sentAt: 1, createdAt: 1 })
      .lean()
    return res.json({ ok: true, conversation: { id: idOf(conversation._id), recipient: conversation.brandEmail, subject: conversation.subject, status: conversation.status, messages: messages.map((message: any) => ({ id: idOf(message._id), direction: message.direction, fromName: message.fromName, fromAddress: message.direction === "outbound" ? message.fromAddress : null, subject: message.subject, html: message.direction === "outbound" ? message.html : message.html, text: message.text, status: message.status, sentByManager: idOf(message.sentByTalentManagerUserId) === managerId, sentAt: message.sentAt, createdAt: message.createdAt })) } })
  } catch (error) {
    console.error("[talent/conversations] detail failed:", error)
    return res.status(500).json({ error: "could_not_load_talent_conversation" })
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
    const conversation = await Conversation.exists({ _id: conversationId, userId: creatorId, deletedAt: null })
    if (!conversation) return res.status(404).json({ error: "talent_conversation_not_found" })
    const delegatedRequest: any = Object.create(req)
    delegatedRequest.user = creator
    delegatedRequest.talentActorUserId = managerId
    return await replyToConversationHandler(delegatedRequest as Request, res)
  } catch (error) {
    console.error("[talent/conversations] reply failed:", error)
    return res.status(500).json({ error: "could_not_reply_to_talent_conversation" })
  }
}
