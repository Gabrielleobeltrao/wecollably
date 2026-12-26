import { useEffect, useMemo, useRef, useState } from "react"
import BusinessSelect from "../../components/business/BusinessSelect"
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Filter,
  LoaderCircle,
  MapPin,
  Search,
  Sparkles,
  UsersRound,
  X,
} from "lucide-react"
import {
  getPublicCreatorProfile,
  listBusinessCreators,
  type BusinessCreatorDirectoryFilters,
  type BusinessCreatorDirectoryMetric,
  type BusinessCreatorDirectoryResponse,
  type PublicCreatorProfile,
} from "../../lib/api"
import ModalShell from "../../components/ModalShell"
import { CreatorProfilePreview } from "../CreatorPublicProfile"
import {
  CreatorDirectoryCard,
  CreatorHighlightsDialog,
  CREATOR_DIRECTORY_PLATFORMS as PLATFORMS,
  CREATOR_HIGHLIGHT_STORAGE_KEY as HIGHLIGHT_STORAGE_KEY,
  DEFAULT_CREATOR_HIGHLIGHTS as DEFAULT_HIGHLIGHTS,
  readCreatorCardHighlights as readCardHighlights,
  type CreatorDirectoryPlatform as Platform,
  type CreatorHighlightKey,
} from "../../components/CreatorDirectoryCard"
import BusinessCreatorContactModal from "../../components/business/BusinessCreatorContactModal"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"

const PAGE_SIZE = 16
type FilterState = {
  accountType: "all" | "talent" | "creator"
  niches: string[]
  region: string
  platform: "all" | Platform
  metric: BusinessCreatorDirectoryMetric
  minMetric: string
  maxMetric: string
}

const EMPTY_FILTERS: FilterState = { accountType: "all", niches: [], region: "", platform: "all", metric: "audience", minMetric: "", maxMetric: "" }
const DIRECTORY_FILTER_METRICS: Array<{ key: BusinessCreatorDirectoryMetric; label: string }> = [
  { key: "audience", label: "Followers / subscribers" },
  { key: "mediaCount", label: "Posts / videos" },
  { key: "avgViews", label: "Average views" },
  { key: "engagementRate", label: "Engagement rate" },
  { key: "avgLikes", label: "Average likes" },
  { key: "avgComments", label: "Average comments" },
]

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
        : <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-3 sm:pt-4"><CreatorProfilePreview profile={{ ...profile, platformEmail: creatorContactAddress(creator) }} showBrandFooter={false} showPublishedBadge={false} lowerIdentityDetails onContact={canContact && creatorContactAddress(creator) ? () => onContact({ ...profile, platformEmail: creatorContactAddress(creator) }) : undefined} /></div>}
  </ModalShell>
}

