import { useState } from "react"
import { ArrowUpRight, Instagram, Mail, MapPin, Music2, Sparkles, X, Youtube, type LucideIcon } from "lucide-react"
import WeCollabVerifiedBadge from "./WeCollabVerifiedBadge"
import CreatorProfileBannerArtwork from "./CreatorProfileBannerArtwork"
import CreatorTierBannerEffects from "./CreatorTierBannerEffects"
import ModalShell from "./ModalShell"
import { CREATOR_PROFILE_BANNERS, creatorProfileBannerMotionClass, creatorProfileBannerMotionStyle } from "../lib/creatorProfileThemes"
import { toPublicUrl, type PublicCreatorProfile } from "../lib/api"

export type CreatorDirectoryPlatform = "instagram" | "tiktok" | "youtube"
export type CreatorMetricKey = "audience" | "avgViews" | "engagementRate" | "mediaCount" | "avgLikes" | "avgComments"
export type CreatorHighlightKey = `${CreatorDirectoryPlatform}:${CreatorMetricKey}`

export const CREATOR_DIRECTORY_PLATFORMS: Record<CreatorDirectoryPlatform, { label: string; icon: LucideIcon }> = {
  instagram: { label: "Instagram", icon: Instagram },
  tiktok: { label: "TikTok", icon: Music2 },
  youtube: { label: "YouTube", icon: Youtube },
}
export const CREATOR_DIRECTORY_PLATFORM_ORDER: CreatorDirectoryPlatform[] = ["instagram", "tiktok", "youtube"]
export const CREATOR_HIGHLIGHT_LIMIT = 6
export const CREATOR_HIGHLIGHT_STORAGE_KEY = "business-creator-card-highlights-v2"
export const DEFAULT_CREATOR_HIGHLIGHTS: CreatorHighlightKey[] = ["instagram:audience", "tiktok:avgViews", "instagram:engagementRate"]
export const CREATOR_HIGHLIGHT_METRICS: Array<{ key: CreatorMetricKey; label: string; description: string }> = [
  { key: "audience", label: "Audience size", description: "Followers or subscribers" },
  { key: "avgViews", label: "Average views", description: "Average views per post or video" },
  { key: "engagementRate", label: "Engagement rate", description: "Engagement on this platform" },
  { key: "mediaCount", label: "Posts / videos", description: "Published content count" },
  { key: "avgLikes", label: "Average likes", description: "Average likes per post or video" },
  { key: "avgComments", label: "Average comments", description: "Average comments per post or video" },
]

const PLATFORM_METRIC_COPY: Record<CreatorDirectoryPlatform, Partial<Record<CreatorMetricKey, { label: string; description: string }>>> = {
  instagram: {
    audience: { label: "Followers", description: "Instagram followers" },
    avgViews: { label: "Average views", description: "Average views per Reel" },
    mediaCount: { label: "Posts", description: "Published Instagram posts" },
  },
  tiktok: {
    audience: { label: "Followers", description: "TikTok followers" },
    avgViews: { label: "Average views", description: "Average views per video" },
    mediaCount: { label: "Videos", description: "Published TikTok videos" },
  },
  youtube: {
    audience: { label: "Subscribers", description: "YouTube subscribers" },
    avgViews: { label: "Average views", description: "Average views per video" },
    mediaCount: { label: "Videos", description: "Published YouTube videos" },
  },
}

export function getCreatorHighlightMetric(platform: CreatorDirectoryPlatform, key: CreatorMetricKey) {
  const metric = CREATOR_HIGHLIGHT_METRICS.find((item) => item.key === key)!
  return { ...metric, ...PLATFORM_METRIC_COPY[platform][key] }
}

