import { useMemo, useState } from "react"
import { ChevronDown, ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react"
import { Link, useSearchParams } from "react-router-dom"
import { AIPanel, AIPageHeader, AIStatusBadge, formatCompact, formatDateTime, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_AGENTS, AI_TEAM_EXECUTION_LOGS, getAITeamAgent } from "../../../lib/aiTeamMockData"

const PAGE_SIZE = 20

export default function AIExecutionLogs() {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const filters = {
    agent: params.get("agent") || "All agents",
    account: params.get("account") || "All accounts",
    user: params.get("user") || "All users",
    plan: params.get("plan") || "All plans",
    model: params.get("model") || "All models",
    version: params.get("version") || "All versions",
    period: params.get("period") || "30d",
    status: params.get("status") || "All statuses",
  }
  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value.startsWith("All ") || value === "30d") next.delete(key)
    else next.set(key, value)
    if (key === "period" && value !== "30d") next.set(key, value)
    setParams(next, { replace: true })
    setPage(1)
  }
  const options = {
    accounts: [...new Set(AI_TEAM_EXECUTION_LOGS.map((item) => item.accountName))],
    users: [...new Set(AI_TEAM_EXECUTION_LOGS.map((item) => item.userName))],
    versions: [...new Set(AI_TEAM_EXECUTION_LOGS.map((item) => item.version))],
  }
  const filtered = useMemo(() => AI_TEAM_EXECUTION_LOGS.filter((execution) => {
    const agentName = getAITeamAgent(execution.agentId)?.name || ""
    const text = `${execution.id} ${execution.traceId} ${execution.origin} ${execution.recipient} ${execution.accountName} ${execution.accountEmail} ${execution.userName} ${execution.userEmail} ${agentName}`.toLowerCase()
    const ageHours = (Date.now() - new Date(execution.startedAt).getTime()) / 3_600_000
    const maxHours = filters.period === "7d" ? 168 : filters.period === "30d" ? 720 : filters.period === "90d" ? 2160 : Infinity
    return (!query.trim() || text.includes(query.trim().toLowerCase()))
      && (filters.agent === "All agents" || execution.agentId === filters.agent)
      && (filters.account === "All accounts" || execution.accountName === filters.account)
      && (filters.user === "All users" || execution.userName === filters.user)
      && (filters.plan === "All plans" || execution.plan === filters.plan)
      && (filters.model === "All models" || execution.model === filters.model)
      && (filters.version === "All versions" || execution.version === filters.version)
      && (filters.status === "All statuses" || execution.status === filters.status)
      && ageHours <= maxHours
  }).sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()), [filters.agent, filters.account, filters.user, filters.plan, filters.model, filters.version, filters.period, filters.status, query])
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pages)
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const advancedFilterCount = [filters.account !== "All accounts", filters.user !== "All users", filters.plan !== "All plans", filters.model !== "All models", filters.version !== "All versions"].filter(Boolean).length

  return <>
    <AIPageHeader eyebrow="Execution history" title="Execution Logs" description="Filter sample traces across agents, accounts, users, plans, models, versions, status, and time." action={<span className="rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]">{filtered.length} matching runs</span>} />
    <AIPanel title="Execution filters" description="Search, status, agent, and period stay visible; account and model details open on demand.">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        <label className="relative col-span-2 block xl:col-span-1"><span className="sr-only">Search traces</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="Search IDs, email, origin…" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white pl-9 pr-3 text-xs outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label>
        <Filter value={filters.agent} onChange={(value) => setFilter("agent", value)} label="Agent">{AI_TEAM_AGENTS.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</Filter>
        <Filter value={filters.period} onChange={(value) => setFilter("period", value)} label="Period" allLabel={null}><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="90d">Last 90 days</option><option value="all">All time</option></Filter>
        <Filter value={filters.status} onChange={(value) => setFilter("status", value)} label="Status">{["Succeeded", "Failed", "Partial"].map((item) => <option key={item}>{item}</option>)}</Filter>
        <button type="button" aria-expanded={showAdvancedFilters} onClick={() => setShowAdvancedFilters((open) => !open)} className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#e9e5ef] bg-white px-3 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#faf9fc] sm:col-span-1"><SlidersHorizontal size={13} />{showAdvancedFilters ? "Fewer filters" : "More filters"}{advancedFilterCount > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#f1edf8] px-1 text-[8px]">{advancedFilterCount}</span>}<ChevronDown size={12} className={`transition-transform ${showAdvancedFilters ? "rotate-180" : ""}`} /></button>
      </div>
      {showAdvancedFilters && <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#f0edf5] pt-3 sm:grid-cols-3 xl:grid-cols-5">
        <Filter value={filters.account} onChange={(value) => setFilter("account", value)} label="Account">{options.accounts.map((item) => <option key={item}>{item}</option>)}</Filter>
        <Filter value={filters.user} onChange={(value) => setFilter("user", value)} label="User">{options.users.map((item) => <option key={item}>{item}</option>)}</Filter>
        <Filter value={filters.plan} onChange={(value) => setFilter("plan", value)} label="Plan">{["Free", "Pro", "Plus", "Max"].map((item) => <option key={item}>{item}</option>)}</Filter>
        <Filter value={filters.model} onChange={(value) => setFilter("model", value)} label="Model">{[...new Set(AI_TEAM_EXECUTION_LOGS.map((item) => item.model))].map((item) => <option key={item}>{item}</option>)}</Filter>
        <Filter value={filters.version} onChange={(value) => setFilter("version", value)} label="Version">{options.versions.map((item) => <option key={item}>{item}</option>)}</Filter>
      </div>}
      <div className="mt-3 flex justify-end"><button type="button" onClick={() => { setParams({}); setQuery(""); setPage(1) }} className="text-[10px] font-bold text-[#5e51a8] hover:underline">Clear filters</button></div>
    </AIPanel>

    <div className="mt-4 hidden overflow-hidden rounded-2xl border border-[#e9e5ef] bg-white shadow-[0_2px_10px_rgba(47,43,84,0.035)] lg:block">
      <div className="overflow-x-auto"><table className="w-full min-w-[930px] text-left"><thead className="bg-[#faf9fc]"><tr>{["Execution", "Account / user", "Origin", "Flow", "Duration", "Tokens", "Est. cost", "Status"].map((heading) => <th key={heading} className="px-3 py-3 text-[9px] font-extrabold uppercase tracking-wide text-[#938ca3]">{heading}</th>)}</tr></thead><tbody className="divide-y divide-[#f0edf5]">{visible.map((execution) => <ExecutionRow key={execution.id} execution={execution} />)}</tbody></table></div>
      {!visible.length && <p className="p-8 text-center text-xs text-[#89839a]">No preview executions match these filters.</p>}
    </div>

    <div className="mt-4 grid gap-2 lg:hidden">{visible.map((execution) => { const flow = getExecutionFlowStats(execution); return <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} aria-label={`Open execution ${execution.id}`} className="rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-sm transition hover:border-[#d8cfe8] hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a99aca]"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate font-mono text-[9px] font-bold text-[#5e51a8]">{execution.id}</p><p className="mt-1 text-[9px] text-[#9690a4]">{formatDateTime(execution.startedAt)}</p></div><AIStatusBadge status={execution.status} /></div><p className="mt-2 text-[10px] font-bold text-[#4b4564]">{execution.accountName}</p><p className="mt-0.5 text-[9px] text-[#77718f]">{execution.userName} · {execution.plan}</p><p className="mt-2 line-clamp-2 text-[9px] text-[#89839a]">{execution.origin} · To: {execution.recipient}</p><div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[#f0edf5] pt-2"><span className="text-[8px] font-semibold text-[#77718f]">{flow.steps} {flow.steps === 1 ? "step" : "steps"} · {flow.agents} {flow.agents === 1 ? "agent" : "agents"}</span><span className="text-[9px] text-[#77718f]">{formatLatency(execution.durationMs)}</span><span className="text-[9px] text-[#77718f]">{formatCompact(execution.inputTokens + execution.outputTokens)} tokens</span><span className="text-[9px] font-semibold text-[#514786]">{formatUsd(execution.estimatedCostUsd)}</span></div></Link>})}
      {!visible.length && <p className="rounded-2xl border border-dashed border-[#ded8e9] bg-white p-8 text-center text-xs text-[#89839a]">No preview executions match these filters.</p>}
    </div>

    <div className="mt-3 flex items-center justify-between gap-3"><p className="text-[9px] text-[#9690a4]">Page {currentPage} of {pages} · {filtered.length} preview records</p><div className="flex items-center gap-2"><button type="button" disabled={currentPage <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e9e5ef] bg-white text-[#5e51a8] disabled:opacity-40"><ChevronLeft size={15} /></button><button type="button" disabled={currentPage >= pages} onClick={() => setPage((current) => Math.min(pages, current + 1))} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e9e5ef] bg-white text-[#5e51a8] disabled:opacity-40"><ChevronRight size={15} /></button></div></div>
  </>
}

function getExecutionFlowStats(execution: (typeof AI_TEAM_EXECUTION_LOGS)[number]) {
  const steps = execution.stages.flatMap((stage) => stage.steps)
  return { steps: steps.length, stages: execution.stages.length, agents: new Set(steps.map((step) => step.agentId)).size }
}

function ExecutionRow({ execution }: { execution: (typeof AI_TEAM_EXECUTION_LOGS)[number] }) {
  const flow = getExecutionFlowStats(execution)
  const to = `/adm/ai-team/executions/${execution.id}`
  const linkClass = "flex min-h-[58px] h-full flex-col justify-center px-3 py-3 transition-colors hover:bg-[#f8f6fb] group-hover:bg-[#f8f6fb] focus-visible:bg-[#f8f6fb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a99aca]"

  return <tr className="group">
    <td className="p-0"><Link to={to} aria-label={`Open execution ${execution.id}`} className={`${linkClass} min-w-[150px]`}><span className="block font-mono text-[9px] font-bold text-[#5e51a8]">{execution.id}</span><span className="mt-1 block text-[9px] text-[#9690a4]">{formatDateTime(execution.startedAt)}</span></Link></td>
    <td className="p-0"><Link to={to} tabIndex={-1} className={`${linkClass} min-w-[160px]`}><p className="text-[10px] font-bold text-[#4b4564]">{execution.accountName}</p><p className="mt-0.5 text-[9px] text-[#9690a4]">{execution.userName} · {execution.plan}</p></Link></td>
    <td className="p-0"><Link to={to} tabIndex={-1} className={`${linkClass} max-w-[230px] text-[9px] text-[#77718f]`}>{execution.origin}<span className="mt-1 block text-[#aaa4b5]">To: {execution.recipient}</span></Link></td>
    <td className="p-0"><Link to={to} tabIndex={-1} className={linkClass}><p className="text-[9px] font-bold text-[#514786]">{flow.steps} {flow.steps === 1 ? "step" : "steps"}</p><p className="mt-0.5 text-[8px] text-[#9690a4]">{flow.agents} {flow.agents === 1 ? "agent" : "agents"} · {flow.stages} {flow.stages === 1 ? "stage" : "stages"}</p></Link></td>
    <td className="p-0"><Link to={to} tabIndex={-1} className={`${linkClass} text-[10px] tabular-nums text-[#514786]`}>{formatLatency(execution.durationMs)}</Link></td>
    <td className="p-0"><Link to={to} tabIndex={-1} className={`${linkClass} text-[10px] tabular-nums text-[#514786]`}>{formatCompact(execution.inputTokens + execution.outputTokens)}</Link></td>
    <td className="p-0"><Link to={to} tabIndex={-1} className={`${linkClass} text-[10px] font-semibold tabular-nums text-[#514786]`}>{formatUsd(execution.estimatedCostUsd)}</Link></td>
    <td className="p-0"><Link to={to} tabIndex={-1} className={linkClass}><AIStatusBadge status={execution.status} /></Link></td>
  </tr>
}

function Filter({ value, onChange, label, children, allLabel }: { value: string; onChange: (value: string) => void; label: string; children: React.ReactNode; allLabel?: string | null }) {
  const defaultLabels: Record<string, string> = { Agent: "All agents", Account: "All accounts", User: "All users", Plan: "All plans", Model: "All models", Version: "All versions", Status: "All statuses" }
  const resolvedAllLabel = allLabel === undefined ? (defaultLabels[label] || `All ${label.toLowerCase()}`) : allLabel
  return <label className="block min-w-0"><span className="sr-only">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-[#e9e5ef] bg-white px-2.5 text-[10px] font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]">{resolvedAllLabel && <option>{resolvedAllLabel}</option>}{children}</select></label>
}
