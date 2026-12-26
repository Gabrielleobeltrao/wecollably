import { useEffect, useState } from "react"
import { ArrowRight, Radar, RefreshCw, Search, X } from "lucide-react"
import Portal from "../Portal"
import { getAdminHunterLogs, getAdminHunterStatus, type AdminHunterAuditAction, type AdminHunterAuditEvent, type AdminHunterAuditSummary, type AdminHunterAuditTrigger, type AdminHunterAuditWindow, type AdminHunterStatus } from "../../lib/api"

const actionLabels: Record<AdminHunterAuditAction, string> = {
  discover: "Discover",
  domain_search: "Domain Search",
  domain_refresh: "Automatic refresh",
  contact_approved: "Contact approved",
  contact_rejected: "Contact rejected",
  brand_created: "Brand added",
}
const filters: Array<{ value: "all" | AdminHunterAuditAction; label: string }> = [
  { value: "all", label: "All activity" },
  { value: "discover", label: "Discover" },
  { value: "domain_search", label: "Domain Search" },
  { value: "domain_refresh", label: "Automatic refresh" },
  { value: "brand_created", label: "Brands added" },
  { value: "contact_approved", label: "Approved contacts" },
  { value: "contact_rejected", label: "Rejected contacts" },
]
const timeWindows: Array<{ value: AdminHunterAuditWindow; label: string }> = [
  { value: "lifetime", label: "Lifetime" },
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
]
const triggers: Array<{ value: "all" | AdminHunterAuditTrigger; label: string }> = [
  { value: "all", label: "All sources" },
  { value: "manual", label: "Manual" },
  { value: "automatic", label: "Automatic" },
]

function eventDescription(event: AdminHunterAuditEvent) {
  if (event.action === "discover") return `“${event.query || "Search"}” · ${event.resultCount || 0} companies found`
  if (event.action === "domain_search") return `${event.brandName || event.domain} · ${event.newContacts || 0} new contacts · ${event.creditsUsed || 0} ${event.creditUnit || "credits"}`
  if (event.action === "domain_refresh") return `${event.brandName || event.domain} · ${event.newContacts || 0} new · ${event.updatedContacts || 0} updated · ${event.removedContacts || 0} removed · ${event.failureCount || 0} failed · ${event.creditsUsed || 0} ${event.creditUnit || "credits"}${event.cached ? " · cached" : ""}`
  if (event.action === "brand_created") return `${event.brandName || event.domain} · ${event.newContacts || 0} Hunter contacts added`
  const email = String(event.details?.[0]?.email || "")
  return `${event.brandName || event.domain}${email ? ` · ${email}` : ""}`
}

function formatCycleResetDate(value: string | null | undefined) {
  if (!value) return null
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return value
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date)
}

