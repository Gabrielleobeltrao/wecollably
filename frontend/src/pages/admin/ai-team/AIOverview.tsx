import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { Activity, ArrowRight, Bot, CheckCircle2, CircleX, Coins, FileText, MessageSquareText, Search, Sparkles, Timer, X } from "lucide-react"
import { Link } from "react-router-dom"
import { AIEmptyState, AIPageHeader, AIMetricCard, AIPanel, AIRequestError, AIStatusBadge, AILoadingState, formatCompact, formatDateTime, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { getAdminAiTeamBrandIntelligence, getAdminAiTeamUsage, listAdminAiTeamExecutions, type AdminBrandIntelligence, type AdminBrandIntelligenceRow, type AdminNotificationWindow, type AiTeamExecution, type AiTeamUsage } from "../../../lib/api"
import { useAiTeamAdminCatalog } from "./useAiTeamAdmin"
import BrandSignalsModal from "../../../components/admin/BrandSignalsModal"

export default function AIOverview() {
  const { catalog, loading: catalogLoading, error: catalogError, reload } = useAiTeamAdminCatalog()
  const [usage, setUsage] = useState<AiTeamUsage | null>(null)
  const [recent, setRecent] = useState<AiTeamExecution[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [period, setPeriod] = useState<AdminNotificationWindow>("30d")
  const [reportOpen, setReportOpen] = useState(false)
  const [brandSignals, setBrandSignals] = useState<AdminBrandIntelligence | null>(null)
  const [brandSignalsError, setBrandSignalsError] = useState("")
  const [brandSignalsOpen, setBrandSignalsOpen] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([getAdminAiTeamUsage(period), listAdminAiTeamExecutions({ page: 1, limit: 6, window: period })])
      .then(([usageResult, executionResult]) => {
        if (!active) return
        setUsage(usageResult)
        setRecent(executionResult.data)
      })
      .catch((cause: any) => { if (active) setError(cause?.message || "Could not load execution data.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [period])

  useEffect(() => {
    let active = true
    getAdminAiTeamBrandIntelligence({ limit: 5 }).then((result) => { if (active) setBrandSignals(result) })
      .catch((cause: any) => { if (active) setBrandSignalsError(cause?.message || "Brand signals are unavailable.") })
    return () => { active = false }
  }, [])

  const summary = usage?.summary
  const providerRows = usage?.providerUsage?.byProvider || []
  const routingOutcomes = usage?.routingOutcomes || []
  const recoveredRoutes = routingOutcomes.reduce((sum, row) => sum + row.recoveryAttempts, 0)
  const helpfulFeedback = routingOutcomes.reduce((sum, row) => sum + row.helpfulFeedback, 0)
  const needsImprovementFeedback = routingOutcomes.reduce((sum, row) => sum + row.needsImprovementFeedback, 0)
  const voyageUsage = summarizeProvider(providerRows.filter((row) => row.provider === "voyage"))
  const transcriptionUsage = summarizeProvider(providerRows.filter((row) => row.provider === "openai"))
  const externalCost = [voyageUsage.cost, transcriptionUsage.cost].some((value) => value != null)
    ? (voyageUsage.cost || 0) + (transcriptionUsage.cost || 0)
    : null
  const successRate = summary?.calls ? ((summary.succeeded / summary.calls) * 100).toFixed(1) : "—"
  const errorCodes = usage?.byErrorCode || []
  const fullError = catalogError || error
  if (catalogLoading || loading) return <><AIPageHeader eyebrow="System monitoring" title="Overview" description="Live status and recorded usage for the enabled AI Studio workflows." /><AILoadingState /></>
  if (fullError || !catalog || !usage || !summary) return <><AIPageHeader eyebrow="System monitoring" title="Overview" description="Live status and recorded usage for the enabled AI Studio workflows." /><AIRequestError message={fullError || "AI Studio data is unavailable."} onRetry={() => { void reload(); setLoading(true); setError(""); Promise.all([getAdminAiTeamUsage(period), listAdminAiTeamExecutions({ page: 1, limit: 6, window: period })]).then(([u, e]) => { setUsage(u); setRecent(e.data) }).catch((cause: any) => setError(cause?.message || "Could not load execution data.")).finally(() => setLoading(false)) }} /></>

  return <>
    <AIPageHeader eyebrow="System monitoring" title="Overview" description="Live status and recorded usage for the enabled AI Studio workflows." action={<div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2 text-[9px] font-bold text-[#89839a]"><span>Period</span><select aria-label="AI Studio overview date range" value={period} onChange={(event) => setPeriod(event.target.value as AdminNotificationWindow)} className="h-9 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#514786] outline-none"><option value="24h">Last 24 hours</option><option value="today">Today · New York</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="all">All time</option></select></label><button type="button" onClick={() => setReportOpen(true)} className="inline-flex h-9 items-center justify-center rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#f8f5fc] sm:text-xs">Usage report <FileText size={13} className="ml-1.5" /></button></div>} />

    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
      <AIMetricCard label="Catalog agents" value={String(catalog.agents.length)} detail={`${catalog.agents.filter((agent) => agent.availability === "Active").length} registered · ${catalog.agents.filter((agent) => agent.availability === "Planned").length} planned`} icon={Bot} tone="violet" />
      <AIMetricCard label={`Executions · ${period === "24h" ? "24 hours" : period === "today" ? "today" : period === "all" ? "all time" : period}`} value={formatCompact(summary.calls)} detail="Persisted execution records" icon={Activity} tone="pink" />
      <AIMetricCard label="Succeeded" value={formatCompact(summary.succeeded)} detail={`${successRate}% of execution records`} icon={CheckCircle2} tone="teal" />
      <AIMetricCard label="Partial" value={formatCompact(summary.partial)} detail="Some evidence of completion" icon={CircleX} tone="orange" />
      <AIMetricCard label="Failed" value={formatCompact(summary.failed)} detail="Technical execution failures" icon={CircleX} tone="orange" />
      <AIMetricCard label="Blocked" value={formatCompact(summary.blocked)} detail="Policy or permission boundary" icon={CircleX} tone="orange" />
      <AIMetricCard label="Awaiting input" value={formatCompact(summary.awaitingInput)} detail="Workflow disposition; separate from execution status" icon={MessageSquareText} tone="violet" />
      <AIMetricCard label="Awaiting confirmation" value={formatCompact(summary.awaitingConfirmation)} detail="Prepared protected operation; not sent" icon={MessageSquareText} tone="pink" />
      <AIMetricCard label="Model calls" value={formatCompact(summary.modelCalls)} detail="Persisted Responses API calls" icon={Activity} tone="violet" />
      <AIMetricCard label="Input · cached" value={`${formatCompact(summary.inputTokens)} · ${formatCompact(summary.cachedInputTokens)}`} detail={`${formatCompact(summary.cacheWriteTokens)} cache-write tokens`} icon={Sparkles} tone="pink" />
      <AIMetricCard label="Output tokens" value={formatCompact(summary.outputTokens)} detail="Recorded at execution level" icon={Sparkles} tone="violet" />
      <AIMetricCard label="Model cost estimate" value={summary.estimatedCostUsd == null ? "Unavailable" : formatUsd(summary.estimatedCostUsd)} detail="Configured rate estimate · not invoice data" icon={Coins} tone="pink" />
      <AIMetricCard label="Average duration" value={summary.calls ? formatLatency(summary.averageDurationMs) : "—"} detail="Across recorded executions" icon={Timer} tone="teal" />
    </div>

    <div className="mt-3 grid gap-3 xl:grid-cols-2"><AIPanel title="Most frequent recorded errors" description="Error codes are grouped from failed, partial, and blocked execution records in the selected period; no prompt or private message text is used.">{errorCodes.length ? <div className="space-y-2">{errorCodes.map((item) => <div key={item.code} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#eeeaf4] bg-[#fbfaff] px-3 py-2"><code className="break-all text-[9px] font-bold text-[#514786]">{item.code}</code><span className="text-[9px] text-[#89839a]">{item.calls} · latest {item.latestAt ? formatDateTime(item.latestAt) : "unknown"}</span></div>)}</div> : <AIEmptyState title="No recorded error codes" description="No failed, partial, or blocked execution with an error code was recorded in this period." />}</AIPanel><AIPanel title="Runtime and infrastructure visibility" description="The runtime identity endpoint reports architecture, runtime ID, and commit SHA. Provider and vector health require request-level evidence."><p className="text-[9px] leading-relaxed text-[#77718f]">The header shows the runtime identity reported by <code>/health/runtime</code>. This endpoint does not report OpenAI or Voyage health, Atlas index readiness, or background worker heartbeats. Inspect a relevant execution trace for provider, retrieval, and persistence evidence; worker queue metrics appear only for the inbox event routes that expose them.</p></AIPanel></div>

    <div className="mt-3">
      <AIPanel title="Conversation outcome telemetry" description="Optional structured action outcomes are grouped by execution status. This panel is diagnostic data, not a mandatory intent router; a succeeded run does not prove the user considered the task successful.">
        {routingOutcomes.length ? <>
          <div className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <RouteMetric label="Runs with action" value={formatCompact(routingOutcomes.reduce((sum, row) => sum + row.calls, 0))} />
            <RouteMetric label="Completed" value={formatCompact(routingOutcomes.filter((row) => row.status === "succeeded").reduce((sum, row) => sum + row.calls, 0))} />
            <RouteMetric label="Blocked" value={formatCompact(routingOutcomes.filter((row) => row.status === "blocked").reduce((sum, row) => sum + row.calls, 0))} />
            <RouteMetric label="Helpful votes" value={formatCompact(helpfulFeedback)} />
            <RouteMetric label="Needs improvement" value={formatCompact(needsImprovementFeedback)} />
          </div>
          <div className="overflow-x-auto rounded-xl border border-[#e9e4f0]">
            <table className="w-full min-w-[650px] text-left text-[9px]">
              <thead className="bg-[#faf8fd] text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]"><tr><th className="px-3 py-2">Route</th><th className="px-3 py-2">Outcome</th><th className="px-3 py-2">Stage</th><th className="px-3 py-2">Confidence</th><th className="px-3 py-2 text-right">Runs</th><th className="px-3 py-2 text-right">Avg latency</th></tr></thead>
              <tbody className="divide-y divide-[#f0edf5]">{routingOutcomes.slice(0, 12).map((row, index) => <tr key={`${row.action}-${row.status}-${row.failureStage || "none"}-${row.confidence || "none"}-${index}`}><td className="px-3 py-2 font-bold text-[#514786]">{row.action.replace(/_/g, " ")}</td><td className="px-3 py-2 capitalize text-[#5d5670]">{row.status}</td><td className="px-3 py-2 text-[#89839a]">{row.failureStage?.replace(/_/g, " ") || "—"}</td><td className="px-3 py-2 capitalize text-[#89839a]">{row.confidence || "—"}</td><td className="px-3 py-2 text-right tabular-nums text-[#5d5670]">{row.calls}</td><td className="px-3 py-2 text-right tabular-nums text-[#5d5670]">{formatLatency(row.averageDurationMs)}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="mt-2 text-[8px] text-[#9690a4]">Recovery attempts recorded: {formatCompact(recoveredRoutes)}. Feedback is optional and only counts for responses users rated.</p>
        </> : <AIEmptyState title="No routed chat runs recorded" description="New executions will report the selected action, confidence, outcome, recovery count, and latency here." />}
      </AIPanel>
    </div>

    <div className="mt-3">
      <AIPanel title="External provider usage" description="Voyage embeddings and voice transcription are tracked separately from AI model tokens.">
          <div className="grid gap-2 sm:grid-cols-3">
          <ProviderUsageTile title="Voyage embeddings" calls={voyageUsage.calls} detail={`${formatCompact(voyageUsage.quantity)} tokens processed`} cost={voyageUsage.cost} />
          <ProviderUsageTile title="Voice transcription" calls={transcriptionUsage.calls} detail={`${transcriptionUsage.quantity.toFixed(2)} audio minutes · gpt-transcribe`} cost={transcriptionUsage.cost} />
          <div className="min-w-0 rounded-xl border border-[#e9e4f0] bg-gradient-to-br from-[#faf8ff] to-[#fff8fc] px-3 py-3"><p className="text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">External services · total</p><p className="mt-1 text-base font-extrabold tabular-nums text-[#514786]">{externalCost == null ? "—" : formatUsd(externalCost)}</p><p className="mt-0.5 text-[8px] leading-relaxed text-[#89839a]">Estimate for the selected period · Today uses New York time</p></div>
        </div>
        <p className="mt-2 text-[8px] leading-relaxed text-[#9690a4]">Estimates use provider list rates. Voyage's free account allowance is not deducted, so its displayed amount may exceed the actual invoice. Detailed provider tracking starts with this release; earlier requests cannot be reconstructed.</p>
      </AIPanel>
    </div>

    <div className="mt-3">
      <AIPanel title="Brand signals and momentum" description="Ranks opportunities using WeCollab response history, marketplace activity, current campaigns, and classifier-based predictions. Predicted PR/paid activity is directional, not a verified deal label; no email body or creator identity is shown." action={<button type="button" onClick={() => setBrandSignalsOpen(true)} className="inline-flex items-center gap-1 text-[10px] font-bold text-[#5e51a8] hover:underline">All brands <ArrowRight size={12} /></button>}>
        {brandSignalsError ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-[10px] text-amber-800">{brandSignalsError}</p> : brandSignals?.items.length ? <div className="divide-y divide-[#f0edf5]">{brandSignals.items.map((brand, index) => <BrandSignalRow key={brand.id} brand={brand} index={index + 1} />)}</div> : <AIEmptyState title="No brand signals yet" description="Signals appear as WeCollab outreach, marketplace applications, and eligible classified collaboration emails accumulate." />}
        <p className="mt-3 text-[8px] leading-relaxed text-[#9690a4]">Score v{brandSignals?.scoreVersion || "brand-relevance-v1"}: 28 reply-history points, 20 accepted-marketplace conversion, 24 active paid/PR campaign points, 22 classifier activity points, and 6 for the latest opportunity. Email activity decays continuously with a 30-day half-life, so it fades gradually instead of expiring at a fixed date. Response history discounts likely automatic replies; classifier signals are confidence-weighted predictions. Classifier coverage depends on inbox classification being enabled{brandSignals?.computedAt ? ` · updated ${formatDateTime(brandSignals.computedAt)}` : ""}</p>
      </AIPanel>
    </div>

    <div className="mt-4 grid min-w-0 gap-3 xl:grid-cols-[1.1fr_.9fr]">
      <AIPanel title="Recent executions" description="Latest persisted Manager and automation runs." action={<Link to="/adm/ai-team/executions" className="text-[10px] font-bold text-[#5e51a8] hover:underline">View all</Link>}>
        {recent.length ? <div className="divide-y divide-[#f0edf5]">{recent.map((execution) => <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:bg-[#fcfbfe]">
          <div className="min-w-0"><p className="truncate text-xs font-bold text-[#3d3657]">{execution.intent || execution.automationId || "Hub request"}</p><p className="mt-0.5 truncate text-[10px] text-[#89839a]">{execution.userName} · {execution.plan} · {formatDateTime(execution.createdAt)}</p><p className="mt-0.5 truncate text-[9px] text-[#a29bad]">{execution.requestSummary}</p><p className="mt-1 truncate text-[8px] text-[#9690a4]">{execution.modelCallSummaries?.length ? [...new Set(execution.modelCallSummaries.map((call) => `${call.model} · ${call.reasoningEffort || "reasoning not recorded"}`))].join("; ") : "Model/reasoning call detail unavailable in listing"}{execution.runtimeCommitSha ? ` · ${execution.runtimeCommitSha.slice(0, 7)}` : ""}</p></div>
          <div className="flex shrink-0 items-center gap-2"><AIStatusBadge status={execution.status} /><span className="text-[9px] text-[#89839a]">{formatLatency(execution.durationMs)}</span></div>
        </Link>)}</div> : <AIEmptyState title="No executions recorded" description="Manager requests and scheduled automation runs will appear here after they run." />}
      </AIPanel>

      <AIPanel title="AI Studio architecture" description="Registry availability is separate from current worker liveness and account-level enablement; run totals come from persisted executions.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <CatalogCount label="Agents · live / plan" value={`${catalog.agents.filter((agent) => agent.availability === "Active").length} / ${catalog.agents.filter((agent) => agent.availability === "Planned").length}`} />
          <CatalogCount label="Tools · live / plan" value={`${catalog.tools.filter((tool) => tool.availability === "Active").length} / ${catalog.tools.filter((tool) => tool.availability === "Planned").length}`} />
          <CatalogCount label="Automations · live / plan" value={`${catalog.automations.filter((automation) => automation.availability === "Active").length} / ${catalog.automations.filter((automation) => automation.availability === "Planned").length}`} />
        </div>
        <div className="mt-3 space-y-2">{catalog.automations.map((automation) => <div key={automation.id} className="rounded-xl border border-[#eeeaf4] bg-[#fbfaff] p-3"><div className="flex items-start justify-between gap-2"><p className="text-[10px] font-bold text-[#514786]">{automation.name}</p><span className={`shrink-0 rounded-full px-2 py-1 text-[8px] font-bold ${automation.availability === "Active" ? "bg-emerald-50 text-emerald-700" : "bg-white text-[#89839a]"}`}>{automation.availability === "Active" ? `${automation.executionCount} real runs` : "Planned"}</span></div><p className="mt-1 text-[9px] leading-relaxed text-[#89839a]">{automation.trigger} · {automation.description}</p></div>)}</div>
        <p className="mt-3 text-[9px] text-[#9690a4]">Last execution: {catalog.lastExecutionAt ? formatDateTime(catalog.lastExecutionAt) : "None yet"}</p>
      </AIPanel>
    </div>
    {reportOpen && <AiUsageReportModal onClose={() => setReportOpen(false)} />}
    {brandSignalsOpen && <BrandSignalsModal onClose={() => setBrandSignalsOpen(false)} />}
  </>
}

function RouteMetric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-[#e9e4f0] bg-[#fcfbfe] px-3 py-2"><p className="text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">{label}</p><p className="mt-1 text-sm font-extrabold tabular-nums text-[#514786]">{value}</p></div>
}

function BrandSignalRow({ brand, index }: { brand: AdminBrandIntelligenceRow; index: number }) {
  const facts = [
    brand.responseRate == null ? "No outreach sample" : `${brand.responseRate}% raw reply rate · estimated human ${brand.humanResponseRate ?? "—"}% · ${brand.outreachCount} outreach`,
    brand.acceptedApplicationCount ? `${brand.acceptedApplicationCount} accepted collaboration${brand.acceptedApplicationCount === 1 ? "" : "s"}` : "",
    brand.openPaidCampaignCount ? `${brand.openPaidCampaignCount} paid open` : "",
    brand.openGiftCampaignCount ? `${brand.openGiftCampaignCount} PR/gift open` : "",
    brand.paidActivityEstimate !== "no_signal" ? `Estimated paid activity: ${brand.paidActivityEstimate}` : "",
    brand.prActivityEstimate !== "no_signal" ? `Estimated PR/gifting activity: ${brand.prActivityEstimate}` : "",
    brand.addressRequestSignalCount ? `${brand.addressRequestSignalCount.toFixed(1)} decayed address-request signal weight` : "",
  ].filter(Boolean)
  return <div className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#f3eff9] text-[10px] font-extrabold text-[#66558f]">{index}</span><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-bold text-[#453d5e]">{brand.name}</p><p className="mt-0.5 line-clamp-2 text-[9px] leading-relaxed text-[#89839a]">{facts.length ? facts.join(" · ") : "Directory listing; not enough performance evidence yet"}</p></div><div className="shrink-0 text-right"><p className="text-sm font-extrabold tabular-nums text-[#514786]">{brand.relevanceScore}</p><p className="text-[8px] capitalize text-[#9690a4]">{brand.evidenceConfidence} sample</p></div></div>
}

function AiUsageReportModal({ onClose }: { onClose: () => void }) {
  const [period, setPeriod] = useState<AdminNotificationWindow>("30d")
  const [usage, setUsage] = useState<AiTeamUsage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    setUsage(null)
    getAdminAiTeamUsage(period)
      .then((result) => { if (active) setUsage(result) })
      .catch((cause: any) => { if (active) setError(cause?.message || "Could not load the usage report.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [period])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose() }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [onClose])

  const rows = useMemo(() => (usage?.byUser || []).filter((user) =>
    `${user.name} ${user.email} ${user.plan}`.toLowerCase().includes(search.trim().toLowerCase()),
  ), [usage, search])
  const summary = usage?.summary
  const periodLabel = period === "24h" ? "last 24 hours" : period === "today" ? "today · New York time" : period === "7d" ? "last 7 days" : period === "30d" ? "last 30 days" : "all time"
  const content = (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#201c30]/55 p-2 backdrop-blur-[2px] sm:p-5" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section role="dialog" aria-modal="true" aria-labelledby="ai-usage-report-title" className="flex max-h-[calc(100dvh-16px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#e8e2f0] bg-white shadow-[0_24px_80px_rgba(30,23,57,.3)] sm:max-h-[calc(100dvh-40px)] sm:rounded-[24px]">
        <header className="flex items-start justify-between gap-4 border-b border-[#eeeaf4] bg-gradient-to-r from-[#f8f5ff] via-white to-[#fff7fc] px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eee9ff] text-[#5e51a8]"><FileText size={17} /></span><div className="min-w-0"><h2 id="ai-usage-report-title" className="text-sm font-extrabold text-[#2f2b54] sm:text-base">AI Studio usage report</h2><p className="mt-1 text-[10px] text-[#89839a]">Tokens, credits, estimated cost, and account usage · {periodLabel}</p></div></div>
          <button type="button" onClick={onClose} aria-label="Close usage report" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#89839a] transition hover:bg-[#f1edf8] hover:text-[#514786]"><X size={16} /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <label className="block w-full sm:max-w-xs"><span className="mb-1 block text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Report period</span><select value={period} onChange={(event) => setPeriod(event.target.value as AdminNotificationWindow)} className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white px-3 text-[10px] font-bold text-[#514786] outline-none focus:border-[#a99aca]"><option value="24h">Last 24 hours</option><option value="today">Today · New York</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="all">All time</option></select></label>
            <label className="relative block w-full sm:max-w-sm"><span className="sr-only">Search users</span><Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find an account by name or email…" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white pl-9 pr-3 text-[10px] outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: "Requests", value: summary ? formatCompact(summary.calls) : "—" },
              { label: "Total tokens", value: summary ? formatCompact(summary.totalTokens) : "—" },
              { label: "AI credits", value: summary ? formatCompact(summary.credits) : "—" },
              { label: "Model estimated cost", value: summary?.estimatedCostUsd == null ? "Not configured" : formatUsd(summary.estimatedCostUsd) },
            ].map((item) => <div key={item.label} className="min-w-0 rounded-xl border border-[#eeeaf4] bg-[#fbfaff] px-3 py-3"><p className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{item.label}</p><p className="mt-1 truncate text-base font-extrabold tabular-nums text-[#342d5d]" title={item.value}>{loading ? "…" : item.value}</p></div>)}
          </div>

          {error ? <div role="alert" className="mt-4 rounded-xl border border-rose-100 bg-rose-50 px-3 py-3 text-[10px] text-rose-700">{error}</div> : <div className="mt-4 overflow-hidden rounded-xl border border-[#e9e5ef] bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-[#eeeaf4] bg-[#fbfaff] px-3 py-2.5"><p className="text-[9px] font-extrabold uppercase tracking-wide text-[#514786]">Usage by account</p><span className="text-[8px] text-[#9690a4]">Sorted by tokens · {rows.length} shown</span></div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left">
                <thead><tr>{["Account", "Plan", "Requests", "Input tokens", "Output tokens", "Credits", "Est. cost"].map((heading) => <th key={heading} className="border-b border-[#f0edf5] px-3 py-2 text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">{heading}</th>)}</tr></thead>
                <tbody className="divide-y divide-[#f0edf5]">
                  {rows.map((user) => <tr key={user.userId} className="hover:bg-[#fcfbfe]"><td className="max-w-[220px] px-3 py-2.5"><p className="truncate text-[9px] font-bold text-[#514786]">{user.name}</p><p className="mt-0.5 truncate text-[8px] text-[#9690a4]">{user.email || "Account no longer available"}</p></td><td className="px-3 py-2.5"><span className="rounded-full bg-[#f3f0f8] px-2 py-1 text-[8px] font-bold uppercase text-[#6e638b]">{user.plan}</span></td><td className="px-3 py-2.5 text-[9px] tabular-nums text-[#5d5670]">{user.calls.toLocaleString()}</td><td className="px-3 py-2.5 text-[9px] tabular-nums text-[#5d5670]">{formatCompact(user.inputTokens)}</td><td className="px-3 py-2.5 text-[9px] tabular-nums text-[#5d5670]">{formatCompact(user.outputTokens)}</td><td className="px-3 py-2.5 text-[9px] tabular-nums text-[#5d5670]">{formatCompact(user.credits)}</td><td className="px-3 py-2.5 text-[9px] font-bold tabular-nums text-[#514786]">{user.estimatedCostUsd == null ? "—" : formatUsd(user.estimatedCostUsd)}</td></tr>)}
                  {!loading && !rows.length && <tr><td colSpan={7} className="px-4 py-12 text-center text-[10px] text-[#89839a]">No AI usage matched this period and search.</td></tr>}
                  {loading && <tr><td colSpan={7} className="px-4 py-12 text-center text-[10px] text-[#89839a]">Loading account usage…</td></tr>}
                </tbody>
              </table>
            </div>
          </div>}
          <p className="mt-3 text-[8px] leading-relaxed text-[#9690a4]">Token and credit totals come from recorded AI Studio executions. Cost is an estimate only when provider token rates were configured for those calls.</p>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eeeaf4] bg-[#fbfaff] px-4 py-3 sm:px-6"><span className="text-[9px] text-[#89839a]">Need the individual execution trail?</span><Link to="/adm/ai-team/executions" onClick={onClose} className="inline-flex h-8 items-center justify-center rounded-full border border-[#ddd6eb] bg-white px-3 text-[9px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc]">Open execution logs <Activity size={12} className="ml-1.5" /></Link></footer>
      </section>
    </div>
  )
  return createPortal(content, document.body)
}

function CatalogCount({ label, value }: { label: string; value: number | string }) {
  return <div className="rounded-xl bg-[#faf9fc] px-3 py-3"><p className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</p><p className="mt-1 text-lg font-extrabold text-[#514786]">{value}</p></div>
}

function summarizeProvider(rows: NonNullable<AiTeamUsage["providerUsage"]>["byProvider"]) {
  return rows.reduce((summary, row) => ({
    calls: summary.calls + row.calls,
    quantity: summary.quantity + row.quantity,
    cost: summary.cost == null && row.estimatedCostUsd == null ? null : (summary.cost || 0) + (row.estimatedCostUsd || 0),
  }), { calls: 0, quantity: 0, cost: null as number | null })
}

function ProviderUsageTile({ title, calls, detail, cost }: { title: string; calls: number; detail: string; cost: number | null }) {
  return <div className="min-w-0 rounded-xl border border-[#eeeaf4] bg-[#fcfbfe] px-3 py-3"><div className="flex items-center justify-between gap-2"><p className="truncate text-[9px] font-bold text-[#514786]">{title}</p><span className="shrink-0 rounded-full bg-[#f1edf8] px-2 py-0.5 text-[8px] font-bold text-[#746b91]">{formatCompact(calls)} calls</span></div><p className="mt-1 text-[8px] text-[#89839a]">{detail}</p><p className="mt-1 text-sm font-extrabold tabular-nums text-[#514786]">{cost == null ? "Cost unavailable" : formatUsd(cost)}</p></div>
}
