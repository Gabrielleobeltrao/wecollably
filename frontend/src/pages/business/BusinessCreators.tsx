import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Filter,
  Instagram,
  LoaderCircle,
  Mail,
  MapPin,
  Music2,
  Search,
  Sparkles,
  UsersRound,
  X,
  Youtube,
  type LucideIcon,
} from "lucide-react"
import WeCollabVerifiedBadge from "../../components/WeCollabVerifiedBadge"
import {
  getPublicCreatorProfile,
  listBusinessCreators,
  toPublicUrl,
  type BusinessCreatorDirectoryFilters,
  type BusinessCreatorDirectoryMetric,
  type BusinessCreatorDirectoryResponse,
  type PublicCreatorProfile,
} from "../../lib/api"
import CreatorProfileBannerArtwork from "../../components/CreatorProfileBannerArtwork"
import CreatorTierBannerEffects from "../../components/CreatorTierBannerEffects"
import ModalShell from "../../components/ModalShell"
import { CreatorProfilePreview } from "../CreatorPublicProfile"
import { CREATOR_PROFILE_BANNERS } from "../../lib/creatorProfileThemes"
import BusinessCreatorContactModal from "../../components/business/BusinessCreatorContactModal"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"

const PAGE_SIZE = 16
// Keep creator cards at a readable minimum while automatically fitting columns.
const CREATOR_CARD_GRID_STYLE = {
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 17rem), 1fr))",
} as const
type Platform = "instagram" | "tiktok" | "youtube"
type FilterState = {
  niches: string[]
  region: string
  platform: "all" | Platform
  metric: BusinessCreatorDirectoryMetric
  minMetric: string
  maxMetric: string
}

const EMPTY_FILTERS: FilterState = { niches: [], region: "", platform: "all", metric: "audience", minMetric: "", maxMetric: "" }
const PLATFORMS: Record<Platform, { label: string; icon: LucideIcon }> = {
  instagram: { label: "Instagram", icon: Instagram },
  tiktok: { label: "TikTok", icon: Music2 },
  youtube: { label: "YouTube", icon: Youtube },
}
const PLATFORM_ORDER: Platform[] = ["instagram", "tiktok", "youtube"]
const DIRECTORY_FILTER_METRICS: Array<{ key: BusinessCreatorDirectoryMetric; label: string }> = [
  { key: "audience", label: "Followers / subscribers" },
  { key: "mediaCount", label: "Posts / videos" },
  { key: "avgViews", label: "Average views" },
  { key: "engagementRate", label: "Engagement rate" },
  { key: "avgLikes", label: "Average likes" },
  { key: "avgComments", label: "Average comments" },
]
const HIGHLIGHT_LIMIT = 6
type CreatorMetricKey = "audience" | "avgViews" | "engagementRate" | "mediaCount" | "avgLikes" | "avgComments"
type CreatorHighlightKey = `${Platform}:${CreatorMetricKey}`
const HIGHLIGHT_STORAGE_KEY = "business-creator-card-highlights-v2"
const DEFAULT_HIGHLIGHTS: CreatorHighlightKey[] = ["instagram:audience", "tiktok:avgViews", "instagram:engagementRate"]
const HIGHLIGHT_METRICS: Array<{ key: CreatorMetricKey; label: string; description: string }> = [
  { key: "audience", label: "Audience size", description: "Followers or subscribers" },
  { key: "avgViews", label: "Average views", description: "Average views per post or video" },
  { key: "engagementRate", label: "Engagement rate", description: "Engagement on this platform" },
  { key: "mediaCount", label: "Posts / videos", description: "Published content count" },
  { key: "avgLikes", label: "Average likes", description: "Average likes per post or video" },
  { key: "avgComments", label: "Average comments", description: "Average comments per post or video" },
]
const PLATFORM_METRIC_COPY: Record<Platform, Partial<Record<CreatorMetricKey, { label: string; description: string }>>> = {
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

function getHighlightMetric(platform: Platform, key: CreatorMetricKey) {
  const metric = HIGHLIGHT_METRICS.find((item) => item.key === key)!
  return { ...metric, ...PLATFORM_METRIC_COPY[platform][key] }
}

function getHighlightGridSpan(count: number, index: number) {
  if (count === 1) return "col-span-6"
  if (count === 2 || count === 4) return "col-span-3"
  if (count === 5 && index < 2) return "col-span-3"
  return "col-span-2"
}

function compactNumber(value: number) {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value || 0)
}

function creatorContactAddress(creator: PublicCreatorProfile) {
  if (creator.platformEmail) return creator.platformEmail
  if (!import.meta.env.DEV) return ""
  const localPart = (creator.slug || creator.name || "creator")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "creator"
  return `${localPart}@preview.wecollably.test`
}

