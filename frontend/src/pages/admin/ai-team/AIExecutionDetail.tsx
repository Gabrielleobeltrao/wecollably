import { useEffect, useState } from "react"
import { ArrowLeft, Clock3, Coins, MessageSquareText, Sparkles, UserRound } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { AIAgentAvatar, AIEmptyState, AIModelBadge, AIPanel, AIPageHeader, AIRequestError, AIStatusBadge, AILoadingState, formatCompact, formatDateTime, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { getAdminAiTeamExecution, type AiTeamExecution } from "../../../lib/api"
import { aiCollabRoleLabel } from "../../../lib/aiAgentDisplay"
import { useAiTeamAdminCatalog, avatarAgent } from "./useAiTeamAdmin"

export default function AIExecutionDetail() {
  const { executionId = "" } = useParams()
  const { catalog } = useAiTeamAdminCatalog()
  const [execution, setExecution] = useState<AiTeamExecution | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    getAdminAiTeamExecution(executionId).then((result) => { if (active) setExecution(result.execution) }).catch((cause: any) => { if (active) setError(cause?.message || "Could not load execution.") }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [executionId])
  if (loading) return <><AIPageHeader eyebrow="Execution trace" title="Execution history" description="Recorded request, route, and result." /><AILoadingState /></>
  if (error || !execution) return <><AIPageHeader eyebrow="Execution trace" title="Execution history" description="Recorded request, route, and result." action={<Link to="/adm/ai-team/executions" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8]"><ArrowLeft size={13} /> All logs</Link>} /><AIRequestError message={error || "Execution not found."} /></>
  const agentById = new Map((catalog?.agents || []).map((agent) => [agent.id, agent]))

  return <>
    <AIPageHeader eyebrow="Execution trace" title="Execution history" description="This page shows the stored trace for one real Manager or automation run." action={<Link to="/adm/ai-team/executions" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc] sm:text-xs"><ArrowLeft size={13} /> All logs</Link>} />
    <AIPanel title="Execution overview" description="Identity, request, result, and actual provider usage." action={<AIStatusBadge status={execution.status} />}>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><Info label="Execution ID" value={execution.id} mono /><Info label="Trigger" value={execution.trigger} /><Info label="Automation" value={execution.automationId || "Manager conversation"} /><Info label="Intent" value={execution.intent || "Not classified"} /><Info label="Routed action" value={execution.routedAction?.replace(/_/g, " ") || "Not recorded"} /><Info label="Route confidence" value={execution.routeConfidence || "Not recorded"} /><Info label="Recovery attempts" value={String(execution.recoveryAttempts || 0)} /><Info label="User feedback" value={execution.userOutcome?.replace(/_/g, " ") || "Not provided"} /><Info label="Failure stage" value={execution.failureStage?.replace(/_/g, " ") || "—"} /><Info label="Started at" value={formatDateTime(execution.createdAt)} /><Info label="Completed at" value={execution.completedAt ? formatDateTime(execution.completedAt) : "Still running"} /><Info label="Creator" value={`${execution.userName} · ${execution.plan}`} /><Info label="Model" value={execution.model ? <AIModelBadge model={execution.model} /> : "No model call"} />
      </div>
      {execution.errorCode && <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[9px] font-semibold text-rose-700">Recorded error: {execution.errorCode}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5"><Metric icon={<Clock3 size={13} />} label="Duration" value={formatLatency(execution.durationMs)} /><Metric icon={<Sparkles size={13} />} label="Input tokens" value={formatCompact(execution.inputTokens)} /><Metric icon={<MessageSquareText size={13} />} label="Output tokens" value={formatCompact(execution.outputTokens)} /><Metric icon={<Coins size={13} />} label="AI credits" value={String(execution.creditsCharged)} /><Metric icon={<Coins size={13} />} label="Estimated cost" value={execution.estimatedCostUsd == null ? "Not configured" : formatUsd(execution.estimatedCostUsd)} /></div>
    </AIPanel>

    <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(280px,.62fr)]">
      <AIPanel title="Original request" description="The text submitted to Manager. Email body content is not stored in this execution trace." action={<span className="inline-flex items-center gap-1 rounded-full bg-[#f1edf8] px-2.5 py-1.5 text-[8px] font-bold text-[#67559b]"><UserRound size={10} /> {execution.userName}</span>}>
        <div className="rounded-xl border border-[#eeeaf4] bg-[#fbfaff] p-3.5"><p className="mb-2 text-[8px] font-extrabold uppercase tracking-[.12em] text-[#9690a4]">User request</p><pre className="whitespace-pre-wrap break-words font-sans text-[10px] leading-relaxed text-[#514786] sm:text-[11px]">{execution.requestSummary || "No request text recorded."}</pre></div>
        <div className="mt-3 rounded-xl border border-[#eeeaf4] bg-white p-3.5"><p className="mb-2 text-[8px] font-extrabold uppercase tracking-[.12em] text-[#9690a4]">Final result</p><p className="whitespace-pre-wrap text-[10px] leading-relaxed text-[#514786]">{execution.resultSummary || "No result summary recorded."}</p></div>
      </AIPanel>

      <AIPanel title="Recorded route" description="Steps in the exact order they were persisted." action={<span className="rounded-full border border-[#e9e5ef] bg-[#faf9fc] px-2.5 py-1.5 text-[8px] font-bold text-[#77718f]">{execution.steps.length} steps</span>}>
        {execution.steps.length ? <div className="relative space-y-2.5">{execution.steps.map((step, index) => {
          const agent = agentById.get(step.agentId)
          return <article key={`${index}-${step.agentId}-${step.toolName || ""}`} className="relative rounded-xl border border-[#e9e5ef] bg-[#fcfbfe] p-3">{index < execution.steps.length - 1 && <span aria-hidden="true" className="absolute -bottom-3 left-[18px] h-3 w-px bg-[#d8d1e7]" />}<div className="flex min-w-0 items-start gap-2.5"><AIAgentAvatar agent={avatarAgent(agent || { id: step.agentId, initials: step.collabIdentity?.avatar.initials || step.agentName.slice(0, 2), collabIdentity: step.collabIdentity || undefined })} size="sm" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-start justify-between gap-2"><span className="min-w-0"><span className="block truncate text-[9px] font-extrabold text-[#514786]">{executionStepTitle(step)}</span><span className="mt-0.5 block truncate text-[8px] text-[#9690a4]">{step.collabIdentity ? `${aiCollabRoleLabel(step.collabIdentity.role)} · ${step.collabIdentity.specialty}` : step.kind === "tool" ? `tool operation · ${step.agentName}` : step.kind.replaceAll("_", " ")}</span></span><AIStatusBadge status={step.status} /></div><div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[8px] font-semibold text-[#89839a]"><span>{formatLatency(step.durationMs)}</span><span>·</span><span>{formatCompact(step.inputTokens + step.outputTokens)} tokens</span>{step.model && <><span>·</span><span>{step.model}</span></>}</div></div></div><details className="mt-3 border-t border-[#f1eef5] pt-2.5"><summary className="cursor-pointer text-[9px] font-bold text-[#7969b7]">Show recorded prompt and outcome</summary><div className="mt-2 grid gap-2"><TextBlock title="Prompt / context summary" text={step.promptSummary || "No summary recorded."} /><TextBlock title="Outcome summary" text={step.outputSummary || "No summary recorded."} /></div></details></article>
        })}</div> : <AIEmptyState title="No route steps recorded" description="This execution ended before a workflow step was written." />}
      </AIPanel>
    </div>
  </>
}

function Info({ label, value, mono = false }: { label: string; value: React.ReactNode; mono?: boolean }) { return <div className="min-w-0 rounded-xl bg-[#faf9fc] px-3 py-2.5"><p className="text-[7px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</p><div className={`mt-1 min-w-0 break-words text-[9px] font-semibold text-[#514786] ${mono ? "font-mono" : ""}`}>{value}</div></div> }
function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) { return <div className="rounded-xl bg-[#faf9fc] p-2.5"><span className="inline-flex items-center gap-1 text-[8px] font-bold text-[#9690a4]">{icon}{label}</span><p className="mt-1 text-[11px] font-extrabold tabular-nums text-[#514786]">{value}</p></div> }
function TextBlock({ title, text }: { title: string; text: string }) { return <div className="rounded-lg border border-[#eeeaf4] bg-white p-2.5"><p className="mb-1 text-[7px] font-bold uppercase tracking-wide text-[#9690a4]">{title}</p><p className="whitespace-pre-wrap text-[8px] leading-relaxed text-[#655b81]">{text}</p></div> }

function executionStepTitle(step: AiTeamExecution["steps"][number]) {
  if (step.kind !== "tool" || !step.toolName) return step.collabIdentity?.name || step.agentName
  const labels: Record<string, string> = {
    read_creator_inbox: "Read creator inbox",
    persist_inbox_metadata: "Save inbox metadata",
    create_inbox_metadata_embeddings: "Create inbox metadata embeddings",
    create_or_assign_category: "Apply inbox category",
  }
  return labels[step.toolName] || step.toolName.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
}
