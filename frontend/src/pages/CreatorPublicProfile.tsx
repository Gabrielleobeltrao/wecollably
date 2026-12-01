import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react"
import { Link, useParams } from "react-router-dom"
import {
  ArrowLeft, ArrowRight, ArrowUpDown, ArrowUpRight, BadgeCheck, CalendarDays, Camera, Check, CheckCircle2, ChevronDown,
  ExternalLink, Eye, EyeOff, Globe2, Instagram, LoaderCircle, MapPin, Music2,
  Pencil, RefreshCw, Sparkles, UserRound, UsersRound, Youtube,
} from "lucide-react"
import ModalShell from "../components/ModalShell"
import Toast from "../components/Toast"
import CreatorProfileBannerArtwork from "../components/CreatorProfileBannerArtwork"
import { CREATOR_PROFILE_BANNERS, resolveCreatorProfileBanner, type CreatorProfileBannerId } from "../lib/creatorProfileThemes"
import {
  API_ORIGIN,
  deleteMyCreatorProfilePhoto,
  fetchCurrentUser,
  getPublicCreatorProfile,
  saveProfile,
  getSocialConnectUrl,
  syncSocialAccount,
  uploadMyCreatorProfilePhoto,
  type SocialPlatform,
  type PublicCreatorProfile,
} from "../lib/api"

type Platform = SocialPlatform
const DEFAULT_SOCIAL_ORDER: Platform[] = ["instagram", "tiktok", "youtube"]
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

type CreatorView = {
  slug: string
  published: boolean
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
    name: [firstName, lastName].filter(Boolean).join(" ").trim() || "Your creator profile",
    firstName,
    lastName,
    photoUrl: assetUrl(user?.profilePhotoUrl || (user?.profilePhotoMime ? "/user/me/profile-photo" : null)),
    bannerTheme: resolveCreatorProfileBanner(settings.bannerTheme, user?.plan),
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
    name: profile.name,
    firstName: profile.name,
    lastName: "",
    photoUrl: assetUrl(profile.photoUrl),
    bannerTheme: resolveCreatorProfileBanner(profile.bannerTheme),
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
  }
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

