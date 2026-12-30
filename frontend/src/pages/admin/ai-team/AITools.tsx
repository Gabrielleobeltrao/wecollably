import { useMemo, useState } from "react"
import { ArrowRight, Search, Users, Wrench } from "lucide-react"
import { Link } from "react-router-dom"
import { AIDomainTags, AIPanel, AIEmptyState, AIPageHeader, AIRequestError, AILoadingState, formatCompact, formatDateTime } from "../../../components/admin/ai-team/AITeamUI"
import { useAiTeamAdminCatalog } from "./useAiTeamAdmin"

export default function AITools() {
  const { catalog, loading, error, reload } = useAiTeamAdminCatalog()
  const [query, setQuery] = useState("")
  const [access, setAccess] = useState("All access")
  const [tag, setTag] = useState("All areas")
  const tags = [...new Set((catalog?.tools || []).flatMap((tool) => tool.tags || []))].sort()
  const filtered = useMemo(() => (catalog?.tools || []).filter((tool) => {
    const ownerNames = tool.agentIds.map((id) => catalog?.agents.find((agent) => agent.id === id)?.name || id).join(" ")
    const searchable = `${tool.name} ${tool.purpose} ${ownerNames} ${tool.tags.join(" ")}`.toLowerCase()
    return (!query.trim() || searchable.includes(query.trim().toLowerCase()))
      && (access === "All access" || tool.access === access)
      && (tag === "All areas" || tool.tags.includes(tag))
  }), [catalog, query, access, tag])
  if (loading) return <><AIPageHeader eyebrow="Capability registry" title="Tools & capabilities" description="Registered capability definitions and persisted invocation evidence." /><AILoadingState /></>
  if (error || !catalog) return <><AIPageHeader eyebrow="Capability registry" title="Tools & capabilities" description="Registered capability definitions and persisted invocation evidence." /><AIRequestError message={error || "AI Studio catalog is unavailable."} onRetry={() => void reload()} /></>

  const liveTools = catalog.tools.filter((tool) => tool.availability === "Active")
  const plannedTools = catalog.tools.filter((tool) => tool.availability === "Planned")
  return <>
    <AIPageHeader eyebrow="Capability registry" title="Tools & capabilities" description="Review registered capabilities, access scope, declared owners, and persisted invocation evidence. ‘Active’ means present in the backend catalog; account authorization is checked at execution." action={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]"><Wrench size={13} /> {filtered.length} shown</span>} />
    <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3"><Summary label="Catalog entries" value={String(catalog.tools.length)} detail={`${liveTools.length} registered · ${plannedTools.length} planned`} /><Summary label="Declared owners" value={String(catalog.tools.reduce((sum, tool) => sum + tool.agentIds.length, 0))} detail="Catalog relationships" /><Summary label="Recorded calls" value={formatCompact(catalog.tools.reduce((sum, tool) => sum + tool.executionCount, 0))} detail="Persisted execution steps" /></div>
    <AIPanel title="Find a tool" description="Search by name, purpose, owner, access level, or domain tag."><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_170px_155px]"><label className="relative block"><span className="sr-only">Search tools</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search tools, agents, or tags…" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white pl-9 pr-3 text-xs outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label><label><span className="sr-only">Filter by access</span><select value={access} onChange={(event) => setAccess(event.target.value)} className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option>All access</option><option>Read</option><option>Write</option><option>Internal</option></select></label><label><span className="sr-only">Filter by domain tag</span><select value={tag} onChange={(event) => setTag(event.target.value)} className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option>All areas</option>{tags.map((item) => <option key={item}>{item}</option>)}</select></label></div></AIPanel>

    {filtered.length ? <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-3">{filtered.map((tool) => {
      const observedAgentIds = catalog.agents.filter((agent) => agent.availability === "Active" && tool.agentIds.includes(agent.id)).map((agent) => agent.id)
      return <Link key={tool.name} to={`/adm/ai-team/tools/${encodeURIComponent(tool.name)}`} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.035)] transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-md sm:rounded-3xl sm:p-4">
        <div className="flex min-w-0 items-start gap-2.5"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f1edf8] text-[#5e51a8]"><Wrench size={15} /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><h3 className="break-all font-mono text-[11px] font-extrabold text-[#2f2b54]">{tool.name}</h3><Badge className={tool.access === "Internal" ? "bg-[#f0edfa] text-[#6551a8]" : tool.access === "Write" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}>{tool.access}</Badge><Badge className={tool.availability === "Active" ? "bg-emerald-50 text-emerald-700" : "bg-[#f5f3f8] text-[#89839a]"}>{tool.availability}</Badge></div><p className="mt-1.5 line-clamp-2 min-h-[30px] text-[9px] leading-relaxed text-[#77718f]">{tool.purpose}</p></div></div>
        <AIDomainTags tags={tool.tags} className="mt-3" />
        <div className="mt-3 grid grid-cols-2 gap-2"><SmallMetric label={tool.availability === "Active" ? "Real calls" : "Runtime"} value={tool.availability === "Active" ? formatCompact(tool.executionCount) : "Not connected"} /><SmallMetric label="Agents" value={`${observedAgentIds.length} live · ${tool.agentIds.length} assigned`} /></div>
        <div className="mt-3 flex min-w-0 items-center justify-between gap-2 border-t border-[#f0edf5] pt-2.5"><span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[8px] font-semibold text-[#89839a]"><Users size={11} className="shrink-0" />{tool.agentIds.map((id) => catalog.agents.find((agent) => agent.id === id)?.name || id).join(", ")}</span><span className="inline-flex shrink-0 items-center gap-1 text-[9px] font-bold text-[#5e51a8] group-hover:gap-1.5">Details <ArrowRight size={11} /></span></div>
        <p className="mt-1.5 text-[8px] text-[#aaa4b5]">{tool.availability === "Active" ? `Last invocation · ${tool.recentExecutionAt ? formatDateTime(tool.recentExecutionAt) : "None recorded"}` : "Architecture entry · not callable"}</p>
      </Link>
    })}</div> : <div className="mt-4"><AIEmptyState title="No tools found" description="Change the search or access filter." /></div>}
  </>
}

function Badge({ className, children }: { className: string; children: React.ReactNode }) { return <span className={`rounded-full px-2 py-1 text-[8px] font-extrabold ${className}`}>{children}</span> }
function Summary({ label, value, detail }: { label: string; value: string; detail: string }) { return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.035)] sm:rounded-3xl sm:p-4"><p className="text-[9px] font-bold uppercase tracking-wide text-[#89839a]">{label}</p><p className="mt-2 text-xl font-extrabold tracking-tight text-[#2f2b54]">{value}</p><p className="mt-1 text-[9px] text-[#9690a4]">{detail}</p></div> }
function SmallMetric({ label, value }: { label: string; value: string }) { return <div className="min-w-0 rounded-xl bg-[#faf9fc] px-2.5 py-2"><p className="text-[8px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-1 truncate text-[10px] font-extrabold tabular-nums text-[#514786]">{value}</p></div> }