function CreatorCardSkeleton() {
  return <div className="overflow-hidden rounded-2xl border border-[#e6e2ec] bg-white">
    <div className="h-[128px] animate-pulse bg-[#eeeaf4]" />
    <div className="px-4 pb-4"><div className="-mt-[14px] flex items-end gap-3"><div className="h-[78px] w-[78px] animate-pulse rounded-[22px] border-4 border-white bg-[#e7e1ef]" /><div className="flex-1 pb-0.5"><div className="h-4 w-32 animate-pulse rounded bg-[#eeeaf4]" /><div className="mt-2 h-4 w-24 animate-pulse rounded-full bg-[#f4f1f7]" /></div></div>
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
      <fieldset><legend className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Account type</legend><div className="grid grid-cols-3 gap-2">{([{ id: "all", label: "All accounts" }, { id: "talent", label: "Talent" }, { id: "creator", label: "Creator" }] as const).map((option) => <button key={option.id} type="button" aria-pressed={value.accountType === option.id} onClick={() => onChange({ ...value, accountType: option.id })} className={`h-9 rounded-xl border px-2 text-[10px] font-bold transition ${value.accountType === option.id ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}>{option.label}</button>)}</div></fieldset>
      <label className="block"><span className="mb-1.5 block text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Region</span><div className="relative"><MapPin size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8a7db5]" /><input value={value.region} onChange={(event) => onChange({ ...value, region: event.target.value })} placeholder="City or country" className="h-10 w-full rounded-xl border border-[#e6e8ec] bg-white pl-9 pr-3 text-xs text-[#2f2b54] placeholder:text-[#98a2b3] outline-none focus:border-[#8a7db5]" /></div><span className="mt-1 block text-[9px] text-[#64748b]">Only locations the Creator chose to show publicly are searchable.</span></label>

      <fieldset><legend className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Niche</legend>
        {niches.length > 0 ? <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">{niches.map((niche) => <button key={niche} type="button" aria-pressed={value.niches.includes(niche)} onClick={() => toggleNiche(niche)} className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold transition ${value.niches.includes(niche) ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}>{niche}</button>)}</div> : <p className="text-[10px] text-[#64748b]">Niche options will appear when creators add them to their public profiles.</p>}
      </fieldset>

      <fieldset><legend className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Social platform</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <button type="button" aria-pressed={value.platform === "all"} onClick={() => onChange({ ...value, platform: "all" })} className={`h-9 rounded-xl border text-[10px] font-bold transition ${value.platform === "all" ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}>Any platform</button>
        {(Object.entries(PLATFORMS) as Array<[Platform, typeof PLATFORMS[Platform]]>).map(([id, item]) => { const Icon = item.icon; return <button key={id} type="button" aria-pressed={value.platform === id} onClick={() => onChange({ ...value, platform: id })} className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border text-[10px] font-bold transition ${value.platform === id ? "border-[#c7afe5] bg-[#f3effb] text-[#5e51a8]" : "border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f7fb]"}`}><Icon size={13} />{item.label}</button> })}
      </div></fieldset>

      <fieldset><legend className="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-[#64748b]">Performance metrics</legend>
        <label className="block"><span className="mb-1.5 block text-[9px] font-semibold text-[#64748b]">Metric</span><BusinessSelect value={value.metric} onChange={(event) => onChange({ ...value, metric: event.target.value as BusinessCreatorDirectoryMetric })} className="h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8a7db5]">{DIRECTORY_FILTER_METRICS.map((metric) => <option key={metric.key} value={metric.key}>{metric.label}</option>)}</BusinessSelect></label>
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
  return Number(filters.accountType !== "all") + filters.niches.length + Number(Boolean(filters.region.trim())) + Number(filters.platform !== "all") + Number(Boolean(filters.minMetric)) + Number(Boolean(filters.maxMetric))
}

function toApiFilters(filters: FilterState): Pick<BusinessCreatorDirectoryFilters, "accountType" | "niches" | "region" | "platform" | "metric" | "minMetric" | "maxMetric"> {
  return {
    accountType: filters.accountType,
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
    }, 350)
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
  // Keep the last successful result visible while the debounce/request is in
  // flight. In particular, don't flash the empty state for partial search text.
  const isDirectoryUpdating = loading || search.trim() !== debouncedSearch
  const activeFilters = filterCount(filters)
  const chips = [
    ...(filters.accountType !== "all" ? [filters.accountType === "talent" ? "Talent accounts" : "Creator accounts"] : []),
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

    <div className="mt-4 flex min-h-6 flex-wrap items-center justify-between gap-2" aria-live="polite">
      <p className="text-[11px] font-semibold text-[#77718f]">{directory ? `${directory.total.toLocaleString()} ${directory.total === 1 ? "creator" : "creators"}` : "Loading creator directory"}</p>
      {debouncedSearch && <p className="text-[10px] text-[#9a94a7]">Search: “{debouncedSearch}”</p>}
    </div>
    {contactNotice && <div role="status" className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"><Check size={14} className="shrink-0" />{contactNotice}<button type="button" onClick={() => setContactNotice("")} aria-label="Dismiss message" className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-emerald-100"><X size={13} /></button></div>}
    {chips.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{chips.map((chip, index) => <span key={`${chip}-${index}`} className="rounded-full border border-[#e8e2f1] bg-white px-2.5 py-1 text-[9px] font-semibold text-[#71688b]">{chip}</span>)}</div>}

    {error && <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-100 bg-white px-4 py-3 text-xs text-red-700"><span>{error}</span><button type="button" onClick={() => setRetryCount((current) => current + 1)} className="rounded-full border border-red-200 px-3 py-1.5 font-bold hover:bg-red-50">Try again</button></div>}

    {directory && isDirectoryUpdating && creators.length > 0 && <div role="status" aria-label="Searching creators" className="mt-3 flex h-5 items-center justify-end text-[#8a7db5]"><LoaderCircle size={15} className="animate-spin" /></div>}
    {loading && !directory ? <div ref={creatorGridRef} className="mt-4 grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, index) => <CreatorCardSkeleton key={index} />)}</div>
      : directory && isDirectoryUpdating && creators.length === 0 ? <div role="status" aria-label="Searching creators" aria-busy="true" className="mt-5 flex min-h-40 items-center justify-center rounded-3xl border border-[#e1dbea] bg-white text-[#8a7db5]"><LoaderCircle size={19} className="animate-spin" /></div>
      : !isDirectoryUpdating && !error && directory && creators.length === 0 ? <div role="status" className="mt-5 rounded-3xl border border-dashed border-[#e1dbea] bg-white px-5 py-12 text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f3effb] text-[#6b5da2]"><UsersRound size={21} /></span><h2 className="mt-4 text-sm font-extrabold text-[#383254]">{debouncedSearch || activeFilters ? "No creators match these filters" : "No creator profiles yet"}</h2><p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-[#888198]">{debouncedSearch || activeFilters ? "Change or clear your search and filters to see more creators." : "Creator accounts will appear here as they join WeCollably™."}</p>{activeFilters > 0 && <button type="button" onClick={() => { setFilters(EMPTY_FILTERS); setPage(1) }} className="mt-4 rounded-full border border-[#e6e2ec] px-4 py-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#faf9fc]">Clear filters</button>}</div>
      : directory && (isDirectoryUpdating || error || creators.length > 0) && <div ref={creatorGridRef} aria-busy={isDirectoryUpdating} className="mt-4 grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3">{creators.map((creator) => <CreatorDirectoryCard key={creator.slug || creator.name} creator={creator} highlights={cardHighlights} canContact={canContactCreators} onSelect={setSelectedCreator} onContact={openCreatorContact} />)}</div>}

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
