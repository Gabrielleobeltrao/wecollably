import { useMemo, useState } from "react"
import { Activity, Check, ChevronDown, Coins, Search, Sparkles, Timer, Users, X } from "lucide-react"
import { Link } from "react-router-dom"
import { AIPanel, AIMetricCard, AIPageHeader, formatCompact, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_AGENTS, AI_TEAM_EXECUTIONS, getAITeamAgent } from "../../../lib/aiTeamMockData"

type GroupBy = "agent" | "model" | "version" | "plan" | "outcome"
type Outcome = "Draft generated" | "Inbox classification" | "Brand research" | "Creator matching" | "Follow-up check" | "Pitch plan" | "Other" | "Failed"
const PERIODS = [{ value: "7d", label: "Last 7 days", hours: 168 }, { value: "30d", label: "Last 30 days", hours: 720 }, { value: "90d", label: "Last 90 days", hours: 2160 }, { value: "all", label: "All time", hours: Infinity }] as const

export default function AIUsageCosts() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["value"]>("30d")
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([])
  const [agentPickerOpen, setAgentPickerOpen] = useState(false)
  const [agentSearch, setAgentSearch] = useState("")
  const [outcomeFilter, setOutcomeFilter] = useState<Outcome | "All outcomes">("All outcomes")
  const [groupBy, setGroupBy] = useState<GroupBy>("agent")
  const selectedPeriod = PERIODS.find((item) => item.value === period)!
  const visibleAgents = AI_TEAM_AGENTS.filter((agent) => agent.name.toLowerCase().includes(agentSearch.trim().toLowerCase()) || agent.department.toLowerCase().includes(agentSearch.trim().toLowerCase()))

  const periodExecutions = useMemo(() => AI_TEAM_EXECUTIONS.filter((execution) => (Date.now() - new Date(execution.startedAt).getTime()) / 3_600_000 <= selectedPeriod.hours), [selectedPeriod.hours])
  const outcomeOptions = useMemo(() => [...new Set(periodExecutions.map(getExecutionOutcome))].sort() as Outcome[], [periodExecutions])
  const executions = useMemo(() => periodExecutions.filter((execution) => outcomeFilter === "All outcomes" || getExecutionOutcome(execution) === outcomeFilter), [periodExecutions, outcomeFilter])
  const actions = useMemo(() => executions.flatMap((execution) => execution.stages.flatMap((stage) => stage.steps
    .filter((step) => selectedAgentIds.length === 0 || selectedAgentIds.includes(step.agentId))
    .map((step) => ({ execution, step, agent: getAITeamAgent(step.agentId) })))), [executions, selectedAgentIds])

  const totals = actions.reduce((sum, action) => ({
    tokens: sum.tokens + action.step.tokens,
    cost: sum.cost + action.step.estimatedCostUsd,
    duration: sum.duration + action.step.durationMs,
    failures: sum.failures + (action.step.status === "Failed" ? 1 : 0),
  }), { tokens: 0, cost: 0, duration: 0, failures: 0 })

  const breakdown = useMemo(() => {
    const groups = new Map<string, { key: string; label: string; calls: number; tokens: number; cost: number; duration: number; failures: number }>()
    for (const action of actions) {
      const { execution, step, agent } = action
      const outcome = getExecutionOutcome(execution)
      const key = groupBy === "agent" ? step.agentId
        : groupBy === "model" ? agent?.model || execution.model
          : groupBy === "version" ? agent?.version || execution.version
            : groupBy === "plan" ? execution.plan
              : outcome
      const label = groupBy === "agent" ? agent?.name || step.agentId : key
      const current = groups.get(key) || { key, label, calls: 0, tokens: 0, cost: 0, duration: 0, failures: 0 }
      current.calls += 1
      current.tokens += step.tokens
      current.cost += step.estimatedCostUsd
      current.duration += step.durationMs
      current.failures += step.status === "Failed" ? 1 : 0
      groups.set(key, current)
    }
    return [...groups.values()].sort((a, b) => b.cost - a.cost)
  }, [actions, groupBy])
  const maxCost = Math.max(0.001, ...breakdown.map((item) => item.cost))
  const selectionLabel = selectedAgentIds.length === 0 ? `All agents (${AI_TEAM_AGENTS.length})` : `${selectedAgentIds.length} ${selectedAgentIds.length === 1 ? "agent" : "agents"} selected`

  const toggleAgent = (agentId: string) => setSelectedAgentIds((current) => current.includes(agentId) ? current.filter((id) => id !== agentId) : [...current, agentId])

  return <>
    <AIPageHeader eyebrow="Resource monitoring" title="Usage & Costs" description="Filter the preview traces by time, one or more agents, and the kind of result they produced." />

    <AIPanel title="Usage filters" description="Agent selection applies to action-level tokens, latency, failures, and estimated costs throughout this page.">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <label className="block min-w-0"><span className="mb-1 block text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Period</span><select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)} className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white px-3 text-[10px] font-bold text-[#514786] outline-none focus:border-[#a99aca]">{PERIODS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className="block min-w-0"><span className="mb-1 block text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Result / delivered</span><select value={outcomeFilter} onChange={(event) => setOutcomeFilter(event.target.value as Outcome | "All outcomes")} className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white px-3 text-[10px] font-bold text-[#514786] outline-none focus:border-[#a99aca]"><option>All outcomes</option>{outcomeOptions.map((outcome) => <option key={outcome}>{outcome}</option>)}</select></label>
        <div className="min-w-0">
          <span className="mb-1 block text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Agents</span>
          <button type="button" aria-expanded={agentPickerOpen} onClick={() => setAgentPickerOpen((open) => !open)} className="inline-flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-[#e9e5ef] bg-white px-3 text-left text-[10px] font-bold text-[#514786] outline-none hover:border-[#cfc4e2]"><span className="inline-flex min-w-0 items-center gap-2"><Users size={13} className="shrink-0 text-[#7969b7]" /><span className="truncate">{selectionLabel}</span></span><ChevronDown size={13} className={`shrink-0 text-[#9690a4] transition-transform ${agentPickerOpen ? "rotate-180" : ""}`} /></button>
        </div>
      </div>

      {agentPickerOpen && <div className="mt-3 rounded-xl border border-[#e9e5ef] bg-[#fbfaff] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[9px] font-bold text-[#5d5670]">Select any combination. No selection includes all agents.</p>
          <div className="flex items-center gap-2"><button type="button" onClick={() => setSelectedAgentIds([])} className="text-[8px] font-bold text-[#5e51a8] hover:underline">All agents</button><button type="button" onClick={() => setSelectedAgentIds([])} className="inline-flex items-center gap-1 text-[8px] font-bold text-[#89839a] hover:text-[#5e51a8]"><X size={10} /> Clear</button></div>
        </div>
        <label className="relative mt-2 block"><Search size={12} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={agentSearch} onChange={(event) => setAgentSearch(event.target.value)} placeholder="Search agents or departments" className="h-9 w-full rounded-lg border border-[#e9e5ef] bg-white pl-8 pr-3 text-[9px] outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label>
        <div className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
          {visibleAgents.map((agent) => {
            const checked = selectedAgentIds.includes(agent.id)
            return <label key={agent.id} className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition ${checked ? "border-[#cfc4e2] bg-[#f1edf8]" : "border-[#eeeaf4] bg-white hover:border-[#ded6eb]"}`}>
              <input type="checkbox" checked={checked} onChange={() => toggleAgent(agent.id)} className="sr-only" />
              <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked ? "border-[#7969b7] bg-[#7969b7] text-white" : "border-[#d4cedd] bg-white text-transparent"}`}><Check size={10} /></span>
              <span className="min-w-0"><span className="block truncate text-[9px] font-bold text-[#514786]">{agent.name}</span><span className="mt-0.5 block truncate text-[8px] text-[#9690a4]">{agent.department} · {agent.kind}</span></span>
            </label>
          })}
          {!visibleAgents.length && <p className="col-span-full px-2 py-3 text-center text-[9px] text-[#89839a]">No agents match that search.</p>}
        </div>
        {selectedAgentIds.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{selectedAgentIds.map((id) => { const selectedAgent = getAITeamAgent(id); return selectedAgent && <button key={id} type="button" onClick={() => toggleAgent(id)} className="inline-flex items-center gap-1 rounded-full border border-[#ddd5ea] bg-white px-2 py-1 text-[8px] font-bold text-[#65588c]">{selectedAgent.name}<X size={9} /></button> })}</div>}
      </div>}
    </AIPanel>

    <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
      <AIMetricCard label="Matching runs" value={formatCompact(executions.length)} detail={`${selectedPeriod.label} · ${outcomeFilter}`} icon={Activity} tone="violet" />
      <AIMetricCard label="Agent actions" value={formatCompact(actions.length)} detail={selectionLabel} icon={Users} tone="teal" />
      <AIMetricCard label="Agent tokens" value={formatCompact(totals.tokens)} detail="Selected actions combined" icon={Sparkles} tone="pink" />
      <AIMetricCard label="Estimated cost" value={formatUsd(totals.cost)} detail="Selected actions only" icon={Coins} tone="orange" />
      <AIMetricCard label="Avg. action latency" value={actions.length ? formatLatency(totals.duration / actions.length) : "—"} detail="Mean duration per action" icon={Timer} tone="teal" />
      <AIMetricCard label="Failed actions" value={String(totals.failures)} detail={actions.length ? `${((totals.failures / actions.length) * 100).toFixed(1)}% of selected actions` : "No matching actions"} icon={Activity} tone="orange" />
    </div>

    <div className="mt-4 grid min-w-0 gap-3 xl:grid-cols-[.75fr_1.25fr]">
      <AIPanel title="Estimated cost by group" description={`Highest action-level cost first · ${selectedPeriod.label.toLowerCase()} · ${selectionLabel}`}>
        {breakdown.length ? <div className="space-y-3">{breakdown.slice(0, 8).map((item) => <div key={item.key} className="min-w-0"><div className="mb-1.5 flex items-center justify-between gap-2"><span className="truncate text-[10px] font-semibold text-[#514786]">{item.label}</span><span className="shrink-0 text-[10px] font-extrabold tabular-nums text-[#514786]">{formatUsd(item.cost)}</span></div><div className="h-2 overflow-hidden rounded-full bg-[#f0edf5]"><div className="h-full rounded-full bg-gradient-to-r from-[#5e51a8] to-[#bf2d99]" style={{ width: `${Math.max(4, (item.cost / maxCost) * 100)}%` }} /></div></div>)}</div> : <p className="text-xs text-[#89839a]">No matching agent actions in this filter.</p>}
      </AIPanel>
      <AIPanel title="Usage breakdown" description="Break down the filtered agent actions by owner, model, version, plan, or result type." action={<label className="flex items-center gap-2 rounded-lg border border-[#e9e5ef] bg-white px-2.5 py-1.5"><span className="text-[8px] font-bold text-[#9690a4]">Group by</span><select value={groupBy} onChange={(event) => setGroupBy(event.target.value as GroupBy)} className="bg-transparent text-[9px] font-bold text-[#514786] outline-none"><option value="agent">Agent</option><option value="model">Model</option><option value="version">Version</option><option value="plan">Plan</option><option value="outcome">Result</option></select></label>}>
        <div className="overflow-x-auto"><table className="w-full min-w-[590px] text-left"><thead><tr>{[groupBy === "agent" ? "Agent" : groupBy === "model" ? "Model" : groupBy === "version" ? "Version" : groupBy === "plan" ? "Plan" : "Result", "Agent actions", "Total tokens", "Avg. latency", "Failed", "Est. cost"].map((heading) => <th key={heading} className="border-b border-[#f0edf5] px-2 py-2 text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">{heading}</th>)}</tr></thead><tbody className="divide-y divide-[#f0edf5]">{breakdown.map((item) => <tr key={item.key}><td className="px-2 py-2.5 text-[9px] font-bold text-[#514786]">{groupBy === "agent" ? <Link to={`/adm/ai-team/agents/${item.key}`} className="hover:underline">{item.label}</Link> : item.label}</td><td className="px-2 py-2.5 text-[9px] tabular-nums text-[#5d5670]">{formatCompact(item.calls)}</td><td className="px-2 py-2.5 text-[9px] tabular-nums text-[#5d5670]">{formatCompact(item.tokens)}</td><td className="px-2 py-2.5 text-[9px] tabular-nums text-[#5d5670]">{formatLatency(item.duration / item.calls)}</td><td className="px-2 py-2.5 text-[9px] tabular-nums text-[#5d5670]">{item.failures}</td><td className="px-2 py-2.5 text-[9px] font-bold tabular-nums text-[#514786]">{formatUsd(item.cost)}</td></tr>)}</tbody></table>{!breakdown.length && <p className="px-2 py-8 text-center text-xs text-[#89839a]">No actions match the selected filters.</p>}</div>
      </AIPanel>
    </div>
    <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#e9e5ef] bg-white px-3 py-2.5 text-[9px] leading-relaxed text-[#89839a]"><span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-amber-400" />Figures use mock preview action records and estimated costs. They are not connected to provider billing. Agent filters total only the selected agents' recorded steps; matching run count remains trace-level.</div>
  </>
}

function getExecutionOutcome(execution: (typeof AI_TEAM_EXECUTIONS)[number]): Outcome {
  if (execution.status === "Failed") return "Failed"
  const { output, input, structuredDecisions } = execution
  if (output.draftCreated === true) return "Draft generated"
  if (output.pitchPlan === true || output.researchSummary === true) return "Pitch plan"
  if (output.category || input.requestedAction === "suggest_category" || structuredDecisions.intent === "inbox_classification") return "Inbox classification"
  if (output.relevance || structuredDecisions.recommendation) return "Creator matching"
  if (input.followUpStep || structuredDecisions.replyDetected || output.note) return "Follow-up check"
  if (output.summary) return "Brand research"
  return "Other"
}
