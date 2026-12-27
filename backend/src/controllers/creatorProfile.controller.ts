import { Request, Response } from "express"
import multer from "multer"
import sharp from "sharp"
import { User } from "../models/user.js"
import { parseCreatorFeaturedVideoUrl } from "../lib/creatorFeaturedWork.js"
import { ensureCreatorPublicProfileSlug } from "../lib/creatorProfile.js"
import { isCreatorWorkspaceAccount } from "../services/creatorPlanEntitlement.js"
import { hasActiveTalentUserEmailAccess } from "../services/emailQuotaUsage.js"
import {
  PROFILE_BANNER_THEMES,
  getMinimumPlanForProfileBanner,
  isTalentProfileBannerTheme,
  normalizeTalentProfileBannerTheme,
  planMeetsMinimum,
} from "../config/planCatalog.js"

const PROFILE_PHOTO_MIMES = new Set(["image/jpeg", "image/png", "image/webp"])
// Adm is an additional platform capability; Admin accounts still own a full
// Creator profile and participate in the public creator directory normally.
export const PUBLIC_CREATOR_ROLES = ["Creator", "Influencer", "Adm"] as const
const PROFILE_BANNER_THEME_SET = new Set<string>(PROFILE_BANNER_THEMES)

export const uploadCreatorProfilePhotoMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    if (PROFILE_PHOTO_MIMES.has(file.mimetype.toLowerCase())) callback(null, true)
    else callback(new Error("Upload a JPG, PNG or WebP image"))
  },
}).single("image")

type PublicSocialAccount = {
  handle: string
  followers: number
  avgViews: number
  engagementRate: number
  verified: boolean
  platformVerified: boolean
  mediaCount: number
  avgLikes: number
  avgComments: number
  topCountry: string
  ageRange: string
  genderSplit: string
  accountType: string
  bio: string
}

function count(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0
}

export function serializePublicCreatorProfile(user: any, talentAccess = false) {
  const settings = user.publicProfile || {}
  const socials: Record<string, PublicSocialAccount> = {}
  const platforms = ["instagram", "tiktok", "youtube"] as const
  const featuredWorkPlatforms = ["youtube", "tiktok", "instagram"] as const
  const savedFeaturedWorkOrder = Array.isArray(user.creatorProfile?.featuredWorkPlatformOrder)
    ? user.creatorProfile.featuredWorkPlatformOrder.filter((platform: unknown) => featuredWorkPlatforms.includes(platform as typeof featuredWorkPlatforms[number]))
    : []
  const featuredWorkPlatformOrder = [...new Set(savedFeaturedWorkOrder)]
  for (const platform of featuredWorkPlatforms) {
    if (!featuredWorkPlatformOrder.includes(platform)) featuredWorkPlatformOrder.push(platform)
  }
  const featuredWorkPlatformVisibility = Object.fromEntries(featuredWorkPlatforms.map((platform) => [
    platform,
    user.creatorProfile?.featuredWorkPlatformVisibility?.[platform] !== false,
  ])) as Record<typeof featuredWorkPlatforms[number], boolean>
  const savedAddresses = Array.isArray(user.addresses) ? user.addresses : []
  const featuredWork = Array.isArray(user.creatorProfile?.featuredWork)
    ? user.creatorProfile.featuredWork.slice(0, 6).flatMap((item: any) => {
      const parsed = parseCreatorFeaturedVideoUrl(item?.url)
      if (!parsed || item?.visible === false || featuredWorkPlatformVisibility[parsed.platform] !== true) return []
      return [{
        ...parsed,
        caption: String(item?.caption || "").trim().slice(0, 280),
        visible: true,
        verified: item?.source === "official_connection" && item?.verified === true,
      }]
    })
    : []
  const slug = String(settings.slug || user.username || "").trim().toLowerCase()

  for (const platform of platforms) {
    const visibilityKey = platform === "instagram" ? "showInstagram" : platform === "tiktok" ? "showTikTok" : "showYouTube"
    if (settings.socialVisibilityConfigured === true && settings[visibilityKey] !== true) continue
    const account = user.socialAccounts?.[platform]
    const handle = String(account?.handle || "").trim().slice(0, 120)
    if (!handle) continue
    socials[platform] = {
      handle,
      followers: count(account?.followers),
      avgViews: count(account?.avgViews),
      engagementRate: Math.min(100, Math.max(0, Number(account?.engagementRate) || 0)),
      verified: account?.source === "oauth" && Boolean(account?.connected),
      platformVerified: Boolean(account?.platformVerified),
      mediaCount: count(account?.mediaCount),
      avgLikes: count(account?.avgLikes),
      avgComments: count(account?.avgComments),
      topCountry: String(account?.topCountry || "").trim().slice(0, 80),
      ageRange: String(account?.ageRange || "").trim().slice(0, 40),
      genderSplit: String(account?.genderSplit || "").trim().slice(0, 80),
      accountType: String(account?.accountType || "").trim().slice(0, 40),
      bio: String(account?.bio || "").trim().slice(0, 500),
    }
  }

  const name = [user.firstName, user.lastName]
    .map((part: unknown) => String(part || "").trim())
    .filter(Boolean)
    .join(" ")
  const selectedBanner = normalizeTalentProfileBannerTheme(String(settings.bannerTheme || "signature"))
  const requiredBannerPlan = getMinimumPlanForProfileBanner(selectedBanner)
  const bannerAllowed = PROFILE_BANNER_THEME_SET.has(selectedBanner)
    && (isTalentProfileBannerTheme(selectedBanner)
      ? talentAccess
      : !requiredBannerPlan || planMeetsMinimum(user.plan, requiredBannerPlan))

  return {
    slug,
    isTalent: talentAccess,
    bannerTheme: bannerAllowed
      ? selectedBanner
      : "signature",
    name: name || "Creator",
    photoUrl: user.profilePhotoMime
      ? `/user/public-profile/${encodeURIComponent(slug)}/photo`
      : null,
    birthday: settings.showBirthday === true ? String(user.birthday || "").trim().slice(0, 10) : "",
    bio: String(user.creatorProfile?.bio || "").slice(0, 1200),
    niche: String(user.creatorProfile?.niche || "").slice(0, 120),
    contentStyle: String(user.creatorProfile?.contentStyle || "").trim().slice(0, 500),
    languages: Array.isArray(user.creatorProfile?.languages)
      ? user.creatorProfile.languages.map((language: unknown) => String(language || "").trim().slice(0, 60)).filter(Boolean).slice(0, 12)
      : [],
    featuredWork,
    featuredWorkPlatformOrder,
    featuredWorkPlatformVisibility,
    // Once separate addresses exist, their per-entry visibility controls the
    // public location too, so hiding an address cannot be bypassed by the
    // legacy city/country fields.
    location: savedAddresses.length === 0 && settings.showLocation === true
      ? [String(user.city || "").trim(), String(user.country || "").trim()].filter(Boolean).join(", ")
      : "",
    addresses: savedAddresses
      .filter((address: any) => address?.showOnProfile === true)
      .map((address: any) => ({
        city: String(address?.city || "").trim().slice(0, 100),
        country: String(address?.country || "").trim().slice(0, 80),
      }))
      .filter((address: any) => address.city || address.country)
      .slice(0, 10),
    socialOrder: Array.isArray(settings.socialOrder)
      ? settings.socialOrder.filter((platform: unknown) => platform === "instagram" || platform === "tiktok" || platform === "youtube").slice(0, 3)
      : [],
    socialAccounts: socials,
    published: true,
  }
}