export function readCreatorCardHighlights(storageKey = CREATOR_HIGHLIGHT_STORAGE_KEY): CreatorHighlightKey[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null")
    if (!Array.isArray(saved)) return DEFAULT_CREATOR_HIGHLIGHTS
    const allowed = new Set(CREATOR_DIRECTORY_PLATFORM_ORDER.flatMap((platform) => CREATOR_HIGHLIGHT_METRICS.map((metric) => `${platform}:${metric.key}`)))
    return saved.filter((value): value is CreatorHighlightKey => allowed.has(value)).slice(0, CREATOR_HIGHLIGHT_LIMIT)
  } catch {
    return DEFAULT_CREATOR_HIGHLIGHTS
  }
}

function highlightGridSpan(count: number, index: number) {
  if (count === 1) return "col-span-6"
  if (count === 2 || count === 4) return "col-span-3"
  if (count === 5 && index < 2) return "col-span-3"
  return "col-span-2"
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value || 0)
}

type CreatorSocialCard = {
  platform: CreatorDirectoryPlatform
  account: NonNullable<PublicCreatorProfile["socialAccounts"][CreatorDirectoryPlatform]>
}

function highlightValue(socials: CreatorSocialCard[], key: CreatorHighlightKey) {
  const [platform, metricKey] = key.split(":") as [CreatorDirectoryPlatform, CreatorMetricKey]
  const item = socials.find((social) => social.platform === platform)
  if (!item) return { value: "—", platform: CREATOR_DIRECTORY_PLATFORMS[platform].label, configured: false, verified: false }
  const field = metricKey === "audience" ? "followers" : metricKey
  const raw = Number(item.account[field])
  if (!Number.isFinite(raw) || raw <= 0) return { value: "—", platform: CREATOR_DIRECTORY_PLATFORMS[platform].label, configured: false, verified: false }
  return {
    value: metricKey === "engagementRate" ? raw.toFixed(1) + "%" : compactNumber(raw),
    platform: CREATOR_DIRECTORY_PLATFORMS[platform].label,
    configured: true,
    // The public profile serializer sets `verified` only for a connected
    // social account. Manually entered metrics never receive this seal.
    verified: item.account.verified === true,
  }
}

