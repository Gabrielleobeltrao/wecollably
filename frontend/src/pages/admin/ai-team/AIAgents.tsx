import { useMemo, useState } from "react"
import { ArrowRight, Bot, Search } from "lucide-react"
import { Link } from "react-router-dom"
import { AIAgentAvatar, AIDomainTags, AIEmptyState, AIModelBadge, AIPanel, AIPageHeader, AIRequestError, AIStatusBadge, AILoadingState, formatCompact, formatLatency } from "../../../components/admin/ai-team/AITeamUI"
import { aiCollabRoleLabel } from "../../../lib/aiAgentDisplay"
import { useAiTeamAdminCatalog, avatarAgent } from "./useAiTeamAdmin"

export default function AIAgents() {
  const { catalog, loading, error, reload } = useAiTeamAdminCatalog()
  const [query, setQuery] = useState("")
  const [department, setDepartment] = useState("All departments")
  const [availability, setAvailability] = useState("All")
  const [tag, setTag] = useState("All areas")
  const departments = catalog?.organization.departments || []
  const tags = [...new Set((catalog?.agents || []).flatMap((agent) => agent.tags || []))].sort()
  const filtered = useMemo(() => (catalog?.agents || []).filter((agent) => {
    const text = `${agent.name} ${agent.title} ${agent.department} ${agent.model} ${agent.tags.join(" ")}`.toLowerCase()
    return (!query.trim() || text.includes(query.trim().toLowerCase()))
      && (department === "All departments" || agent.department === department)
      && (availability === "All" || agent.availability === availability)
      && (tag === "All areas" || agent.tags.includes(tag))
  }), [catalog, query, department, availability, tag])
  const modelAgents = filtered.filter((agent) => agent.kind !== "Workflow Service")
  const workflowServices = filtered.filter((agent) => agent.kind === "Workflow Service")
  const registeredModelAgents = catalog?.agents.filter((agent) => agent.kind !== "Workflow Service") || []

  if (loading) return <><AIPageHeader eyebrow="Agent catalog" title="Agents" description="Model-backed agents and deterministic backend workflows, shown separately." /><AILoadingState /></>
  if (error || !catalog) return <><AIPageHeader eyebrow="Agent catalog" title="Agents" description="Model-backed agents and deterministic backend workflows, shown separately." /><AIRequestError message={error || "AI Studio catalog is unavailable."} onRetry={() => void reload()} /></>

  return <>
    <AIPageHeader eyebrow="Capability catalog" title="Agents & services" description="The Responses Hub is the conversational orchestrator. Model-backed specialists are optional capabilities; deterministic backend services perform secured operations. This catalog describes configured entries, not a mandatory routing hierarchy." action={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]"><Bot size={13} /> {filtered.length} entries shown</span>} />
    <AIStatusLegend active={registeredModelAgents.filter((agent) => agent.availability === "Active").length} planned={registeredModelAgents.filter((agent) => agent.availability === "Planned").length} />
    <AIPanel title="Find a capability" description="Search configured identities and filter by declared scope. Model badges are catalog configuration; effective models are recorded per execution call.">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_200px_145px_155px]"><label className="relative block"><span className="sr-only">Search agents</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, model, tag, or role…" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white pl-9 pr-3 text-xs outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label>
        <select value={department} onChange={(event) => setDepartment(event.target.value)} aria-label="Filter by department" className="h-10 rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option>All departments</option>{departments.map((item) => <option key={item.id}>{item.name}</option>)}</select>
        <select value={availability} onChange={(event) => setAvailability(event.target.value)} aria-label="Filter by runtime status" className="h-10 rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option>All</option><option>Active</option><option>Planned</option></select>
        <select value={tag} onChange={(event) => setTag(event.target.value)} aria-label="Filter by domain tag" className="h-10 rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option>All areas</option>{tags.map((item) => <option key={item}>{item}</option>)}</select>
      </div>
    </AIPanel>

    <CatalogSection title="Hub and model-backed specialists" description="The Hub is primary. Specialist calls happen only when a selected capability requires them; catalog entries do not imply a call on every turn." empty={modelAgents.length === 0}>
      {modelAgents.map((agent) => <AgentCard key={agent.id} agent={agent} />)}
    </CatalogSection>
    <CatalogSection title="Backend workflows" description="These are server routines, not AI agents. They enforce permissions and run tools or call a specialist when needed." empty={workflowServices.length === 0}>
      {workflowServices.map((agent) => <AgentCard key={agent.id} agent={agent} />)}
    </CatalogSection>
  </>
}

