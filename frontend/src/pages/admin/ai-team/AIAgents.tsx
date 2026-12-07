import { useMemo, useState } from "react"
import { ArrowRight, Bot, Search, Users } from "lucide-react"
import { Link } from "react-router-dom"
import { AIAgentAvatar, AIModelBadge, AIPanel, AIPageHeader, AIStatusBadge, formatCompact, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_AGENTS } from "../../../lib/aiTeamMockData"

export default function AIAgents() {
  const [query, setQuery] = useState("")
  const [department, setDepartment] = useState("All departments")
  const [status, setStatus] = useState("All statuses")
  const departments = [...new Set(AI_TEAM_AGENTS.map((agent) => agent.department))]
  const filtered = useMemo(() => AI_TEAM_AGENTS.filter((agent) => {
    const text = `${agent.name} ${agent.title} ${agent.department} ${agent.model} ${agent.version}`.toLowerCase()
    return (!query.trim() || text.includes(query.trim().toLowerCase()))
      && (department === "All departments" || agent.department === department)
      && (status === "All statuses" || agent.status === status)
  }), [query, department, status])

  return <>
    <AIPageHeader eyebrow="Agent catalog" title="Agents" description="Review the proposed agent roster, model assignment, version, status, and recent usage metrics." action={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]"><Bot size={13} /> {filtered.length} shown</span>} />
    <AIPanel title="Find an agent" description="These controls only filter the static preview data.">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_180px]">
        <label className="relative block"><span className="sr-only">Search agents</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, model, version…" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white pl-9 pr-3 text-xs text-[#3d3657] outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label>
        <select value={department} onChange={(event) => setDepartment(event.target.value)} aria-label="Filter by department" className="h-10 rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option>All departments</option>{departments.map((item) => <option key={item}>{item}</option>)}</select>
        <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status" className="h-10 rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option>All statuses</option><option>Active</option><option>Idle</option><option>Degraded</option></select>
      </div>
    </AIPanel>

    {filtered.length ? <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-3">
      {filtered.map((agent) => <Link key={agent.id} to={`/adm/ai-team/agents/${agent.id}`} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-4 shadow-[0_2px_10px_rgba(47,43,84,0.035)] transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-md sm:rounded-3xl sm:p-5">
        <div className="flex min-w-0 items-start gap-3"><AIAgentAvatar agent={agent} size="md" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><h3 className="truncate text-sm font-extrabold text-[#2f2b54]">{agent.name}</h3><AIStatusBadge status={agent.status} /></div><p className="mt-1 text-[10px] font-semibold text-[#77718f]">{agent.kind} · {agent.department}</p><p className="mt-1 truncate text-[10px] text-[#9690a4]">{agent.title}</p></div></div>
        <p className="mt-4 min-h-[42px] text-[10px] leading-relaxed text-[#77718f]">{agent.summary}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2"><AIModelBadge model={agent.model} /><span className="rounded-lg bg-[#f8f7fb] px-2 py-1 font-mono text-[9px] font-semibold text-[#77718f]">{agent.version}</span></div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <SmallMetric label="Calls" value={formatCompact(agent.metrics.calls)} />
          <SmallMetric label="Success" value={`${agent.metrics.successRate}%`} />
          <SmallMetric label="Avg. time" value={formatLatency(agent.metrics.averageDurationMs)} />
          <SmallMetric label="Est. cost" value={formatUsd(agent.metrics.estimatedCostUsd, true)} />
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-[#f0edf5] pt-3"><span className="inline-flex items-center gap-1.5 text-[9px] font-semibold text-[#9690a4]"><Users size={12} /> {agent.dependencies.length} dependencies</span><span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#5e51a8] group-hover:gap-2">Details <ArrowRight size={12} /></span></div>
      </Link>)}
    </div> : <div className="mt-4 rounded-2xl border border-dashed border-[#ded8e9] bg-white px-5 py-12 text-center text-xs text-[#89839a]">No agents match these filters.</div>}
  </>
}

function SmallMetric({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-xl bg-[#faf9fc] px-2.5 py-2"><p className="text-[8px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-1 truncate text-[11px] font-extrabold tabular-nums text-[#514786]">{value}</p></div>
}