function directoryMetricLabel(metric: BusinessCreatorDirectoryMetric, platform: FilterState["platform"]) {
  if (metric === "audience") return platform === "youtube" ? "subscribers" : platform === "all" ? "followers / subscribers" : "followers"
  if (metric === "mediaCount") return platform === "instagram" ? "posts" : platform === "all" ? "posts / videos" : "videos"
  if (metric === "avgViews") return "average views per post / video"
  if (metric === "engagementRate") return "engagement rate (%)"
  if (metric === "avgLikes") return "average likes per post / video"
  return "average comments per post / video"
}

type CreatorSocialCard = {
  platform: Platform
  account: NonNullable<PublicCreatorProfile["socialAccounts"][Platform]>
}

function readCardHighlights(): CreatorHighlightKey[] {
  try {
    const saved = JSON.parse(localStorage.getItem(HIGHLIGHT_STORAGE_KEY) || "null")
    if (!Array.isArray(saved)) return DEFAULT_HIGHLIGHTS
    const allowed = new Set(PLATFORM_ORDER.flatMap((platform) => HIGHLIGHT_METRICS.map((metric) => `${platform}:${metric.key}`)))
    return saved.filter((value): value is CreatorHighlightKey => allowed.has(value)).slice(0, HIGHLIGHT_LIMIT)
  } catch {
    return DEFAULT_HIGHLIGHTS
  }
}

function getHighlightValue(socials: CreatorSocialCard[], key: CreatorHighlightKey) {
  const [platform, metricKey] = key.split(":") as [Platform, CreatorMetricKey]
  const item = socials.find((social) => social.platform === platform)
  if (!item) return { value: "—", platform: "No public data" }
  const field = metricKey === "audience" ? "followers" : metricKey
  const raw = Number(item.account[field]) || 0
  if (raw <= 0) return { value: "—", platform: "No public data" }
  return {
    value: metricKey === "engagementRate" ? raw.toFixed(1) + "%" : compactNumber(raw),
    platform: PLATFORMS[platform].label,
  }
}

