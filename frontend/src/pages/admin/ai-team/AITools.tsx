import { useMemo, useState } from "react"
import { ArrowRight, Search, Users, Wrench } from "lucide-react"
import { Link } from "react-router-dom"
import { AIPanel, AIPageHeader, formatCompact, formatDateTime } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_TOOL_CATALOG, getAITeamAgent } from "../../../lib/aiTeamMockData"

export default function AITools() {
  const [query, setQuery] = useState("")
  const [access, setAccess] = useState("All access")
  const observedCalls = AI_TEAM_TOOL_CATALOG.reduce((sum, tool) => sum + tool.executionCount, 0)
  const filtered = useMemo(() => AI_TEAM_TOOL_CATALOG.filter((tool) => {
    const agentNames = [...tool.declaredAgentIds, ...tool.executionAgentIds].map((id) => getAITeamAgent(id)?.name || id).join(" ")
    const searchable = `${tool.name} ${tool.purpose} ${agentNames}`.toLowerCase()
    return (!query.trim() || searchable.includes(query.trim().toLowerCase())) && (access === "All access" || tool.access === access)
  }), [query, access])

  return <>
    <AIPageHeader eyebrow="Tool registry" title="Tools" description="A compact tool catalog. Open a tool to inspect its specification, assigned agents, and invocation history." action={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]"><Wrench size={13} /> {filtered.length} shown</span>} />
    <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
      <Summary label="Configured tools" value={String(AI_TEAM_TOOL_CATALOG.length)} detail="From the tool registry" />
      <Summary label="Agent assignments" value={String(AI_TEAM_TOOL_CATALOG.reduce((sum, tool) => sum + tool.declaredAgentIds.length, 0))} detail="Declared access links" />
      <Summary label="Sample calls" value={formatCompact(observedCalls)} detail="Across preview traces" />
    </div>
    <AIPanel title="Find a tool" description="Search by tool name, purpose, or assigned agent.">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px]">
        <label className="relative block"><span className="sr-only">Search tools</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search tools or agents…" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white pl-9 pr-3 text-xs outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label>
        <label><span className="sr-only">Filter by access</span><select value={access} onChange={(event) => setAccess(event.target.value)} className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option>All access</option><option>Read</option><option>Write</option><option>Internal</option></select></label>
      </div>
    </AIPanel>

    {filtered.length ? <div className="mt-4 grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-3">
      {filtered.map((tool) => {
        const assignedCount = tool.declaredAgentIds.length
        const observedCount = tool.executionAgentIds.length
        return <Link key={tool.name} to={`/adm/ai-team/tools/${encodeURIComponent(tool.name)}`} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.035)] transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-md sm:rounded-3xl sm:p-4">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f1edf8] text-[#5e51a8]"><Wrench size={15} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="break-all font-mono text-[11px] font-extrabold text-[#2f2b54]">{tool.name}</h3>
                <AccessBadge access={tool.access} />
              </div>
              <p className="mt-1.5 line-clamp-2 min-h-[30px] text-[9px] leading-relaxed text-[#77718f]">{tool.purpose}</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <SmallMetric label="Calls" value={formatCompact(tool.executionCount)} />
            <SmallMetric label="Agents" value={`${observedCount} observed · ${assignedCount} assigned`} />
          </div>
          <div className="mt-3 flex min-w-0 items-center justify-between gap-2 border-t border-[#f0edf5] pt-2.5">
            <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[8px] font-semibold text-[#89839a]"><Users size={11} className="shrink-0" />{observedCount ? tool.executionAgentIds.map((id) => getAITeamAgent(id)?.name || id).join(", ") : "Not called in sample logs"}</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[9px] font-bold text-[#5e51a8] group-hover:gap-1.5">Details <ArrowRight size={11} /></span>
          </div>
          <p className="mt-1.5 text-[8px] text-[#aaa4b5]">Last call · {tool.recentExecutionAt ? formatDateTime(tool.recentExecutionAt) : "No sample call"}</p>
        </Link>
      })}
    </div> : <div className="mt-4 rounded-2xl border border-dashed border-[#ded8e9] bg-white px-5 py-12 text-center text-xs text-[#89839a]">No tools match this search.</div>}
    <p className="mt-3 text-[9px] leading-relaxed text-[#aaa4b5]">Counts and call history come from local preview fixtures; live tool invocation data is not connected.</p>
  </>
}

function AccessBadge({ access }: { access: string }) {
  const style = access === "Internal" ? "bg-[#f0edfa] text-[#6551a8]" : access === "Write" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"
  return <span className={`rounded-full px-2 py-1 text-[8px] font-extrabold ${style}`}>{access}</span>
}

function Summary({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.035)] sm:rounded-3xl sm:p-4"><p className="text-[9px] font-bold uppercase tracking-wide text-[#89839a]">{label}</p><p className="mt-2 text-xl font-extrabold tracking-tight text-[#2f2b54]">{value}</p><p className="mt-1 text-[9px] text-[#9690a4]">{detail}</p></div>
}

function SmallMetric({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-xl bg-[#faf9fc] px-2.5 py-2"><p className="text-[8px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-1 truncate text-[10px] font-extrabold tabular-nums text-[#514786]">{value}</p></div>
}