function imageBuffer(value: any): Buffer | null {
  if (!value) return null
  if (Buffer.isBuffer(value)) return value
  if (value?.buffer && Buffer.isBuffer(value.buffer)) return value.buffer
  if (Array.isArray(value?.data)) return Buffer.from(value.data)
  try { return Buffer.from(value) } catch { return null }
}

export function sendProfilePhoto(res: Response, data: any, mime: unknown) {
  const buffer = imageBuffer(data)
  if (!buffer?.length) return res.status(404).send("No profile photo")
  const safeMime = PROFILE_PHOTO_MIMES.has(String(mime)) ? String(mime) : "image/webp"
  res.setHeader("Content-Type", safeMime)
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Cache-Control", "private, no-cache, max-age=0")
  return res.status(200).end(buffer)
}

export async function getPublicCreatorProfile(req: Request, res: Response) {
  try {
    const slug = String(req.params.slug || "").toLowerCase()
    if (slug.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return res.status(404).json({ error: "creator_profile_not_found" })
    }

    const user = await User.findOne({ role: { $in: [...PUBLIC_CREATOR_ROLES] }, $or: [{ "publicProfile.slug": slug }, { username: slug }] })
      .select([
        "firstName", "lastName", "username", "birthday", "creatorProfile.niche", "creatorProfile.bio",
        "creatorProfile.featuredWork", "creatorProfile.featuredWorkPlatformOrder", "creatorProfile.featuredWorkPlatformVisibility",
        "creatorProfile.contentStyle", "creatorProfile.languages", "publicProfile", "plan",
        "socialAccounts.instagram.handle", "socialAccounts.instagram.followers",
        "socialAccounts.instagram.avgViews", "socialAccounts.instagram.engagementRate",
        "socialAccounts.instagram.mediaCount", "socialAccounts.instagram.avgLikes", "socialAccounts.instagram.avgComments",
        "socialAccounts.instagram.topCountry", "socialAccounts.instagram.ageRange", "socialAccounts.instagram.genderSplit",
        "socialAccounts.instagram.accountType", "socialAccounts.instagram.bio", "socialAccounts.instagram.connected",
        "socialAccounts.instagram.platformVerified", "socialAccounts.instagram.source", "socialAccounts.tiktok.handle",
        "socialAccounts.tiktok.followers", "socialAccounts.tiktok.avgViews",
        "socialAccounts.tiktok.engagementRate", "socialAccounts.tiktok.platformVerified", "socialAccounts.tiktok.source",
        "socialAccounts.tiktok.mediaCount", "socialAccounts.tiktok.avgLikes", "socialAccounts.tiktok.avgComments",
        "socialAccounts.tiktok.topCountry", "socialAccounts.tiktok.ageRange", "socialAccounts.tiktok.genderSplit",
        "socialAccounts.tiktok.accountType", "socialAccounts.tiktok.bio", "socialAccounts.tiktok.connected",
        "socialAccounts.youtube.handle", "socialAccounts.youtube.followers",
        "socialAccounts.youtube.avgViews", "socialAccounts.youtube.engagementRate",
        "socialAccounts.youtube.platformVerified", "socialAccounts.youtube.source",
        "socialAccounts.youtube.mediaCount", "socialAccounts.youtube.avgLikes", "socialAccounts.youtube.avgComments",
        "socialAccounts.youtube.topCountry", "socialAccounts.youtube.ageRange", "socialAccounts.youtube.genderSplit",
        "socialAccounts.youtube.accountType", "socialAccounts.youtube.bio", "socialAccounts.youtube.connected",
        "city", "country", "addresses.label", "addresses.city", "addresses.country", "addresses.isPrimary", "addresses.showOnProfile", "profilePhotoMime",
      ].join(" "))
      .lean() as any

    if (!user) return res.status(404).json({ error: "creator_profile_not_found" })
    const talentAccess = await hasActiveTalentUserEmailAccess(user._id)
    return res.json(serializePublicCreatorProfile(user, talentAccess))
  } catch (error) {
    console.error("getPublicCreatorProfile error:", error)
    return res.status(500).json({ error: "could_not_load_creator_profile" })
  }
}

