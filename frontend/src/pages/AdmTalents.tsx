import { useEffect, useMemo, useState } from "react"
import {
  Activity, AlertCircle, ArrowDownLeft, ArrowUpRight, BriefcaseBusiness,
  ChevronDown, CirclePause, CirclePlay, Clock3, Link2, LoaderCircle,
  Plus, Search, UserRoundPlus, UsersRound, X,
} from "lucide-react"
import {
  enableAdminTalentManager, getAdminTalentOverview, linkAdminTalentCreator,
  searchAdminTalentCreators, updateAdminTalentManager, updateAdminTalentRelationship,
  type AdminTalentAccount, type AdminTalentManagerRow, type AdminTalentOverview,
} from "../lib/api"

function dateLabel(value: string | null | undefined) {
  if (!value) return "No recent activity"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "No recent activity" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

function accountInitials(value: string) {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?"
}

function MetricCard({ label, value, detail, icon }: { label: string; value: number; detail: string; icon: React.ReactNode }) {
  return <article className="rounded-2xl border border-[#e9e4f0] bg-white p-4 shadow-sm">
    <div className="flex items-start justify-between gap-3"><span className="text-[10px] font-bold uppercase tracking-[.12em] text-[#8c849b]">{label}</span><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f4f0fa] text-[#715d9b]">{icon}</span></div>
    <div className="mt-2 text-2xl font-extrabold tabular-nums text-[#342e53]">{value.toLocaleString()}</div>
    <p className="mt-1 text-[10px] leading-4 text-[#8c849b]">{detail}</p>
  </article>
}

export default function AdmTalents() {
  const [overview, setOverview] = useState<AdminTalentOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [days, setDays] = useState<number | "24h" | "today">(30)
  const [search, setSearch] = useState("")
  const [expandedId, setExpandedId] = useState("")
  const [enableManagerOpen, setEnableManagerOpen] = useState(false)
  const [managerQuery, setManagerQuery] = useState("")
  const [managerMatches, setManagerMatches] = useState<AdminTalentAccount[]>([])
  const [managerSearchError, setManagerSearchError] = useState("")
  const [linkingManagerId, setLinkingManagerId] = useState("")
  const [creatorQuery, setCreatorQuery] = useState("")
  const [creatorMatches, setCreatorMatches] = useState<AdminTalentAccount[]>([])
  const [creatorSearchError, setCreatorSearchError] = useState("")
  const [creatorTargetManagerId, setCreatorTargetManagerId] = useState("")

  async function refresh(showLoading = false) {
    if (showLoading) setLoading(true)
    setError("")
    try { setOverview(await getAdminTalentOverview(days)) }
    catch (cause: any) { setError(cause?.message || "Could not load Talents administration") }
    finally { setLoading(false) }
  }

  useEffect(() => { void refresh(true) }, [days])
  useEffect(() => {
    if (!enableManagerOpen || managerQuery.trim().length < 2) { setManagerMatches([]); setManagerSearchError(""); return }
    const timer = window.setTimeout(() => {
      setManagerSearchError("")
      void searchAdminTalentCreators(managerQuery, "manager").then(setManagerMatches).catch((cause: any) => { setManagerMatches([]); setManagerSearchError(cause?.message || "Could not search accounts") })
    }, 220)
    return () => window.clearTimeout(timer)
  }, [enableManagerOpen, managerQuery])
  useEffect(() => {
    if (!creatorTargetManagerId || creatorQuery.trim().length < 2) { setCreatorMatches([]); setCreatorSearchError(""); return }
    let canceled = false
    const timer = window.setTimeout(() => {
      setCreatorSearchError("")
      void searchAdminTalentCreators(creatorQuery).then((matches) => {
        if (!canceled) setCreatorMatches(matches.filter((account) => account && typeof account.id === "string" && typeof account.name === "string" && typeof account.email === "string"))
      }).catch((cause: any) => {
        if (canceled) return
        setCreatorMatches([])
        setCreatorSearchError(cause?.message || "Could not search accounts")
      })
    }, 220)
    return () => { canceled = true; window.clearTimeout(timer) }
  }, [creatorTargetManagerId, creatorQuery])

  const filteredManagers = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return overview?.managers || []
    return (overview?.managers || []).filter((item) => `${item.manager.name} ${item.manager.email} ${item.creators.map((row) => `${row.creator.name} ${row.creator.email}`).join(" ")}`.toLowerCase().includes(term))
  }, [overview, search])

  async function enableManager(account: AdminTalentAccount) {
    setSaving(true); setError("")
    try {
      await enableAdminTalentManager(account.id)
      setEnableManagerOpen(false); setManagerQuery(""); setManagerMatches([])
      await refresh()
    } catch (cause: any) { setError(cause?.message || "Could not enable this manager") }
    finally { setSaving(false) }
  }

  async function setManagerStatus(manager: AdminTalentManagerRow, status: "active" | "paused") {
    setSaving(true); setError("")
    try { await updateAdminTalentManager(manager.id, status); await refresh() }
    catch (cause: any) { setError(cause?.message || "Could not update manager") }
    finally { setSaving(false) }
  }

  async function linkCreator(managerId: string, creator: AdminTalentAccount) {
    const previousManagerId = creator.talentRelationship?.managerUserId
    const previousManager = overview?.managers.find((row) => row.id === previousManagerId)
    if (previousManagerId && previousManagerId !== managerId && !window.confirm(
      `Transfer ${creator.name} from ${previousManager?.manager.name || "the current manager"} to ${overview?.managers.find((row) => row.id === managerId)?.manager.name || "this manager"}? Talent email threads, contact history, offers, inbox categories, templates and the creator–manager chat will move to the new manager. The previous manager will lose access. The creator's normal Creator inbox stays separate.`,
    )) return
    setSaving(true); setError("")
    try {
      await linkAdminTalentCreator(managerId, creator.id)
      setCreatorTargetManagerId(""); setCreatorQuery(""); setCreatorMatches([])
      await refresh()
    } catch (cause: any) { setError(cause?.message || "Could not link this creator") }
    finally { setSaving(false) }
  }

  async function setRelationshipStatus(relationshipId: string, status: "active" | "paused" | "ended") {
    if (status === "ended" && !window.confirm("End this manager–creator relationship? The accounts and their data will stay unchanged.")) return
    setSaving(true); setError("")
    try { await updateAdminTalentRelationship(relationshipId, status); await refresh() }
    catch (cause: any) { setError(cause?.message || "Could not update creator relationship") }
    finally { setSaving(false) }
  }

  return <main className="min-h-full bg-[#fbfaff] px-4 py-5 sm:px-7 sm:py-7 lg:px-9">
    <div className="mx-auto max-w-7xl">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl gradient-brand text-white shadow-sm"><BriefcaseBusiness size={19} /></span><div><p className="text-[9px] font-extrabold uppercase tracking-[.18em] text-[#8d80a8]">Creator representation</p><h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-[#342e53] sm:text-2xl">WeCollably Talents</h1><p className="mt-1 max-w-2xl text-[11px] leading-5 text-[#80798f]">Designate active Creator workspace accounts as talent managers, including Admin accounts, and assign the creators they manage. Admin privileges stay intact.</p></div></div>
        <button type="button" onClick={() => { setEnableManagerOpen(true); setManagerQuery("") }} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full gradient-brand px-4 text-[11px] font-extrabold text-white shadow-sm transition hover:brightness-105"><Plus size={15} /> Enable a manager</button>
      </header>

      {error && <div role="alert" className="mt-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-[11px] text-rose-800"><AlertCircle size={15} className="mt-0.5 shrink-0" /><span>{error}</span><button type="button" onClick={() => setError("")} className="ml-auto"><X size={14} /></button></div>}

      <section className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricCard label="Talent managers" value={overview?.totals.activeManagers || 0} detail={`${overview?.totals.managers || 0} enabled accounts`} icon={<BriefcaseBusiness size={16} />} />
        <MetricCard label="Linked creators" value={overview?.totals.activeCreators || 0} detail={`${overview?.totals.linkedCreators || 0} current relationships`} icon={<UsersRound size={16} />} />
        <MetricCard label={`Emails sent · ${typeof days === "number" ? `${days}d` : days === "24h" ? "24h" : "Today"}`} value={overview?.totals.sent || 0} detail="Across linked Creator accounts only" icon={<ArrowUpRight size={16} />} />
        <MetricCard label={`Inbound · ${typeof days === "number" ? `${days}d` : days === "24h" ? "24h" : "Today"}`} value={overview?.totals.received || 0} detail={`${overview?.totals.unreadConversations || 0} unread conversations across linked accounts`} icon={<ArrowDownLeft size={16} />} />
      </section>

      <section className="mt-7 overflow-hidden rounded-2xl border border-[#e9e4f0] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eeeaf3] px-4 py-4 sm:px-5">
        <div><h2 className="text-sm font-extrabold text-[#403957]">Managers and their rosters</h2><p className="mt-1 text-[10px] text-[#898297]">Counts include only private Talent email threads currently assigned to each manager.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9a93a7]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search managers or creators" className="h-9 w-52 rounded-full border border-[#e7e2ed] bg-white pl-8 pr-3 text-[10px] text-[#514a68] outline-none focus:border-[#a999c5]" /></label>
            <select value={days} onChange={(event) => setDays(event.target.value === "24h" || event.target.value === "today" ? event.target.value : Number(event.target.value))} aria-label="Talent overview date range" className="h-9 rounded-full border border-[#e7e2ed] bg-white px-3 text-[10px] font-semibold text-[#625b71] outline-none"><option value="24h">Last 24 hours</option><option value="today">Today · New York</option><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>12 months</option></select>
          </div>
        </div>
        {loading ? <div className="flex items-center justify-center gap-2 px-5 py-16 text-xs text-[#837b91]"><LoaderCircle size={16} className="animate-spin" /> Loading Talents data…</div>
          : filteredManagers.length === 0 ? <div className="px-5 py-14 text-center"><UsersRound size={24} className="mx-auto text-[#b3a8c4]" /><p className="mt-3 text-xs font-bold text-[#514a68]">{search ? "No managers or linked creators match" : "No Talent Managers yet"}</p><p className="mt-1 text-[10px] text-[#90899e]">Enable an existing Creator account to start building a roster.</p></div>
          : <div className="divide-y divide-[#f0edf4]">{filteredManagers.map((manager) => <ManagerCard
            key={manager.id}
            overview={overview}
            manager={manager}
            expanded={expandedId === manager.id}
            saving={saving}
            creatorTargetManagerId={creatorTargetManagerId}
            creatorQuery={creatorQuery}
            creatorMatches={creatorMatches}
            creatorSearchError={creatorSearchError}
            onToggle={() => setExpandedId((current) => current === manager.id ? "" : manager.id)}
            onManagerStatus={(status) => void setManagerStatus(manager, status)}
            onAddCreator={() => { setCreatorTargetManagerId(manager.id); setCreatorQuery(""); setCreatorMatches([]) }}
            onCancelAddCreator={() => { setCreatorTargetManagerId(""); setCreatorQuery(""); setCreatorMatches([]) }}
            onCreatorQuery={setCreatorQuery}
            onLinkCreator={(creator) => void linkCreator(manager.id, creator)}
            onRelationshipStatus={setRelationshipStatus}
          />)}</div>}
      </section>

      <section className="mt-6 rounded-2xl border border-[#e9e4f0] bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-[#eeeaf3] px-4 py-4 sm:px-5"><Activity size={15} className="text-[#76649c]" /><div><h2 className="text-[12px] font-extrabold text-[#403957]">Admin assignment history</h2><p className="mt-0.5 text-[9px] text-[#91899d]">Manager enablement and creator roster changes.</p></div></div>
        {!overview?.events.length ? <p className="px-5 py-8 text-center text-[10px] text-[#90899e]">No Talents administration events have been recorded yet.</p> : <div className="divide-y divide-[#f3f0f6]">{overview.events.slice(0, 30).map((event) => <div key={event.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[10px] sm:px-5"><span className="grid h-7 w-7 place-items-center rounded-lg bg-[#f5f1fa] text-[#79689d]"><Clock3 size={13} /></span><span className="font-bold text-[#514a68]">{event.label}</span><span className="text-[#81798d]">{event.manager.name}{event.creator ? ` · ${event.creator.name}` : ""}</span><span className="ml-auto text-[9px] text-[#9a93a7]">{event.actor.name} · {dateLabel(event.createdAt)}</span></div>)}</div>}
      </section>
    </div>

    {enableManagerOpen && <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#201a32]/40 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) setEnableManagerOpen(false) }}>
      <section role="dialog" aria-modal="true" aria-labelledby="talent-enable-title" className="w-full max-w-lg rounded-2xl border border-white/80 bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3"><div><h2 id="talent-enable-title" className="text-sm font-extrabold text-[#342e53]">Enable a Talent Manager</h2><p className="mt-1 text-[10px] leading-5 text-[#81798d]">Choose a Creator workspace account. An Admin account is eligible too; its Admin privileges stay intact.</p></div><button type="button" onClick={() => setEnableManagerOpen(false)} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full border border-[#eeeaf3] text-[#756d82]"><X size={15} /></button></div>
        <div className="relative mt-4"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#938ba0]" /><input autoFocus value={managerQuery} onChange={(event) => setManagerQuery(event.target.value)} placeholder="Search by name or email" className="h-10 w-full rounded-xl border border-[#e8e3ed] pl-9 pr-3 text-xs text-[#514a68] outline-none focus:border-[#a999c5]" />
          {managerQuery.trim().length >= 2 && <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-[#eeeaf3] bg-white">{managerMatches.length ? managerMatches.map((account) => {
            const alreadyActive = account.talentManagerStatus === "active"
            return <button key={account.id} type="button" disabled={saving || alreadyActive || account.id === linkingManagerId} onClick={() => { setLinkingManagerId(account.id); void enableManager(account).finally(() => setLinkingManagerId("")) }} className="flex w-full items-center gap-3 border-b border-[#f4f1f6] px-3 py-2.5 text-left last:border-0 hover:bg-[#faf8fc] disabled:opacity-60"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#f2edf8] text-[10px] font-extrabold text-[#715d9b]">{accountInitials(account.name)}</span><span className="min-w-0 flex-1"><span className="flex items-center gap-1.5 truncate text-[11px] font-bold text-[#514a68]">{account.name}{account.role === "Adm" && <span className="rounded bg-[#f0edf7] px-1 py-0.5 text-[7px] font-extrabold text-[#66558f]">ADMIN · CREATOR</span>}</span><span className="block truncate text-[9px] text-[#90899e]">{account.email}</span></span>{alreadyActive ? <span className="text-[9px] font-bold text-[#7d7195]">Already enabled</span> : <UserRoundPlus size={14} className="text-[#77659e]" />}</button>
          }) : <p className={`px-3 py-4 text-center text-[10px] ${managerSearchError ? "text-rose-700" : "text-[#928ba0]"}`}>{managerSearchError || "No matching account exists in this local database. Frontend-only demo profiles cannot be linked."}</p>}</div>}
        </div>
        <p className="mt-3 rounded-xl bg-[#f8f6fb] px-3 py-2.5 text-[9px] leading-4 text-[#80788e]">Managers are designated by the Admin. Creators cannot request or create these links themselves.</p>
      </section>
    </div>}
  </main>
}

function ManagerCard({ overview, manager, expanded, saving, creatorTargetManagerId, creatorQuery, creatorMatches, creatorSearchError, onToggle, onManagerStatus, onAddCreator, onCancelAddCreator, onCreatorQuery, onLinkCreator, onRelationshipStatus }: {
  overview: AdminTalentOverview | null
  manager: AdminTalentManagerRow
  expanded: boolean
  saving: boolean
  creatorTargetManagerId: string
  creatorQuery: string
  creatorMatches: AdminTalentAccount[]
  creatorSearchError: string
  onToggle: () => void
  onManagerStatus: (status: "active" | "paused") => void
  onAddCreator: () => void
  onCancelAddCreator: () => void
  onCreatorQuery: (value: string) => void
  onLinkCreator: (creator: AdminTalentAccount) => void
  onRelationshipStatus: (id: string, status: "active" | "paused" | "ended") => Promise<void>
}) {
  const [updatingRelationship, setUpdatingRelationship] = useState("")
  return <article>
    <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5">
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#f2eafa] to-[#fff0e8] text-[11px] font-extrabold text-[#735b9a]">{accountInitials(manager.manager.name)}</span>
        <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><span className="truncate text-[12px] font-extrabold text-[#403957]">{manager.manager.name}</span><span className={`rounded-full px-2 py-0.5 text-[8px] font-extrabold uppercase tracking-wide ${manager.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{manager.status}</span></span><span className="mt-0.5 block truncate text-[9px] text-[#91899d]">{manager.manager.email} · {manager.metrics.linkedCreators} managed creators</span></span>
        <ChevronDown size={15} className={`shrink-0 text-[#8c849b] transition ${expanded ? "rotate-180" : ""}`} />
      </button>
      <div className="flex shrink-0 items-center gap-4 text-right"><div><div className="text-[12px] font-extrabold tabular-nums text-[#514a68]">{manager.metrics.sent}</div><div className="text-[8px] uppercase tracking-wide text-[#9a93a7]">sent · period</div></div><div className="hidden sm:block"><div className="text-[12px] font-extrabold tabular-nums text-[#514a68]">{manager.metrics.received}</div><div className="text-[8px] uppercase tracking-wide text-[#9a93a7]">inbound · period</div></div>
        <button type="button" disabled={saving} onClick={() => onManagerStatus(manager.status === "active" ? "paused" : "active")} title={manager.status === "active" ? "Pause manager" : "Reactivate manager"} className="grid h-8 w-8 place-items-center rounded-full border border-[#e9e4f0] text-[#776c8d] hover:bg-[#f8f6fb] disabled:opacity-50">{manager.status === "active" ? <CirclePause size={15} /> : <CirclePlay size={15} />}</button>
      </div>
    </div>
    {expanded && <div className="border-t border-[#f0edf4] bg-[#fdfcff] px-4 py-4 sm:px-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[#716487]">Managed creator accounts</h3><p className="mt-0.5 text-[9px] text-[#91899d]">Activity metrics use only these linked creator accounts.</p></div><button type="button" disabled={saving || manager.status !== "active"} onClick={onAddCreator} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#e7e0ee] bg-white px-3 text-[9px] font-bold text-[#6e5c93] hover:bg-[#f8f6fb] disabled:opacity-45"><Plus size={12} /> Link creator</button></div>
      {creatorTargetManagerId === manager.id && <div className="mb-3 rounded-xl border border-[#e8e2ef] bg-white p-3"><div className="flex items-center gap-2"><Search size={13} className="text-[#938ba0]" /><input autoFocus value={creatorQuery} onChange={(event) => onCreatorQuery(event.target.value)} placeholder="Find a Creator workspace account" className="h-8 min-w-0 flex-1 text-[10px] outline-none" /><button type="button" onClick={onCancelAddCreator} aria-label="Close creator search" className="text-[#938ba0]"><X size={14} /></button></div><div className="mt-2 divide-y divide-[#f2eef6]">{creatorQuery.trim().length >= 2 && (creatorMatches.length ? creatorMatches.map((creator) => {
        const relationship = creator.talentRelationship
        const sameAccount = creator.id === manager.manager.id
        const alreadyWithTarget = Boolean(relationship && relationship.managerUserId === manager.id && relationship.status === "active")
        const unavailable = sameAccount || alreadyWithTarget
        const currentManagerName = overview?.managers.find((row) => row.id === relationship?.managerUserId)?.manager.name
        const statusLabel = sameAccount ? "Manager account" : alreadyWithTarget ? "Already linked" : relationship ? `Transfer from ${currentManagerName || "current manager"}` : ""
        return <button key={creator.id} type="button" disabled={saving || unavailable} onClick={() => onLinkCreator(creator)} className="flex w-full items-center gap-2 py-2 text-left hover:bg-[#fcfbfe] disabled:opacity-60"><UserRoundPlus size={13} className="text-[#76649c]" /><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-bold text-[#514a68]">{creator.name}</span><span className="block truncate text-[9px] text-[#91899d]">{creator.email}</span></span>{statusLabel ? <span className={`text-[9px] font-semibold ${relationship && !alreadyWithTarget && !sameAccount ? "text-[#6a58a5]" : "text-[#847a97]"}`}>{statusLabel}</span> : <Link2 size={12} className="text-[#91899d]" />}</button>
      }) : <p className={`py-3 text-center text-[9px] ${creatorSearchError ? "text-rose-700" : "text-[#90899e]"}`}>{creatorSearchError || "No matching account exists in this local database. Frontend-only demo profiles cannot be linked."}</p>)}</div></div>}
      {manager.creators.length === 0 ? <p className="rounded-xl border border-dashed border-[#e5dfed] bg-white px-4 py-7 text-center text-[10px] text-[#91899d]">No creators are linked yet.</p> : <div className="space-y-2">{manager.creators.map((row) => <div key={row.relationshipId} className="grid gap-3 rounded-xl border border-[#eeeaf3] bg-white p-3 sm:grid-cols-[minmax(170px,1.5fr)_repeat(4,minmax(65px,.55fr))_auto] sm:items-center">
        <div className="flex min-w-0 items-center gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#f4f0fa] text-[9px] font-extrabold text-[#71608f]">{accountInitials(row.creator.name)}</span><div className="min-w-0"><div className="flex items-center gap-1.5"><span className="truncate text-[10px] font-bold text-[#514a68]">{row.creator.name}</span><span className={`rounded-full px-1.5 py-0.5 text-[7px] font-extrabold uppercase ${row.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>{row.status}</span></div><span className="block truncate text-[8px] text-[#9891a3]">{row.creator.email}</span></div></div>
        <SmallMetric label="Sent" value={row.activity.sent} icon={<ArrowUpRight size={11} />} /><SmallMetric label="Inbound" value={row.activity.received} icon={<ArrowDownLeft size={11} />} /><SmallMetric label="Threads" value={row.activity.conversations} icon={<Activity size={11} />} /><div><div className="text-[10px] font-bold tabular-nums text-[#514a68]">{row.activity.unreadConversations}</div><div className="text-[8px] text-[#9891a3]">unread · last {dateLabel(row.activity.latestActivityAt)}</div></div>
        <div className="flex items-center justify-end gap-1"><button type="button" disabled={saving || updatingRelationship === row.relationshipId} onClick={() => { const status = row.status === "active" ? "paused" : "active"; setUpdatingRelationship(row.relationshipId); void onRelationshipStatus(row.relationshipId, status).finally(() => setUpdatingRelationship("")) }} title={row.status === "active" ? "Pause relationship" : "Reactivate relationship"} className="grid h-7 w-7 place-items-center rounded-full border border-[#e9e4f0] text-[#776c8d] hover:bg-[#f8f6fb] disabled:opacity-50">{row.status === "active" ? <CirclePause size={13} /> : <CirclePlay size={13} />}</button><button type="button" disabled={saving || updatingRelationship === row.relationshipId} onClick={() => { setUpdatingRelationship(row.relationshipId); void onRelationshipStatus(row.relationshipId, "ended").finally(() => setUpdatingRelationship("")) }} title="End relationship" className="grid h-7 w-7 place-items-center rounded-full border border-[#f0dfe1] text-[#a45d66] hover:bg-rose-50 disabled:opacity-50"><X size={13} /></button></div>
      </div>)}</div>}
    </div>}
  </article>
}

function SmallMetric({ label, value, icon }: { label: string; value: number; icon: React.ReactNode }) {
  return <div className="flex items-center gap-1.5"><span className="text-[#8e81a5]">{icon}</span><div><div className="text-[10px] font-bold tabular-nums text-[#514a68]">{value}</div><div className="text-[8px] text-[#9891a3]">{label}</div></div></div>
}