export function CreatorDirectoryCard({
  creator,
  highlights,
  onSelect,
  onContact,
  canContact = false,
  previewOnly = false,
}: {
  creator: PublicCreatorProfile
  highlights: CreatorHighlightKey[]
  onSelect: (creator: PublicCreatorProfile) => void
  onContact: (creator: PublicCreatorProfile) => void
  canContact?: boolean
  previewOnly?: boolean
}) {
  const socials = CREATOR_DIRECTORY_PLATFORM_ORDER
    .map((platform) => ({ platform, account: creator.socialAccounts[platform] }))
    .filter((item): item is CreatorSocialCard => Boolean(item.account?.handle))
  const location = creator.location || creator.addresses
    .map((address) => [address.city, address.country].filter(Boolean).join(", "))
    .filter(Boolean)
    .join(" · ")
  const allNiches = creator.niche.split(/[,;]/).map((value) => value.trim()).filter(Boolean)
  const niches = allNiches.slice(0, 2)
  const bio = creator.bio.trim() || creator.contentStyle.trim()
  const banner = CREATOR_PROFILE_BANNERS.find((option) => option.id === creator.bannerTheme) || CREATOR_PROFILE_BANNERS[0]
  const initials = creator.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "C"
  const contactDisabled = !previewOnly && (!canContact || (!creator.platformEmail && !import.meta.env.DEV))
  const contactTitle = previewOnly ? "Preview only — no email will be sent" : !creator.platformEmail && !import.meta.env.DEV ? "Creator contact address unavailable" : !canContact ? "No mailbox has Send permission" : `Contact ${creator.name}`

  return <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#e6e2ec] bg-white shadow-[0_2px_12px_rgba(47,43,84,0.035)] transition duration-200 hover:-translate-y-0.5 hover:border-[#cfc6e2] hover:shadow-[0_10px_26px_rgba(47,43,84,0.1)]">
    <button type="button" onClick={() => onSelect(creator)} aria-label={`View ${creator.name}'s creator profile`} aria-haspopup="dialog" className="group flex min-w-0 flex-1 flex-col text-left">
      <div style={creatorProfileBannerMotionStyle(banner.id)} className={["relative h-[92px] overflow-hidden", banner.gradient, creatorProfileBannerMotionClass(banner.id)].join(" ")}>
        <CreatorProfileBannerArtwork theme={banner.id} />
        <CreatorTierBannerEffects theme={banner.id} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col px-4 pb-4">
        <div className="relative -mt-[26px] flex min-w-0 items-end gap-3">
          <div className="relative z-10 flex h-[78px] w-[78px] shrink-0 items-center justify-center overflow-hidden rounded-[22px] border-4 border-white bg-gradient-to-br from-[#f3bf3f] via-[#bf2d99] to-[#5e51a8] text-lg font-black text-white shadow-md">
            {creator.photoUrl ? <img src={toPublicUrl(creator.photoUrl)} alt="" loading="lazy" className="h-full w-full object-cover" /> : initials}
          </div>
          <div className="min-w-0 flex-1 pb-0.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <h2 className="truncate text-[16px] font-extrabold leading-5 text-[#2f2b54]">{creator.name}</h2>
              {creator.isTalent && <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#e3d2f0] bg-[#faf5ff] px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wide text-[#76518f]"><Sparkles size={9} className="text-[#b05ba2]" /> Talent</span>}
            </div>
            {allNiches.length > 0 && <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1">{niches.map((niche) => <span key={niche} className="max-w-full truncate rounded-full bg-[#f3effb] px-2 py-0.5 text-[9px] font-bold text-[#66558f]">{niche}</span>)}{allNiches.length > niches.length && <span className="text-[9px] font-semibold text-[#9690a4]">+{allNiches.length - niches.length}</span>}</div>}
            {location && <p className="mt-1 flex min-w-0 items-center gap-1 truncate text-[10px] font-medium text-[#89839a]"><MapPin size={10} className="shrink-0" /><span className="truncate">{location}</span></p>}
          </div>
        </div>
        {bio && <p className="mt-3 min-h-[60px] text-[12px] leading-5 text-[#77718f]" style={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{bio}</p>}
        {highlights.length > 0 && <div className="mt-5 rounded-xl border border-[#efecf3] bg-[#fcfbfd] p-2.5 pt-3">
          <div className="mb-2 flex items-center justify-between gap-2"><span className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[#9690a4]">Highlights</span>{import.meta.env.DEV && <span className="text-[9px] font-semibold text-[#aaa4b8]">Development sample</span>}</div>
          <div className="grid grid-cols-6 gap-2">{highlights.map((key, index) => {
            const [platform, metricKey] = key.split(":") as [CreatorDirectoryPlatform, CreatorMetricKey]
            const option = getCreatorHighlightMetric(platform, metricKey)
            const metric = highlightValue(socials, key)
            const sourceLabel = metric.verified ? " · Verified connected account" : " · Manually entered or unverified"
            return <div key={key} className={`relative min-w-0 rounded-xl border border-[#efecf3] bg-[#fcfbfd] px-2.5 pb-2.5 pt-4 ${highlightGridSpan(highlights.length, index)}`} title={`${CREATOR_DIRECTORY_PLATFORMS[platform].label} · ${option.label}: ${metric.configured ? metric.value : "Not configured"}${metric.configured ? sourceLabel : ""}`} aria-label={`${CREATOR_DIRECTORY_PLATFORMS[platform].label} ${option.label}: ${metric.configured ? metric.value : "not configured"}${metric.verified ? ", from verified connected account" : ""}`}>
              {metric.configured && metric.verified && <span className="absolute -left-1.5 -top-1.5 z-10 grid h-5 w-5 place-items-center rounded-full border border-white bg-white shadow-sm ring-2 ring-[#fcfbfd]"><WeCollabVerifiedBadge iconOnly size={13} title={`${option.label} confirmed through a WeCollab-verified ${metric.platform} account`} /></span>}
              <div className="truncate text-[10px] font-bold leading-4 text-[#9690a4]">{option.label}</div>
              <div className="mt-1 flex min-w-0 items-center gap-1">
                <span className={`min-w-0 truncate text-[17px] font-black leading-5 tabular-nums ${metric.configured ? "text-[#383254]" : "text-[#aaa4b8]"}`}>{metric.value}</span>
              </div>
              <div className="mt-0.5 truncate text-[10px] font-semibold text-[#8a7db5]">{metric.platform}</div>
            </div>
          })}</div>
        </div>}
        {socials.length === 0 && highlights.length === 0 && <p className="mt-4 rounded-xl bg-[#fcfbfd] px-3 py-2.5 text-[11px] text-[#9690a4]">No public social metrics yet.</p>}
        <div className="mt-auto flex items-center justify-between border-t border-[#f0edf5] pt-3 text-[11px] font-bold text-[#5e51a8]" style={{ marginTop: highlights.length || bio || niches.length ? "14px" : "auto" }}><span>View profile</span><ArrowUpRight size={15} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></div>
      </div>
    </button>
    <div className="border-t border-[#f0edf5] px-4 py-3">
      <button type="button" onClick={() => onContact(creator)} disabled={contactDisabled} title={contactTitle} className={`inline-flex h-9 w-full items-center justify-center gap-2 rounded-full gradient-brand px-4 text-[11px] font-bold text-white transition hover:brightness-105 ${contactDisabled ? "cursor-not-allowed bg-[#efedf3] bg-none text-[#9b95a7]" : ""}`}><Mail size={13} /> Contact creator</button>
    </div>
  </article>
}

export function CreatorHighlightsDialog({ open, value, onChange, onClose, onReset }: {
  open: boolean
  value: CreatorHighlightKey[]
  onChange: (value: CreatorHighlightKey[]) => void
  onClose: () => void
  onReset: () => void
}) {
  const [activePlatform, setActivePlatform] = useState<CreatorDirectoryPlatform>("instagram")
  if (!open) return null
  const toggle = (key: CreatorHighlightKey) => {
    if (value.includes(key)) onChange(value.filter((item) => item !== key))
    else if (value.length < CREATOR_HIGHLIGHT_LIMIT) onChange([...value, key])
  }
  return <ModalShell icon={<Sparkles size={16} className="text-[#5e51a8]" />} title="Card highlights" titleId="creator-highlights-title" subtitle="Choose up to six metrics across Instagram, TikTok, and YouTube." size="lg" className="max-h-[92dvh]" onClose={onClose} footer={<div className="flex items-center justify-between gap-3"><button type="button" onClick={onReset} className="h-9 rounded-lg px-3 text-[11px] font-semibold text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]">Reset defaults</button><button type="button" onClick={onClose} className="h-9 rounded-lg gradient-brand px-5 text-[11px] font-bold text-white shadow-sm">Done</button></div>}>
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
      <div className="mb-4 grid grid-cols-3 gap-2 md:hidden" role="tablist" aria-label="Select social platform">{CREATOR_DIRECTORY_PLATFORM_ORDER.map((platform) => {
        const Icon = CREATOR_DIRECTORY_PLATFORMS[platform].icon
        const active = activePlatform === platform
        const selectedCount = value.filter((key) => key.startsWith(platform + ":")).length
        return <button key={platform} type="button" role="tab" aria-selected={active} onClick={() => setActivePlatform(platform)} className={`relative inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-2 text-[10px] font-bold transition ${active ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}><Icon size={13} />{CREATOR_DIRECTORY_PLATFORMS[platform].label}{selectedCount > 0 && <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[8px] font-black text-white">{selectedCount}</span>}</button>
      })}</div>
      {value.length > 0 && <div className="mb-4 flex flex-wrap gap-1.5" aria-label="Currently selected highlights">{value.map((key) => {
        const [platform, metricKey] = key.split(":") as [CreatorDirectoryPlatform, CreatorMetricKey]
        const metric = getCreatorHighlightMetric(platform, metricKey)
        return <button key={key} type="button" onClick={() => toggle(key)} title="Remove highlight" className="inline-flex items-center gap-1 rounded-full border border-[#e6e2ec] bg-[#f8f7fb] px-2.5 py-1 text-[9px] font-semibold text-[#514a68]"><span>{CREATOR_DIRECTORY_PLATFORMS[platform].label}</span><span>·</span><span>{metric.label}</span><X size={10} /></button>
      })}</div>}
      <div className="space-y-2 md:hidden" role="tabpanel" aria-label={`${CREATOR_DIRECTORY_PLATFORMS[activePlatform].label} metrics`}>{CREATOR_HIGHLIGHT_METRICS.map((baseMetric) => {
        const metric = getCreatorHighlightMetric(activePlatform, baseMetric.key)
        const key = `${activePlatform}:${baseMetric.key}` as CreatorHighlightKey
        const selected = value.includes(key)
        const disabled = !selected && value.length >= CREATOR_HIGHLIGHT_LIMIT
        return <label key={key} className={`flex min-h-[62px] items-center gap-3 rounded-xl border px-3 py-2.5 transition ${selected ? "border-[#c7afe5] bg-[#f6f2fc]" : "border-[#e6e8ec] bg-white hover:bg-[#fafbfc]"} ${disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"}`}><input type="checkbox" checked={selected} disabled={disabled} onChange={() => toggle(key)} className="h-5 w-5 shrink-0 cursor-pointer accent-[#5e51a8] disabled:cursor-not-allowed" /><span className="min-w-0 flex-1"><span className="block text-[11px] font-bold text-[#2f2b54]">{metric.label}</span><span className="mt-0.5 block text-[9px] leading-4 text-[#64748b]">{metric.description}</span></span></label>
      })}</div>
      <div className="hidden gap-3 md:grid md:grid-cols-3" aria-label="Highlights by platform">{CREATOR_DIRECTORY_PLATFORM_ORDER.map((platform) => {
        const Icon = CREATOR_DIRECTORY_PLATFORMS[platform].icon
        const selectedCount = value.filter((key) => key.startsWith(platform + ":")).length
        return <section key={platform} className="min-w-0 rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-3" aria-label={`${CREATOR_DIRECTORY_PLATFORMS[platform].label} highlight options`}>
          <header className="mb-2 flex items-center justify-between border-b border-[#e6e8ec] pb-2"><div className="flex items-center gap-2 text-[12px] font-extrabold text-[#2f2b54]"><Icon size={15} className="text-[#5e51a8]" />{CREATOR_DIRECTORY_PLATFORMS[platform].label}</div><span className="rounded-full bg-[#f0f2f6] px-2 py-0.5 text-[9px] font-bold text-[#64748b]">{selectedCount} selected</span></header>
          <div className="space-y-1.5">{CREATOR_HIGHLIGHT_METRICS.map((baseMetric) => {
            const metric = getCreatorHighlightMetric(platform, baseMetric.key)
            const key = `${platform}:${baseMetric.key}` as CreatorHighlightKey
            const selected = value.includes(key)
            const disabled = !selected && value.length >= CREATOR_HIGHLIGHT_LIMIT
            return <label key={key} className={`flex min-h-[49px] items-center gap-2 rounded-xl border px-2.5 py-2 transition ${selected ? "border-[#c7afe5] bg-[#f6f2fc]" : "border-[#e6e8ec] bg-white hover:bg-[#f8f7fb]"} ${disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"}`}><input type="checkbox" checked={selected} disabled={disabled} onChange={() => toggle(key)} className="h-4 w-4 shrink-0 cursor-pointer accent-[#5e51a8] disabled:cursor-not-allowed" /><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-bold text-[#2f2b54]">{metric.label}</span><span className="mt-0.5 block truncate text-[8px] leading-3 text-[#64748b]">{metric.description}</span></span></label>
          })}</div>
        </section>
      })}</div>
      <p className="mt-3 text-[9px] leading-4 text-[#64748b]">The card will show the selected value from that exact platform. Selected: {value.length} of {CREATOR_HIGHLIGHT_LIMIT}.</p>
    </div>
  </ModalShell>
}