/** Authenticated owner preview: render the same public-safe payload without
 * requiring the creator's public directory URL to resolve first. */
export async function getOwnCreatorProfilePreview(req: Request, res: Response) {
  res.setHeader("Cache-Control", "private, no-store, max-age=0, must-revalidate")
  try {
    const authUser = (req as any).user
    if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })

    const user = await User.findById(authUser._id)
      .select([
        "role", "updatedAt", "firstName", "lastName", "username", "birthday", "creatorProfile.niche", "creatorProfile.bio",
        "creatorProfile.featuredWork", "creatorProfile.featuredWorkPlatformOrder", "creatorProfile.featuredWorkPlatformVisibility",
        "creatorProfile.contentStyle", "creatorProfile.languages", "publicProfile", "plan",
        "socialAccounts.instagram.handle", "socialAccounts.instagram.followers",
        "socialAccounts.instagram.avgViews", "socialAccounts.instagram.engagementRate",
        "socialAccounts.instagram.mediaCount", "socialAccounts.instagram.avgLikes", "socialAccounts.instagram.avgComments",
        "socialAccounts.instagram.topCountry", "socialAccounts.instagram.ageRange", "socialAccounts.instagram.genderSplit",
        "socialAccounts.instagram.accountType", "socialAccounts.instagram.bio", "socialAccounts.instagram.connected",
        "socialAccounts.instagram.platformVerified", "socialAccounts.instagram.source", "socialAccounts.tiktok.handle",
        "socialAccounts.tiktok.followers", "socialAccounts.tiktok.avgViews",
        "socialAccounts.tiktok.engagementRate", "socialAccounts.tiktok.platformVerified", "socialAccounts.tiktok.source",
        "socialAccounts.tiktok.mediaCount", "socialAccounts.tiktok.avgLikes", "socialAccounts.tiktok.avgComments",
        "socialAccounts.tiktok.topCountry", "socialAccounts.tiktok.ageRange", "socialAccounts.tiktok.genderSplit",
        "socialAccounts.tiktok.accountType", "socialAccounts.tiktok.bio", "socialAccounts.tiktok.connected",
        "socialAccounts.youtube.handle", "socialAccounts.youtube.followers",
        "socialAccounts.youtube.avgViews", "socialAccounts.youtube.engagementRate",
        "socialAccounts.youtube.platformVerified", "socialAccounts.youtube.source",
        "socialAccounts.youtube.mediaCount", "socialAccounts.youtube.avgLikes", "socialAccounts.youtube.avgComments",
        "socialAccounts.youtube.topCountry", "socialAccounts.youtube.ageRange", "socialAccounts.youtube.genderSplit",
        "socialAccounts.youtube.accountType", "socialAccounts.youtube.bio", "socialAccounts.youtube.connected",
        "city", "country", "addresses.label", "addresses.city", "addresses.country", "addresses.isPrimary", "addresses.showOnProfile", "profilePhotoMime",
      ].join(" "))
      .lean() as any

    if (!user) return res.status(404).json({ error: "user_not_found" })

    if (isCreatorWorkspaceAccount(user) && !user.publicProfile?.slug) {
      const slug = await ensureCreatorPublicProfileSlug(user)
      user.publicProfile = { ...(user.publicProfile || {}), slug }
    }

    const talentAccess = await hasActiveTalentUserEmailAccess(user._id)
    const preview = serializePublicCreatorProfile(user, talentAccess)
    if (user.profilePhotoMime) {
      const version = user.updatedAt ? new Date(user.updatedAt).getTime() : Date.now()
      preview.photoUrl = `/user/me/profile-photo?v=${encodeURIComponent(String(version))}`
    }
    return res.json(preview)
  } catch (error) {
    console.error("getOwnCreatorProfilePreview error:", error)
    return res.status(500).json({ error: "could_not_load_creator_profile_preview" })
  }
}