function CatalogSection({ title, description, empty, children }: { title: string; description: string; empty: boolean; children: React.ReactNode }) {
  return <section className="mt-4"><div className="mb-2"><h2 className="text-xs font-extrabold text-[#514786]">{title}</h2><p className="mt-0.5 text-[9px] text-[#89839a]">{description}</p></div>{empty ? <AIEmptyState title={`No ${title.toLowerCase()} found`} description="Change the search or department filter." /> : <div className="grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-3">{children}</div>}</section>
}

function AgentCard({ agent }: { agent: NonNullable<ReturnType<typeof useAiTeamAdminCatalog>["catalog"]>["agents"][number] }) {
  const rate = agent.metrics.calls ? `${(((agent.metrics.calls - agent.metrics.failures) / agent.metrics.calls) * 100).toFixed(1)}%` : "—"
  const isWorkflowService = agent.kind === "Workflow Service"
  const userFacingActivity = `${agent.collabIdentity.name} — ${aiCollabRoleLabel(agent.collabIdentity.role)} · ${agent.collabIdentity.specialty}`
  return <Link to={`/adm/ai-team/agents/${agent.id}`} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-4 shadow-[0_2px_10px_rgba(47,43,84,0.035)] transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-md sm:rounded-3xl sm:p-5">
    <div className="flex min-w-0 items-start gap-3"><AIAgentAvatar agent={avatarAgent(agent)} size="md" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><h3 className="truncate text-sm font-extrabold text-[#2f2b54]">{agent.collabIdentity.name}</h3><AIStatusBadge status={agent.availability} /></div><p className="mt-1 text-[10px] font-semibold text-[#77718f]">{aiCollabRoleLabel(agent.collabIdentity.role)} · {agent.title}</p><AIDomainTags tags={agent.tags} className="mt-2" /><div className="mt-1.5 rounded-lg bg-[#f7f4fb] px-2 py-1.5"><p className="text-[7px] font-bold uppercase tracking-wide text-[#9b91ad]">Chat identity</p><p className="mt-0.5 text-[9px] font-semibold leading-relaxed text-[#66558f]">{userFacingActivity}</p></div></div></div>
    <p className="mt-4 min-h-[42px] text-[10px] leading-relaxed text-[#77718f]">{agent.summary}</p>
    <div className="mt-3 flex flex-wrap items-center gap-2"><span className="text-[8px] font-semibold text-[#9690a4]">Catalog default</span><AIModelBadge model={agent.model} />{agent.reasoningEffort && <span className="rounded-lg bg-[#f8f7fb] px-2 py-1 text-[9px] font-semibold text-[#77718f]">Reasoning {agent.reasoningEffort}</span>}<span className="rounded-lg bg-[#f8f7fb] px-2 py-1 font-mono text-[9px] font-semibold text-[#77718f]">{agent.version}</span></div>
    {agent.availability !== "Active" ? <div className="mt-4 rounded-xl border border-dashed border-[#ddd6eb] bg-[#faf9fc] px-3 py-3 text-[9px] font-semibold text-[#89839a]">Architecture entry · not connected to the live runtime.</div> : isWorkflowService ? <div className="mt-4 grid grid-cols-2 gap-2"><SmallMetric label="Backend steps" value={formatCompact(agent.metrics.calls)} /><SmallMetric label="Tools" value={String(agent.tools.length)} /></div> : <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><SmallMetric label="Model steps" value={formatCompact(agent.metrics.calls)} /><SmallMetric label="Success" value={rate} /><SmallMetric label="Avg. time" value={agent.metrics.calls ? formatLatency(agent.metrics.averageDurationMs) : "—"} /><SmallMetric label="Tokens" value={formatCompact(agent.metrics.tokens)} /></div>}
    <div className="mt-4 flex items-center justify-between border-t border-[#f0edf5] pt-3"><span className="text-[9px] font-semibold text-[#9690a4]">{agent.dependencies.length} linked routes / components</span><span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#5e51a8] group-hover:gap-2">Details <ArrowRight size={12} /></span></div>
  </Link>
}

function SmallMetric({ label, value }: { label: string; value: string }) { return <div className="min-w-0 rounded-xl bg-[#faf9fc] px-2.5 py-2"><p className="text-[8px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-1 truncate text-[11px] font-extrabold tabular-nums text-[#514786]">{value}</p></div> }

function AIStatusLegend({ active, planned }: { active: number; planned: number }) {
  return <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[#e9e5ef] bg-white px-3.5 py-2.5 text-[9px] text-[#77718f]">
    <span className="font-bold text-[#514786]">Catalog availability:</span><AIStatusBadge status="Active" /><span>{active} registered entries</span><AIStatusBadge status="Planned" /><span>{planned} planned entries</span><span className="text-[#9690a4]">· per-call model and reasoning are in Execution Detail</span>
  </div>
}
