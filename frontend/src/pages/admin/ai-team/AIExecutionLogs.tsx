import { useEffect, useState } from "react"
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { AIPanel, AIPageHeader, AIRequestError, AIStatusBadge, AILoadingState, formatCompact, formatDateTime, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { listAdminAiTeamExecutions, type AiTeamExecution } from "../../../lib/api"
import { useAiTeamAdminCatalog } from "./useAiTeamAdmin"

const PAGE_SIZE = 20

export default function AIExecutionLogs() {
  const [params, setParams] = useSearchParams()
  const { catalog } = useAiTeamAdminCatalog()
  const [data, setData] = useState<AiTeamExecution[]>([])
  const [total, setTotal] = useState(0)
  const [pages, setPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [search, setSearch] = useState(params.get("search") || "")
  const [showMore, setShowMore] = useState(false)
  const page = Math.max(1, Number(params.get("page") || 1))
  const status = params.get("status") || ""
  const agentId = params.get("agentId") || ""
  const period = params.get("period") || "30d"
  const automationId = params.get("automationId") || ""
  const model = params.get("model") || ""
  const capability = params.get("capability") || ""
  const accountId = params.get("accountId") || ""
  const executionId = params.get("executionId") || ""
  const conversationId = params.get("conversationId") || ""
  const traceId = params.get("traceId") || ""

  useEffect(() => {
    let active = true
    const from = ["24h", "today", "all"].includes(period) ? undefined : new Date(Date.now() - (period === "7d" ? 7 : period === "90d" ? 90 : 30) * 86_400_000).toISOString()
    setLoading(true); setError("")
    listAdminAiTeamExecutions({ page, limit: PAGE_SIZE, status: status || undefined, agentId: agentId || undefined, automationId: automationId || undefined, model: model || undefined, capability: capability || undefined, accountId: accountId || undefined, executionId: executionId || undefined, conversationId: conversationId || undefined, traceId: traceId || undefined, from, window: period === "24h" || period === "today" ? period : undefined, search: search.trim() || undefined })
      .then((result) => { if (!active) return; setData(result.data); setTotal(result.total); setPages(result.pages) })
      .catch((cause: any) => { if (active) setError(cause?.message || "Could not load execution logs.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [page, status, agentId, automationId, period, search, model, capability, accountId, executionId, conversationId, traceId])

  function setFilter(key: string, value: string, defaultValue = "") {
    const next = new URLSearchParams(params)
    if (!value || value === defaultValue) next.delete(key); else next.set(key, value)
    next.delete("page")
    setParams(next, { replace: true })
  }

  return <>
    <AIPageHeader eyebrow="Execution history" title="Execution Logs" description="Inspect real Manager and automation runs, their recorded steps, token usage, and status." action={<span className="rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]">{total} recorded runs</span>} />
    <AIPanel title="Execution filters" description="Filters are applied by the backend to persisted execution records.">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        <label className="relative col-span-2 block xl:col-span-1"><span className="sr-only">Search executions</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={search} onChange={(event) => { setSearch(event.target.value); setFilter("search", event.target.value) }} placeholder="Search request or ID…" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white pl-9 pr-3 text-xs outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label>
        <Filter value={status} onChange={(value) => setFilter("status", value)} label="Status"><option value="">All statuses</option>{["succeeded", "failed", "partial", "blocked", "skipped", "running"].map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}</Filter>
        <Filter value={period} onChange={(value) => setFilter("period", value, "30d")} label="Period"><option value="24h">Last 24 hours</option><option value="today">Today · New York</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="90d">Last 90 days</option><option value="all">All time</option></Filter>
        <button type="button" aria-expanded={showMore} onClick={() => setShowMore((value) => !value)} className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#e9e5ef] bg-white px-3 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#faf9fc] sm:col-span-1"><SlidersHorizontal size={13} />{showMore ? "Fewer filters" : "More filters"}<ChevronRight size={12} className={`transition-transform ${showMore ? "rotate-90" : ""}`} /></button>
      </div>
      {showMore && <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#f0edf5] pt-3 sm:grid-cols-3 xl:grid-cols-4"><Filter value={agentId} onChange={(value) => setFilter("agentId", value)} label="Agent"><option value="">All agents</option>{(catalog?.agents || []).map((agent) => <option key={agent.id} value={agent.id}>{agent.collabIdentity.name} — {agent.collabIdentity.role.toLowerCase()}</option>)}</Filter><Filter value={automationId} onChange={(value) => setFilter("automationId", value)} label="Workflow"><option value="">All workflows</option>{(catalog?.automations || []).map((automation) => <option key={automation.id} value={automation.id}>{automation.name}</option>)}</Filter><FilterInput value={model} onChange={(value) => setFilter("model", value)} label="Effective model" placeholder="Model ID" /><FilterInput value={capability} onChange={(value) => setFilter("capability", value)} label="Capability" placeholder="Registered capability" /><FilterInput value={accountId} onChange={(value) => setFilter("accountId", value)} label="Account ID" placeholder="Mongo account ID" /><FilterInput value={executionId} onChange={(value) => setFilter("executionId", value)} label="Execution ID" placeholder="Execution ID" /><FilterInput value={conversationId} onChange={(value) => setFilter("conversationId", value)} label="Conversation ID" placeholder="Conversation ID" /><FilterInput value={traceId} onChange={(value) => setFilter("traceId", value)} label="Trace ID" placeholder="Trace ID" /><button type="button" onClick={() => { setSearch(""); setParams({}) }} className="h-10 rounded-xl border border-[#e9e5ef] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#faf9fc]">Clear filters</button></div>}
    </AIPanel>

    {loading ? <div className="mt-4"><AILoadingState label="Loading executions…" /></div> : error ? <div className="mt-4"><AIRequestError message={error} onRetry={() => setParams(new URLSearchParams(params))} /></div> : <>
      <div className="mt-4 hidden overflow-hidden rounded-2xl border border-[#e9e5ef] bg-white shadow-[0_2px_10px_rgba(47,43,84,0.035)] lg:block"><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left"><thead className="bg-[#faf9fc]"><tr>{["Execution", "Creator", "Request", "Flow", "Duration", "Tokens / credits", "Est. cost", "Status"].map((heading) => <th key={heading} className="px-3 py-3 text-[9px] font-extrabold uppercase tracking-wide text-[#938ca3]">{heading}</th>)}</tr></thead><tbody className="divide-y divide-[#f0edf5]">{data.map((execution) => <ExecutionRow key={execution.id} execution={execution} />)}</tbody></table></div>{!data.length && <p className="p-8 text-center text-xs text-[#89839a]">No executions match these filters.</p>}</div>
      <div className="mt-4 grid gap-2 lg:hidden">{data.map((execution) => <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} className="rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-sm transition hover:border-[#d8cfe8] hover:shadow-md"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate font-mono text-[9px] font-bold text-[#5e51a8]">{execution.id}</p><p className="mt-1 text-[9px] text-[#9690a4]">{formatDateTime(execution.createdAt)}</p></div><AIStatusBadge status={execution.status} /></div><p className="mt-2 text-[10px] font-bold text-[#4b4564]">{execution.userName} · {execution.plan}</p><p className="mt-1 line-clamp-2 text-[9px] text-[#77718f]">{execution.requestSummary}</p><div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[#f0edf5] pt-2"><span className="text-[8px] font-semibold text-[#77718f]">{execution.steps.length} steps</span><span className="text-[9px] text-[#77718f]">{formatLatency(execution.durationMs)}</span><span className="text-[9px] text-[#77718f]">{formatCompact(execution.totalTokens)} tokens</span><span className="text-[9px] font-semibold text-[#514786]">{execution.creditsCharged} credits</span></div></Link>)}{!data.length && <p className="rounded-2xl border border-dashed border-[#ded8e9] bg-white p-8 text-center text-xs text-[#89839a]">No executions match these filters.</p>}</div>
      <div className="mt-3 flex items-center justify-between gap-3"><p className="text-[9px] text-[#9690a4]">Page {page} of {pages} · {total} records · 20 per page</p><div className="flex items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => setFilter("page", String(page - 1))} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e9e5ef] bg-white text-[#5e51a8] disabled:opacity-40"><ChevronLeft size={15} /></button><button type="button" disabled={page >= pages} onClick={() => setFilter("page", String(page + 1))} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#e9e5ef] bg-white text-[#5e51a8] disabled:opacity-40"><ChevronRight size={15} /></button></div></div>
    </>}
  </>
}

function ExecutionRow({ execution }: { execution: AiTeamExecution }) {
  const navigate = useNavigate()
  const to = `/adm/ai-team/executions/${execution.id}`
  const cell = "min-h-[58px] flex flex-col justify-center px-3 py-3 text-left transition-colors hover:bg-[#f8f6fb] group-hover:bg-[#f8f6fb]"
  return <tr
    className="group cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a99aca]"
    role="link"
    tabIndex={0}
    aria-label={`Open execution details for ${execution.userName}: ${execution.requestSummary || execution.intent}`}
    onClick={() => navigate(to)}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); navigate(to) } }}
  >
    <td className="p-0"><div className={`${cell} min-w-[150px]`}><span className="font-mono text-[9px] font-bold text-[#5e51a8]">{execution.id}</span><span className="mt-1 text-[9px] text-[#9690a4]">{formatDateTime(execution.createdAt)}</span></div></td>
    <td className="p-0"><div className={`${cell} min-w-[130px]`}><span className="text-[10px] font-bold text-[#4b4564]">{execution.userName}</span><span className="mt-0.5 text-[9px] text-[#9690a4]">{execution.plan} · {execution.trigger}</span></div></td>
    <td className="p-0"><div className={`${cell} max-w-[260px]`}><span className="line-clamp-2 text-[9px] leading-relaxed text-[#77718f]">{execution.requestSummary || execution.intent}</span></div></td>
    <td className="p-0"><div className={cell}><span className="text-[9px] font-bold text-[#514786]">{execution.modelCallCount ?? execution.steps.filter((step) => Boolean(step.model)).length} model calls · {execution.steps.length} steps</span><span className="mt-0.5 text-[8px] text-[#9690a4]">{execution.architectureVersion || "historical version unavailable"} · {execution.runtimeCommitSha?.slice(0, 7) || "SHA unavailable"}</span></div></td>
    <td className="p-0"><div className={`${cell} text-[10px] tabular-nums text-[#514786]`}>{formatLatency(execution.durationMs)}</div></td>
    <td className="p-0"><div className={cell}><span className="text-[10px] tabular-nums text-[#514786]">{formatCompact(execution.totalTokens)} tokens</span><span className="mt-0.5 text-[8px] text-[#9690a4]">{execution.creditsCharged} credits</span></div></td>
    <td className="p-0"><div className={`${cell} text-[10px] font-semibold tabular-nums text-[#514786]`}>{execution.estimatedCostUsd == null ? "—" : formatUsd(execution.estimatedCostUsd)}</div></td>
    <td className="p-0"><div className={cell}><AIStatusBadge status={execution.status} /></div></td>
  </tr>
}

function Filter({ value, onChange, label, children }: { value: string; onChange: (value: string) => void; label: string; children: React.ReactNode }) { return <label className="block min-w-0"><span className="sr-only">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-[#e9e5ef] bg-white px-2.5 text-[10px] font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]">{children}</select></label> }
function FilterInput({ value, onChange, label, placeholder }: { value: string; onChange: (value: string) => void; label: string; placeholder: string }) { return <label className="block min-w-0"><span className="sr-only">{label}</span><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="h-10 w-full min-w-0 rounded-xl border border-[#e9e5ef] bg-white px-2.5 text-[10px] outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label> }