function EventRow({ event }: { event: AdminHunterAuditEvent }) {
  return <li className="flex min-w-0 items-start gap-2.5 py-2.5">
    <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#f1eef9] text-[#62558e]">{event.action === "discover" ? <Search size={13} /> : <Radar size={13} />}</span>
    <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="text-[10px] font-bold text-[#302b4f]">{(event.action === "domain_search" || event.action === "domain_refresh") && event.cached ? `${actionLabels[event.action]} · cached` : actionLabels[event.action]}</span>{event.outcome === "failed" && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[8px] font-bold uppercase text-red-600">Failed</span>}{event.domain && <span className="text-[9px] text-[#8a8599]">{event.domain}</span>}</div><p className="mt-0.5 truncate text-[9px] text-[#6d687d]">{eventDescription(event)}</p></div>
    <time className="shrink-0 text-[9px] text-[#9893a5]">{new Date(event.createdAt).toLocaleDateString()}</time>
  </li>
}

export default function AdminHunterOverviewCard() {
  const [status, setStatus] = useState<AdminHunterStatus | null>(null)
  const [recent, setRecent] = useState<AdminHunterAuditEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<"all" | AdminHunterAuditAction>("all")
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [events, setEvents] = useState<AdminHunterAuditEvent[]>([])
  const [logsLoading, setLogsLoading] = useState(false)
  const [windowRange, setWindowRange] = useState<AdminHunterAuditWindow>("30d")
  const [trigger, setTrigger] = useState<"all" | AdminHunterAuditTrigger>("all")
  const [summary, setSummary] = useState<AdminHunterAuditSummary>({ newContacts: 0, updatedContacts: 0, removedContacts: 0, successCount: 0, lossCount: 0, failureCount: 0, creditsUsed: 0 })
  const [overviewSummary, setOverviewSummary] = useState<AdminHunterAuditSummary>({ newContacts: 0, updatedContacts: 0, removedContacts: 0, successCount: 0, lossCount: 0, failureCount: 0, creditsUsed: 0 })

  useEffect(() => {
    let alive = true
    getAdminHunterStatus()
      .then(nextStatus => { if (alive) setStatus(nextStatus) })
      .catch(() => undefined)
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    getAdminHunterLogs({ limit: 5, window: windowRange })
      .then(logs => { if (alive) { setRecent(logs.events); setOverviewSummary(logs.summary) } })
      .catch(() => undefined)
    return () => { alive = false }
  }, [windowRange])

  useEffect(() => {
    if (!open) return
    let alive = true
    setLogsLoading(true)
    getAdminHunterLogs({ page, limit: 20, action, trigger, window: windowRange })
      .then(result => { if (alive) { setEvents(result.events); setTotal(result.total); setSummary(result.summary) } })
      .catch(() => { if (alive) { setEvents([]); setTotal(0) } })
      .finally(() => { if (alive) setLogsLoading(false) })
    return () => { alive = false }
  }, [open, page, action, trigger, windowRange])

  const creditsRemaining = status?.provider?.requests?.credits?.remaining
  const providerCreditsUsed = status?.provider?.requests?.credits?.used
  const creditsUsed = providerCreditsUsed ?? status?.emailCreditsUsed
  const cycleResetDate = formatCycleResetDate(status?.provider?.resetDate)
  const pages = Math.max(1, Math.ceil(total / 20))

  return <>
    <section className="mt-4 overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0edf6] px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f1eef9] text-[#62558e]"><Radar size={15} /></span><div><h2 className="text-xs font-bold text-[#302b4f]">Hunter activity</h2><p className="mt-0.5 text-[9px] text-[#9691a4]">Provider quota and recent brand discovery</p></div></div>
        <div className="flex items-center gap-2"><select aria-label="Hunter activity time range" value={windowRange} onChange={event => setWindowRange(event.target.value as AdminHunterAuditWindow)} className="h-7 rounded-lg border border-[#e7e4ee] bg-white px-2 text-[9px] font-semibold text-[#62558e] outline-none">{timeWindows.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select><button type="button" onClick={() => { setPage(1); setOpen(true) }} className="inline-flex items-center gap-1 text-[10px] font-bold text-[#62558e] hover:underline">View all logs <ArrowRight size={12} /></button></div>
      </header>
      <div className="grid grid-cols-2 gap-px bg-[#f0edf6] sm:grid-cols-5">
        <div className="bg-white px-4 py-3"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Credits remaining</div><div className="mt-1 text-base font-bold tabular-nums text-[#302b4f]">{loading ? "—" : creditsRemaining == null ? "—" : creditsRemaining.toLocaleString()}</div></div>
        <div className="bg-white px-4 py-3"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Credits used</div><div className="mt-1 text-base font-bold tabular-nums text-[#302b4f]">{loading ? "—" : (creditsUsed ?? 0).toLocaleString()}<span className="ml-1 text-[9px] font-medium text-[#9893a5]">this month</span></div></div>
        <div className="bg-white px-4 py-3"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Free Discover searches</div><div className="mt-1 text-base font-bold tabular-nums text-[#302b4f]">{loading ? "—" : (status?.discoverSearches ?? 0).toLocaleString()}</div></div>
        <div className="bg-white px-4 py-3"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Pending review · expiring soon</div><div className="mt-1 text-base font-bold tabular-nums text-[#302b4f]">{loading ? "—" : `${status?.pendingCount ?? 0} · ${status?.dueCount ?? 0}`}</div></div>
        <div className="bg-white px-4 py-3"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Cycle resets</div><div className="mt-1 text-base font-bold tabular-nums text-[#302b4f]">{loading ? "—" : cycleResetDate || "Unavailable"}</div><div className="mt-0.5 text-[9px] font-medium capitalize text-[#9893a5]">{status?.provider?.planName || "Hunter plan"}</div></div>
      </div>
      <div className="grid grid-cols-2 gap-px border-t border-[#f0edf6] bg-[#f0edf6] sm:grid-cols-5">
        <div className="bg-white px-4 py-2.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">New found</div><div className="mt-0.5 text-sm font-bold tabular-nums text-[#302b4f]">{overviewSummary.newContacts.toLocaleString()}</div></div>
        <div className="bg-white px-4 py-2.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Updated</div><div className="mt-0.5 text-sm font-bold tabular-nums text-[#302b4f]">{overviewSummary.updatedContacts.toLocaleString()}</div></div>
        <div className="bg-white px-4 py-2.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Removed</div><div className="mt-0.5 text-sm font-bold tabular-nums text-[#302b4f]">{overviewSummary.removedContacts.toLocaleString()}</div></div>
        <div className="bg-white px-4 py-2.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Successful results</div><div className="mt-0.5 text-sm font-bold tabular-nums text-[#302b4f]">{overviewSummary.successCount.toLocaleString()}</div></div>
        <div className="bg-white px-4 py-2.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-[#9893a5]">Lost / failed</div><div className="mt-0.5 text-sm font-bold tabular-nums text-[#302b4f]">{(overviewSummary.lossCount + overviewSummary.failureCount).toLocaleString()}</div></div>
      </div>
      <div className="px-4 py-2 sm:px-5"><ul className="divide-y divide-[#f3f1f7]">{recent.map(event => <EventRow key={event._id} event={event} />)}{!loading && !recent.length && <li className="py-4 text-center text-[10px] text-[#9893a5]">No Hunter activity yet.</li>}</ul></div>
    </section>

    {open && <Portal><div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm sm:p-5" onClick={event => { if (event.target === event.currentTarget) setOpen(false) }}>
      <section role="dialog" aria-modal="true" aria-labelledby="hunter-logs-title" className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#e8e4f0] bg-white shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-[#eceaf2] px-4 py-3.5 sm:px-5"><div className="flex items-center gap-2.5"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f1eef9] text-[#62558e]"><Radar size={15} /></span><div><h3 id="hunter-logs-title" className="text-sm font-bold text-[#302b4f]">Hunter logs</h3><p className="mt-0.5 text-[10px] text-[#918ba0]">Discover searches, email searches, approvals, and brands added</p></div></div><button type="button" onClick={() => setOpen(false)} aria-label="Close Hunter logs" className="grid h-8 w-8 place-items-center rounded-full text-[#7b7890] hover:bg-[#f3f1f7]"><X size={16} /></button></header>
        <div className="border-b border-[#f0edf6] px-4 py-3 sm:px-5"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-1.5">{filters.map(option => <button key={option.value} type="button" aria-pressed={action === option.value} onClick={() => { setAction(option.value); setPage(1) }} className={`h-7 rounded-full border px-2.5 text-[9px] font-bold ${action === option.value ? "border-[#62558e] bg-[#f1eef9] text-[#62558e]" : "border-[#e7e4ee] text-[#817c91] hover:border-[#cfc9de]"}`}>{option.label}</button>)}</div><select aria-label="Hunter log time range" value={windowRange} onChange={event => { setWindowRange(event.target.value as AdminHunterAuditWindow); setPage(1) }} className="h-7 rounded-lg border border-[#e7e4ee] bg-white px-2 text-[9px] font-semibold text-[#62558e] outline-none">{timeWindows.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div><div className="flex flex-wrap gap-1.5">{triggers.map(option => <button key={option.value} type="button" aria-pressed={trigger === option.value} onClick={() => { setTrigger(option.value); setPage(1) }} className={`h-6 rounded-full border px-2.5 text-[9px] font-semibold ${trigger === option.value ? "border-[#8176b8] bg-[#f7f5fc] text-[#51458c]" : "border-[#ebe9f0] text-[#89849a] hover:border-[#d5d0e1]"}`}>{option.label}</button>)}</div><p className="mt-2 text-[9px] text-[#9691a4]">Showing {timeWindows.find(option => option.value === windowRange)?.label.toLowerCase()} · {summary.newContacts} new · {summary.updatedContacts} updated · {summary.removedContacts} removed · {summary.successCount} successful · {summary.lossCount + summary.failureCount} lost / failed</p></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2 sm:px-5">{logsLoading ? <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#8b869a]"><RefreshCw size={13} className="animate-spin" /> Loading Hunter logs…</div> : events.length ? <ul className="divide-y divide-[#f0edf6]">{events.map(event => <li key={event._id} className="py-3"><EventRow event={event} />{!!event.details?.length && <details className="ml-9 mt-1"><summary className="cursor-pointer text-[9px] font-semibold text-[#62558e]">View {event.details.length} result{event.details.length === 1 ? "" : "s"}</summary><div className="mt-2 space-y-1.5">{event.details.slice(0, 100).map((detail, index) => <div key={`${String(detail.domain || detail.email || detail.name || "result")}-${index}`} className="rounded-lg bg-[#faf9fc] px-2.5 py-2 text-[9px] text-[#625e70]">{String(detail.name || detail.email || "Contact")}{detail.domain ? ` · ${String(detail.domain)}` : ""}{detail.firstname ? ` · ${String(detail.firstname)}` : ""}{detail.verificationStatus ? ` · ${String(detail.verificationStatus)}` : ""}</div>)}</div></details>}</li>)}</ul> : <p className="py-12 text-center text-xs text-[#9893a5]">No Hunter logs match this filter.</p>}</div>
        <footer className="flex items-center justify-between gap-3 border-t border-[#eceaf2] px-4 py-3 sm:px-5"><span className="text-[10px] text-[#918ba0]">{total.toLocaleString()} log{total === 1 ? "" : "s"} · page {page} of {pages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1 || logsLoading} onClick={() => setPage(value => Math.max(1, value - 1))} className="h-8 rounded-lg border border-[#e6e8ee] px-3 text-[10px] font-bold text-[#625d76] disabled:opacity-40">Previous</button><button type="button" disabled={page >= pages || logsLoading} onClick={() => setPage(value => Math.min(pages, value + 1))} className="h-8 rounded-lg border border-[#e6e8ee] px-3 text-[10px] font-bold text-[#625d76] disabled:opacity-40">Next</button></div></footer>
      </section>
    </div></Portal>}
  </>
}
