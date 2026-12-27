import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react"
import { Link, useParams } from "react-router-dom"
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, ArrowUpRight, CalendarDays, Camera, Check, CheckCircle2, ChevronDown, CircleAlert, CircleHelp,
  ExternalLink, Eye, EyeOff, Globe2, Instagram, LoaderCircle, Mail, MapPin, Music2,
  Pencil, Play, Plus, Sparkles, Trash2, UserRound, UsersRound, Video, X, Youtube,
} from "lucide-react"
import ModalShell from "../components/ModalShell"
import ProfilePhotoZoom from "../components/ProfilePhotoZoom"
import Toast from "../components/Toast"
import CreatorProfileBannerArtwork from "../components/CreatorProfileBannerArtwork"
import CreatorTierBannerEffects from "../components/CreatorTierBannerEffects"
import WeCollabVerifiedBadge from "../components/WeCollabVerifiedBadge"
import {
  CreatorDirectoryCard,
  CreatorHighlightsDialog,
  CREATOR_HIGHLIGHT_LIMIT,
  DEFAULT_CREATOR_HIGHLIGHTS,
  readCreatorCardHighlights,
  type CreatorHighlightKey,
} from "../components/CreatorDirectoryCard"
import { CREATOR_PROFILE_BANNERS, creatorProfileBannerMotionClass, creatorProfileBannerMotionStyle, resolveCreatorProfileBanner, type CreatorProfileBannerId } from "../lib/creatorProfileThemes"
import { normalizeCreatorProfilePhoto } from "../lib/creatorProfilePhoto"
import { parseFeaturedVideoLink, parseTikTokShareLink, type FeaturedVideoPlatform } from "../lib/creatorFeaturedWork"
import {
  API_ORIGIN,
  deleteMyCreatorProfilePhoto,
  fetchCurrentUser,
  getPublicCreatorProfile,
  getMyCreatorProfilePreview,
  getTalentManagedCreatorProfile,
  updateTalentManagedCreatorProfile,
  uploadTalentManagedCreatorProfilePhoto,
  deleteTalentManagedCreatorProfilePhoto,
  saveProfile,
  getSocialConnectUrl,
  syncSocialAccount,
  uploadMyCreatorProfilePhoto,
  type SocialPlatform,
  type PublicCreatorProfile,
} from "../lib/api"

type Platform = SocialPlatform
const DEFAULT_SOCIAL_ORDER: Platform[] = ["instagram", "tiktok", "youtube"]
const CREATOR_PLATFORM_EMAIL_DOMAIN = "wecollably.com"
const DEFAULT_FEATURED_WORK_PLATFORM_ORDER: FeaturedVideoPlatform[] = ["youtube", "tiktok", "instagram"]
const CREATOR_NICHE_OPTIONS = [
  "Beauty", "Skincare", "Makeup", "Haircare", "Fashion", "Lifestyle", "Travel",
  "Food & Beverage", "Fitness", "Wellness", "Parenting & Family", "Home & Decor",
  "Technology", "Gaming", "Pets", "Books & Education", "DIY & Crafts", "Photography",
  "Sustainability", "Finance & Business", "Entertainment",
] as const
const CREATOR_LANGUAGE_OPTIONS = [
  "English", "Portuguese", "Spanish", "French", "German", "Italian", "Dutch", "Swedish",
  "Norwegian", "Danish", "Polish", "Russian", "Turkish", "Arabic", "Hindi", "Mandarin Chinese",
  "Japanese", "Korean", "Thai", "Vietnamese", "Indonesian", "Hebrew", "Greek", "Swahili",
] as const

function normalizeSocialOrder(value: unknown): Platform[] {
  const saved = Array.isArray(value) ? value.filter((platform): platform is Platform => typeof platform === "string" && DEFAULT_SOCIAL_ORDER.includes(platform as Platform)) : []
  return [...new Set([...saved, ...DEFAULT_SOCIAL_ORDER])]
}

function normalizeFeaturedWorkPlatformOrder(value: unknown): FeaturedVideoPlatform[] {
  const saved = Array.isArray(value)
    ? value.filter((platform): platform is FeaturedVideoPlatform => typeof platform === "string" && DEFAULT_FEATURED_WORK_PLATFORM_ORDER.includes(platform as FeaturedVideoPlatform))
    : []
  return [...new Set([...saved, ...DEFAULT_FEATURED_WORK_PLATFORM_ORDER])]
}

function normalizeFeaturedWorkPlatformVisibility(value: unknown): Record<FeaturedVideoPlatform, boolean> {
  const visibility = value && typeof value === "object" ? value as Record<string, unknown> : {}
  return {
    youtube: typeof visibility.youtube === "boolean" ? visibility.youtube : true,
    tiktok: typeof visibility.tiktok === "boolean" ? visibility.tiktok : true,
    instagram: typeof visibility.instagram === "boolean" ? visibility.instagram : true,
  }
}

type Editor = "identity" | "about" | "socials" | "photo" | null
type SocialEditorAccount = {
  handle: string
  followers: string
  avgViews: string
  engagementRate: string
  topCountry: string
  ageRange: string
  genderSplit: string
  bio: string
}

type CreatorSocial = {
  handle: string
  followers: number
  avgViews: number
  engagementRate: number
  verified: boolean
  platformVerified: boolean
  connected: boolean
  mediaCount: number
  avgLikes: number
  avgComments: number
  topCountry: string
  ageRange: string
  genderSplit: string
  accountType: string
  bio: string
}

type CreatorFeaturedWork = {
  url: string
  platform: FeaturedVideoPlatform
  videoId: string
  caption: string
  visible: boolean
  verified: boolean
}

type CreatorFeaturedWorkSettings = {
  items: CreatorFeaturedWork[]
  platformOrder: FeaturedVideoPlatform[]
  platformVisibility: Record<FeaturedVideoPlatform, boolean>
}

type CreatorView = {
  slug: string
  published: boolean
  isTalent: boolean
  name: string
  firstName: string
  lastName: string
  photoUrl: string | null
  bannerTheme: CreatorProfileBannerId
  bio: string
  niche: string
  contentStyle: string
  languages: string[]
  location: string
  city: string
  country: string
  birthday: string
  birthdayVisible: boolean
  addresses: Array<{ city: string; country: string }>
  socialOrder: Platform[]
  socialAccounts: Partial<Record<Platform, CreatorSocial>>
  featuredWork: CreatorFeaturedWork[]
  featuredWorkPlatformOrder: FeaturedVideoPlatform[]
  featuredWorkPlatformVisibility: Record<FeaturedVideoPlatform, boolean>
}

function assetUrl(path: string | null | undefined) {
  if (!path) return null
  try { return new URL(path, API_ORIGIN).toString() }
  catch { return null }
}

function toCount(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

function toCreatorSocial(account: any): CreatorSocial {
  const verified = account?.verified === true || (account?.source === "oauth" && Boolean(account?.connected))
  return {
    handle: String(account?.handle || "").trim(),
    followers: toCount(account?.followers),
    avgViews: toCount(account?.avgViews),
    engagementRate: Math.min(100, Math.max(0, Number(account?.engagementRate) || 0)),
    connected: account?.source === "oauth" && Boolean(account?.connected),
    verified,
    platformVerified: Boolean(account?.platformVerified),
    mediaCount: toCount(account?.mediaCount),
    avgLikes: toCount(account?.avgLikes),
    avgComments: toCount(account?.avgComments),
    topCountry: String(account?.topCountry || ""),
    ageRange: String(account?.ageRange || ""),
    genderSplit: String(account?.genderSplit || ""),
    accountType: String(account?.accountType || ""),
    bio: String(account?.bio || ""),
  }
}

function fromOwner(user: any): CreatorView {
  const cp = user?.creatorProfile || {}
  const settings = user?.publicProfile || {}
  const rawSocials = user?.socialAccounts || {}
  const storedAddresses = Array.isArray(user?.addresses) ? user.addresses : []
  const socialAccounts: CreatorView["socialAccounts"] = {}
  for (const platform of ["instagram", "tiktok", "youtube"] as const) {
    const account = rawSocials[platform]
    socialAccounts[platform] = toCreatorSocial(account)
  }
  const firstName = String(user?.firstName || "")
  const lastName = String(user?.lastName || "")
  return {
    slug: String(settings.slug || ""),
    published: true,
    isTalent: Boolean(user?.isTalent),
    name: [firstName, lastName].filter(Boolean).join(" ").trim() || "Your creator profile",
    firstName,
    lastName,
    photoUrl: assetUrl(user?.profilePhotoUrl || (user?.profilePhotoMime ? "/user/me/profile-photo" : null)),
    bannerTheme: resolveCreatorProfileBanner(settings.bannerTheme, user?.planFeatures, false, Boolean(user?.isTalent)),
    bio: String(cp.bio || ""),
    niche: String(cp.niche || ""),
    contentStyle: String(cp.contentStyle || "").trim(),
    languages: Array.isArray(cp.languages) ? cp.languages.map((value: unknown) => String(value || "").trim()).filter(Boolean) : [],
    location: storedAddresses.length === 0 && settings.showLocation === true ? [user?.city, user?.country].map((value) => String(value || "").trim()).filter(Boolean).join(", ") : "",
    city: String(user?.city || ""),
    country: String(user?.country || ""),
    birthday: String(user?.birthday || ""),
    birthdayVisible: settings.showBirthday === true,
    addresses: storedAddresses.filter((address: any) => address?.showOnProfile === true).map((address: any) => ({
      city: String(address?.city || ""),
      country: String(address?.country || ""),
    })),
    socialOrder: normalizeSocialOrder(settings.socialOrder),
    socialAccounts,
    featuredWork: Array.isArray(cp.featuredWork) ? cp.featuredWork.slice(0, 6).flatMap((item: any) => {
      const parsed = parseFeaturedVideoLink(item?.url)
      return parsed ? [{
        url: parsed.url,
        platform: parsed.platform,
        videoId: parsed.videoId,
        caption: String(item?.caption || "").trim().slice(0, 280),
        visible: item?.visible !== false,
        verified: item?.source === "official_connection" && item?.verified === true,
      }] : []
    }) : [],
    featuredWorkPlatformOrder: normalizeFeaturedWorkPlatformOrder(cp.featuredWorkPlatformOrder),
    featuredWorkPlatformVisibility: normalizeFeaturedWorkPlatformVisibility(cp.featuredWorkPlatformVisibility),
  }
}

function fromPublic(profile: PublicCreatorProfile): CreatorView {
  const socialAccounts: CreatorView["socialAccounts"] = {}
  for (const platform of ["instagram", "tiktok", "youtube"] as const) {
    const account = profile.socialAccounts?.[platform]
    if (account) socialAccounts[platform] = toCreatorSocial(account)
  }
  return {
    slug: profile.slug,
    published: true,
    isTalent: profile.isTalent === true,
    name: profile.name,
    firstName: profile.name,
    lastName: "",
    photoUrl: assetUrl(profile.photoUrl),
    bannerTheme: resolveCreatorProfileBanner(profile.bannerTheme, undefined, true),
    bio: profile.bio,
    niche: profile.niche,
    contentStyle: String(profile.contentStyle || "").trim(),
    languages: (profile.languages || []).map((value) => String(value || "").trim()).filter(Boolean),
    location: profile.location,
    city: "",
    country: "",
    birthday: String(profile.birthday || ""),
    birthdayVisible: Boolean(profile.birthday),
    addresses: profile.addresses || [],
    socialOrder: normalizeSocialOrder(profile.socialOrder),
    socialAccounts,
    featuredWork: (profile.featuredWork || []).slice(0, 6).flatMap((item) => {
      const parsed = parseFeaturedVideoLink(item.url)
      return parsed ? [{ url: parsed.url, platform: parsed.platform, videoId: parsed.videoId, caption: String(item.caption || "").trim().slice(0, 280), visible: item.visible !== false, verified: item.verified === true }] : []
    }),
    featuredWorkPlatformOrder: normalizeFeaturedWorkPlatformOrder(profile.featuredWorkPlatformOrder),
    featuredWorkPlatformVisibility: normalizeFeaturedWorkPlatformVisibility(profile.featuredWorkPlatformVisibility),
  }
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

function platformLabel(platform: Platform) {
  if (platform === "instagram") return "Instagram"
  if (platform === "tiktok") return "TikTok"
  return "YouTube"
}

function platformIcon(platform: Platform, size = 17) {
  if (platform === "instagram") return <Instagram size={size} />
  if (platform === "tiktok") return <Music2 size={size} />
  return <Youtube size={size} />
}

function platformHref(platform: Platform, handle: string) {
  const clean = handle.replace(/^@/, "").trim()
  if (!clean) return "#"
  if (platform === "instagram") return `https://instagram.com/${encodeURIComponent(clean)}`
  if (platform === "tiktok") return `https://www.tiktok.com/@${encodeURIComponent(clean)}`
  return `https://www.youtube.com/@${encodeURIComponent(clean)}`
}

function EditPin({ label, onClick, className = "" }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Edit ${label}`}
      title={`Edit ${label}`}
      className={`absolute right-4 top-4 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#e8e4f5] bg-white/95 text-[#5e51a8] shadow-sm transition hover:-translate-y-0.5 hover:bg-[#f5f1ff] ${className}`}
    >
      <Pencil size={14} />
    </button>
  )
}

function InstagramPostEmbed({ url, verified }: { url: string; verified: boolean }) {
  const frameRef = useRef<HTMLDivElement>(null)
  const embedRef = useRef<HTMLDivElement>(null)
  const [embedHeight, setEmbedHeight] = useState(0)
  const [frameWidth, setFrameWidth] = useState(260)
  const frameHeight = frameWidth * 16 / 9
  const previewScale = Math.min(frameWidth / 320, frameHeight / Math.max(embedHeight, 560))

  useEffect(() => {
    const root = embedRef.current
    const frameElement = frameRef.current
    if (!root || !frameElement) return
    let animationFrame = 0
    const fitEmbed = () => {
      animationFrame = window.requestAnimationFrame(() => {
        const width = 320
        const blockquote = root.querySelector<HTMLElement>(".instagram-media")
        if (blockquote) {
          blockquote.style.setProperty("width", `${width}px`, "important")
          blockquote.style.setProperty("max-width", `${width}px`, "important")
          blockquote.style.setProperty("min-width", "0", "important")
        }
        root.querySelectorAll<HTMLIFrameElement>("iframe").forEach((iframe) => {
          iframe.style.setProperty("width", `${width}px`, "important")
          iframe.style.setProperty("max-width", `${width}px`, "important")
          iframe.style.setProperty("min-width", "0", "important")
        })
      })
    }
    const processEmbeds = () => {
      ;(window as any).instgrm?.Embeds?.process?.()
      fitEmbed()
    }
    const mutations = new MutationObserver(fitEmbed)
    mutations.observe(root, { childList: true, subtree: true })
    const resize = new ResizeObserver(() => {
      const height = Math.ceil(root.scrollHeight)
      if (height > 0) setEmbedHeight((current) => current === height ? current : height)
      fitEmbed()
    })
    resize.observe(root)
    const frameResize = new ResizeObserver(() => {
      const width = Math.min(frameElement.clientWidth || 260, 260)
      setFrameWidth((current) => current === width ? current : width)
    })
    frameResize.observe(frameElement)

    const scriptUrl = "https://www.instagram.com/embed.js"
    let script = document.querySelector<HTMLScriptElement>(`script[src="${scriptUrl}"]`)
    const onLoad = () => processEmbeds()
    if (!script) {
      script = document.createElement("script")
      script.src = scriptUrl
      script.async = true
      script.addEventListener("load", onLoad, { once: true })
      document.body.appendChild(script)
    } else if ((window as any).instgrm?.Embeds?.process) {
      processEmbeds()
    } else {
      script.addEventListener("load", onLoad, { once: true })
      window.setTimeout(processEmbeds, 0)
    }
    return () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame)
      mutations.disconnect()
      resize.disconnect()
      frameResize.disconnect()
      script?.removeEventListener("load", onLoad)
    }
  }, [url])

  return <div ref={frameRef} className="relative mx-auto aspect-[9/16] w-full max-w-[260px] overflow-hidden bg-white">
    <div className="absolute left-1/2 top-1/2 w-[320px] origin-center" style={{ transform: `translate(-50%, -50%) scale(${previewScale})` }}>
      <div ref={embedRef} className="relative w-[320px] bg-white py-1">
        <blockquote
          className="instagram-media"
          data-instgrm-permalink={url}
          data-instgrm-version="14"
          style={{ background: "#fff", border: 0, borderRadius: 0, boxShadow: "none", margin: "0 auto", maxWidth: 320, minWidth: 0, padding: 0, width: 320 }}
        >
          <a href={url} target="_blank" rel="noopener noreferrer" className="block px-4 py-5 text-center text-xs font-semibold text-[#6c5aa7]">View this post on Instagram</a>
        </blockquote>
      </div>
    </div>
    {verified && <WeCollabVerifiedBadge label="Verified" variant="overlay" className="pointer-events-none absolute right-1.5 top-1.5 z-20 px-2 py-1 text-[9px]" />}
  </div>
}