export async function getPublicCreatorProfilePhoto(req: Request, res: Response) {
  try {
    const slug = String(req.params.slug || "").toLowerCase()
    // Some existing creators have a profile photo but no public slug yet. The
    // business inbox uses their platform username as a stable fallback URL.
    const user = await User.findOne({
      role: { $in: [...PUBLIC_CREATOR_ROLES] },
      $or: [{ "publicProfile.slug": slug }, { username: slug }],
    })
      .select("+profilePhotoData profilePhotoMime")
      .lean() as any
    if (!user) return res.status(404).send("Creator profile not found")
    return sendProfilePhoto(res, user.profilePhotoData, user.profilePhotoMime)
  } catch (error) {
    console.error("getPublicCreatorProfilePhoto error:", error)
    return res.status(404).send("Creator profile not found")
  }
}

export async function getOwnCreatorProfilePhoto(req: Request, res: Response) {
  try {
    const authUser = (req as any).user
    if (!authUser?._id) return res.status(401).send("unauthorized")
    const user = await User.findById(authUser._id).select("+profilePhotoData profilePhotoMime").lean() as any
    if (!user) return res.status(404).send("user_not_found")
    return sendProfilePhoto(res, user.profilePhotoData, user.profilePhotoMime)
  } catch (error) {
    console.error("getOwnCreatorProfilePhoto error:", error)
    return res.status(404).send("Profile photo not found")
  }
}

export async function uploadOwnCreatorProfilePhoto(req: Request, res: Response) {
  try {
    const authUser = (req as any).user
    if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })
    if (!req.file) return res.status(400).json({ error: "profile_photo_required" })

    const metadata = await sharp(req.file.buffer, { limitInputPixels: 20_000_000 }).metadata()
    const actualMime = metadata.format === "jpeg" ? "image/jpeg"
      : metadata.format === "png" ? "image/png"
      : metadata.format === "webp" ? "image/webp"
      : null
    if (!actualMime || actualMime !== req.file.mimetype.toLowerCase() || !metadata.width || !metadata.height) {
      return res.status(400).json({ error: "invalid_profile_photo" })
    }

    const optimized = await sharp(req.file.buffer, { limitInputPixels: 20_000_000 })
      .rotate()
      .resize({ width: 900, height: 900, fit: "cover", withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer()

    const updated = await User.findByIdAndUpdate(
      authUser._id,
      { $set: { profilePhotoData: optimized, profilePhotoMime: "image/webp" } },
      { new: true },
    ).select("profilePhotoMime updatedAt")
    if (!updated) return res.status(404).json({ error: "user_not_found" })

    return res.json({
      ok: true,
      photoUrl: `/user/me/profile-photo?v=${encodeURIComponent(String(updated.updatedAt?.getTime?.() || Date.now()))}`,
    })
  } catch (error: any) {
    console.error("uploadOwnCreatorProfilePhoto error:", error)
    return res.status(400).json({ error: error?.message || "could_not_upload_profile_photo" })
  }
}

export async function deleteOwnCreatorProfilePhoto(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).json({ error: "unauthorized" })
  const result = await User.updateOne(
    { _id: authUser._id },
    { $unset: { profilePhotoData: 1 }, $set: { profilePhotoMime: null } },
  )
  if (!result.matchedCount) return res.status(404).json({ error: "user_not_found" })
  return res.json({ ok: true })
}
