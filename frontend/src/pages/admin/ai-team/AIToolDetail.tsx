import { useEffect, useState } from "react"
import { ArrowLeft, Clock3, Wrench } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { AIAgentAvatar, AIDomainTags, AIEmptyState, AIPanel, AIPageHeader, AIRequestError, AIStatusBadge, AILoadingState, formatCompact, formatDateTime, formatLatency } from "../../../components/admin/ai-team/AITeamUI"
import { listAdminAiTeamExecutions, type AiTeamExecution } from "../../../lib/api"
import { aiCollabRoleLabel } from "../../../lib/aiAgentDisplay"
import { useAiTeamAdminCatalog, avatarAgent } from "./useAiTeamAdmin"

export default function AIToolDetail() {
  const { toolName = "" } = useParams()
  const { catalog, loading, error, reload } = useAiTeamAdminCatalog()
  const [executions, setExecutions] = useState<AiTeamExecution[]>([])
  const [executionError, setExecutionError] = useState("")
  useEffect(() => { let active = true; listAdminAiTeamExecutions({ page: 1, limit: 50 }).then((result) => { if (active) setExecutions(result.data) }).catch((cause: any) => { if (active) setExecutionError(cause?.message || "Could not load executions.") }); return () => { active = false } }, [])
  if (loading) return <><AIPageHeader eyebrow="Tool registry · detail" title="Tool" description="Current specification and actual usage." /><AILoadingState /></>
  if (error || !catalog) return <><AIPageHeader eyebrow="Tool registry · detail" title="Tool" description="Current specification and actual usage." /><AIRequestError message={error || "AI Studio catalog is unavailable."} onRetry={() => void reload()} /></>
  const tool = catalog.tools.find((item) => item.name === toolName)
  if (!tool) return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-6"><p className="text-sm font-bold text-[#2f2b54]">Tool not configured</p><Link to="/adm/ai-team/tools" className="mt-3 inline-flex text-xs font-bold text-[#5e51a8]">Back to tools</Link></div>
  const agents = catalog.agents.filter((agent) => tool.agentIds.includes(agent.id))
  const calls = executions.flatMap((execution) => execution.steps.filter((step) => step.toolName === tool.name).map((step) => ({ execution, step })))

  return <>
    <AIPageHeader eyebrow="Tool registry · detail" title={tool.name} description={tool.purpose} action={<Link to="/adm/ai-team/tools" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc] sm:text-xs"><ArrowLeft size={13} /> All tools</Link>} />
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Summary label="Availability" value={tool.availability} /><Summary label="Real calls" value={tool.availability === "Active" ? formatCompact(tool.executionCount) : "Not connected"} /><Summary label="Assigned agents" value={String(agents.length)} /><Summary label="Latest call" value={tool.availability === "Active" && tool.recentExecutionAt ? formatDateTime(tool.recentExecutionAt) : "None"} /></div>
    <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[.8fr_1.2fr]">
      <AIPanel title="Specification" description={tool.availability === "Active" ? "Backend-defined tool contract." : "Recovered from the original AI Studio architecture. This capability is not connected to the runtime."} action={<span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f1edf8] text-[#5e51a8]"><Wrench size={14} /></span>}>
        <div className="space-y-2"><Spec label="Name" value={tool.name} mono /><Spec label="Permission level" value={tool.access} /><Spec label="Purpose" value={tool.purpose} /><Spec label="Status" value={tool.availability === "Active" ? tool.executionCount ? "Active · invocation recorded" : "Active · no calls yet" : "Planned · not callable"} /><div className="rounded-xl bg-[#faf9fc] px-3 py-2.5"><span className="mb-2 block text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">Domain tags</span><AIDomainTags tags={tool.tags} /></div></div>
        <h3 className="mt-4 text-[9px] font-extrabold uppercase tracking-wide text-[#9690a4]">Assigned agents</h3>
        <div className="mt-2 space-y-2">{agents.map((agent) => <Link key={agent.id} to={`/adm/ai-team/agents/${agent.id}`} className="flex min-w-0 items-center gap-2 rounded-xl border border-[#eeeaf4] bg-[#fbfaff] p-2.5"><AIAgentAvatar agent={avatarAgent(agent)} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514786]">{agent.collabIdentity.name}</span><span className="block truncate text-[8px] text-[#89839a]">{aiCollabRoleLabel(agent.collabIdentity.role)} · {agent.department}</span></span></Link>)}</div>
      </AIPanel>
      <AIPanel title="Invocation history" description="Only persisted execution records are shown.">
        {tool.availability === "Planned" ? <AIEmptyState title="Not connected to runtime" description="Invocation history will appear after this tool is implemented." /> : executionError ? <p className="text-[10px] text-rose-700">{executionError}</p> : calls.length ? <div className="divide-y divide-[#f0edf5]">{calls.slice(0, 20).map(({ execution, step }, index) => <Link key={`${execution.id}-${index}`} to={`/adm/ai-team/executions/${execution.id}`} className="flex min-w-0 items-start gap-2.5 py-3 first:pt-0 last:pb-0"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f1edf8] text-[#5e51a8]"><Wrench size={13} /></span><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514786]">{execution.intent || execution.automationId || "Manager request"}</span><span className="mt-0.5 block truncate text-[8px] text-[#89839a]">{execution.userName} · {formatDateTime(execution.createdAt)}</span><span className="mt-1 block truncate text-[8px] text-[#a29bad]">{step.outputSummary || step.promptSummary}</span></span><span className="flex shrink-0 flex-col items-end gap-1"><AIStatusBadge status={step.status} /><span className="inline-flex items-center gap-1 text-[8px] text-[#9690a4]"><Clock3 size={9} />{formatLatency(step.durationMs)}</span></span></Link>)}</div> : <AIEmptyState title="No invocations recorded" description="This active tool has not appeared in a persisted execution yet." />}
      </AIPanel>
    </div>
  </>
}

function Summary({ label, value }: { label: string; value: string }) { return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-3.5"><p className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</p><p className="mt-1.5 truncate text-sm font-extrabold text-[#514786]">{value}</p></div> }
function Spec({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) { return <div className="grid grid-cols-[100px_minmax(0,1fr)] gap-2 rounded-xl bg-[#faf9fc] px-3 py-2.5"><span className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</span><span className={`min-w-0 break-words text-[9px] font-semibold text-[#514786] ${mono ? "font-mono" : ""}`}>{value}</span></div> }
