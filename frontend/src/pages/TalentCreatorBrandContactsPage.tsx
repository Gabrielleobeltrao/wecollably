import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { AtSign, Building2, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Inbox, LoaderCircle, MailPlus, MessageCircle, Repeat, Search } from "lucide-react"
import { getMyTalentBrandContactLog, listMyTalentBrandActivity, toPublicUrl, type TalentCreatorBrandActivity, type TalentCreatorBrandContactLog } from "../lib/api"

function dateLabel(value?: string | null, includeTime = false) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return date.toLocaleString(undefined, includeTime
    ? { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }
    : { month: "short", day: "numeric", year: "numeric" })
}

function BrandMark({ brand }: { brand: Pick<TalentCreatorBrandActivity, "brandName" | "brandImageUrl"> }) {
  return <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-[#ece8f1] bg-[#f0ebfa] text-[#7059ac]">{brand.brandImageUrl ? <img src={toPublicUrl(brand.brandImageUrl)} alt="" className="h-full w-full object-cover" /> : <Building2 size={16} />}</span>
}

function SummaryTile({ label, value, icon: Icon }: { label: string; value: number; icon: typeof Building2 }) {
  return <div className="rounded-2xl border border-[#ece9f1] bg-white p-3.5"><div className="flex items-center gap-2 text-[9px] font-bold text-[#898398]"><Icon size={13} className="text-[#7965b5]" />{label}</div><div className="mt-1.5 text-xl font-extrabold text-[#302b43]">{value}</div></div>
}

function inDateRange(value: string, from: number | null, to: number | null) {
  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) && (from == null || timestamp >= from) && (to == null || timestamp <= to)
}