function CreatorCard({ creator, highlights, onSelect, onContact, canContact }: { creator: PublicCreatorProfile; highlights: CreatorHighlightKey[]; onSelect: (creator: PublicCreatorProfile) => void; onContact: (creator: PublicCreatorProfile) => void; canContact: boolean }) {
  const socials = PLATFORM_ORDER
    .map((platform) => ({ platform, account: creator.socialAccounts[platform] }))
    .filter((item): item is CreatorSocialCard => Boolean(item.account?.handle))
  const verified = socials.some(({ account }) => account.verified)
  const location = creator.location || creator.addresses
    .map((address) => [address.city, address.country].filter(Boolean).join(", "))
    .filter(Boolean)
    .join(" · ")
  const allNiches = creator.niche.split(/[,;]/).map((value) => value.trim()).filter(Boolean)
  const niches = allNiches.slice(0, 2)
  const bio = creator.bio.trim() || creator.contentStyle.trim()
  const banner = CREATOR_PROFILE_BANNERS.find((option) => option.id === creator.bannerTheme) || CREATOR_PROFILE_BANNERS[0]
  const initials = creator.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "C"

  return (
    <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#e6e2ec] bg-white shadow-[0_2px_12px_rgba(47,43,84,0.035)] transition duration-200 hover:-translate-y-0.5 hover:border-[#cfc6e2] hover:shadow-[0_10px_26px_rgba(47,43,84,0.1)]">
      <button
        type="button"
        onClick={() => onSelect(creator)}
        aria-label={"View " + creator.name + "'s creator profile"}
        aria-haspopup="dialog"
        className="group flex min-w-0 flex-1 flex-col text-left"
      >
      <div className={["relative h-[92px] overflow-hidden", banner.gradient].join(" ")}>
        <CreatorProfileBannerArtwork theme={banner.id} />
        <CreatorTierBannerEffects theme={banner.id} />
      </div>

      <div className="flex min-w-0 flex-1 flex-col px-4 pb-4">
        <div className="relative -mt-[26px] flex min-w-0 items-end gap-3">
          <div className="relative z-10 flex h-[78px] w-[78px] shrink-0 items-center justify-center overflow-hidden rounded-[22px] border-4 border-white bg-gradient-to-br from-[#f3bf3f] via-[#bf2d99] to-[#5e51a8] text-lg font-black text-white shadow-md">
            {creator.photoUrl
              ? <img src={toPublicUrl(creator.photoUrl)} alt="" loading="lazy" className="h-full w-full object-cover" />
              : initials}
          </div>
          <div className="min-w-0 flex-1 pb-0.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <h2 className="truncate text-[16px] font-extrabold leading-5 text-[#2f2b54]">{creator.name}</h2>
              {verified && <WeCollabVerifiedBadge iconOnly size={14} title="Creator social account verified by WeCollab" />}
            </div>
            {allNiches.length > 0 && <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1">
              {niches.map((niche) => <span key={niche} className="max-w-full truncate rounded-full bg-[#f3effb] px-2 py-0.5 text-[9px] font-bold text-[#66558f]">{niche}</span>)}
              {allNiches.length > niches.length && <span className="text-[9px] font-semibold text-[#9690a4]">+{allNiches.length - niches.length}</span>}
            </div>}
            {location && <p className="mt-1 flex min-w-0 items-center gap-1 truncate text-[10px] font-medium text-[#89839a]"><MapPin size={10} className="shrink-0" /><span className="truncate">{location}</span></p>}
          </div>
        </div>

        {bio && <p className="mt-3 min-h-[60px] text-[12px] leading-5 text-[#77718f]" style={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{bio}</p>}

        {highlights.length > 0 && <>
          <div className="mt-4 flex items-center justify-between gap-2"><span className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[#9690a4]">Highlights</span>{import.meta.env.DEV && <span className="text-[9px] font-semibold text-[#aaa4b8]">Development sample</span>}</div>
          <div className="mt-2 grid grid-cols-6 gap-2">
          {highlights.map((key, index) => {
            const [platform, metricKey] = key.split(":") as [Platform, CreatorMetricKey]
            const option = getHighlightMetric(platform, metricKey)
            const metric = getHighlightValue(socials, key)
            return <div key={key} className={`min-w-0 rounded-xl border border-[#efecf3] bg-[#fcfbfd] px-2.5 py-2.5 ${getHighlightGridSpan(highlights.length, index)}`} title={PLATFORMS[platform].label + " · " + option.label + ": " + metric.value}>
              <div className="truncate text-[10px] font-bold leading-4 text-[#9690a4]">{option.label}</div>
              <div className="mt-1 truncate text-[17px] font-black leading-5 tabular-nums text-[#383254]">{metric.value}</div>
              <div className="mt-0.5 truncate text-[10px] font-semibold text-[#8a7db5]">{metric.platform}</div>
            </div>
          })}
          </div>
        </>}

        {socials.length === 0 && <p className="mt-4 rounded-xl bg-[#fcfbfd] px-3 py-2.5 text-[11px] text-[#9690a4]">No public social metrics yet.</p>}

        <div className="mt-auto flex items-center justify-between border-t border-[#f0edf5] pt-3 text-[11px] font-bold text-[#5e51a8]" style={{ marginTop: highlights.length || bio || niches.length ? "14px" : "auto" }}>
          <span>View profile</span>
          <ArrowUpRight size={15} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </div>
      </div>
      </button>
      <div className="border-t border-[#f0edf5] px-4 py-3">
        <button type="button" onClick={() => onContact(creator)} disabled={!canContact || (!creator.platformEmail && !import.meta.env.DEV)} title={!creator.platformEmail && !import.meta.env.DEV ? "Creator contact address unavailable" : !canContact ? "No mailbox has Send permission" : `Contact ${creator.name}`} className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-full gradient-brand px-4 text-[11px] font-bold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:bg-[#efedf3] disabled:bg-none disabled:text-[#9b95a7]">
          <Mail size={13} /> Contact creator
        </button>
      </div>
    </article>
  )
}

function CreatorProfileDialog({ creator, canContact, onContact, onClose }: { creator: PublicCreatorProfile; canContact: boolean; onContact: (creator: PublicCreatorProfile) => void; onClose: () => void }) {
  const [profile, setProfile] = useState<PublicCreatorProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    getPublicCreatorProfile(creator.slug)
      .then((freshProfile) => { if (active) setProfile(freshProfile) })
      .catch((cause: any) => { if (active) setError(cause?.message || "Could not load this creator profile.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [creator.slug, retryCount])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    document.addEventListener("keydown", closeOnEscape)
    return () => document.removeEventListener("keydown", closeOnEscape)
  }, [onClose])

  return <ModalShell
    icon={<UsersRound size={16} className="text-[#7666a6]" />}
    title="Creator profile"
    subtitle={creator.name}
    size="lg"
    onClose={onClose}
  >
    {loading ? <div role="status" className="grid min-h-[55vh] flex-1 place-items-center text-sm text-[#716a88]"><span><LoaderCircle size={20} className="mx-auto mb-3 animate-spin text-[#6f62a2]" />Loading creator profile…</span></div>
      : error || !profile ? <div role="alert" className="grid min-h-[55vh] flex-1 place-items-center px-5 text-center"><div><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#f3effb] text-[#7163a3]"><UsersRound size={20} /></span><p className="mt-3 text-sm font-semibold text-[#514a68]">{error || "Could not load this creator profile."}</p><button type="button" onClick={() => setRetryCount((current) => current + 1)} className="mt-4 rounded-full border border-[#e6e2ec] px-4 py-2 text-xs font-bold text-[#5e51a8] hover:bg-[#faf9fc]">Try again</button></div></div>
        : <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-3 sm:pt-4"><CreatorProfilePreview profile={{ ...profile, platformEmail: creatorContactAddress(creator) }} showBrandFooter={false} showPublishedBadge={false} onContact={canContact && creatorContactAddress(creator) ? () => onContact({ ...profile, platformEmail: creatorContactAddress(creator) }) : undefined} /></div>}
  </ModalShell>
}

function CreatorCardSkeleton() {
  return <div className="overflow-hidden rounded-2xl border border-[#e6e2ec] bg-white">
    <div className="h-[92px] animate-pulse bg-[#eeeaf4]" />
    <div className="px-4 pb-4"><div className="-mt-[26px] flex items-end gap-3"><div className="h-[78px] w-[78px] animate-pulse rounded-[22px] border-4 border-white bg-[#e7e1ef]" /><div className="flex-1 pb-0.5"><div className="h-4 w-32 animate-pulse rounded bg-[#eeeaf4]" /><div className="mt-2 h-4 w-24 animate-pulse rounded-full bg-[#f4f1f7]" /></div></div>
      <div className="mt-3 h-[60px] animate-pulse rounded bg-[#faf9fc]" />
      <div className="mt-4 grid grid-cols-3 gap-2"><div className="h-[82px] animate-pulse rounded-xl bg-[#faf9fc]" /><div className="h-[82px] animate-pulse rounded-xl bg-[#faf9fc]" /><div className="h-[82px] animate-pulse rounded-xl bg-[#faf9fc]" /></div>
    </div>
  </div>
}

function CreatorFiltersDialog({
  open,
  value,
  niches,
  error,
  onChange,
  onClose,
  onApply,
  onClear,
}: {
  open: boolean
  value: FilterState
  niches: string[]
  error: string
  onChange: (value: FilterState) => void
  onClose: () => void
  onApply: () => void
  onClear: () => void
}) {
  if (!open) return null
  const toggleNiche = (niche: string) => onChange({
    ...value,
    niches: value.niches.includes(niche) ? value.niches.filter((item) => item !== niche) : [...value.niches, niche],
  })

  return <ModalShell
    icon={<Filter size={16} className="text-[#5e51a8]" />}
    title="Creator filters"
    subtitle="Filter by niche, location, social network, audience, and content performance."
    size="md"
    className="max-h-[92dvh]"
    onClose={onClose}
    footer={<div className="flex items-center justify-between gap-3">
      <button type="button" onClick={onClear} className="h-9 rounded-lg px-3 text-[11px] font-semibold text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]">Clear filters</button>
      <div className="flex gap-2"><button type="button" onClick={onClose} className="h-9 rounded-lg px-3 text-[11px] font-semibold text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]">Cancel</button><button type="button" onClick={onApply} className="h-9 rounded-lg gradient-brand px-5 text-[11px] font-bold text-white shadow-sm">Apply filters</button></div>
    </div>}
  >
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[10px] font-semibold text-red-700">{error}</p>}
      <label className="block"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Region</span><div className="relative"><MapPin size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8a7db5]" /><input value={value.region} onChange={(event) => onChange({ ...value, region: event.target.value })} placeholder="City or country" className="h-10 w-full rounded-xl border border-[#e6e8ec] bg-white pl-9 pr-3 text-xs text-[#2f2b54] placeholder:text-[#98a2b3] outline-none focus:border-[#8a7db5]" /></div><span className="mt-1 block text-[9px] text-[#64748b]">Only locations the Creator chose to show publicly are searchable.</span></label>

      <fieldset><legend className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Niche</legend>
        {niches.length > 0 ? <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">{niches.map((niche) => <button key={niche} type="button" aria-pressed={value.niches.includes(niche)} onClick={() => toggleNiche(niche)} className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold transition ${value.niches.includes(niche) ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}>{niche}</button>)}</div> : <p className="text-[10px] text-[#64748b]">Niche options will appear when creators add them to their public profiles.</p>}
      </fieldset>

      <fieldset><legend className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Social platform</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button type="button" aria-pressed={value.platform === "all"} onClick={() => onChange({ ...value, platform: "all" })} className={`h-9 rounded-xl border text-[10px] font-bold transition ${value.platform === "all" ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}>Any platform</button>
        {(Object.entries(PLATFORMS) as Array<[Platform, typeof PLATFORMS[Platform]]>).map(([id, item]) => { const Icon = item.icon; return <button key={id} type="button" aria-pressed={value.platform === id} onClick={() => onChange({ ...value, platform: id })} className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border text-[10px] font-bold transition ${value.platform === id ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}><Icon size={13} />{item.label}</button> })}
      </div></fieldset>

      <fieldset><legend className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Performance metrics</legend>
        <label className="block"><span className="mb-1.5 block text-[9px] font-semibold text-[#64748b]">Metric</span><select value={value.metric} onChange={(event) => onChange({ ...value, metric: event.target.value as BusinessCreatorDirectoryMetric })} className="h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8a7db5]">{DIRECTORY_FILTER_METRICS.map((metric) => <option key={metric.key} value={metric.key}>{metric.label}</option>)}</select></label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label><span className="mb-1 block text-[9px] font-semibold text-[#64748b]">Minimum {directoryMetricLabel(value.metric, value.platform)}</span><input type="number" min="0" step={value.metric === "engagementRate" ? "0.1" : "1"} value={value.minMetric} onChange={(event) => onChange({ ...value, minMetric: event.target.value })} placeholder="No minimum" className="no-spinner h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-xs text-[#2f2b54] placeholder:text-[#98a2b3] outline-none focus:border-[#8a7db5]" /></label>
          <label><span className="mb-1 block text-[9px] font-semibold text-[#64748b]">Maximum {directoryMetricLabel(value.metric, value.platform)}</span><input type="number" min="0" step={value.metric === "engagementRate" ? "0.1" : "1"} value={value.maxMetric} onChange={(event) => onChange({ ...value, maxMetric: event.target.value })} placeholder="No maximum" className="no-spinner h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-xs text-[#2f2b54] placeholder:text-[#98a2b3] outline-none focus:border-[#8a7db5]" /></label>
        </div>
        <p className="mt-1 text-[9px] text-[#64748b]">With “Any platform,” a creator matches if one public network falls in this range. Metrics use the data available on each profile.</p>
      </fieldset>
    </div>
  </ModalShell>
}

function filterCount(filters: FilterState) {
  return filters.niches.length + Number(Boolean(filters.region.trim())) + Number(filters.platform !== "all") + Number(Boolean(filters.minMetric)) + Number(Boolean(filters.maxMetric))
}

function CreatorHighlightsDialog({
  open,
  value,
  onChange,
  onClose,
  onReset,
}: {
  open: boolean
  value: CreatorHighlightKey[]
  onChange: (value: CreatorHighlightKey[]) => void
  onClose: () => void
  onReset: () => void
}) {
  const [activePlatform, setActivePlatform] = useState<Platform>("instagram")
  if (!open) return null
  const toggle = (key: CreatorHighlightKey) => {
    if (value.includes(key)) onChange(value.filter((item) => item !== key))
    else if (value.length < HIGHLIGHT_LIMIT) onChange([...value, key])
  }

  return <ModalShell
    icon={<Sparkles size={16} className="text-[#5e51a8]" />}
    title="Card highlights"
    titleId="creator-highlights-title"
    subtitle="Choose up to six metrics across Instagram, TikTok, and YouTube."
    size="lg"
    className="max-h-[92dvh]"
    onClose={onClose}
    footer={<div className="flex items-center justify-between gap-3">
      <button type="button" onClick={onReset} className="h-9 rounded-lg px-3 text-[11px] font-semibold text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]">Reset defaults</button>
      <button type="button" onClick={onClose} className="h-9 rounded-lg gradient-brand px-5 text-[11px] font-bold text-white shadow-sm">Done</button>
    </div>}
  >
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mb-4 grid grid-cols-3 gap-2 md:hidden" role="tablist" aria-label="Select social platform">
          {PLATFORM_ORDER.map((platform) => {
            const Icon = PLATFORMS[platform].icon
            const active = activePlatform === platform
            const selectedCount = value.filter((key) => key.startsWith(platform + ":")).length
            return <button key={platform} type="button" role="tab" aria-selected={active} onClick={() => setActivePlatform(platform)} className={`relative inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-2 text-[10px] font-bold transition ${active ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}><Icon size={13} />{PLATFORMS[platform].label}{selectedCount > 0 && <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full gradient-brand px-1 text-[8px] font-black text-white">{selectedCount}</span>}</button>
          })}
        </div>

        {value.length > 0 && <div className="mb-4 flex flex-wrap gap-1.5" aria-label="Currently selected highlights">
          {value.map((key) => {
            const [platform, metricKey] = key.split(":") as [Platform, CreatorMetricKey]
            const metric = getHighlightMetric(platform, metricKey)
            return <button key={key} type="button" onClick={() => toggle(key)} title="Remove highlight" className="inline-flex items-center gap-1 rounded-full border border-[#e6e2ec] bg-[#f8f7fb] px-2.5 py-1 text-[9px] font-semibold text-[#514a68]"><span>{PLATFORMS[platform].label}</span><span>·</span><span>{metric.label}</span><X size={10} /></button>
          })}
        </div>}

        <div className="space-y-2 md:hidden" role="tabpanel" aria-label={PLATFORMS[activePlatform].label + " metrics"}>
          {HIGHLIGHT_METRICS.map((baseMetric) => {
            const metric = getHighlightMetric(activePlatform, baseMetric.key)
            const key = (activePlatform + ":" + baseMetric.key) as CreatorHighlightKey
            const selected = value.includes(key)
            const disabled = !selected && value.length >= HIGHLIGHT_LIMIT
            return <label key={key} className={`flex min-h-[62px] items-center gap-3 rounded-xl border px-3 py-2.5 transition ${selected ? "border-[#c7afe5] bg-[#f6f2fc]" : "border-[#e6e8ec] bg-white hover:bg-[#fafbfc]"} ${disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"}`}>
              <input type="checkbox" checked={selected} disabled={disabled} onChange={() => toggle(key)} className="h-5 w-5 shrink-0 cursor-pointer accent-[#5e51a8] disabled:cursor-not-allowed" />
              <span className="min-w-0 flex-1"><span className="block text-[11px] font-bold text-[#2f2b54]">{metric.label}</span><span className="mt-0.5 block text-[9px] leading-4 text-[#64748b]">{metric.description}</span></span>
            </label>
          })}
        </div>

        <div className="hidden gap-3 md:grid md:grid-cols-3" aria-label="Highlights by platform">
          {PLATFORM_ORDER.map((platform) => {
            const Icon = PLATFORMS[platform].icon
            const selectedCount = value.filter((key) => key.startsWith(platform + ":")).length
            return <section key={platform} className="min-w-0 rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-3" aria-label={PLATFORMS[platform].label + " highlight options"}>
              <header className="mb-2 flex items-center justify-between border-b border-[#e6e8ec] pb-2">
                <div className="flex items-center gap-2 text-[12px] font-extrabold text-[#2f2b54]"><Icon size={15} className="text-[#5e51a8]" />{PLATFORMS[platform].label}</div>
                <span className="rounded-full bg-[#f0f2f6] px-2 py-0.5 text-[9px] font-bold text-[#64748b]">{selectedCount} selected</span>
              </header>
              <div className="space-y-1.5">
                {HIGHLIGHT_METRICS.map((baseMetric) => {
                  const metric = getHighlightMetric(platform, baseMetric.key)
                  const key = (platform + ":" + baseMetric.key) as CreatorHighlightKey
                  const selected = value.includes(key)
                  const disabled = !selected && value.length >= HIGHLIGHT_LIMIT
                  return <label key={key} className={`flex min-h-[49px] items-center gap-2 rounded-xl border px-2.5 py-2 transition ${selected ? "border-[#c7afe5] bg-[#f6f2fc]" : "border-[#e6e8ec] bg-white hover:bg-[#f8f7fb]"} ${disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"}`}>
                    <input type="checkbox" checked={selected} disabled={disabled} onChange={() => toggle(key)} className="h-4 w-4 shrink-0 cursor-pointer accent-[#5e51a8] disabled:cursor-not-allowed" />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-bold text-[#2f2b54]">{metric.label}</span><span className="mt-0.5 block truncate text-[8px] leading-3 text-[#64748b]">{metric.description}</span></span>
                  </label>
                })}
              </div>
            </section>
          })}
        </div>
        <p className="mt-3 text-[9px] leading-4 text-[#64748b]">The card will show the selected value from that exact platform. Selected: {value.length} of {HIGHLIGHT_LIMIT}.</p>
      </div>
  </ModalShell>
}

function toApiFilters(filters: FilterState): Pick<BusinessCreatorDirectoryFilters, "niches" | "region" | "platform" | "metric" | "minMetric" | "maxMetric"> {
  return {
    niches: filters.niches,
    region: filters.region.trim(),
    platform: filters.platform,
    metric: filters.metric,
    ...(filters.minMetric.trim() ? { minMetric: Number(filters.minMetric) } : {}),
    ...(filters.maxMetric.trim() ? { maxMetric: Number(filters.maxMetric) } : {}),
  }
}

export default function BusinessCreators() {
  const { overview } = useBusinessWorkspace()
  const creatorGridRef = useRef<HTMLDivElement | null>(null)
  const [gridColumns, setGridColumns] = useState(3)
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [page, setPage] = useState(1)
  const [retryCount, setRetryCount] = useState(0)
  const [directory, setDirectory] = useState<BusinessCreatorDirectoryResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [draftFilters, setDraftFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [filterError, setFilterError] = useState("")
  const [highlightsOpen, setHighlightsOpen] = useState(false)
  const [cardHighlights, setCardHighlights] = useState<CreatorHighlightKey[]>(readCardHighlights)
  const [selectedCreator, setSelectedCreator] = useState<PublicCreatorProfile | null>(null)
  const [contactCreator, setContactCreator] = useState<PublicCreatorProfile | null>(null)
  const [contactNotice, setContactNotice] = useState("")
  const canContactCreators = useMemo(() => {
    if (import.meta.env.DEV) return true
    const permissions = overview.membership.permissions
    return overview.mailboxes.some((mailbox) => {
      if (!mailbox.isActive) return false
      if (["owner", "admin"].includes(overview.membership.role)) return true
      if (permissions.mailboxPermissions) return permissions.mailboxPermissions.find((item) => item.mailboxId === mailbox.id)?.canSendEmail === true
      return permissions.canReadInbox && permissions.canSendEmail && (permissions.mailboxIds === null || permissions.mailboxIds.includes(mailbox.id))
    })
  }, [overview.mailboxes, overview.membership.permissions, overview.membership.role])
  const pageSize = Math.max(gridColumns, Math.floor(PAGE_SIZE / gridColumns) * gridColumns)

  useEffect(() => {
    const grid = creatorGridRef.current
    if (!grid) return
    const updateColumns = () => {
      const count = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
      if (count > 0) setGridColumns((current) => current === count ? current : count)
    }
    const observer = new ResizeObserver(updateColumns)
    observer.observe(grid)
    updateColumns()
    return () => observer.disconnect()
  }, [loading, directory?.creators.length])

  useEffect(() => {
    setPage(1)
  }, [pageSize])

  useEffect(() => {
    try { localStorage.setItem(HIGHLIGHT_STORAGE_KEY, JSON.stringify(cardHighlights)) } catch { /* preference remains active for this visit */ }
  }, [cardHighlights])

  useEffect(() => {
    if (!highlightsOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHighlightsOpen(false)
    }
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [highlightsOpen])

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timeout)
  }, [search])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    listBusinessCreators({ page, limit: pageSize, q: debouncedSearch, ...toApiFilters(filters) })
      .then((result) => { if (active) setDirectory(result) })
      .catch((cause: any) => { if (active) setError(cause?.message || "Could not load creators.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [page, pageSize, debouncedSearch, filters, retryCount])

  function openFilters() {
    setDraftFilters({ ...filters, niches: [...filters.niches] })
    setFilterError("")
    setFiltersOpen(true)
  }

  function openCreatorContact(creator: PublicCreatorProfile) {
    setContactCreator({ ...creator, platformEmail: creatorContactAddress(creator) })
  }

  function applyFilters() {
    const min = draftFilters.minMetric.trim() ? Number(draftFilters.minMetric) : null
    const max = draftFilters.maxMetric.trim() ? Number(draftFilters.maxMetric) : null
    if ((min !== null && (!Number.isFinite(min) || min < 0)) || (max !== null && (!Number.isFinite(max) || max < 0))) {
      setFilterError("Enter a valid metric range.")
      return
    }
    if (min !== null && max !== null && max < min) {
      setFilterError("The maximum must be greater than or equal to the minimum.")
      return
    }
    setFilters({ ...draftFilters, region: draftFilters.region.trim() })
    setPage(1)
    setFiltersOpen(false)
  }

  function clearDraftFilters() {
    setDraftFilters(EMPTY_FILTERS)
    setFilterError("")
  }

  const creators = directory?.creators || []
  const activeFilters = filterCount(filters)
  const chips = [
    ...filters.niches,
    ...(filters.region ? [filters.region] : []),
    ...(filters.platform !== "all" ? [PLATFORMS[filters.platform].label] : []),
    ...(filters.minMetric || filters.maxMetric ? [`${filters.minMetric || "0"}–${filters.maxMetric || "∞"} ${directoryMetricLabel(filters.metric, filters.platform)}`] : []),
  ]

  return <section className="mx-auto min-h-full max-w-7xl px-4 py-5 sm:px-7 sm:py-8 lg:px-10">
    <header>
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-[#2f2b54]">Creators</h1>
          <p className="mt-1 text-sm text-[#77718f]">Find creators by niche, location, social network, and performance metrics.</p>
        </div>
        <div className="flex w-full gap-2">
          <label className="relative min-w-0 flex-1"><span className="sr-only">Search creators</span><Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9a91aa]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or handle" className="h-10 w-full rounded-xl border border-[#e7e2ef] bg-white pl-10 pr-3 text-xs outline-none focus:border-[#8e80bf]" /></label>
          <button type="button" onClick={() => setHighlightsOpen(true)} aria-label="Choose creator card highlights" aria-expanded={highlightsOpen} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-[#e7e2ef] bg-white px-3 text-xs font-bold text-[#514a68] transition hover:bg-[#faf9fc]"><Sparkles size={14} /><span className="hidden sm:inline">Highlights</span><span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#f3effb] px-1 text-[9px] font-black text-[#66558f]">{cardHighlights.length}</span></button>
          <button type="button" onClick={openFilters} aria-label="Filter creators" aria-expanded={filtersOpen} className={`relative inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition ${activeFilters ? "border-[#b9add8] bg-[#f3effb] text-[#5e51a8]" : "border-[#e7e2ef] bg-white text-[#514a68] hover:bg-[#faf9fc]"}`}><Filter size={14} /><span className="hidden sm:inline">Filters</span>{activeFilters > 0 && <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-full gradient-brand px-1 text-[9px] font-black text-white">{activeFilters}</span>}</button>
        </div>
      </div>
    </header>

    <div className="mt-4 flex min-h-6 flex-wrap items-center justify-between gap-2">
      <p className="text-[11px] font-semibold text-[#77718f]">{directory ? `${directory.total.toLocaleString()} ${directory.total === 1 ? "creator" : "creators"}` : "Loading creator directory"}</p>
      {debouncedSearch && <p className="text-[10px] text-[#9a94a7]">Search: “{debouncedSearch}”</p>}
    </div>
    {contactNotice && <div role="status" className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"><Check size={14} className="shrink-0" />{contactNotice}<button type="button" onClick={() => setContactNotice("")} aria-label="Dismiss message" className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-emerald-100"><X size={13} /></button></div>}
    {chips.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{chips.map((chip, index) => <span key={`${chip}-${index}`} className="rounded-full border border-[#e8e2f1] bg-white px-2.5 py-1 text-[9px] font-semibold text-[#71688b]">{chip}</span>)}</div>}

    {error && <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-100 bg-white px-4 py-3 text-xs text-red-700"><span>{error}</span><button type="button" onClick={() => setRetryCount((current) => current + 1)} className="rounded-full border border-red-200 px-3 py-1.5 font-bold hover:bg-red-50">Try again</button></div>}

    {loading ? <div ref={creatorGridRef} className="mt-4 grid items-stretch gap-3" style={CREATOR_CARD_GRID_STYLE}>{Array.from({ length: 6 }, (_, index) => <CreatorCardSkeleton key={index} />)}</div>
      : !error && creators.length === 0 ? <div role="status" className="mt-5 rounded-3xl border border-dashed border-[#e1dbea] bg-white px-5 py-12 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f3effb] text-[#6b5da2]"><UsersRound size={21} /></span><h2 className="mt-4 text-sm font-extrabold text-[#383254]">{debouncedSearch || activeFilters ? "No creators match these filters" : "No creator profiles yet"}</h2><p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-[#888198]">{debouncedSearch || activeFilters ? "Change or clear your search and filters to see more creators." : "Creator accounts will appear here as they join WeCollably™."}</p>{activeFilters > 0 && <button type="button" onClick={() => { setFilters(EMPTY_FILTERS); setPage(1) }} className="mt-4 rounded-full border border-[#e6e2ec] px-4 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#faf9fc]">Clear filters</button>}</div>
      : !error && <div ref={creatorGridRef} className="mt-4 grid items-stretch gap-3" style={CREATOR_CARD_GRID_STYLE}>{creators.map((creator) => <CreatorCard key={creator.slug || creator.name} creator={creator} highlights={cardHighlights} canContact={canContactCreators} onSelect={setSelectedCreator} onContact={openCreatorContact} />)}</div>}

    {!loading && !error && directory && directory.pages > 1 && <nav aria-label="Creator directory pages" className="mb-8 mt-6 flex items-center justify-center gap-3">
      <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1} className="inline-flex h-9 items-center gap-1 rounded-full border border-[#e6e2ec] bg-white px-4 text-xs font-bold text-[#5e51a8] transition hover:bg-[#f8f6fb] disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={14} /> Previous</button>
      <span className="min-w-20 text-center text-[11px] font-semibold tabular-nums text-[#77718f]">Page {page} of {directory.pages}</span>
      <button type="button" onClick={() => setPage((current) => Math.min(directory.pages, current + 1))} disabled={page >= directory.pages} className="inline-flex h-9 items-center gap-1 rounded-full border border-[#e6e2ec] bg-white px-4 text-xs font-bold text-[#5e51a8] transition hover:bg-[#f8f6fb] disabled:cursor-not-allowed disabled:opacity-40">Next <ChevronRight size={14} /></button>
    </nav>}

    <CreatorFiltersDialog open={filtersOpen} value={draftFilters} niches={directory?.niches || []} error={filterError} onChange={(next) => { setDraftFilters(next); setFilterError("") }} onClose={() => setFiltersOpen(false)} onApply={applyFilters} onClear={clearDraftFilters} />
    <CreatorHighlightsDialog open={highlightsOpen} value={cardHighlights} onChange={setCardHighlights} onClose={() => setHighlightsOpen(false)} onReset={() => setCardHighlights(DEFAULT_HIGHLIGHTS)} />
    {selectedCreator && <CreatorProfileDialog creator={selectedCreator} canContact={canContactCreators} onContact={openCreatorContact} onClose={() => setSelectedCreator(null)} />}
    {contactCreator && <BusinessCreatorContactModal creator={contactCreator} mailboxes={overview.mailboxes} permissions={overview.membership.permissions} role={overview.membership.role} onClose={() => setContactCreator(null)} onSent={() => { setContactNotice(import.meta.env.DEV ? `Demo complete for ${contactCreator.name}. No email was sent.` : `Email sent to ${contactCreator.name}. You can follow replies in the selected Business inbox.`); setSelectedCreator(null) }} />}
  </section>
}