function WeCollabVerifiedBadge() {
  return (
    <span
      title="Profile data confirmed by WeCollab through an official account connection"
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#f4effb] px-1.5 py-0.5 text-[8px] font-bold text-[#5e51a8]"
    >
      <BadgeCheck size={12} strokeWidth={2.5} className="text-[#bf2d99]" />
      WeCollab Verified
    </span>
  )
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
  onConnectSocial,
  onSyncSocial,
  showIdentityHero = true,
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
  onConnectSocial?: (platform: Platform) => void
  onSyncSocial?: (platform: Platform) => void
  showIdentityHero?: boolean
}) {
  const platformKeys = normalizeSocialOrder(profile.socialOrder)
  const socials = platformKeys
    .map((platform) => [platform, profile.socialAccounts[platform]] as const)
    .filter((entry): entry is readonly [Platform, CreatorSocial] => owner || Boolean(entry[1]))
  const aboutIsEmpty = !profile.bio && !profile.niche && !profile.contentStyle && !profile.languages.length && !profile.birthday
  const hasAboutContent = Boolean(profile.bio || profile.contentStyle || profile.languages.length || profile.birthday)
  const hasCreatorDetails = Boolean(profile.location || profile.addresses.length)
  const bannerTheme = CREATOR_PROFILE_BANNERS.find((option) => option.id === profile.bannerTheme) || CREATOR_PROFILE_BANNERS[0]

  return (
    <div className={owner ? "w-full" : "mx-auto w-full max-w-5xl px-4 pb-12 sm:px-7 lg:px-10"}>
      <section className="relative overflow-hidden rounded-[30px] border border-[#e7e2f1] bg-white shadow-[0_22px_65px_rgba(47,43,84,0.10)]">
        {showIdentityHero && (
          <div className={`relative h-36 overflow-hidden sm:h-48 ${bannerTheme.gradient}`}>
            <CreatorProfileBannerArtwork theme={bannerTheme.id} />
            {owner && <EditPin label="profile details" onClick={() => onEdit("about")} className="right-5 top-5" />}
          </div>
        )}

        <div className={showIdentityHero ? "relative px-5 pb-7 sm:px-9 sm:pb-9" : "relative p-4 sm:p-6 lg:p-7"}>
          {showIdentityHero && <>
          <div className="-mt-14 flex flex-col gap-4 sm:-mt-[74px] sm:flex-row sm:items-end sm:gap-6">
            <div className="relative h-28 w-28 shrink-0 sm:h-36 sm:w-36">
              <div className="h-full w-full overflow-hidden rounded-[30px] border-[5px] border-white bg-gradient-to-br from-[#fff1cd] via-[#f5d8ee] to-[#c8bcf4] shadow-lg">
                {profile.photoUrl ? (
                  <img src={profile.photoUrl} alt={profile.name} className="h-full w-full object-cover" />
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
            <div className="min-w-0 flex-1 pb-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="break-words text-2xl font-black tracking-tight text-[#2f2b54] sm:text-4xl">{profile.name}</h1>
                    {profile.published && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-emerald-700"><Globe2 size={12} /> Public profile</span>}
                  </div>
                  {profile.niche && <p className="mt-2 text-sm font-bold text-[#8069ad] sm:text-base">{profile.niche}</p>}
                  {profile.location && <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#77718f]"><MapPin size={13} /> {profile.location}</p>}
                </div>
                {owner && <button type="button" onClick={() => onEdit("identity")} className="mt-1 hidden shrink-0 items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-3 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff] sm:inline-flex"><Pencil size={12} /> Edit name</button>}
              </div>
            </div>
          </div>

          {owner && <button type="button" onClick={() => onEdit("identity")} className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#e8e4f5] bg-white px-3 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff] sm:hidden"><Pencil size={12} /> Edit name</button>}
          </>}

          {(owner || hasAboutContent || hasCreatorDetails) && <section className={`${showIdentityHero ? "mt-7" : "mt-0"} relative min-w-0 rounded-3xl border border-[#eeeaf5] bg-[#fcfbff] p-5 sm:p-6`}>
            {owner && <EditPin label="about" onClick={() => onEdit("about")} />}
            <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><Sparkles size={13} /> About &amp; creator details</div>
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

          {(owner || socials.length > 0) && <section className="relative mt-4 rounded-3xl border border-[#eeeaf5] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8a7db5]"><UsersRound size={13} /> Social accounts</div>
                <p className="mt-1 text-xs text-[#9891aa]">Connect official accounts to confirm profile data, then choose which networks brands can see.</p>
              </div>
              {owner && <button type="button" onClick={onToggleArrangeSocials} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-[10px] font-bold transition ${arrangingSocials ? "border-[#6f62a2] bg-[#f3effb] text-[#5e51a8]" : "border-[#e8e4f5] bg-white text-[#5e51a8] hover:bg-[#f8f5ff]"}`}><ArrowUpDown size={12} /> {arrangingSocials ? "Done arranging" : "Arrange order"}</button>}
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
                              {account?.verified && <WeCollabVerifiedBadge />}
                              {account?.platformVerified && <span title="This account has the platform's verified badge" className="inline-flex items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[8px] font-bold text-sky-700"><CheckCircle2 size={10} /> Platform</span>}
                            </div>
                            {account?.handle ? <a href={platformHref(platform, account.handle)} target="_blank" rel="noreferrer" className="-mt-1 block max-w-full truncate text-[11px] font-semibold leading-3 text-[#77718f] hover:text-[#5e51a8]">@{account.handle.replace(/^@/, "")} <ExternalLink size={10} className="inline shrink-0" /></a> : <span className="-mt-1 block text-[10px] leading-3 text-[#a19ab4]">Not connected</span>}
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
                        <button type="button" onClick={() => account?.connected ? onSyncSocial?.(platform) : onConnectSocial?.(platform)} disabled={busy} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-3 text-[10px] font-bold text-white transition hover:opacity-90 disabled:opacity-55">
                          {busy ? <LoaderCircle size={12} className="animate-spin" /> : account?.connected ? <RefreshCw size={12} /> : <ExternalLink size={12} />}
                          {busy ? (account?.connected ? "Refreshing…" : "Connecting…") : account?.connected ? "Refresh verified data" : `Connect ${platformLabel(platform)}`}
                        </button>
                        {account?.connected ? <span aria-hidden="true" className="h-9 w-[102px]" /> : <button type="button" onClick={() => onEdit("socials", platform)} className="inline-flex h-9 items-center justify-center rounded-full border border-[#e8e4f5] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5ff]">Add manually</button>}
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
      </section>

      {!owner && <div className="mt-7 text-center text-xs text-[#a09ab0]">Creator profile · <Link to="/" className="font-bold text-[#6f62a2] hover:text-[#bf2d99]">WeCollably</Link></div>}
    </div>
  )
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
      {label}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="mt-1.5 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[#e6e2ef] bg-white px-3.5 py-2 text-left text-sm font-normal normal-case tracking-normal text-[#2f2b54] outline-none transition hover:border-[#cfc6e2] focus:border-[#8778bb] focus:ring-2 focus:ring-[#8778bb]/10"
      >
        <span className={`min-w-0 truncate ${value.length ? "text-[#2f2b54]" : "text-[#9891aa]"}`}>
          {value.length ? value.join(", ") : placeholder}
        </span>
        <ChevronDown size={15} className={`shrink-0 text-[#8a7db5] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-2 rounded-xl border border-[#e8e4f0] bg-[#fcfbff] p-3">
          <p className="mb-2 text-[10px] font-normal normal-case tracking-normal text-[#9891aa]">{hint}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {options.map((option) => {
              const selected = value.includes(option)
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onToggle(option)}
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

  if (editor === "identity") return <div className="grid gap-4 p-5 sm:grid-cols-2"><EditField label="First name" value={identity.firstName} onChange={(firstName) => setIdentity({ ...identity, firstName })} /><EditField label="Last name" value={identity.lastName} onChange={(lastName) => setIdentity({ ...identity, lastName })} /><p className="text-[10px] leading-5 text-[#9891aa] sm:col-span-2">This is the name shown on your public creator page. Your WeCollably email handle remains unchanged.</p></div>
  if (editor === "about") return <div className="space-y-4 p-5">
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
  if (editor === "photo") return <div className="space-y-4 p-5"><input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => onPhotoFile(event.target.files?.[0])} /><div className="rounded-2xl border border-dashed border-[#ded8eb] bg-[#fcfbff] p-6 text-center"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f1edfa] text-[#6f62a2]"><Camera size={22} /></span><p className="mt-3 text-sm font-bold text-[#2f2b54]">Profile photo</p><p className="mt-1 text-[10px] leading-5 text-[#8b849f]">Upload a JPG, PNG or WebP image up to 5 MB. WeCollably stores an optimized copy.</p><button type="button" disabled={photoBusy} onClick={() => photoInput.current?.click()} className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white disabled:opacity-50">{photoBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Camera size={14} />} Choose photo</button></div>{user?.profilePhotoMime && <button type="button" disabled={photoBusy} onClick={onRemovePhoto} className="h-10 rounded-full border border-red-200 px-4 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">Remove current photo</button>}</div>

  return <div className="space-y-4 p-5">
    <p className="text-xs leading-5 text-[#77718f]">Add profile details manually or connect the official account from its card. WeCollab-confirmed details are marked separately from a platform’s own verification badge.</p>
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
    about: { title: "Edit your introduction", subtitle: "Shape the way brands understand your content and audience." },
    socials: { title: `${hasSocialAccount ? "Edit" : "Add"} ${platformLabel(socialPlatform)} account`, subtitle: "Enter your handle and audience details. WeCollab verification appears after connecting the official account." },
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

export function CreatorProfileOwnerView({ onSaved, onManageAddresses }: { onSaved?: (user: any) => void; onManageAddresses?: () => void }) {
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<CreatorView | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [socialBusyPlatform, setSocialBusyPlatform] = useState<Platform | null>(null)
  const [editor, setEditor] = useState<Editor>(null)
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
      const fresh = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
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
      const updated = await saveProfile(patch)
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
      const updated = await saveProfile({ publicProfile: { socialOrder: next } })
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
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
      setToast({ type: "error", message: "Choose a JPG, PNG or WebP image up to 5 MB." })
      if (photoInput.current) photoInput.current.value = ""
      return
    }
    setPhotoBusy(true)
    try {
      await uploadMyCreatorProfilePhoto(file)
      const fresh = await fetchCurrentUser({ globalLoading: false })
      if (!fresh) throw new Error("Photo uploaded, but the profile could not refresh.")
      setUser(fresh)
      setProfile(fromOwner(fresh))
      onSaved?.(fresh)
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
      await deleteMyCreatorProfilePhoto()
      const fresh = await fetchCurrentUser({ globalLoading: false })
      if (!fresh) throw new Error("Photo removed, but the profile could not refresh.")
      setUser(fresh)
      setProfile(fromOwner(fresh))
      onSaved?.(fresh)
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
          onConnectSocial={(platform) => void connectSocial(platform)}
          onSyncSocial={(platform) => void refreshSocial(platform)}
          showIdentityHero={false}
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
      {toast && <Toast open type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
    </div>
  )
}

export default function PublicCreatorProfilePage() {
  const { slug = "" } = useParams()
  const [profile, setProfile] = useState<CreatorView | null>(null)
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setMissing(false)
    getPublicCreatorProfile(slug)
      .then((data) => { if (active) setProfile(fromPublic(data)) })
      .catch(() => { if (active) setMissing(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [slug])

  return (
    <main className="app-canvas min-h-screen py-8 sm:py-12">
      {loading ? <div className="mx-auto max-w-5xl px-4 sm:px-7"><div className="rounded-3xl border border-[#e7e2f1] bg-white p-10 text-center text-sm text-[#716a88]"><LoaderCircle size={19} className="mx-auto mb-3 animate-spin text-[#6f62a2]" />Loading creator profile…</div></div>
        : missing || !profile ? <div className="mx-auto max-w-lg px-4 text-center"><div className="rounded-[28px] border border-[#e7e2f1] bg-white px-7 py-10 shadow-sm"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f3effb] text-[#7163a3]"><UserRound size={25} /></span><h1 className="mt-4 text-xl font-bold text-[#2f2b54]">Profile unavailable</h1><p className="mt-2 text-sm leading-6 text-[#77718f]">This creator page may be private or the link may no longer be active.</p><Link to="/" className="mt-5 inline-flex h-10 items-center rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-5 text-xs font-bold text-white">Explore WeCollably</Link></div></div>
        : <CreatorProfileCanvas profile={profile} owner={false} onEdit={() => {}} />}
    </main>
  )
}