function dateKey(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function dateFromKey(value: string) {
  return new Date(`${value}T12:00:00`)
}

function DateRangeFilter({ fromDate, toDate, onChange }: { fromDate: string; toDate: string; onChange: (from: string, to: string) => void }) {
  const [open, setOpen] = useState(false)
  const [customMode, setCustomMode] = useState(false)
  const [selectingEnd, setSelectingEnd] = useState(false)
  const [draftStart, setDraftStart] = useState("")
  const [month, setMonth] = useState(() => new Date())
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [panelPosition, setPanelPosition] = useState<{ left: number; top: number; width: number; maxHeight: number; mobile: boolean } | null>(null)

  useEffect(() => {
    if (!open) return
    const selected = fromDate ? dateFromKey(fromDate) : new Date()
    setMonth(new Date(selected.getFullYear(), selected.getMonth(), 1))
    setCustomMode(Boolean(fromDate || toDate))
    setDraftStart("")
    setSelectingEnd(false)
  }, [open, fromDate, toDate])

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      const target = event.target as Node
      if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false) }
    document.addEventListener("pointerdown", close)
    document.addEventListener("keydown", onKey)
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", onKey) }
  }, [open])

  useLayoutEffect(() => {
    if (!open) { setPanelPosition(null); return }
    const position = () => {
      const anchor = rootRef.current?.getBoundingClientRect()
      if (!anchor) return
      const viewportPadding = 12
      const estimatedHeight = customMode ? 510 : 330
      const mobile = window.matchMedia("(max-width: 639px)").matches
      if (mobile) {
        const sidebarClearance = 84
        const usableBottom = window.innerHeight - sidebarClearance
        const maxHeight = Math.max(180, Math.min(estimatedHeight, usableBottom - viewportPadding * 2))
        setPanelPosition({
          left: viewportPadding,
          top: Math.max(viewportPadding, (usableBottom - maxHeight) / 2),
          width: Math.max(240, window.innerWidth - viewportPadding * 2),
          maxHeight,
          mobile: true,
        })
        return
      }
      const width = Math.min(360, window.innerWidth - viewportPadding * 2)
      const left = Math.max(viewportPadding, Math.min(anchor.left, window.innerWidth - width - viewportPadding))
      const below = Math.max(0, window.innerHeight - anchor.bottom - viewportPadding - 6)
      const above = Math.max(0, anchor.top - viewportPadding - 6)
      const placeAbove = below < estimatedHeight && above > below
      const maxHeight = Math.max(180, placeAbove ? above : below)
      const top = placeAbove
        ? Math.max(viewportPadding, anchor.top - Math.min(estimatedHeight, maxHeight) - 6)
        : anchor.bottom + 6
      setPanelPosition({ left, top, width, maxHeight, mobile: false })
    }
    position()
    window.addEventListener("resize", position)
    window.addEventListener("scroll", position, true)
    return () => { window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true) }
  }, [open, customMode, month])

  const today = dateKey(new Date())
  const rangeLabel = fromDate || toDate
    ? `${fromDate ? dateFromKey(fromDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Start"} – ${toDate ? dateFromKey(toDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "End"}`
    : "All dates"
  const lastDays = (days: number) => {
    const start = new Date()
    start.setDate(start.getDate() - (days - 1))
    onChange(dateKey(start), today)
    setOpen(false)
  }
  const chooseMonth = (offset: number) => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1))
  const firstWeekday = new Date(month.getFullYear(), month.getMonth(), 1).getDay()
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()

  function chooseDay(day: number) {
    const key = dateKey(new Date(month.getFullYear(), month.getMonth(), day))
    if (!selectingEnd) {
      setDraftStart(key)
      setSelectingEnd(true)
      return
    }
    const start = draftStart && draftStart <= key ? draftStart : key
    const end = draftStart && draftStart <= key ? key : draftStart
    onChange(start, end)
    setOpen(false)
  }

  return <div ref={rootRef} className="relative">
    <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`inline-flex h-9 w-full items-center justify-between gap-2 rounded-xl border bg-white px-3 text-left text-[10px] font-semibold shadow-sm outline-none transition hover:border-[#cfc5df] focus:border-[#9985ca] sm:w-auto sm:min-w-[200px] ${open ? "border-[#9985ca] ring-2 ring-[#9985ca]/10" : "border-[#e8e4ee]"}`}><span className="flex min-w-0 items-center gap-2"><CalendarDays size={13} className="shrink-0 text-[#7965b5]"/><span className="truncate text-[#514a68]">{rangeLabel}</span></span><ChevronDown size={13} className={`shrink-0 text-[#887ba8] transition-transform ${open ? "rotate-180" : ""}`} /></button>
    {open && panelPosition && createPortal(<>
      {panelPosition.mobile && <button type="button" aria-label="Close date filter" onClick={() => setOpen(false)} className="fixed inset-0 z-[1199] bg-[#211a33]/25" />}
      <div ref={panelRef} role="dialog" aria-modal={panelPosition.mobile} aria-label="Filter by date" style={{ position: "fixed", left: panelPosition.left, top: panelPosition.top, width: panelPosition.width, maxHeight: panelPosition.maxHeight }} className="z-[1200] overflow-y-auto rounded-2xl border border-[#e7e2ed] bg-white p-3 shadow-[0_18px_45px_-20px_rgba(47,37,71,.4)]">
      <div className="mb-2 text-[8px] font-extrabold uppercase tracking-[.13em] text-[#928ba0]">Quick ranges</div>
      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" onClick={() => { onChange("", ""); setOpen(false) }} className={`h-8 rounded-lg border px-2 text-left text-[9px] font-bold transition ${!fromDate && !toDate ? "border-[#d8cce9] bg-[#f3effa] text-[#5e51a8]" : "border-[#eeeaf3] text-[#726b82] hover:bg-[#faf9fc]"}`}>All dates</button>
        <button type="button" onClick={() => lastDays(1)} className="h-8 rounded-lg border border-[#eeeaf3] px-2 text-left text-[9px] font-bold text-[#726b82] transition hover:bg-[#faf9fc]">Today</button>
        <button type="button" onClick={() => lastDays(7)} className="h-8 rounded-lg border border-[#eeeaf3] px-2 text-left text-[9px] font-bold text-[#726b82] transition hover:bg-[#faf9fc]">Last 7 days</button>
        <button type="button" onClick={() => lastDays(30)} className="h-8 rounded-lg border border-[#eeeaf3] px-2 text-left text-[9px] font-bold text-[#726b82] transition hover:bg-[#faf9fc]">Last 30 days</button>
        <button type="button" onClick={() => { const start = new Date(); start.setDate(1); onChange(dateKey(start), today); setOpen(false) }} className="h-8 rounded-lg border border-[#eeeaf3] px-2 text-left text-[9px] font-bold text-[#726b82] transition hover:bg-[#faf9fc]">This month</button>
        <button type="button" onClick={() => { const now = new Date(); const start = new Date(now.getFullYear(), now.getMonth() - 1, 1); const end = new Date(now.getFullYear(), now.getMonth(), 0); onChange(dateKey(start), dateKey(end)); setOpen(false) }} className="h-8 rounded-lg border border-[#eeeaf3] px-2 text-left text-[9px] font-bold text-[#726b82] transition hover:bg-[#faf9fc]">Last month</button>
      </div>
      <div className="my-3 border-t border-[#f0edf4]" />
      <button type="button" onClick={() => { setCustomMode(true); setDraftStart(""); setSelectingEnd(false) }} className={`mb-2 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[9px] font-bold transition ${customMode ? "border-[#d8cce9] bg-[#f3effa] text-[#5e51a8]" : "border-[#eeeaf3] text-[#726b82] hover:bg-[#faf9fc]"}`}><CalendarDays size={12}/>Custom range</button>
      {customMode && <div className="rounded-xl border border-[#eeeaf3] bg-[#fcfbfd] p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2"><span className="text-[9px] font-bold text-[#5e5670]">{selectingEnd ? `Start: ${dateFromKey(draftStart).toLocaleDateString()}. Choose an end date.` : "Choose a start date, then an end date."}</span><div className="flex gap-1"><button type="button" aria-label="Previous month" onClick={() => chooseMonth(-1)} className="grid h-6 w-6 place-items-center rounded-md text-[#817791] hover:bg-white"><ChevronLeft size={13}/></button><button type="button" aria-label="Next month" onClick={() => chooseMonth(1)} className="grid h-6 w-6 place-items-center rounded-md text-[#817791] hover:bg-white"><ChevronRight size={13}/></button></div></div>
        <div className="mb-1 text-center text-[9px] font-extrabold text-[#514a68]">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</div>
        <div className="grid grid-cols-7 text-center">{["S", "M", "T", "W", "T", "F", "S"].map((day, index) => <span key={`${day}-${index}`} className="py-1 text-[8px] font-bold text-[#aaa3b5]">{day}</span>)}{Array.from({ length: firstWeekday + daysInMonth }, (_, index) => { const day = index - firstWeekday + 1; if (day < 1) return <span key={`blank-${index}`} />; const key = dateKey(new Date(month.getFullYear(), month.getMonth(), day)); const isStart = key === (draftStart || fromDate); const isEnd = key === toDate; const inRange = fromDate && toDate && key >= fromDate && key <= toDate; return <button key={key} type="button" aria-label={dateFromKey(key).toLocaleDateString()} onClick={() => chooseDay(day)} className={`mx-auto grid h-7 w-7 place-items-center rounded-lg text-[9px] font-semibold transition ${isStart || isEnd ? "bg-[#6b58ad] text-white" : inRange ? "bg-[#eee9f7] text-[#5e51a8]" : "text-[#5d566f] hover:bg-[#f0ecf7]"}`}>{day}</button> })}</div>
      </div>}
      </div>
    </>, document.body)}
  </div>
}

