import { useEffect, useState } from "react"
import { Activity, Bot, CheckCircle2, CircleX, Coins, Sparkles, Timer } from "lucide-react"
import { Link } from "react-router-dom"
import { AIEmptyState, AIPageHeader, AIMetricCard, AIPanel, AIRequestError, AIStatusBadge, AILoadingState, formatCompact, formatDateTime, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { getAdminAiTeamUsage, listAdminAiTeamExecutions, type AiTeamExecution, type AiTeamUsage } from "../../../lib/api"
import { useAiTeamAdminCatalog } from "./useAiTeamAdmin"

export default function AIOverview() {
  const { catalog, loading: catalogLoading, error: catalogError, reload } = useAiTeamAdminCatalog()
  const [usage, setUsage] = useState<AiTeamUsage | null>(null)
  const [recent, setRecent] = useState<AiTeamExecution[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    let active = true
    Promise.all([getAdminAiTeamUsage(30), listAdminAiTeamExecutions({ page: 1, limit: 6 })])
      .then(([usageResult, executionResult]) => {
        if (!active) return
        setUsage(usageResult)
        setRecent(executionResult.data)
      })
      .catch((cause: any) => { if (active) setError(cause?.message || "Could not load execution data.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const summary = usage?.summary
  const successRate = summary?.calls ? ((summary.succeeded / summary.calls) * 100).toFixed(1) : "—"
  const fullError = catalogError || error
  if (catalogLoading || loading) return <><AIPageHeader eyebrow="System monitoring" title="Overview" description="Live status and recorded usage for the enabled AI Team workflows." /><AILoadingState /></>
  if (fullError || !catalog || !usage || !summary) return <><AIPageHeader eyebrow="System monitoring" title="Overview" description="Live status and recorded usage for the enabled AI Team workflows." /><AIRequestError message={fullError || "AI Team data is unavailable."} onRetry={() => { void reload(); setLoading(true); setError(""); Promise.all([getAdminAiTeamUsage(30), listAdminAiTeamExecutions({ page: 1, limit: 6 })]).then(([u, e]) => { setUsage(u); setRecent(e.data) }).catch((cause: any) => setError(cause?.message || "Could not load execution data.")).finally(() => setLoading(false)) }} /></>

  return <>
    <AIPageHeader eyebrow="System monitoring" title="Overview" description="Live status and recorded usage for the enabled AI Team workflows." action={<Link to="/adm/ai-team/executions" className="inline-flex h-9 items-center justify-center rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#f8f5fc] sm:text-xs">Open execution logs <Activity size={13} className="ml-1.5" /></Link>} />

    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
      <AIMetricCard label="Agents in roster" value={String(catalog.agents.length)} detail={`${catalog.agents.filter((agent) => agent.availability === "Active").length} live · ${catalog.agents.filter((agent) => agent.availability === "Planned").length} planned`} icon={Bot} tone="violet" />
      <AIMetricCard label="Executions · 30 days" value={formatCompact(summary.calls)} detail="Persisted workflow runs" icon={Activity} tone="pink" />
      <AIMetricCard label="Succeeded" value={formatCompact(summary.succeeded)} detail={`${successRate}% of recorded runs`} icon={CheckCircle2} tone="teal" />
      <AIMetricCard label="Failed" value={formatCompact(summary.failed)} detail="Failed or partial runs" icon={CircleX} tone="orange" />
      <AIMetricCard label="Tokens" value={formatCompact(summary.totalTokens)} detail={`${formatCompact(summary.inputTokens)} in · ${formatCompact(summary.outputTokens)} out`} icon={Sparkles} tone="violet" />
      <AIMetricCard label="Estimated provider cost" value={summary.estimatedCostUsd == null ? "Not configured" : formatUsd(summary.estimatedCostUsd)} detail={summary.estimatedCostUsd == null ? "Set model rates on the server to estimate" : "Estimate from configured token rates"} icon={Coins} tone="pink" />
      <AIMetricCard label="Average duration" value={summary.calls ? formatLatency(summary.averageDurationMs) : "—"} detail="Across recorded executions" icon={Timer} tone="teal" />
    </div>

    <div className="mt-4 grid min-w-0 gap-3 xl:grid-cols-[1.1fr_.9fr]">
      <AIPanel title="Recent executions" description="Latest persisted Manager and automation runs." action={<Link to="/adm/ai-team/executions" className="text-[10px] font-bold text-[#5e51a8] hover:underline">View all</Link>}>
        {recent.length ? <div className="divide-y divide-[#f0edf5]">{recent.map((execution) => <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:bg-[#fcfbfe]">
          <div className="min-w-0"><p className="truncate text-xs font-bold text-[#3d3657]">{execution.intent || execution.automationId || "Manager request"}</p><p className="mt-0.5 truncate text-[10px] text-[#89839a]">{execution.userName} · {execution.plan} · {formatDateTime(execution.createdAt)}</p><p className="mt-0.5 truncate text-[9px] text-[#a29bad]">{execution.requestSummary}</p></div>
          <div className="flex shrink-0 items-center gap-2"><AIStatusBadge status={execution.status} /><span className="text-[9px] text-[#89839a]">{formatLatency(execution.durationMs)}</span></div>
        </Link>)}</div> : <AIEmptyState title="No executions recorded" description="Manager requests and scheduled automation runs will appear here after they run." />}
      </AIPanel>

      <AIPanel title="AI Team architecture" description="Roster counts include planned entries; run totals are pulled only from persisted executions.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <CatalogCount label="Agents · live / plan" value={`${catalog.agents.filter((agent) => agent.availability === "Active").length} / ${catalog.agents.filter((agent) => agent.availability === "Planned").length}`} />
          <CatalogCount label="Tools · live / plan" value={`${catalog.tools.filter((tool) => tool.availability === "Active").length} / ${catalog.tools.filter((tool) => tool.availability === "Planned").length}`} />
          <CatalogCount label="Automations · live / plan" value={`${catalog.automations.filter((automation) => automation.availability === "Active").length} / ${catalog.automations.filter((automation) => automation.availability === "Planned").length}`} />
        </div>
        <div className="mt-3 space-y-2">{catalog.automations.map((automation) => <div key={automation.id} className="rounded-xl border border-[#eeeaf4] bg-[#fbfaff] p-3"><div className="flex items-start justify-between gap-2"><p className="text-[10px] font-bold text-[#514786]">{automation.name}</p><span className={`shrink-0 rounded-full px-2 py-1 text-[8px] font-bold ${automation.availability === "Active" ? "bg-emerald-50 text-emerald-700" : "bg-white text-[#89839a]"}`}>{automation.availability === "Active" ? `${automation.executionCount} real runs` : "Planned"}</span></div><p className="mt-1 text-[9px] leading-relaxed text-[#89839a]">{automation.trigger} · {automation.description}</p></div>)}</div>
        <p className="mt-3 text-[9px] text-[#9690a4]">Last execution: {catalog.lastExecutionAt ? formatDateTime(catalog.lastExecutionAt) : "None yet"}</p>
      </AIPanel>
    </div>
  </>
}

function CatalogCount({ label, value }: { label: string; value: number | string }) {
  return <div className="rounded-xl bg-[#faf9fc] px-3 py-3"><p className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</p><p className="mt-1 text-lg font-extrabold text-[#514786]">{value}</p></div>
}