function FeaturedWorkCard({ work }: { work: CreatorFeaturedWork }) {
  const [loaded, setLoaded] = useState(work.platform === "tiktok")
  const [youtubeThumbnailFallback, setYoutubeThumbnailFallback] = useState(false)
  const video = parseFeaturedVideoLink(work.url)
  if (!video) return null
  const youtubeFallbackUrl = `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`
  const thumbnailUrl = video.platform === "youtube"
    ? youtubeThumbnailFallback ? youtubeFallbackUrl : `https://i.ytimg.com/vi/${video.videoId}/maxresdefault.jpg`
    : video.thumbnailUrl
  const player = <iframe
    title={`${platformLabel(work.platform)} video`}
    src={video.embedUrl}
    loading="lazy"
    referrerPolicy="strict-origin-when-cross-origin"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    allowFullScreen
    className="absolute inset-0 h-full w-full border-0"
  />
  const cover = <button type="button" onClick={() => setLoaded(true)} aria-label={`Load ${platformLabel(work.platform)} video`} className="group absolute inset-0 flex h-full w-full items-center justify-center overflow-hidden text-left">
    {thumbnailUrl ? <img
      src={thumbnailUrl}
      alt=""
      loading="lazy"
      onLoad={(event) => {
        if (video.platform === "youtube" && !youtubeThumbnailFallback && event.currentTarget.naturalWidth <= 120) setYoutubeThumbnailFallback(true)
      }}
      onError={() => {
        if (video.platform === "youtube" && !youtubeThumbnailFallback) setYoutubeThumbnailFallback(true)
      }}
      className="absolute inset-0 h-full w-full object-cover"
    /> : <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(255,255,255,.9),transparent_32%),linear-gradient(135deg,#f5eaff,#fff1e2_55%,#eadfff)]" />}
    <div className="absolute inset-0 bg-gradient-to-t from-[#201a35]/75 via-[#201a35]/10 to-[#201a35]/10" />
    {!video.thumbnailUrl && <div className="absolute inset-0 flex items-center justify-center text-[#6f5ba5]/40">{platformIcon(work.platform, 68)}</div>}
    <span className="relative z-10 grid h-11 w-11 place-items-center rounded-full border border-white/80 bg-white/95 text-[#5e51a8] shadow-lg transition group-hover:scale-105"><Play size={17} fill="currentColor" /></span>
  </button>
  const isTikTok = work.platform === "tiktok"
  const videoFrame = isTikTok
    ? <div className="relative mx-auto aspect-[9/16] w-full max-w-[260px] overflow-hidden bg-[#17151e]">
        <div className="absolute left-0 top-0 h-[578px] w-[325px] origin-top-left scale-[0.8]">{loaded ? player : cover}</div>
      </div>
    : <div className="relative aspect-video w-full overflow-hidden bg-[#17151e]">{loaded ? player : cover}</div>

  const cardWidth = work.platform === "youtube" ? "max-w-[520px]" : "max-w-[260px]"
  return <div className={`relative mx-auto w-full min-w-0 ${cardWidth}`}>
    {work.platform === "instagram" ? <InstagramPostEmbed url={work.url} verified={work.verified} /> : <>
      {videoFrame}
      {work.verified && <WeCollabVerifiedBadge label="Verified" variant="overlay" className="pointer-events-none absolute right-2 top-2 z-20 px-2 py-1 text-[9px]" />}
    </>}
    {work.caption && <p className="mt-3 text-sm leading-6 text-[#514a6b]">{work.caption}</p>}
  </div>
}

function CreatorProfileCanvas({
  profile,
  owner,
  onEdit,
  onManageAddresses,
  visibleSocials,
  socialBusyPlatform,
  arrangingSocials,
  onToggleArrangeSocials,
  onMoveSocial,
  onToggleSocialVisibility,
  onEditFeaturedWork,
  onContact,
  contactEmail,
  showIdentityHero = true,
  showBrandFooter = true,
  showPublishedBadge = true,
  identityInset = false,
  showBannerEditPin = true,
  showIdentityNameEdit = true,
  lowerIdentityDetails = false,
}: {
  profile: CreatorView
  owner: boolean
  onEdit: (editor: Exclude<Editor, null>, platform?: Platform) => void
  onManageAddresses?: () => void
  visibleSocials?: Partial<Record<Platform, boolean>>
  socialBusyPlatform?: Platform | null
  arrangingSocials?: boolean
  onToggleArrangeSocials?: () => void
  onMoveSocial?: (platform: Platform, direction: -1 | 1) => void
  onToggleSocialVisibility?: (platform: Platform) => void
  onEditFeaturedWork?: () => void
  onConnectSocial?: (platform: Platform) => void
  onSyncSocial?: (platform: Platform) => void
  onContact?: () => void
  contactEmail?: string
  showIdentityHero?: boolean
  showBrandFooter?: boolean
  showPublishedBadge?: boolean
  identityInset?: boolean
  showBannerEditPin?: boolean
  showIdentityNameEdit?: boolean
  lowerIdentityDetails?: boolean
}) {
  const [featuredWorkHelpOpen, setFeaturedWorkHelpOpen] = useState(false)
  const platformKeys = normalizeSocialOrder(profile.socialOrder)
  const visibleFeaturedWork = profile.featuredWork.filter((work) => work.visible && profile.featuredWorkPlatformVisibility[work.platform])
  const verticalPlatformsInOrder = profile.featuredWorkPlatformOrder.filter((platform) => platform === "tiktok" || platform === "instagram")
  const verticalFeaturedWork = verticalPlatformsInOrder.flatMap((platform) => visibleFeaturedWork.filter((work) => work.platform === platform)).slice(0, 3)
  const verticalPlatformGroups = verticalPlatformsInOrder
    .map((platform) => ({ platform, items: verticalFeaturedWork.filter((work) => work.platform === platform) }))
    .filter((group) => group.items.length > 0)
  const youtubeFeaturedWork = visibleFeaturedWork.filter((work) => work.platform === "youtube").slice(0, 2)
  const verticalOrderIndex = profile.featuredWorkPlatformOrder.findIndex((platform) => (platform === "tiktok" || platform === "instagram") && visibleFeaturedWork.some((work) => work.platform === platform))
  const youtubeOrderIndex = youtubeFeaturedWork.length ? profile.featuredWorkPlatformOrder.indexOf("youtube") : -1
  const featuredWorkGroups = [
    ...(verticalFeaturedWork.length ? [{ key: "vertical" as const, label: "TikTok & Instagram", items: verticalFeaturedWork, orderIndex: verticalOrderIndex }] : []),
    ...(youtubeFeaturedWork.length ? [{ key: "youtube" as const, label: "YouTube", items: youtubeFeaturedWork, orderIndex: youtubeOrderIndex }] : []),
  ].sort((a, b) => a.orderIndex - b.orderIndex)
  const visibleFeaturedWorkCount = visibleFeaturedWork.length
  const socials = platformKeys
    .map((platform) => [platform, profile.socialAccounts[platform]] as const)
    .filter((entry): entry is readonly [Platform, CreatorSocial] => owner || Boolean(entry[1]))
  const visibleHeaderSocials = socials.filter(([platform, account]) => Boolean(account.handle) && (!owner || Boolean(visibleSocials?.[platform])))
  const aboutIsEmpty = !profile.bio && !profile.niche && !profile.contentStyle && !profile.languages.length && !profile.birthday
  const hasAboutContent = Boolean(profile.bio || profile.contentStyle || profile.languages.length || profile.birthday)
  const hasCreatorDetails = Boolean(profile.location || profile.addresses.length)
  const bannerTheme = CREATOR_PROFILE_BANNERS.find((option) => option.id === profile.bannerTheme) || CREATOR_PROFILE_BANNERS[0]

  return (
    <div className={owner ? "w-full" : "mx-auto w-full max-w-5xl px-4 pb-12 sm:px-7 lg:px-10"}>
      <div className="relative">
        {showIdentityHero && (
          <div style={creatorProfileBannerMotionStyle(bannerTheme.id)} className={`relative h-36 overflow-hidden rounded-[30px] border border-[#e7e2f1] shadow-sm sm:h-48 ${bannerTheme.gradient} ${creatorProfileBannerMotionClass(bannerTheme.id)}`}>
            <CreatorProfileBannerArtwork theme={bannerTheme.id} />
            <CreatorTierBannerEffects theme={bannerTheme.id} />
            {owner && showBannerEditPin && <EditPin label="profile details" onClick={() => onEdit("about")} className="right-5 top-5" />}
          </div>
        )}

        <div className="relative">
          {showIdentityHero && <>
          <div className={`-mt-14 flex flex-col gap-4 sm:-mt-[74px] sm:flex-row sm:items-end sm:gap-6 ${identityInset ? "px-3 sm:px-4" : ""} ${lowerIdentityDetails ? "sm:pb-10" : ""}`}>
            <div className="relative h-28 w-28 shrink-0 sm:h-36 sm:w-36">
              <div className="h-full w-full overflow-hidden rounded-[30px] border-[5px] border-white bg-gradient-to-br from-[#fff1cd] via-[#f5d8ee] to-[#c8bcf4] shadow-lg">
                {profile.photoUrl ? (
                  <ProfilePhotoZoom src={profile.photoUrl} alt={profile.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-4xl font-black text-[#5e51a8] sm:text-5xl">
                    {profile.name.slice(0, 1).toUpperCase() || <UserRound size={38} />}
                  </div>
                )}
              </div>
              {owner && (
                <button type="button" onClick={() => onEdit("photo")} title="Edit profile photo" aria-label="Edit profile photo" className="absolute -bottom-1 -right-1 inline-flex h-10 w-10 items-center justify-center rounded-full border-4 border-white bg-gradient-to-br from-[#2f2b54] to-[#bf2d99] text-white shadow-md transition hover:scale-105">
                  <Camera size={16} />
                </button>
              )}
            </div>
            <div className={`min-w-0 flex-1 pb-1 ${lowerIdentityDetails ? "sm:translate-y-10" : "sm:translate-y-3"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="break-words text-2xl font-black tracking-tight text-[#2f2b54] sm:text-4xl">{profile.name}</h1>
                    {showPublishedBadge && profile.published && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-emerald-700"><Globe2 size={12} /> Public profile</span>}
                    {profile.isTalent && <span className="inline-flex items-center gap-1 rounded-full border border-[#dcc9ee] bg-gradient-to-r from-[#f8f2ff] to-[#fff4fa] px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-[#715293]"><Sparkles size={11} className="text-[#b05ba2]" /> Talent creator</span>}
                  </div>
                  <p className={`mt-2 min-h-5 text-sm font-bold sm:text-base ${profile.niche ? "text-[#8069ad]" : "invisible"}`} aria-hidden={!profile.niche}>{profile.niche || "Niche"}</p>
                  <p className={`mt-2 inline-flex min-h-[18px] items-center gap-1.5 text-xs font-medium ${profile.location ? "text-[#77718f]" : "invisible"}`} aria-hidden={!profile.location}>{profile.location ? <><MapPin size={13} /> {profile.location}</> : "Location"}</p>
                  {visibleHeaderSocials.length > 0 && <div className="mt-3 flex flex-wrap gap-2">
                    {visibleHeaderSocials.map(([platform, account]) => <span key={platform} className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e4f1] bg-white/90 px-2.5 py-1.5 text-[10px] font-semibold text-[#5e5674] shadow-sm">
                      <span className="text-[#7665a5]">{platformIcon(platform, 12)}</span><span>@{account.handle.replace(/^@/, "")}</span><span className="text-[#b0aabd]">·</span><span>{compactNumber(account.followers)} {platform === "youtube" ? "subs" : "followers"}</span>
                    </span>)}
                  </div>}
                </div>
                <div className="mt-1 flex shrink-0 items-center gap-2">
                  {onContact && contactEmail && <button type="button" onClick={onContact} className="inline-flex h-9 items-center gap-1.5 rounded-full gradient-brand px-3.5 text-[10px] font-bold text-white shadow-sm transition hover:brightness-105"><Mail size={12} /> Contact creator</button>}
                  {owner && showIdentityNameEdit && <button type="button" onClick={() => onEdit("identity")} className="hidden shrink-0 items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-3 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff] sm:inline-flex"><Pencil size={12} /> Edit name</button>}
                </div>
              </div>
            </div>
          </div>

          {owner && showIdentityNameEdit && <button type="button" onClick={() => onEdit("identity")} className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-3 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff] sm:hidden"><Pencil size={12} /> Edit name</button>}
          </>}

          {(owner || hasAboutContent || hasCreatorDetails) && <section className={`${showIdentityHero ? "mt-7" : "mt-0"} relative min-w-0 rounded-3xl border border-[#eeeaf5] bg-[#fcfbff] p-5 sm:p-6`}>
            <div className="flex flex-wrap items-start gap-3">
              <div className="w-full min-w-0 sm:flex-1">
                <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><Sparkles size={13} /> About the creator</div>
                <p className="mt-1 text-xs leading-5 text-[#9891aa]">A personal introduction, content style, languages, and location details for potential partners.</p>
              </div>
              {owner && <button type="button" onClick={() => onEdit("about")} className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-3.5 text-[10px] font-bold text-[#5e51a8] shadow-sm transition hover:border-[#cfc6e2] hover:bg-[#f8f5ff]"><Pencil size={12} /> Edit About</button>}
            </div>
            <div className={`mt-4 grid gap-6 ${owner || (hasAboutContent && hasCreatorDetails) ? "lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]" : "grid-cols-1"}`}>
              {(owner || hasAboutContent) && <div className="min-w-0 space-y-4">
                {profile.bio ? <p className="whitespace-pre-wrap text-sm leading-7 text-[#514a6b] sm:text-base">{profile.bio}</p> : owner && <p className="text-sm leading-6 text-[#948eaa]">Add a short introduction so brands can understand your voice and the content you create.</p>}
                {profile.contentStyle && <div><div className="text-[10px] font-bold uppercase tracking-wide text-[#a19ab4]">Content style</div><p className="mt-1 text-sm leading-6 text-[#514a6b]">{profile.contentStyle}</p></div>}
                {profile.languages.length > 0 && <div><div className="text-[10px] font-bold uppercase tracking-wide text-[#a19ab4]">Languages</div><div className="mt-2 flex flex-wrap gap-1.5">{profile.languages.map((language) => <span key={language} className="rounded-full bg-[#f3effb] px-2.5 py-1 text-[10px] font-bold text-[#62558a]">{language}</span>)}</div></div>}
                {profile.birthday && <div className="flex items-center justify-between gap-3 rounded-xl border border-[#eeeaf5] bg-white px-3 py-2.5"><div className="flex min-w-0 items-center gap-2"><CalendarDays size={14} className="shrink-0 text-[#8a7db5]" /><div><div className="text-[9px] font-extrabold uppercase tracking-wide text-[#a19ab4]">Birthday</div><div className="mt-0.5 text-xs font-semibold text-[#514a6b]">{profile.birthday}</div></div></div>{owner && <span className="rounded-full bg-[#f3effb] px-2.5 py-1 text-[8px] font-extrabold uppercase tracking-wide text-[#655393]">{profile.birthdayVisible ? "Public" : "Private"}</span>}</div>}
                {aboutIsEmpty && owner && <button type="button" onClick={() => onEdit("about")} className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5e51a8] hover:text-[#bf2d99]">Complete your profile <ArrowUpRight size={13} /></button>}
              </div>}

              {(owner || hasCreatorDetails) && <div className={`min-w-0 ${owner || hasAboutContent ? "border-t border-[#eeeaf5] pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0" : ""}`}>
                <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><Globe2 size={13} /> Creator details</div>
                <div className="mt-4 space-y-4">
                  {(profile.location || (owner && profile.addresses.length === 0)) && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2 text-xs text-[#77718f]"><MapPin size={13} className="shrink-0" /><span className="truncate">{profile.location || "No public location selected"}</span></div>
                    {owner && <button type="button" onClick={onManageAddresses} className="shrink-0 text-[10px] font-bold text-[#5e51a8] hover:text-[#bf2d99]">Manage in Settings</button>}
                  </div>}
                  {profile.addresses.map((address, index) => <div key={`${address.city}-${address.country}-${index}`} className="flex items-center gap-2 rounded-xl border border-[#eeeaf5] bg-white px-3 py-3">
                    <MapPin size={14} className="shrink-0 text-[#9388b4]" />
                    <div className="text-xs text-[#514a6b]">{[address.city, address.country].filter(Boolean).join(", ")}</div>
                  </div>)}
                  {!hasCreatorDetails && owner && <p className="text-xs leading-5 text-[#948eaa]">Choose which address location to share from Settings.</p>}
                </div>
              </div>}
            </div>
          </section>}

          {(owner || visibleFeaturedWorkCount > 0) && <section className="relative mt-4 overflow-visible rounded-3xl border border-[#e9e4f1] bg-white p-5 shadow-[0_8px_24px_rgba(47,43,84,0.04)] sm:p-6">
            <div className="flex flex-wrap items-start gap-3">
              <div className="w-full min-w-0 sm:flex-1">
                <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><Video size={14} /> Portfolio &amp; featured content{owner && <button type="button" onClick={() => setFeaturedWorkHelpOpen(true)} aria-label="How Featured Work works" title="How Featured Work works" className="grid h-6 w-6 place-items-center rounded-full border border-[#e7e1f0] bg-white text-[#7666a6] transition hover:border-[#cfc3e4] hover:bg-[#f8f5ff]"><CircleHelp size={14} /></button>}</div>
                <p className="mt-1 max-w-2xl text-xs leading-5 text-[#9891aa]">A few examples of your work, with space to explain the idea or your role. TikTok and Instagram share three vertical slots; YouTube has two.</p>
              </div>
              {owner && <button type="button" onClick={onEditFeaturedWork} className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-3.5 text-[10px] font-bold text-[#5e51a8] shadow-sm transition hover:bg-[#f8f5ff]"><Plus size={13} /> {profile.featuredWork.length ? "Videos / Posts" : "Add video"}</button>}
            </div>
            {visibleFeaturedWorkCount > 0 ? <div className="mt-5 space-y-7">
              {featuredWorkGroups.map(({ key, label, items }) => key === "vertical" ? <div key={key} className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-5 border-t border-[#f0edf5] pt-5 first:border-0 first:pt-0 lg:grid-cols-3">
                {verticalPlatformGroups.map((group, groupIndex) => {
                  const spanClass = group.items.length === 1 ? "lg:col-span-1" : group.items.length === 2 ? "lg:col-span-2" : "lg:col-span-3"
                  const cardGridClass = group.items.length === 1 ? "grid-cols-1" : group.items.length === 2 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
                  const accent = group.platform === "tiktok" ? "bg-[#211d37] text-white" : "bg-gradient-to-br from-amber-400 via-pink-500 to-purple-600 text-white"
                  return <section key={group.platform} className={`relative min-w-0 ${spanClass}`}>
                    {groupIndex > 0 && <span aria-hidden="true" className="absolute -left-[9px] inset-y-0 hidden w-px bg-[#e4dfeb] lg:block" />}
                    <div className="mb-3 flex items-center gap-2 text-xs font-extrabold text-[#514a6b]">
                      <span className={`grid h-7 w-7 place-items-center rounded-lg ${accent}`}>{platformIcon(group.platform, 14)}</span>
                      <span>{platformLabel(group.platform)}</span>
                      <span className="rounded-full bg-[#f6f3fa] px-2 py-0.5 text-[9px] font-bold text-[#8c849f]">{group.items.length}</span>
                    </div>
                    <div className={`grid min-w-0 items-start gap-4 ${cardGridClass}`}>
                      {group.items.map((work) => <FeaturedWorkCard key={`${work.platform}-${work.videoId}`} work={work} />)}
                    </div>
                  </section>
                })}
              </div> : <div key={key} className="min-w-0 border-t border-[#f0edf5] pt-5 first:border-0 first:pt-0">
                <div className="mb-3 flex items-center gap-2 text-xs font-extrabold text-[#514a6b]">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-red-50 text-red-600">{platformIcon("youtube", 14)}</span>
                  <span>{label}</span>
                  <span className="rounded-full bg-[#f6f3fa] px-2 py-0.5 text-[9px] font-bold text-[#8c849f]">{items.length}</span>
                </div>
                <div className="grid min-w-0 items-start gap-4 grid-cols-1 md:grid-cols-2">
                  {items.map((work) => <FeaturedWorkCard key={`${work.platform}-${work.videoId}`} work={work} />)}
                </div>
              </div>)}
            </div> : profile.featuredWork.length > 0 ? <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-[#e5deef] bg-[#fcfbff] px-5 py-7 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#f2edfa] text-[#7563a8]"><EyeOff size={19} /></span>
              <h3 className="mt-3 text-xs font-extrabold text-[#342e58]">Your featured work is hidden</h3>
              <p className="mt-1 max-w-md text-[10px] leading-5 text-[#77718f]">Turn on a platform or show one of its videos in Manage videos to display it on your public profile.</p>
              <button type="button" onClick={onEditFeaturedWork} className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-4 text-[10px] font-bold text-[#5e51a8]"><Pencil size={12} /> Manage videos</button>
            </div> : <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-[#e5deef] bg-[#fcfbff] px-5 py-8 text-center">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#f2edfa] text-[#7563a8]"><Video size={19} /></span>
              <h3 className="mt-3 text-xs font-extrabold text-[#342e58]">Showcase your creative work</h3>
              <p className="mt-1 max-w-md text-[10px] leading-5 text-[#77718f]">Add up to three TikTok/Instagram posts in one row and two YouTube videos side by side. Links stay unverified until an official connection confirms them.</p>
              <button type="button" onClick={onEditFeaturedWork} className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-4 text-[10px] font-bold text-white"><Plus size={13} /> Add your first video</button>
            </div>}
            {featuredWorkHelpOpen && <FeaturedWorkHelpModal onClose={() => setFeaturedWorkHelpOpen(false)} />}
          </section>}

          {(owner || socials.length > 0) && <section className="relative mt-4 overflow-visible rounded-3xl border border-[#e9e4f1] bg-white p-5 shadow-[0_8px_24px_rgba(47,43,84,0.04)] sm:p-6">
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-full min-w-0 sm:flex-1">
                <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><UsersRound size={13} /> Audience &amp; channels</div>
                <p className="mt-1 text-xs text-[#9891aa]">Show where you publish and share the audience details available for each channel.</p>
              </div>
              {owner && <button type="button" onClick={onToggleArrangeSocials} className={`ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-2 text-[10px] font-bold transition ${arrangingSocials ? "border-[#6f62a2] bg-[#f3effb] text-[#5e51a8]" : "border-[#e8e4f5] bg-white text-[#5e51a8] hover:bg-[#f8f5ff]"}`}><ArrowUpDown size={12} /> {arrangingSocials ? "Done arranging" : "Arrange order"}</button>}
            </div>
            {socials.length ? (
              <div className="mt-5 grid gap-4 lg:grid-cols-3">
                {socials.map(([platform, account]) => {
                  const busy = socialBusyPlatform === platform
                  const visibilityEnabled = Boolean(visibleSocials?.[platform])
                  const accent = platform === "instagram" ? "from-amber-400 via-pink-500 to-purple-600" : platform === "tiktok" ? "from-[#2f2b54] to-[#1b182f]" : "from-red-500 to-red-700"
                  const metrics = [
                    [platform === "youtube" ? "Subscribers" : "Followers", account?.followers || 0, false],
                    ["Avg. views", account?.avgViews || 0, false],
                    ["Posts / videos", account?.mediaCount || 0, false],
                    ["Avg. likes", account?.avgLikes || 0, false],
                    ["Engagement", account?.engagementRate || 0, true],
                    ["Avg. comments", account?.avgComments || 0, false],
                  ] as const
                  const audience = [
                    ["Top audience", account?.topCountry || "—"],
                    ["Main age", account?.ageRange || "—"],
                    ["Gender split", account?.genderSplit || "—"],
                    ["Account type", account?.accountType ? account.accountType.toLowerCase() : "—"],
                  ] as const
                  return <article key={platform} className="group relative flex h-full min-w-0 flex-col overflow-hidden rounded-3xl border border-[#e9e4f1] bg-gradient-to-br from-white via-[#fdfcff] to-[#f8f5ff] shadow-[0_8px_24px_rgba(47,43,84,0.05)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_32px_rgba(47,43,84,0.11)]">
                    <div className={`h-1.5 bg-gradient-to-r ${accent}`} />
                    <div className="flex flex-1 flex-col p-4 sm:p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${accent} text-white shadow-sm`}>{platformIcon(platform, 19)}</span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold leading-3 text-[#2f2b54]">
                              {platformLabel(platform)}
                              {account?.verified && <WeCollabVerifiedBadge title="Profile data confirmed by WeCollab through an official account connection" />}
                              {account?.platformVerified && <span title="This account has the platform's verified badge" className="inline-flex items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[8px] font-bold text-sky-700"><CheckCircle2 size={10} /> Platform</span>}
                            </div>
                            {account?.handle ? <a href={platformHref(platform, account.handle)} target="_blank" rel="noreferrer" className="mt-1 block max-w-full truncate text-[11px] font-semibold leading-4 text-[#77718f] hover:text-[#5e51a8]">@{account.handle.replace(/^@/, "")} <ExternalLink size={10} className="inline shrink-0" /></a> : <span className="mt-1 block text-[10px] leading-4 text-[#a19ab4]">Not connected</span>}
                          </div>
                        </div>
                        {owner && <div className="flex shrink-0 items-center gap-1">
                          {arrangingSocials && <>
                            <button type="button" onClick={() => onMoveSocial?.(platform, -1)} disabled={profile.socialOrder.indexOf(platform) === 0} title={`Move ${platformLabel(platform)} earlier`} aria-label={`Move ${platformLabel(platform)} earlier`} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#e8e4f5] bg-white text-[#6f62a2] transition hover:bg-[#f8f5ff] disabled:opacity-35"><ArrowLeft size={13} /></button>
                            <button type="button" onClick={() => onMoveSocial?.(platform, 1)} disabled={profile.socialOrder.indexOf(platform) === profile.socialOrder.length - 1} title={`Move ${platformLabel(platform)} later`} aria-label={`Move ${platformLabel(platform)} later`} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#e8e4f5] bg-white text-[#6f62a2] transition hover:bg-[#f8f5ff] disabled:opacity-35"><ArrowRight size={13} /></button>
                          </>}
                          <button type="button" onClick={() => onToggleSocialVisibility?.(platform)} disabled={!account?.handle || busy} title={visibilityEnabled ? "Hide this network on your public profile" : "Show this network on your public profile"} aria-label={visibilityEnabled ? `Hide ${platformLabel(platform)} on public profile` : `Show ${platformLabel(platform)} on public profile`} className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-40 ${visibilityEnabled ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-[#e8e4f5] bg-white text-[#817a95] hover:bg-[#f8f5ff]"}`}>
                            {visibilityEnabled ? <Eye size={15} /> : <EyeOff size={15} />}
                          </button>
                        </div>}
                      </div>

                      <p className="mt-3 min-h-10 line-clamp-2 text-[10px] leading-5 text-[#77718f]">{account?.bio || (owner ? "Add a short profile bio for brands." : "No profile bio added.")}</p>
                      <div className="mt-4 grid grid-cols-2 gap-2">
                        {metrics.map(([label, value, isPercent]) => <div key={String(label)} className="rounded-xl border border-white bg-white/85 px-3 py-2.5">
                          <div className="text-[8px] font-bold uppercase tracking-wide text-[#a19ab4]">{label}</div>
                          <div className={`mt-1 text-sm font-black ${Number(value) > 0 ? "text-[#342e58]" : "text-[#aaa4b8]"}`}>{Number(value) > 0 ? `${isPercent ? Number(value) : compactNumber(Number(value))}${isPercent ? "%" : ""}` : "—"}</div>
                        </div>)}
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {audience.map(([label, value]) => <div key={label} className="min-w-0 rounded-xl bg-[#f5f1fc] px-2.5 py-2">
                          <div className="truncate text-[8px] font-bold uppercase tracking-wide text-[#9389ad]">{label}</div>
                          <div className={`mt-1 truncate text-[10px] font-bold ${value === "—" ? "text-[#aaa4b8]" : "text-[#665991]"}`}>{value}</div>
                        </div>)}
                      </div>

                      <p className="mt-3 min-h-[14px] text-[9px] text-[#9a93aa]">{account?.verified ? "WeCollab-confirmed account details" : account?.handle ? "Audience metrics added manually" : " "}</p>
                      {owner && <div className="mt-auto flex min-h-[52px] flex-wrap items-end gap-2 border-t border-[#eeeaf5] pt-3">
                        <button type="button" disabled title="Direct social account connections are coming soon" className="inline-flex h-9 flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-full border border-[#e8e4f5] bg-[#f8f5fc] px-3 text-[10px] font-bold text-[#9389ad] opacity-80">
                          <ExternalLink size={12} /> Coming soon
                        </button>
                        <button type="button" onClick={() => onEdit("socials", platform)} className="inline-flex h-9 items-center justify-center rounded-full border border-[#e8e4f5] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff]">Add manually</button>
                      </div>}
                    </div>
                  </article>
                })}
              </div>
            ) : (
              <div className="mt-4 rounded-2xl border border-dashed border-[#e5e0f0] bg-[#fcfbff] px-4 py-6 text-center">
                <p className="text-xs text-[#948eaa]">Add the social profiles and audience details you want brands to see.</p>
              </div>
            )}
          </section>}
        </div>
      </div>

      {!owner && showBrandFooter && <div className="mt-7 text-center text-xs text-[#a09ab0]">Creator profile · <Link to="/" className="font-bold text-[#6f62a2] hover:text-[#bf2d99]">WeCollably™</Link></div>}
    </div>
  )
}

/** Shared read-only creator profile used by both the profile route and Business directory preview. */
export function CreatorProfilePreview({ profile, showBrandFooter = true, showPublishedBadge = true, onContact, lowerIdentityDetails = false }: { profile: PublicCreatorProfile; showBrandFooter?: boolean; showPublishedBadge?: boolean; onContact?: () => void; lowerIdentityDetails?: boolean }) {
  return <CreatorProfileCanvas profile={fromPublic(profile)} owner={false} onEdit={() => {}} showBrandFooter={showBrandFooter} showPublishedBadge={showPublishedBadge} identityInset lowerIdentityDetails={lowerIdentityDetails} onContact={onContact} contactEmail={profile.platformEmail} />
}

const CREATOR_PREVIEW_HIGHLIGHTS_KEY = "creator-directory-preview-highlights-v1"

/** Preview the directory card and expanded public profile the same way Business sees them. */
export function CreatorDirectoryPreviewDialog({ slug, platformEmail, onClose, ownerPreview = false }: { slug?: string; platformEmail?: string; onClose: () => void; ownerPreview?: boolean }) {
  const [creator, setCreator] = useState<PublicCreatorProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [retryCount, setRetryCount] = useState(0)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [highlightsOpen, setHighlightsOpen] = useState(false)
  const [highlights, setHighlights] = useState<CreatorHighlightKey[]>(() => readCreatorCardHighlights(CREATOR_PREVIEW_HIGHLIGHTS_KEY))
  const [contactNotice, setContactNotice] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    const request = ownerPreview
      ? getMyCreatorProfilePreview()
      : slug
        ? getPublicCreatorProfile(slug)
        : Promise.reject(new Error("Creator profile not found"))
    request
      .then((profile) => { if (active) setCreator({ ...profile, platformEmail: platformEmail || profile.platformEmail || "" }) })
      .catch((cause: any) => { if (active) setError(cause?.message || "Could not load the public creator preview.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [slug, platformEmail, retryCount, ownerPreview])

  useEffect(() => {
    try { localStorage.setItem(CREATOR_PREVIEW_HIGHLIGHTS_KEY, JSON.stringify(highlights)) } catch { /* Keep the preview preference for this session. */ }
  }, [highlights])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (highlightsOpen) setHighlightsOpen(false)
      else if (detailsOpen) setDetailsOpen(false)
      else onClose()
    }
    document.addEventListener("keydown", closeOnEscape)
    return () => document.removeEventListener("keydown", closeOnEscape)
  }, [detailsOpen, highlightsOpen, onClose])

  const previewCreator = creator ? { ...creator, platformEmail: platformEmail || creator.platformEmail || "" } : null

  return <>
    <ModalShell
      icon={<Eye size={16} className="text-[#6f62a2]" />}
      title="Brand directory preview"
      subtitle="See how a brand finds your card. Select it to open the full profile brands can view."
      size="lg"
      onClose={onClose}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-[#e9e3f2] bg-[#faf8fe] p-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <p className="max-w-2xl text-[11px] leading-5 text-[#746d84]">Brands can discover you through creator search and open this card to review your public profile. The highlight controls here only change your preview; each brand can choose its own card metrics.</p>
          <button type="button" onClick={() => setHighlightsOpen(true)} className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full border border-[#e4dcef] bg-white px-3.5 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#f6f2fc]"><Sparkles size={13} /> Card highlights <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#f3effb] px-1 text-[8px] font-black text-[#66558f]">{highlights.length}/{CREATOR_HIGHLIGHT_LIMIT}</span></button>
        </div>

        {loading ? <div role="status" className="grid min-h-[320px] place-items-center text-sm text-[#716a88]"><span><LoaderCircle size={20} className="mx-auto mb-3 animate-spin text-[#6f62a2]" />Loading your brand preview…</span></div>
          : error || !previewCreator ? <div role="alert" className="grid min-h-[260px] place-items-center rounded-2xl border border-dashed border-[#e8e1ef] px-5 text-center"><div><p className="text-sm font-semibold text-[#514a68]">{error || "Your profile preview is unavailable."}</p><button type="button" onClick={() => setRetryCount((count) => count + 1)} className="mt-3 rounded-full border border-[#e6e2ec] px-4 py-2 text-xs font-bold text-[#5e51a8] hover:bg-[#faf9fc]">Try again</button></div></div>
            : <div className="mx-auto w-full max-w-[430px]">
              <CreatorDirectoryCard
                creator={previewCreator}
                highlights={highlights}
                previewOnly
                onSelect={() => setDetailsOpen(true)}
                onContact={() => setContactNotice(true)}
              />
              {contactNotice && <p role="status" className="mt-3 rounded-xl border border-[#e5deef] bg-[#faf8fe] px-3 py-2 text-center text-[10px] font-semibold text-[#6f62a2]">The Contact creator button is shown for brands; no email is sent from this preview.</p>}
              <p className="mt-3 text-center text-[9px] text-[#9891aa]">Preview only · Click the card to see the full profile</p>
            </div>}
      </div>
    </ModalShell>

    {detailsOpen && previewCreator && <ModalShell icon={<UserRound size={16} className="text-[#6f62a2]" />} title="Creator profile" subtitle={previewCreator.name} size="lg" onClose={() => { setDetailsOpen(false); setContactNotice(false) }}>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-3 sm:pt-4">
        {contactNotice && <div role="status" className="mx-4 mb-3 rounded-xl border border-[#e5deef] bg-[#faf8fe] px-3 py-2 text-center text-[10px] font-semibold text-[#6f62a2]">This is a preview. No email will be sent.</div>}
        <CreatorProfilePreview profile={previewCreator} showBrandFooter={false} showPublishedBadge={false} onContact={() => setContactNotice(true)} />
      </div>
    </ModalShell>}

    <CreatorHighlightsDialog open={highlightsOpen} value={highlights} onChange={setHighlights} onClose={() => setHighlightsOpen(false)} onReset={() => setHighlights(DEFAULT_CREATOR_HIGHLIGHTS)} />
  </>
}

function FeaturedWorkHelpModal({ onClose }: { onClose: () => void }) {
  const steps = [
    {
      platform: "YouTube",
      icon: <Youtube size={17} />,
      accent: "bg-red-50 text-red-600",
      instruction: "Open the video or Short, choose Share, then Copy link.",
    },
    {
      platform: "TikTok",
      icon: <Music2 size={17} />,
      accent: "bg-[#211d37] text-white",
      instruction: "Open a public video, tap Share, then Copy link. TikTok share links are supported.",
    },
    {
      platform: "Instagram",
      icon: <Instagram size={17} />,
      accent: "bg-gradient-to-br from-amber-400 via-pink-500 to-purple-600 text-white",
      instruction: "Open a public post or Reel, tap the three-dot menu, then Copy link.",
    },
  ]

  return <ModalShell
    icon={<CircleHelp size={17} className="text-[#7666a6]" />}
    title="How Featured Work works"
    subtitle="Add public video links to show brands examples of your content."
    size="lg"
    onClose={onClose}
    footer={<div className="flex justify-end"><button type="button" onClick={onClose} className="h-10 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white">Got it</button></div>}
  >
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
      <div className="grid gap-3 md:grid-cols-3">
        {steps.map(step => <section key={step.platform} className="rounded-2xl border border-[#eeeaf5] bg-white p-4">
          <div className="flex items-center gap-2.5">
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${step.accent}`}>{step.icon}</span>
            <h3 className="text-xs font-extrabold text-[#342e58]">{step.platform}</h3>
          </div>
          <p className="mt-3 text-[11px] leading-5 text-[#6f6885]">{step.instruction}</p>
        </section>)}
      </div>

      <div className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbff] p-4">
        <h3 className="text-xs font-extrabold text-[#342e58]">Add and arrange your links</h3>
        <ol className="mt-2 list-inside list-decimal space-y-1.5 text-[11px] leading-5 text-[#6f6885]">
          <li>In <b>Manage videos</b>, paste the public video or post link.</li>
          <li>You can add up to <b>three TikTok/Instagram links combined</b>. Each platform keeps its own label, and a vertical divider separates them; the divider moves with the platform order you choose in Manage videos.</li>
          <li>You can add up to <b>two YouTube videos</b>, displayed side by side. Links save automatically, and the arrows control their order.</li>
          <li>TikTok and Instagram use the same vertical card proportions. Their embeds are fitted inside the frame without cropping the post.</li>
          <li>Viewers tap the cover to load the embedded player. Playback depends on the post being public and the platform allowing embeds.</li>
        </ol>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
        <CircleAlert size={17} className="mt-0.5 shrink-0 text-amber-600" />
        <div>
          <h3 className="text-xs font-extrabold text-[#634b24]">Visibility and verification</h3>
          <p className="mt-1 text-[11px] leading-5 text-[#786442]">Use a public post or video. Links added manually show as <b>Unverified</b>; that means WeCollably™ has not confirmed that the account owns the content. Embedding can also depend on the post’s privacy and availability.</p>
        </div>
      </div>
    </div>
  </ModalShell>
}

function EditField({ label, value, onChange, multiline = false, type = "text", placeholder = "" }: {
  label: string; value: string; onChange: (value: string) => void; multiline?: boolean; type?: string; placeholder?: string
}) {
  const cls = "mt-1.5 w-full rounded-xl border border-[#e6e2ef] bg-white px-3.5 text-sm text-[#2f2b54] outline-none transition focus:border-[#8778bb] focus:ring-2 focus:ring-[#8778bb]/10"
  return (
    <label className="block text-[10px] font-extrabold uppercase tracking-wide text-[#77718f]">
      {label}
      {multiline ? <textarea rows={4} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={`${cls} min-h-24 py-3 normal-case tracking-normal`} /> : <input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={`${cls} h-11 normal-case tracking-normal`} />}
    </label>
  )
}

function MultiSelectField({ label, value, options, placeholder, hint, onToggle }: {
  label: string
  value: string[]
  options: string[]
  placeholder: string
  hint: string
  onToggle: (option: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="block text-[10px] font-extrabold uppercase tracking-wide text-[#77718f]">
      <div className="flex items-center justify-between gap-3">
        <span>{label}</span>
        <span className="text-[9px] font-bold normal-case tracking-normal text-[#9891aa]">{value.length ? `${value.length} selected` : "Optional"}</span>
      </div>
      <button
        type="button"
        aria-expanded={open}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen((current) => !current) }}
        className="mt-1.5 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[#e6e2ef] bg-white px-3.5 py-2 text-left text-sm font-normal normal-case tracking-normal text-[#2f2b54] outline-none transition hover:border-[#cfc6e2] focus:border-[#8778bb] focus:ring-2 focus:ring-[#8778bb]/10"
      >
        <span className={`min-w-0 truncate ${value.length ? "text-[#2f2b54]" : "text-[#9891aa]"}`}>
          {value.length ? "Edit selections" : placeholder}
        </span>
        <ChevronDown size={15} className={`shrink-0 text-[#8a7db5] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {value.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">
        {value.map((item) => <button key={item} type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); onToggle(item) }} aria-label={`Remove ${item}`} title={`Remove ${item}`} className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#e7e0f2] bg-[#f6f2fc] py-1 pl-2.5 pr-1.5 text-[10px] font-semibold normal-case tracking-normal text-[#62558a] transition hover:border-[#d3c6e9] hover:bg-[#efe9f8]">
          <span className="truncate">{item}</span><X size={11} className="shrink-0" />
        </button>)}
      </div>}
      {open && (
        <div className="mt-2 rounded-xl border border-[#e8e4f0] bg-[#fcfbff] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] font-normal normal-case tracking-normal text-[#9891aa]">{hint}</p>
            {value.length > 0 && <span className="text-[9px] font-bold normal-case tracking-normal text-[#725e9e]">{value.length} selected</span>}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {options.map((option) => {
              const selected = value.includes(option)
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  onClick={(event) => { event.preventDefault(); event.stopPropagation(); onToggle(option) }}
                  className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[10px] font-bold normal-case tracking-normal transition ${selected ? "border-[#8d7abc] bg-[#f2eefb] text-[#544583] shadow-sm" : "border-[#e8e4f0] bg-white text-[#77718f] hover:border-[#cfc6e2] hover:bg-[#fcfbff]"}`}
                >
                  {selected && <Check size={12} className="shrink-0" />}{option}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function formatBirthday(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

function EditorContent({
  editor,
  socialPlatform,
  identity,
  setIdentity,
  about,
  setAbout,
  socials,
  setSocials,
  user,
  photoInput,
  onPhotoFile,
  onRemovePhoto,
  photoBusy,
}: {
  editor: Exclude<Editor, null>
  socialPlatform: Platform
  identity: { firstName: string; lastName: string }
  setIdentity: (value: { firstName: string; lastName: string }) => void
  about: { niche: string; bio: string; contentStyle: string; languages: string; birthday: string; birthdayVisible: boolean }
  setAbout: (value: { niche: string; bio: string; contentStyle: string; languages: string; birthday: string; birthdayVisible: boolean }) => void
  socials: Record<Platform, SocialEditorAccount>
  setSocials: (value: Record<Platform, SocialEditorAccount>) => void
  user: any
  photoInput: RefObject<HTMLInputElement | null>
  onPhotoFile: (file?: File) => void
  onRemovePhoto: () => void
  photoBusy: boolean
}) {
  const selectedNiches = about.niche.split(",").map((value) => value.trim()).filter(Boolean)
  const nicheOptions = [...CREATOR_NICHE_OPTIONS, ...selectedNiches.filter((value) => !CREATOR_NICHE_OPTIONS.includes(value as typeof CREATOR_NICHE_OPTIONS[number]))]
  const selectedLanguages = about.languages.split(",").map((value) => value.trim()).filter(Boolean)
  const languageOptions = [...CREATOR_LANGUAGE_OPTIONS, ...selectedLanguages.filter((value) => !CREATOR_LANGUAGE_OPTIONS.includes(value as typeof CREATOR_LANGUAGE_OPTIONS[number]))]
  function toggleNiche(niche: string) {
    const next = selectedNiches.includes(niche)
      ? selectedNiches.filter((value) => value !== niche)
      : [...selectedNiches, niche]
    setAbout({ ...about, niche: next.join(", ") })
  }
  function toggleLanguage(language: string) {
    const next = selectedLanguages.includes(language)
      ? selectedLanguages.filter((value) => value !== language)
      : [...selectedLanguages, language]
    setAbout({ ...about, languages: next.join(", ") })
  }

  if (editor === "identity") return <div className="grid gap-4 p-5 sm:grid-cols-2"><EditField label="First name" value={identity.firstName} onChange={(firstName) => setIdentity({ ...identity, firstName })} /><EditField label="Last name" value={identity.lastName} onChange={(lastName) => setIdentity({ ...identity, lastName })} /><p className="text-[10px] leading-5 text-[#9891aa] sm:col-span-2">This is the name shown on your public creator page. Your WeCollably™ email handle remains unchanged.</p></div>
  if (editor === "about") return <div className="space-y-4 p-5">
    <div className="rounded-2xl border border-[#eeeaf5] bg-[#fcfbff] px-4 py-3 text-xs leading-5 text-[#77718f]">
      Select one or more niches and languages. Your selected options stay visible below each field, and you can remove one by clicking its <X size={11} className="inline" />.
    </div>
    <MultiSelectField label="Creator niches" value={selectedNiches} options={nicheOptions} placeholder="Select creator niches" hint="Select all that describe your content." onToggle={toggleNiche} />
    <EditField label="Introduction" value={about.bio} onChange={(bio) => setAbout({ ...about, bio })} multiline placeholder="Tell brands who you are and what you create." />
    <EditField label="Content style" value={about.contentStyle} onChange={(contentStyle) => setAbout({ ...about, contentStyle })} placeholder="GRWM, product reviews, travel…" />
    <MultiSelectField label="Languages" value={selectedLanguages} options={languageOptions} placeholder="Select languages" hint="Select every language you use for your content." onToggle={toggleLanguage} />
    <label className="block text-[10px] font-extrabold uppercase tracking-wide text-[#77718f]">
      Birthday
      <div className="relative mt-1.5">
        <input type="text" value={about.birthday} onChange={(event) => setAbout({ ...about, birthday: formatBirthday(event.target.value) })} placeholder="MM/DD/YYYY" className="h-11 w-full rounded-xl border border-[#e6e2ef] bg-white pl-3.5 pr-12 text-sm font-normal normal-case tracking-normal text-[#2f2b54] outline-none transition focus:border-[#8778bb] focus:ring-2 focus:ring-[#8778bb]/10" />
        <button type="button" aria-label={about.birthdayVisible ? "Make birthday private" : "Show birthday on public profile"} title={about.birthdayVisible ? "Visible on public profile — click to make private" : "Private — click to show on public profile"} onClick={() => setAbout({ ...about, birthdayVisible: !about.birthdayVisible })} className={`absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full transition ${about.birthdayVisible ? "bg-[#f1edfa] text-[#5e51a8]" : "text-[#8a7db5] hover:bg-[#f7f4fc]"}`}>
          {about.birthdayVisible ? <Eye size={15} /> : <EyeOff size={15} />}
        </button>
      </div>
    </label>
    <p className="text-[10px] leading-5 text-[#9891aa]">Your niche, introduction, content style, and languages can appear on your public profile. Birthday stays private unless you turn on the visibility control.</p>
  </div>
  if (editor === "photo") return <div className="space-y-4 p-5"><input ref={photoInput} type="file" accept="image/*,.heic,.heif,image/heic,image/heif" className="hidden" onChange={(event) => onPhotoFile(event.target.files?.[0])} /><div className="rounded-2xl border border-dashed border-[#ded8eb] bg-[#fcfbff] p-6 text-center"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f1edfa] text-[#6f62a2]"><Camera size={22} /></span><p className="mt-3 text-sm font-bold text-[#2f2b54]">Profile photo</p><p className="mt-1 text-[10px] leading-5 text-[#8b849f]">Choose a photo from your phone, including HEIC/HEIF. We’ll convert and optimize it automatically. Original photo up to 25 MB.</p><button type="button" disabled={photoBusy} onClick={() => photoInput.current?.click()} className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white disabled:opacity-50">{photoBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Camera size={14} />} Choose photo</button></div>{user?.profilePhotoMime && <button type="button" disabled={photoBusy} onClick={onRemovePhoto} className="h-10 rounded-full border border-red-200 px-4 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">Remove current photo</button>}</div>

  return <div className="space-y-4 p-5">
    <p className="text-xs leading-5 text-[#77718f]">Add your handle and audience details manually. Direct account connections are coming soon.</p>
    {([socialPlatform] as const).map((platform) => <div key={platform} className="rounded-2xl border border-[#eeeaf5] p-4">
      <div className="mb-3 flex items-center gap-2 text-xs font-bold text-[#2f2b54]">{platformIcon(platform, 15)} {platformLabel(platform)}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <EditField label="Handle or channel" value={socials[platform].handle} onChange={(handle) => setSocials({ ...socials, [platform]: { ...socials[platform], handle } })} placeholder={platform === "youtube" ? "Your channel" : "@username"} />
        <EditField label="Followers / subscribers" type="number" value={socials[platform].followers} onChange={(followers) => setSocials({ ...socials, [platform]: { ...socials[platform], followers } })} />
        <EditField label="Average views" type="number" value={socials[platform].avgViews} onChange={(avgViews) => setSocials({ ...socials, [platform]: { ...socials[platform], avgViews } })} />
        <EditField label="Engagement rate (%)" type="number" value={socials[platform].engagementRate} onChange={(engagementRate) => setSocials({ ...socials, [platform]: { ...socials[platform], engagementRate } })} />
        <EditField label="Top audience country" value={socials[platform].topCountry} onChange={(topCountry) => setSocials({ ...socials, [platform]: { ...socials[platform], topCountry } })} placeholder="United States" />
        <EditField label="Main audience age" value={socials[platform].ageRange} onChange={(ageRange) => setSocials({ ...socials, [platform]: { ...socials[platform], ageRange } })} placeholder="18–34" />
        <EditField label="Audience gender split" value={socials[platform].genderSplit} onChange={(genderSplit) => setSocials({ ...socials, [platform]: { ...socials[platform], genderSplit } })} placeholder="70% women · 30% men" />
        <EditField label="Profile bio" value={socials[platform].bio} onChange={(bio) => setSocials({ ...socials, [platform]: { ...socials[platform], bio } })} placeholder="A short channel description" />
      </div>
    </div>)}
  </div>
}

function FeaturedWorkEditorModal({
  initialItems,
  initialPlatformOrder,
  initialPlatformVisibility,
  saving,
  onClose,
  onSave,
}: {
  initialItems: CreatorFeaturedWork[]
  initialPlatformOrder: FeaturedVideoPlatform[]
  initialPlatformVisibility: Record<FeaturedVideoPlatform, boolean>
  saving: boolean
  onClose: () => void
  onSave: (settings: CreatorFeaturedWorkSettings) => Promise<CreatorFeaturedWorkSettings | null>
}) {
  const [items, setItems] = useState(initialItems)
  const [platformOrder, setPlatformOrder] = useState(initialPlatformOrder)
  const [platformVisibility, setPlatformVisibility] = useState(initialPlatformVisibility)
  const [urls, setUrls] = useState<Record<FeaturedVideoPlatform, string>>({ youtube: "", tiktok: "", instagram: "" })
  const [errors, setErrors] = useState<Partial<Record<FeaturedVideoPlatform, string>>>({})
  const [saveError, setSaveError] = useState("")
  useEffect(() => {
    setItems(initialItems)
    setPlatformOrder(initialPlatformOrder)
    setPlatformVisibility(initialPlatformVisibility)
  }, [initialItems, initialPlatformOrder, initialPlatformVisibility])
  const verticalCount = items.filter((item) => item.platform === "tiktok" || item.platform === "instagram").length
  const youtubeCount = items.filter((item) => item.platform === "youtube").length
  const platformCount = (platform: FeaturedVideoPlatform) => platform === "youtube" ? youtubeCount : verticalCount
  const platformLimit = (platform: FeaturedVideoPlatform) => platform === "youtube" ? 2 : 3

  async function persist(
    nextItems: CreatorFeaturedWork[],
    nextPlatformOrder = platformOrder,
    nextPlatformVisibility = platformVisibility,
  ) {
    setSaveError("")
    const saved = await onSave({ items: nextItems, platformOrder: nextPlatformOrder, platformVisibility: nextPlatformVisibility })
    if (!saved) {
      setSaveError("Could not save your featured work. Please try again.")
      return false
    }
    setItems(saved.items)
    setPlatformOrder(saved.platformOrder)
    setPlatformVisibility(saved.platformVisibility)
    return true
  }

  async function updateCaption(url: string, caption: string) {
    if (saving) return
    const nextItems = items.map((item) => item.url === url ? { ...item, caption: caption.trim().slice(0, 280) } : item)
    await persist(nextItems)
  }

  async function addLink(platform: FeaturedVideoPlatform) {
    if (saving) return
    const parsed = parseFeaturedVideoLink(urls[platform]) || (platform === "tiktok" ? parseTikTokShareLink(urls[platform]) : null)
    if (!parsed) {
      setErrors({ ...errors, [platform]: platform === "youtube"
        ? "Paste a YouTube video or Shorts link."
        : platform === "tiktok"
          ? "Paste a TikTok video or share link."
          : "Paste an Instagram post, Reel, or video link." })
      return
    }
    if (parsed.platform !== platform) {
      setErrors({ ...errors, [platform]: `This link is for ${platformLabel(parsed.platform)}, not ${platformLabel(platform)}.` })
      return
    }
    if (items.some(item => item.url === parsed.url)) {
      setErrors({ ...errors, [platform]: "This video is already in your featured work." })
      return
    }
    if (platformCount(platform) >= platformLimit(platform)) {
      setErrors({ ...errors, [platform]: platform === "youtube"
        ? "You can add up to 2 YouTube videos."
        : "You can add up to 3 TikTok and Instagram links combined." })
      return
    }
    const nextItems = [...items, { url: parsed.url, platform: parsed.platform, videoId: parsed.videoId, caption: "", visible: true, verified: false }]
    if (await persist(nextItems)) {
      setUrls({ ...urls, [platform]: "" })
    }
    setErrors({ ...errors, [platform]: "" })
  }

  async function moveItem(platform: FeaturedVideoPlatform, index: number, direction: -1 | 1) {
    if (saving) return
    const platformItems = items.filter((item) => item.platform === platform)
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= platformItems.length) return
    ;[platformItems[index], platformItems[targetIndex]] = [platformItems[targetIndex], platformItems[index]]
    const nextItems = platformOrder.flatMap((key) => key === platform ? platformItems : items.filter((item) => item.platform === key))
    await persist(nextItems)
  }

  async function movePlatform(platform: FeaturedVideoPlatform, direction: -1 | 1) {
    if (saving) return
    const index = platformOrder.indexOf(platform)
    const targetIndex = index + direction
    if (index < 0 || targetIndex < 0 || targetIndex >= platformOrder.length) return
    const nextOrder = [...platformOrder]
    ;[nextOrder[index], nextOrder[targetIndex]] = [nextOrder[targetIndex], nextOrder[index]]
    await persist(items, nextOrder)
  }

  async function togglePlatformVisibility(platform: FeaturedVideoPlatform) {
    if (saving) return
    const nextVisibility = { ...platformVisibility, [platform]: !platformVisibility[platform] }
    await persist(items, platformOrder, nextVisibility)
  }

  async function toggleItemVisibility(urlToToggle: string) {
    if (saving) return
    const nextItems = items.map((item) => item.url === urlToToggle ? { ...item, visible: !item.visible } : item)
    await persist(nextItems)
  }

  async function removeItem(urlToRemove: string) {
    if (saving) return
    await persist(items.filter(item => item.url !== urlToRemove))
  }

  return <ModalShell
    title="Manage featured work"
    subtitle="Arrange separately labeled TikTok and Instagram posts in one divided row, plus up to 2 YouTube videos. Changes save automatically."
    size="lg"
    onClose={onClose}
  >
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f8f6fb] px-3.5 py-2.5"><p className="text-[10px] leading-4 text-[#77718f]">TikTok and Instagram keep separate labels in one row; the divider follows their order. Their 3 shared slots use equal vertical card proportions. YouTube has 2 slots in its own row. Changes save automatically.</p><div className="flex shrink-0 items-center gap-2 text-[9px] font-extrabold text-[#6c5aa7]"><span className="rounded-full bg-white px-2.5 py-1">TikTok + Instagram {verticalCount}/3</span><span className="rounded-full bg-white px-2.5 py-1">YouTube {youtubeCount}/2</span></div></div>
      {platformOrder.map((platform, platformIndex) => {
        const platformItems = items.filter((item) => item.platform === platform)
        const placeholder = platform === "youtube" ? "Paste a YouTube video or Shorts link" : platform === "tiktok" ? "Paste a TikTok video or share link" : "Paste an Instagram post or Reel link"
        return <section key={platform} className="min-w-0 rounded-2xl border border-[#eeeaf5] bg-white p-3.5 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${platform === "instagram" ? "bg-gradient-to-br from-amber-400 via-pink-500 to-purple-600 text-white" : platform === "tiktok" ? "bg-[#211d37] text-white" : "bg-red-50 text-red-600"}`}>{platformIcon(platform, 17)}</span>
              <div className="min-w-0"><h3 className="text-xs font-extrabold text-[#342e58]">{platformLabel(platform)}</h3><p className="mt-0.5 text-[9px] leading-4 text-[#8c849f]">{platformItems.length ? `${platformItems.length} ${platformItems.length === 1 ? "video" : "videos"}` : "No videos added"} · {platform === "youtube" ? `${youtubeCount}/2 slots used` : `${verticalCount}/3 shared slots used`}</p></div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <span className="mr-1 hidden text-[9px] font-bold text-[#8c849f] sm:inline">{platformVisibility[platform] ? "Visible" : "Hidden"}</span>
              <button type="button" onClick={() => void movePlatform(platform, -1)} disabled={saving || platformIndex === 0} title={`Move ${platformLabel(platform)} earlier`} aria-label={`Move ${platformLabel(platform)} earlier`} className="grid h-8 w-8 place-items-center rounded-full border border-[#e8e4f5] bg-white text-[#6f62a2] hover:bg-[#f8f5ff] disabled:cursor-not-allowed disabled:opacity-30"><ArrowUp size={13} /></button>
              <button type="button" onClick={() => void movePlatform(platform, 1)} disabled={saving || platformIndex === platformOrder.length - 1} title={`Move ${platformLabel(platform)} later`} aria-label={`Move ${platformLabel(platform)} later`} className="grid h-8 w-8 place-items-center rounded-full border border-[#e8e4f5] bg-white text-[#6f62a2] hover:bg-[#f8f5ff] disabled:cursor-not-allowed disabled:opacity-30"><ArrowDown size={13} /></button>
              <button type="button" onClick={() => void togglePlatformVisibility(platform)} disabled={saving} aria-pressed={platformVisibility[platform]} title={platformVisibility[platform] ? `Hide all ${platformLabel(platform)} work from your public profile` : `Show ${platformLabel(platform)} work on your public profile`} aria-label={platformVisibility[platform] ? `Hide ${platformLabel(platform)} section` : `Show ${platformLabel(platform)} section`} className={`grid h-8 w-8 place-items-center rounded-full border transition ${platformVisibility[platform] ? "border-[#e8e4f5] bg-white text-[#6f62a2] hover:bg-[#f8f5ff]" : "border-[#eadfed] bg-[#f7f3f8] text-[#a29aad]"} disabled:opacity-40`}>{platformVisibility[platform] ? <Eye size={14} /> : <EyeOff size={14} />}</button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <label className="block min-w-0 text-[9px] font-extrabold uppercase tracking-wide text-[#77718f]">Public video or post URL<input value={urls[platform]} onChange={event => { setUrls({ ...urls, [platform]: event.target.value }); setErrors({ ...errors, [platform]: "" }) }} placeholder={placeholder} inputMode="url" autoCapitalize="none" autoCorrect="off" className="mt-1.5 h-10 w-full min-w-0 rounded-xl border border-[#e6e2ef] bg-white px-3 text-xs font-medium normal-case tracking-normal text-[#2f2b54] outline-none placeholder:text-[#aaa3b5] focus:border-[#8778bb]" /></label>
            <button type="button" onClick={() => void addLink(platform)} disabled={!urls[platform].trim() || platformCount(platform) >= platformLimit(platform) || saving} className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#e4dcef] bg-white px-3.5 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff] disabled:cursor-not-allowed disabled:opacity-45">{saving ? <LoaderCircle size={13} className="animate-spin" /> : <Plus size={13} />}{saving ? "Saving…" : "Add link"}</button>
          </div>
          {errors[platform] && <p role="alert" className="mt-2 text-[10px] font-semibold text-red-600">{errors[platform]}</p>}
          {platformItems.length > 0 && <div className="mt-3 space-y-2">
            {platformItems.map((item, index) => <div key={item.url} className={`flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-[#eeeaf5] bg-[#fcfbff] px-2.5 py-2 ${item.visible ? "" : "opacity-55"}`}>
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#f1edfa] text-[9px] font-extrabold text-[#7563a8]">{index + 1}</span>
              <div className="min-w-0 flex-1"><a href={item.url} target="_blank" rel="noopener noreferrer" className="block truncate text-[10px] font-semibold text-[#5e51a8] hover:underline">{item.url}</a></div>
              <span className="hidden shrink-0 rounded-full bg-white px-2 py-1 text-[8px] font-bold text-[#837b94] sm:inline-flex">{item.visible ? "Visible" : "Hidden"}</span>
              <button type="button" onClick={() => void toggleItemVisibility(item.url)} disabled={saving} aria-pressed={item.visible} title={item.visible ? "Hide this video from your public profile" : "Show this video on your public profile"} aria-label={item.visible ? `Hide ${platformLabel(platform)} video ${index + 1}` : `Show ${platformLabel(platform)} video ${index + 1}`} className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition ${item.visible ? "text-[#6f62a2] hover:bg-[#f1edfa]" : "text-[#a29aad] hover:bg-[#f1edfa]"} disabled:opacity-40`}>{item.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
              <div className="flex shrink-0 flex-col">
                <button type="button" onClick={() => void moveItem(platform, index, -1)} disabled={saving || index === 0} aria-label={`Move ${platformLabel(platform)} video ${index + 1} up`} title="Move up" className="grid h-5 w-6 place-items-center rounded-t-lg text-[#8c849f] hover:bg-[#f5f2fa] hover:text-[#5e51a8] disabled:cursor-not-allowed disabled:opacity-30"><ArrowUp size={11} /></button>
                <button type="button" onClick={() => void moveItem(platform, index, 1)} disabled={saving || index === platformItems.length - 1} aria-label={`Move ${platformLabel(platform)} video ${index + 1} down`} title="Move down" className="grid h-5 w-6 place-items-center rounded-b-lg text-[#8c849f] hover:bg-[#f5f2fa] hover:text-[#5e51a8] disabled:cursor-not-allowed disabled:opacity-30"><ArrowDown size={11} /></button>
              </div>
              <button type="button" onClick={() => void removeItem(item.url)} disabled={saving} aria-label={`Remove ${platformLabel(platform)} video ${index + 1} from featured work`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#8c849f] hover:bg-red-50 hover:text-red-600 disabled:opacity-40"><Trash2 size={12} /></button>
              <input aria-label={`Add a description for ${platformLabel(platform)} video ${index + 1}`} maxLength={280} value={item.caption} onChange={(event) => setItems((current) => current.map((entry) => entry.url === item.url ? { ...entry, caption: event.target.value } : entry))} onBlur={(event) => void updateCaption(item.url, event.currentTarget.value)} placeholder="Describe this piece or your role (optional)" className="w-full rounded-lg border border-[#ece7f2] bg-white px-3 py-2 text-[10px] font-medium text-[#514a6b] outline-none placeholder:text-[#aaa3b5] focus:border-[#8778bb]" />
            </div>)}
          </div>}
        </section>
      })}
      <div className="min-h-5">{saveError ? <p role="alert" className="text-[10px] font-semibold text-red-600">{saveError}</p> : <p className="text-[9px] leading-5 text-[#9891aa]">{saving ? "Saving changes…" : "Changes save automatically. Creator-added links are unverified. Embeds depend on the post being public and embedding being enabled."}</p>}</div>
    </div>
  </ModalShell>
}

function EditorModal({
  editor,
  socialPlatform,
  identity,
  setIdentity,
  about,
  setAbout,
  socials,
  setSocials,
  user,
  photoInput,
  onPhotoFile,
  onRemovePhoto,
  photoBusy,
  saving,
  onClose,
  onSave,
}: {
  editor: Exclude<Editor, null>
  socialPlatform: Platform
  identity: { firstName: string; lastName: string }
  setIdentity: (value: { firstName: string; lastName: string }) => void
  about: { niche: string; bio: string; contentStyle: string; languages: string; birthday: string; birthdayVisible: boolean }
  setAbout: (value: { niche: string; bio: string; contentStyle: string; languages: string; birthday: string; birthdayVisible: boolean }) => void
  socials: Record<Platform, SocialEditorAccount>
  setSocials: (value: Record<Platform, SocialEditorAccount>) => void
  user: any
  photoInput: RefObject<HTMLInputElement | null>
  onPhotoFile: (file?: File) => void
  onRemovePhoto: () => void
  photoBusy: boolean
  saving: boolean
  onClose: () => void
  onSave: (event: FormEvent) => void
}) {
  const hasSocialAccount = Boolean(socials[socialPlatform].handle.trim())
  const titles: Record<Exclude<Editor, null>, { title: string; subtitle: string }> = {
    identity: { title: "Edit creator name", subtitle: "This is the name brands see on your public page." },
    about: { title: "Edit About", subtitle: "Add a clear introduction and choose the details brands should know about you." },
    socials: { title: `${hasSocialAccount ? "Edit" : "Add"} ${platformLabel(socialPlatform)} account`, subtitle: "Enter your handle and audience details manually. Direct account connections are coming soon." },
    photo: { title: "Edit profile photo", subtitle: "Your photo appears on your public creator profile." },
  }
  const config = titles[editor]
  const isPhoto = editor === "photo"
  return (
    <ModalShell title={config.title} subtitle={config.subtitle} size="lg" onClose={onClose} footer={!isPhoto ? <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="h-10 rounded-full border border-[#e6e8ec] px-4 text-xs font-bold text-[#64748b]">Cancel</button><button type="submit" form="creator-profile-editor" disabled={saving} className="inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white disabled:opacity-50">{saving ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />} Save changes</button></div> : undefined}>
      {isPhoto
        ? <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain"><EditorContent editor={editor} socialPlatform={socialPlatform} identity={identity} setIdentity={setIdentity} about={about} setAbout={setAbout} socials={socials} setSocials={setSocials} user={user} photoInput={photoInput} onPhotoFile={onPhotoFile} onRemovePhoto={onRemovePhoto} photoBusy={photoBusy} /></div>
        : <form id="creator-profile-editor" onSubmit={onSave} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" onKeyDown={(event) => { if (event.key === "Enter" && editor !== "socials") { const target = event.target as HTMLElement; if (target.tagName !== "TEXTAREA") event.preventDefault() } }}><EditorContent editor={editor} socialPlatform={socialPlatform} identity={identity} setIdentity={setIdentity} about={about} setAbout={setAbout} socials={socials} setSocials={setSocials} user={user} photoInput={photoInput} onPhotoFile={onPhotoFile} onRemovePhoto={onRemovePhoto} photoBusy={photoBusy} /></form>}
    </ModalShell>
  )
}

export function CreatorProfileOwnerView({ onSaved, onManageAddresses, managedCreatorId, showIdentityHero = false, showBannerEditPin = true, showIdentityNameEdit = true, showPublishedBadge = true, lowerIdentityDetails = false }: { onSaved?: (user: any) => void; onManageAddresses?: () => void; managedCreatorId?: string; showIdentityHero?: boolean; showBannerEditPin?: boolean; showIdentityNameEdit?: boolean; showPublishedBadge?: boolean; lowerIdentityDetails?: boolean }) {
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<CreatorView | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [socialBusyPlatform, setSocialBusyPlatform] = useState<Platform | null>(null)
  const [editor, setEditor] = useState<Editor>(null)
  const [featuredWorkEditorOpen, setFeaturedWorkEditorOpen] = useState(false)
  const [featuredWorkSaving, setFeaturedWorkSaving] = useState(false)
  const [socialEditorPlatform, setSocialEditorPlatform] = useState<Platform>("instagram")
  const [arrangingSocials, setArrangingSocials] = useState(false)
  const [socialOrderBusy, setSocialOrderBusy] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [identity, setIdentity] = useState({ firstName: "", lastName: "" })
  const [about, setAbout] = useState({ niche: "", bio: "", contentStyle: "", languages: "", birthday: "", birthdayVisible: false })
  const [socials, setSocials] = useState<Record<Platform, SocialEditorAccount>>({
    instagram: { handle: "", followers: "", avgViews: "", engagementRate: "", topCountry: "", ageRange: "", genderSplit: "", bio: "" },
    tiktok: { handle: "", followers: "", avgViews: "", engagementRate: "", topCountry: "", ageRange: "", genderSplit: "", bio: "" },
    youtube: { handle: "", followers: "", avgViews: "", engagementRate: "", topCountry: "", ageRange: "", genderSplit: "", bio: "" },
  })
  const [photoVersion, setPhotoVersion] = useState(Date.now())
  const photoInput = useRef<HTMLInputElement>(null)

  async function load() {
    setLoading(true)
    try {
      const fresh = managedCreatorId
        ? (await getTalentManagedCreatorProfile(managedCreatorId)).account
        : await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
      if (!fresh) throw new Error("Could not load your creator profile")
      setUser(fresh)
      setProfile(fromOwner(fresh))
      onSaved?.(fresh)
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not load your creator profile." })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("social")) void load()
  }, [managedCreatorId])

  useEffect(() => {
    const refreshAfterManagerWrite = () => { void load() }
    window.addEventListener("wecollably:creator-profile-updated", refreshAfterManagerWrite)
    return () => window.removeEventListener("wecollably:creator-profile-updated", refreshAfterManagerWrite)
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const status = params.get("social")
    if (!status) return
    const platform = params.get("platform")
    if (status === "connected") {
      setToast({ type: "success", message: `${platformLabel((platform as Platform) || "instagram")} connected. Official account data is now verified.` })
      void load()
    } else {
      const reason = params.get("reason")
      setToast({ type: "error", message: reason ? `Could not connect ${platform || "social account"}: ${reason.replaceAll("_", " ")}` : "Could not connect the social account. Please try again." })
    }
    params.delete("social")
    params.delete("platform")
    params.delete("reason")
    const query = params.toString()
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`)
    // load is deliberately invoked only for a successful OAuth callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function openEditor(kind: Exclude<Editor, null>, platform: Platform = "instagram") {
    if (!user || !profile) return
    const cp = user.creatorProfile || {}
    const raw = user.socialAccounts || {}
    setIdentity({ firstName: String(user.firstName || ""), lastName: String(user.lastName || "") })
    setSocialEditorPlatform(platform)
    setAbout({ niche: String(cp.niche || ""), bio: String(cp.bio || ""), contentStyle: String(cp.contentStyle || ""), languages: Array.isArray(cp.languages) ? cp.languages.join(", ") : "", birthday: String(user.birthday || ""), birthdayVisible: user.publicProfile?.showBirthday === true })
    setSocials({
      instagram: { handle: String(raw.instagram?.handle || ""), followers: String(raw.instagram?.followers || ""), avgViews: String(raw.instagram?.avgViews || ""), engagementRate: String(raw.instagram?.engagementRate || ""), topCountry: String(raw.instagram?.topCountry || ""), ageRange: String(raw.instagram?.ageRange || ""), genderSplit: String(raw.instagram?.genderSplit || ""), bio: String(raw.instagram?.bio || "") },
      tiktok: { handle: String(raw.tiktok?.handle || ""), followers: String(raw.tiktok?.followers || ""), avgViews: String(raw.tiktok?.avgViews || ""), engagementRate: String(raw.tiktok?.engagementRate || ""), topCountry: String(raw.tiktok?.topCountry || ""), ageRange: String(raw.tiktok?.ageRange || ""), genderSplit: String(raw.tiktok?.genderSplit || ""), bio: String(raw.tiktok?.bio || "") },
      youtube: { handle: String(raw.youtube?.handle || ""), followers: String(raw.youtube?.followers || ""), avgViews: String(raw.youtube?.avgViews || ""), engagementRate: String(raw.youtube?.engagementRate || ""), topCountry: String(raw.youtube?.topCountry || ""), ageRange: String(raw.youtube?.ageRange || ""), genderSplit: String(raw.youtube?.genderSplit || ""), bio: String(raw.youtube?.bio || "") },
    })
    setEditor(kind)
  }

  async function updateProfile(patch: Record<string, unknown>) {
    setSaving(true)
    try {
      const updated = managedCreatorId
        ? (await updateTalentManagedCreatorProfile(managedCreatorId, patch)).account
        : await saveProfile(patch)
      if (!updated) throw new Error("Profile update did not return the saved account")
      setUser(updated)
      setProfile(fromOwner(updated))
      onSaved?.(updated)
      setEditor(null)
      setToast({ type: "success", message: "Profile updated." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not save profile changes." })
    } finally {
      setSaving(false)
    }
  }

  async function saveFeaturedWork(settings: CreatorFeaturedWorkSettings): Promise<CreatorFeaturedWorkSettings | null> {
    setFeaturedWorkSaving(true)
    try {
      const patch = { creatorProfile: {
        featuredWork: settings.items.map(({ url, caption, visible }) => ({ url, caption, visible })),
        featuredWorkPlatformOrder: settings.platformOrder,
        featuredWorkPlatformVisibility: settings.platformVisibility,
      } }
      const updated = managedCreatorId
        ? (await updateTalentManagedCreatorProfile(managedCreatorId, patch)).account
        : await saveProfile(patch)
      if (!updated) throw new Error("Featured work was not saved")
      setUser(updated)
      const updatedProfile = fromOwner(updated)
      setProfile(updatedProfile)
      onSaved?.(updated)
      return {
        items: updatedProfile.featuredWork,
        platformOrder: updatedProfile.featuredWorkPlatformOrder,
        platformVisibility: updatedProfile.featuredWorkPlatformVisibility,
      }
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not save featured work." })
      return null
    } finally {
      setFeaturedWorkSaving(false)
    }
  }

  async function moveSocial(platform: Platform, direction: -1 | 1) {
    if (!profile || socialOrderBusy) return
    const order = normalizeSocialOrder(profile.socialOrder)
    const currentIndex = order.indexOf(platform)
    const targetIndex = currentIndex + direction
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= order.length) return
    const next = [...order]
    ;[next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]]
    setSocialOrderBusy(true)
    try {
      const updated = managedCreatorId
        ? (await updateTalentManagedCreatorProfile(managedCreatorId, { publicProfile: { socialOrder: next } })).account
        : await saveProfile({ publicProfile: { socialOrder: next } })
      if (!updated) throw new Error("Could not save the social account order.")
      setUser(updated)
      setProfile(fromOwner(updated))
      onSaved?.(updated)
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not save the social account order." })
    } finally {
      setSocialOrderBusy(false)
    }
  }

  function visibilityField(platform: Platform) {
    return platform === "instagram" ? "showInstagram" : platform === "tiktok" ? "showTikTok" : "showYouTube"
  }

  async function toggleSocialVisibility(platform: Platform) {
    const field = visibilityField(platform)
    const platforms: Platform[] = ["instagram", "tiktok", "youtube"]
    const flags: Record<Platform, string> = { instagram: "showInstagram", tiktok: "showTikTok", youtube: "showYouTube" }
    const configured = user?.publicProfile?.socialVisibilityConfigured === true
    const visibility: Record<string, boolean> = { socialVisibilityConfigured: true }
    for (const key of platforms) {
      const flag = flags[key]
      visibility[flag] = configured
        ? user?.publicProfile?.[flag] === true
        : Boolean(user?.socialAccounts?.[key]?.handle)
    }
    visibility[field] = !visibility[field]
    await updateProfile({ publicProfile: visibility })
  }

  async function connectSocial(platform: Platform) {
    if (socialBusyPlatform) return
    setSocialBusyPlatform(platform)
    try {
      const url = await getSocialConnectUrl(platform)
      window.location.assign(url)
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || `Could not connect ${platformLabel(platform)}.` })
      setSocialBusyPlatform(null)
    }
  }

  async function refreshSocial(platform: Platform) {
    if (socialBusyPlatform) return
    setSocialBusyPlatform(platform)
    try {
      await syncSocialAccount(platform)
      const fresh = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
      if (!fresh) throw new Error("Social data refreshed, but your profile could not reload.")
      setUser(fresh)
      setProfile(fromOwner(fresh))
      onSaved?.(fresh)
      setToast({ type: "success", message: `${platformLabel(platform)} data refreshed from the official account.` })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || `Could not refresh ${platformLabel(platform)} data.` })
    } finally {
      setSocialBusyPlatform(null)
    }
  }

  async function saveEditor(event: FormEvent) {
    event.preventDefault()
    if (!editor) return
    if (editor === "identity") return updateProfile({ firstName: identity.firstName.trim(), lastName: identity.lastName.trim() })
    if (editor === "about") return updateProfile({ birthday: about.birthday, publicProfile: { showBirthday: about.birthdayVisible }, creatorProfile: { niche: about.niche.trim(), bio: about.bio.trim(), contentStyle: about.contentStyle.trim(), languages: about.languages.split(",").map((value) => value.trim()).filter(Boolean) } })
    if (editor === "socials") return updateProfile({ socialAccounts: { [socialEditorPlatform]: socials[socialEditorPlatform] } })
  }

  async function handlePhotoFile(file?: File) {
    if (!file) return
    setPhotoBusy(true)
    try {
      const normalizedPhoto = await normalizeCreatorProfilePhoto(file)
      const managedUpload = managedCreatorId ? await uploadTalentManagedCreatorProfilePhoto(managedCreatorId, normalizedPhoto) : null
      const uploaded = managedUpload ? { photoUrl: managedUpload.account.profilePhotoUrl } : await uploadMyCreatorProfilePhoto(normalizedPhoto)
      if (!uploaded.photoUrl) throw new Error("Photo uploaded, but the server did not return its image URL.")
      // The upload response carries the fresh versioned URL. Keep it as the
      // source of truth immediately instead of replacing it with a possibly
      // stale follow-up /me response.
      const updated = managedUpload?.account || { ...(user || {}), profilePhotoUrl: uploaded.photoUrl, profilePhotoMime: "image/webp" }
      setUser(updated)
      setProfile({ ...fromOwner(updated), photoUrl: assetUrl(uploaded.photoUrl) })
      onSaved?.(updated)
      setPhotoVersion(Date.now())
      setEditor(null)
      setToast({ type: "success", message: "Profile photo updated." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not upload profile photo." })
    } finally {
      setPhotoBusy(false)
      if (photoInput.current) photoInput.current.value = ""
    }
  }

  async function removePhoto() {
    setPhotoBusy(true)
    try {
      const managedDelete = managedCreatorId ? await deleteTalentManagedCreatorProfilePhoto(managedCreatorId) : null
      if (!managedDelete) await deleteMyCreatorProfilePhoto()
      const updated = managedDelete?.account || { ...(user || {}), profilePhotoUrl: null, profilePhotoMime: null }
      setUser(updated)
      setProfile({ ...fromOwner(updated), photoUrl: null })
      onSaved?.(updated)
      setPhotoVersion(Date.now())
      setEditor(null)
      setToast({ type: "success", message: "Profile photo removed." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not remove profile photo." })
    } finally {
      setPhotoBusy(false)
    }
  }

  const photoUrl = profile?.photoUrl ? `${profile.photoUrl}${profile.photoUrl.includes("?") ? "&" : "?"}refresh=${photoVersion}` : null

  return (
    <div className="mt-4">
      {loading || !profile ? (
        <div className="rounded-3xl border border-[#e7e2f1] bg-white p-10 text-center text-sm text-[#716a88]"><LoaderCircle size={19} className="mx-auto mb-3 animate-spin text-[#6f62a2]" />Loading your profile…</div>
      ) : (
        <CreatorProfileCanvas
          profile={{ ...profile, photoUrl }}
          owner
          onEdit={(kind, platform) => openEditor(kind, platform)}
          onManageAddresses={onManageAddresses}
          arrangingSocials={arrangingSocials}
          onToggleArrangeSocials={() => setArrangingSocials((value) => !value)}
          onMoveSocial={(platform, direction) => void moveSocial(platform, direction)}
          visibleSocials={{
            instagram: user?.publicProfile?.socialVisibilityConfigured === true ? user?.publicProfile?.showInstagram === true : Boolean(user?.socialAccounts?.instagram?.handle),
            tiktok: user?.publicProfile?.socialVisibilityConfigured === true ? user?.publicProfile?.showTikTok === true : Boolean(user?.socialAccounts?.tiktok?.handle),
            youtube: user?.publicProfile?.socialVisibilityConfigured === true ? user?.publicProfile?.showYouTube === true : Boolean(user?.socialAccounts?.youtube?.handle),
          }}
          socialBusyPlatform={socialBusyPlatform}
          onToggleSocialVisibility={(platform) => void toggleSocialVisibility(platform)}
          onEditFeaturedWork={() => setFeaturedWorkEditorOpen(true)}
          contactEmail={user?.username ? `${String(user.username).toLowerCase()}@${CREATOR_PLATFORM_EMAIL_DOMAIN}` : ""}
          onConnectSocial={(platform) => void connectSocial(platform)}
          onSyncSocial={(platform) => void refreshSocial(platform)}
          showIdentityHero={showIdentityHero}
          showBannerEditPin={showBannerEditPin}
          showIdentityNameEdit={showIdentityNameEdit}
          showPublishedBadge={showPublishedBadge}
          lowerIdentityDetails={lowerIdentityDetails}
        />
      )}

      {editor && (
        <EditorModal
          editor={editor}
          socialPlatform={socialEditorPlatform}
          identity={identity} setIdentity={setIdentity}
          about={about} setAbout={setAbout}
          socials={socials} setSocials={setSocials}
          user={user}
          photoInput={photoInput}
          onPhotoFile={(file) => void handlePhotoFile(file)}
          onRemovePhoto={() => void removePhoto()}
          photoBusy={photoBusy}
          saving={saving}
          onClose={() => !saving && !photoBusy && setEditor(null)}
          onSave={(event) => void saveEditor(event)}
        />
      )}
      {featuredWorkEditorOpen && profile && <FeaturedWorkEditorModal
        initialItems={profile.featuredWork}
        initialPlatformOrder={profile.featuredWorkPlatformOrder}
        initialPlatformVisibility={profile.featuredWorkPlatformVisibility}
        saving={featuredWorkSaving}
        onClose={() => !featuredWorkSaving && setFeaturedWorkEditorOpen(false)}
        onSave={saveFeaturedWork}
      />}
      {toast && <Toast open type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
    </div>
  )
}

export default function PublicCreatorProfilePage() {
  const { slug = "" } = useParams()
  const [profile, setProfile] = useState<PublicCreatorProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setMissing(false)
    getPublicCreatorProfile(slug)
      .then((data) => { if (active) setProfile(data) })
      .catch(() => { if (active) setMissing(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [slug])

  return (
    <main className="app-canvas min-h-screen py-8 sm:py-12">
      {loading ? <div className="mx-auto max-w-5xl px-4 sm:px-7"><div className="rounded-3xl border border-[#e7e2f1] bg-white p-10 text-center text-sm text-[#716a88]"><LoaderCircle size={19} className="mx-auto mb-3 animate-spin text-[#6f62a2]" />Loading creator profile…</div></div>
        : missing || !profile ? <div className="mx-auto max-w-lg px-4 text-center"><div className="rounded-[28px] border border-[#e7e2f1] bg-white px-7 py-10 shadow-sm"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f3effb] text-[#7163a3]"><UserRound size={25} /></span><h1 className="mt-4 text-xl font-bold text-[#2f2b54]">Profile unavailable</h1><p className="mt-2 text-sm leading-6 text-[#77718f]">This creator page may be private or the link may no longer be active.</p><Link to="/" className="mt-5 inline-flex h-10 items-center rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white">Explore WeCollably™</Link></div></div>
        : <CreatorProfilePreview profile={profile} />}
    </main>
  )
}