export default function TalentCreatorBrandContactsPage() {
  const [brands, setBrands] = useState<TalentCreatorBrandActivity[]>([])
  const [logs, setLogs] = useState<Record<string, TalentCreatorBrandContactLog>>({})
  const [loading, setLoading] = useState(true)
  const [loadingLogId, setLoadingLogId] = useState("")
  const [error, setError] = useState("")
  const [logError, setLogError] = useState("")
  const [query, setQuery] = useState("")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")
  const [expandedBrandId, setExpandedBrandId] = useState("")
  const [selectedMaskedAddress, setSelectedMaskedAddress] = useState("all")
  const [addressMenuOpen, setAddressMenuOpen] = useState("")
  const [activityTypeFilter, setActivityTypeFilter] = useState<"all" | "contact" | "received" | "followup">("all")

  useEffect(() => {
    let live = true
    listMyTalentBrandActivity().then((result) => { if (live) setBrands(result) }).catch((cause) => {
      if (live) setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load brand contacts")
    }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [])

  const from = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null
  const to = toDate ? new Date(`${toDate}T23:59:59`).getTime() : null
  const filteredBrands = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return brands.filter((brand) => {
      if (normalizedQuery && !brand.brandName.toLowerCase().includes(normalizedQuery)) return false
      return [...brand.contactDates, ...brand.receivedDates, ...brand.followupDates].some((value) => inDateRange(value, from, to))
    })
  }, [brands, query, from, to])

  const totals = useMemo(() => brands.reduce((result, brand) => ({
    brands: result.brands + 1,
    contacts: result.contacts + brand.contactCount,
    received: result.received + brand.receivedCount,
    conversations: result.conversations + brand.conversationCount,
    followups: result.followups + brand.followupCount,
    recipients: result.recipients + brand.recipientCount,
  }), { brands: 0, contacts: 0, received: 0, conversations: 0, followups: 0, recipients: 0 }), [brands])

  async function toggleBrand(brand: TalentCreatorBrandActivity) {
    if (expandedBrandId === brand.brandId) { setExpandedBrandId(""); setSelectedMaskedAddress("all"); setAddressMenuOpen(""); setActivityTypeFilter("all"); return }
    setExpandedBrandId(brand.brandId)
    setSelectedMaskedAddress("all")
    setAddressMenuOpen("")
    setActivityTypeFilter("all")
    setLogError("")
    if (logs[brand.brandId]) return
    setLoadingLogId(brand.brandId)
    try {
      const result = await getMyTalentBrandContactLog(brand.brandId)
      setLogs((current) => ({ ...current, [brand.brandId]: result }))
    }
    catch (cause) { setLogError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load this brand log") }
    finally { setLoadingLogId((current) => current === brand.brandId ? "" : current) }
  }

  function getBrandMetrics(brand: TalentCreatorBrandActivity) {
    const expanded = expandedBrandId === brand.brandId
    const visibleContactDates = brand.contactDates.filter((value) => inDateRange(value, from, to))
    const visibleReceivedCount = brand.receivedDates.filter((value) => inDateRange(value, from, to)).length
    const visibleConversationCount = brand.conversationDates.filter((value) => inDateRange(value, from, to)).length
    const visibleFollowupCount = brand.followupDates.filter((value) => inDateRange(value, from, to)).length
    const log = logs[brand.brandId]
    const addressOptions = [...new Set(log?.events.map((event) => event.maskedAddress) || [])].sort()
    const addressFilter = expanded ? selectedMaskedAddress : "all"
    const matchingEvents = log?.events.filter((event) => inDateRange(event.contactedAt, from, to) && (addressFilter === "all" || event.maskedAddress === addressFilter)) || []
    const visibleEvents = matchingEvents.filter((event) => activityTypeFilter === "all" || activityTypeFilter === "contact" && event.type === "contact" || activityTypeFilter === "received" && event.type === "conversation" || activityTypeFilter === "followup" && event.type === "followup")
    const filteredContactDates = log ? matchingEvents.filter((event) => event.type === "contact").map((event) => event.contactedAt) : visibleContactDates
    const visibleContactCount = log ? matchingEvents.filter((event) => event.type === "contact").length : visibleContactDates.length
    const filteredReceivedCount = log ? matchingEvents.filter((event) => event.type === "conversation").length : visibleReceivedCount
    const filteredConversationCount = log ? new Set(matchingEvents.filter((event) => event.type === "conversation").map((event) => event.conversationId)).size : visibleConversationCount
    const filteredFollowupCount = log ? matchingEvents.filter((event) => event.type === "followup").length : visibleFollowupCount
    const filteredRecipientCount = log && expanded ? new Set(matchingEvents.filter((event) => event.type !== "conversation").map((event) => event.maskedAddress)).size : brand.recipientCount
    return { expanded, log, addressOptions, matchingEvents, visibleEvents, filteredContactDates, visibleContactCount, filteredReceivedCount, filteredConversationCount, filteredFollowupCount, filteredRecipientCount }
  }

  function renderBrandCard(brand: TalentCreatorBrandActivity) {
    const metrics = getBrandMetrics(brand)
    return <article key={brand.brandId} className={`min-w-0 overflow-hidden rounded-2xl border shadow-[0_5px_20px_-16px_rgba(47,37,71,.28)] ${metrics.expanded ? "border-[#dcd3eb] bg-[#fcfbfd]" : "border-[#eae7f0] bg-white"}`}>
      <button type="button" aria-expanded={metrics.expanded} onClick={() => void toggleBrand(brand)} className="flex w-full flex-col items-stretch gap-0 p-4 text-left transition hover:bg-[#fcfbfe]">
        <span className="flex min-w-0 items-center gap-3 lg:gap-2.5"><BrandMark brand={brand} /><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-extrabold text-[#39334f]">{brand.brandName}</span><span className="mt-0.5 block truncate text-[8px] text-[#928ba0]">{metrics.filteredRecipientCount} addresses · {metrics.visibleContactCount} sent · {metrics.filteredReceivedCount} received · {metrics.filteredConversationCount} conversations · {metrics.filteredFollowupCount} follow-ups</span></span><span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[#f5f1fb] text-[#7965b5]">{metrics.expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</span></span>
      </button>
    </article>
  }

  function renderMobileBrand(brand: TalentCreatorBrandActivity) {
    const metrics = getBrandMetrics(brand)
    return <article key={brand.brandId} className="py-2">
      <button type="button" aria-expanded={metrics.expanded} onClick={() => void toggleBrand(brand)} className="flex w-full items-center gap-3 rounded-2xl border border-[#eae7f0] bg-white px-3 py-3 text-left shadow-[0_4px_16px_-14px_rgba(47,37,71,.3)] transition hover:bg-[#fcfbfe]">
        <BrandMark brand={brand} />
        <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-extrabold text-[#39334f]">{brand.brandName}</span><span className="mt-0.5 block truncate text-[8px] text-[#928ba0]">{metrics.filteredRecipientCount} addresses · {metrics.visibleContactCount} sent · {metrics.filteredReceivedCount} received · {metrics.filteredConversationCount} conversations · {metrics.filteredFollowupCount} follow-ups</span></span>
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[#f5f1fb] text-[#7965b5]">{metrics.expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</span>
      </button>
      {metrics.expanded && renderBrandDetails(brand, "mt-2")}
    </article>
  }

  function renderBrandDetails(brand: TalentCreatorBrandActivity, layoutClass = "lg:col-span-2") {
    const { log, addressOptions, matchingEvents, visibleEvents, filteredContactDates } = getBrandMetrics(brand)
    return <div key={`details-${brand.brandId}`} className={`${layoutClass} min-w-0 rounded-2xl border border-[#dcd3eb] bg-[#fcfbfd] px-4 py-4 sm:px-5`}>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><h3 className="text-[9px] font-extrabold uppercase tracking-[.12em] text-[#827b91]">{brand.brandName} · Activity details</h3><p className="mt-1 text-[8px] text-[#928ba0]">Choose a recipient to update the contact dates and activity counts below.</p></div><div className="relative z-10 min-w-[210px]"><span className="mb-1 block text-[8px] font-bold uppercase tracking-wider text-[#8d869b]">Filter by address</span><button type="button" aria-haspopup="listbox" aria-expanded={addressMenuOpen === brand.brandId} onClick={() => setAddressMenuOpen((current) => current === brand.brandId ? "" : brand.brandId)} className="flex h-9 w-full items-center justify-between gap-2 rounded-xl border border-[#e5e0eb] bg-white px-3 text-left text-[9px] font-semibold text-[#514a68] shadow-sm outline-none transition hover:border-[#cfc5df] focus:border-[#9985ca]"><span className="truncate">{selectedMaskedAddress === "all" ? `All addresses · ${brand.recipientCount}` : selectedMaskedAddress}</span><ChevronDown size={13} className={`shrink-0 text-[#887ba8] transition-transform ${addressMenuOpen === brand.brandId ? "rotate-180" : ""}`} /></button>{addressMenuOpen === brand.brandId && <div role="listbox" aria-label="Filter by address" className="absolute right-0 top-full mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[#e7e2ed] bg-white p-1.5 shadow-[0_14px_36px_-18px_rgba(47,37,71,.38)]"><button type="button" role="option" aria-selected={selectedMaskedAddress === "all"} onClick={() => { setSelectedMaskedAddress("all"); setAddressMenuOpen("") }} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[9px] font-semibold text-[#514a68] hover:bg-[#f7f4fb]">All addresses <span className="flex items-center gap-2 text-[8px] text-[#928ba0]">{brand.recipientCount}{selectedMaskedAddress === "all" && <Check size={12} className="text-[#7059ac}" />}</span></button>{addressOptions.map((address) => <button key={address} type="button" role="option" aria-selected={selectedMaskedAddress === address} onClick={() => { setSelectedMaskedAddress(address); setAddressMenuOpen("") }} className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[9px] font-semibold text-[#514a68] hover:bg-[#f7f4fb]"><span className="truncate">{address}</span>{selectedMaskedAddress === address && <Check size={12} className="shrink-0 text-[#7059ac]" />}</button>)}</div>}</div></div>
      <div className="grid gap-2 sm:grid-cols-2"><div className="rounded-xl border border-[#ece8f1] bg-white px-3 py-2"><div className="text-[8px] font-bold uppercase tracking-wider text-[#958ea2]">First contact</div><div className="mt-1 text-[10px] font-extrabold text-[#524a66]">{dateLabel(filteredContactDates[0] || null)}</div></div><div className="rounded-xl border border-[#ece8f1] bg-white px-3 py-2"><div className="text-[8px] font-bold uppercase tracking-wider text-[#958ea2]">Last contact</div><div className="mt-1 text-[10px] font-extrabold text-[#524a66]">{dateLabel(filteredContactDates[filteredContactDates.length - 1] || null)}</div></div></div>
      <div className="mt-4 flex flex-col gap-2 border-b border-[#f0edf4] pb-2.5 lg:flex-row lg:items-center lg:justify-between"><h3 className="text-[9px] font-extrabold uppercase tracking-[.12em] text-[#827b91]">Contact, conversation and follow-up history</h3><div className="flex flex-wrap items-center gap-1.5 lg:justify-end" aria-label="Filter activity type">{([{ id: "all", label: "All", count: matchingEvents.length }, { id: "contact", label: "Contacts", count: matchingEvents.filter((event) => event.type === "contact").length }, { id: "received", label: "Received", count: matchingEvents.filter((event) => event.type === "conversation").length }, { id: "followup", label: "Follow-ups", count: matchingEvents.filter((event) => event.type === "followup").length }] as const).map((filter) => <button key={filter.id} type="button" aria-pressed={activityTypeFilter === filter.id} onClick={() => setActivityTypeFilter(filter.id)} className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[8px] font-bold transition ${activityTypeFilter === filter.id ? "border-[#d8cce9] bg-[#f3effa] text-[#5e51a8]" : "border-transparent bg-transparent text-[#817b90] hover:border-[#e8e4ee] hover:bg-white"}`}>{filter.label}<span className={`rounded-md px-1 py-0.5 text-[7px] tabular-nums ${activityTypeFilter === filter.id ? "bg-white text-[#5e51a8]" : "bg-[#f0eef3] text-[#918ba0]"}`}>{filter.count}</span></button>)}</div></div>
      {loadingLogId === brand.brandId ? <div className="py-5 text-[10px] text-[#898398] animate-pulse">Loading activity…</div> : logError && !log ? <p role="alert" className="mt-2 rounded-lg bg-rose-50 p-2.5 text-[9px] text-rose-700">{logError}</p> : visibleEvents.length ? <div className="mt-2 divide-y divide-[#f0edf4] rounded-xl border border-[#ece8f1] bg-white">{visibleEvents.map((event) => { const eventLabel = event.type === "contact" ? "Contact" : event.type === "conversation" ? "Conversation" : "Follow-up"; const EventIcon = event.type === "contact" ? MailPlus : event.type === "conversation" ? MessageCircle : Repeat; const eventTone = event.type === "conversation" ? "bg-[#faedf6] text-[#bd4699]" : event.type === "followup" ? "bg-[#f4f0fa] text-[#7865a6]" : "bg-[#f0ebfa] text-[#7059ac]"; return <div key={event.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(130px,.65fr)_minmax(145px,.8fr)]"><span className="flex min-w-0 items-center gap-2"><span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${eventTone}`}><EventIcon size={12} /></span><span className="min-w-0"><span className="block text-[9px] font-extrabold text-[#514a68]">{eventLabel}</span><span className="block truncate text-[8px] text-[#8c8599]">{event.maskedAddress}</span></span></span><span className="text-[8px] font-semibold text-[#827b91]">{event.type === "conversation" ? "Reply received" : event.status === "delivered" ? "Delivered" : "Sent"}</span><time className="col-start-2 row-start-1 text-right text-[8px] text-[#928ba0] sm:col-start-3">{dateLabel(event.contactedAt, true)}</time></div>})}</div> : <p className="mt-2 rounded-xl border border-dashed border-[#e5e0ed] bg-white px-3 py-5 text-center text-[9px] text-[#928ba0]">No contacts, conversations or follow-ups match these filters.</p>}
    </div>
  }

  return <div className="space-y-5 pb-4">
    <header>
      <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.16em] text-[#806bb8]"><Building2 size={13} />Your brand activity</div>
      <h1 className="mt-1 text-2xl font-black tracking-tight text-[#302b43]">Brands contacted for you</h1>
      <p className="mt-1 max-w-2xl text-xs leading-5 text-[#898398]">Track new contacts, replies and follow-ups sent by your Talent Manager for each brand.</p>
    </header>

    <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
      <SummaryTile label="Brands contacted" value={totals.brands} icon={Building2} />
      <SummaryTile label="Contact addresses" value={totals.recipients} icon={AtSign} />
      <SummaryTile label="Contacts sent" value={totals.contacts} icon={MailPlus} />
      <SummaryTile label="Emails received" value={totals.received} icon={Inbox} />
      <SummaryTile label="Conversations" value={totals.conversations} icon={MessageCircle} />
      <SummaryTile label="Follow-ups sent" value={totals.followups} icon={Repeat} />
    </section>

    <section className="overflow-hidden rounded-3xl border border-[#eae7f0] bg-white">
      <div className="border-b border-[#f0edf4] p-3.5 sm:p-4">
        <div className="mb-3 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-[11px] font-extrabold text-[#39334f]">Your brand contacts</h2><p className="mt-0.5 text-[9px] text-[#928ba0]">{filteredBrands.length} {filteredBrands.length === 1 ? "brand" : "brands"} · received counts incoming emails; conversations count threads with a reply</p></div><span className="text-[8px] font-semibold text-[#948da2]">Follow-ups are separate · recipient addresses are masked</span></div>
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <label className="relative block min-w-0 flex-1"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a09aac]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a brand" className="h-9 w-full rounded-xl border border-[#e8e4ee] bg-white pl-9 pr-3 text-[10px] text-[#514a68] outline-none focus:border-[#9985ca]" /></label>
          <DateRangeFilter fromDate={fromDate} toDate={toDate} onChange={(nextFrom, nextTo) => { setFromDate(nextFrom); setToDate(nextTo) }} />
        </div>
      </div>
      {error && <p role="alert" className="m-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
      {loading ? <div role="status" aria-label="Loading brand contacts" className="flex min-h-[55dvh] items-center justify-center"><LoaderCircle size={22} className="animate-spin text-[#7965b5]" /></div> : filteredBrands.length ? <div className="px-3 py-3 sm:px-4 lg:py-4">
        <div className="divide-y divide-[#f1eef5] lg:hidden">{filteredBrands.map((brand) => renderMobileBrand(brand))}</div>
        <div className="hidden space-y-3 lg:block">
          {Array.from({ length: Math.ceil(filteredBrands.length / 2) }, (_, rowIndex) => {
            const rowBrands = filteredBrands.slice(rowIndex * 2, rowIndex * 2 + 2)
            const expandedBrand = rowBrands.find((brand) => expandedBrandId === brand.brandId)
            return <div key={rowBrands[0]?.brandId || rowIndex} className="grid grid-cols-2 gap-3">
              {rowBrands.map((brand) => renderBrandCard(brand))}
              {expandedBrand && renderBrandDetails(expandedBrand)}
            </div>
          })}
        </div>
      </div> : <div className="px-4 py-12 text-center"><Building2 size={22} className="mx-auto text-[#b4abc3]" /><h3 className="mt-3 text-xs font-extrabold text-[#514a68]">No brand contacts found</h3><p className="mt-1 text-[10px] text-[#928ba0]">Try another search or date range.</p></div>}
    </section>
  </div>
}
