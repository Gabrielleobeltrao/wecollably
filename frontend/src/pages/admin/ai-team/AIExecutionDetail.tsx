import type { ReactNode } from "react"
import { ArrowLeft, ArrowRight, Clock3, Coins, GitBranch, MessageSquareText, RotateCcw, Send, Sparkles, UserRound } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { AIAgentAvatar, AIModelBadge, AIPanel, AIPageHeader, AIStatusBadge, formatCompact, formatDateTime, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { getAITeamAgent, getAITeamExecution } from "../../../lib/aiTeamMockData"

export default function AIExecutionDetail() {
  const { executionId = "" } = useParams()
  const execution = getAITeamExecution(executionId)
  if (!execution) return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-6"><p className="text-sm font-bold text-[#2f2b54]">Execution not found</p><Link to="/adm/ai-team/executions" className="mt-3 inline-flex text-xs font-bold text-[#5e51a8]">Back to logs</Link></div>

  const agent = getAITeamAgent(execution.agentId)
  const tokens = execution.inputTokens + execution.outputTokens
  const requestText = getRequestText(execution.input)
  const flowAgents = [...new Set(execution.stages.flatMap((stage) => stage.steps.map((step) => getAITeamAgent(step.agentId)?.name || step.agentId)))]
  const delivery = getDeliveryState(execution.output)

  return <>
    <AIPageHeader
      eyebrow="Execution trace"
      title="Execution history"
      description="Follow this run from the original request through every recorded agent step and its final result."
      action={<Link to="/adm/ai-team/executions" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc] sm:text-xs"><ArrowLeft size={13} /> All logs</Link>}
    />

    <div className="mb-3 flex items-start gap-2 rounded-2xl border border-[#e8e1f2] bg-[#f8f5fc] px-3.5 py-3 text-[9px] leading-relaxed text-[#685b8f] sm:text-[10px]">
      <Sparkles size={14} className="mt-0.5 shrink-0 text-[#7969b7]" />
      <p><strong>Preview trace:</strong> this page uses local sample records. The prompts and replies below illustrate the trace layout; they are not captured live provider payloads.</p>
    </div>

    <AIPanel title="Execution overview" description="One run, its starting point, target, outcome, and total usage." action={<AIStatusBadge status={execution.status} />}>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Info label="Execution ID" value={execution.id} mono />
        <Info label="Trace ID" value={execution.traceId} mono />
        <Info label="Started from" value={execution.origin} />
        <Info label="Requested recipient / target" value={execution.recipient} />
        <Info label="Started at" value={formatDateTime(execution.startedAt)} />
        <Info label="Account" value={`${execution.accountName} · ${execution.accountId}`} />
        <Info label="User" value={`${execution.userName} · ${execution.userId}`} />
        <Info label="Plan" value={execution.plan} />
        <Info label="Starting agent" value={agent?.name || execution.agentId} />
        <Info label="Model / version" value={<span className="flex flex-wrap gap-1.5"><AIModelBadge model={execution.model} /><span className="rounded-lg bg-white px-2 py-1 font-mono text-[9px] text-[#77718f]">{execution.version}</span></span>} />
        <Info label="Agent steps" value={`${execution.stages.reduce((count, stage) => count + stage.steps.length, 0)} across ${execution.stages.length} stages`} />
        <Info label="Retry attempts" value={`${execution.retries}`} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric icon={<Clock3 size={13} />} label="Total duration" value={formatLatency(execution.durationMs)} />
        <Metric icon={<Sparkles size={13} />} label="Input tokens" value={formatCompact(execution.inputTokens)} />
        <Metric icon={<MessageSquareText size={13} />} label="Output tokens" value={formatCompact(execution.outputTokens)} />
        <Metric icon={<Coins size={13} />} label="Estimated cost" value={formatUsd(execution.estimatedCostUsd)} />
      </div>
    </AIPanel>

    <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(285px,.62fr)]">
      <div className="min-w-0 space-y-3">
        <AIPanel title="Original request" description="The request and context that started this execution." action={<span className="inline-flex items-center gap-1 rounded-full bg-[#f1edf8] px-2.5 py-1.5 text-[8px] font-bold text-[#67559b]"><UserRound size={10} /> {execution.userName}</span>}>
          <div className="rounded-xl border border-[#eeeaf4] bg-[#fbfaff] p-3.5">
            <p className="mb-2 text-[8px] font-extrabold uppercase tracking-[0.12em] text-[#9690a4]">Prompt received from {execution.origin}</p>
            <pre className="whitespace-pre-wrap break-words font-sans text-[10px] leading-relaxed text-[#514786] sm:text-[11px]">{requestText}</pre>
          </div>
          <details className="mt-2 rounded-xl border border-[#eeeaf4] bg-white px-3 py-2.5">
            <summary className="cursor-pointer text-[9px] font-bold text-[#7969b7]">Show complete request payload</summary>
            <NodePayload label="Original input payload" value={execution.input} />
          </details>
        </AIPanel>

        <AIPanel title="Agent-by-agent history" description="Each stage shows who passed context forward, what each agent worked on, and how long its step took." action={<span className="rounded-full border border-[#e9e5ef] bg-[#faf9fc] px-2.5 py-1.5 text-[8px] font-bold text-[#77718f]">{flowAgents.length} unique agents</span>}>
          {execution.stages.length === 0 ? <p className="text-xs text-[#89839a]">No agent stages were recorded for this execution.</p> : <div className="space-y-3">
            {execution.stages.map((stage, stageIndex) => {
              const stageDuration = stage.mode === "parallel"
                ? Math.max(0, ...stage.steps.map((step) => step.durationMs))
                : stage.steps.reduce((sum, step) => sum + step.durationMs, 0)
              return <section key={stage.id} className="relative rounded-2xl border border-[#e9e5ef] bg-[#fcfbfe] p-3.5 sm:p-4">
                {stageIndex < execution.stages.length - 1 && <span className="absolute -bottom-4 left-7 z-10 h-4 w-px bg-[#d8d1e7]" aria-hidden="true" />}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#f1edf8] text-[9px] font-extrabold text-[#5e51a8]">{stageIndex + 1}</span><div className="min-w-0"><h3 className="truncate text-[11px] font-extrabold text-[#514786]">{stage.label}</h3><p className="mt-0.5 text-[8px] text-[#9690a4]">Stage duration {formatLatency(stageDuration)}</p></div></div>
                  <span className="rounded-full border border-[#e9e5ef] bg-white px-2 py-1 text-[8px] font-bold uppercase tracking-wide text-[#89839a]">{stage.mode === "parallel" ? "Parallel" : stage.mode === "sequential" ? "Sequential" : "Single step"}</span>
                </div>
                <div className="mt-3 space-y-2">
                  {stage.steps.map((step, stepIndex) => {
                    const stepAgent = getAITeamAgent(step.agentId)
                    const upstream = getUpstreamLabel(execution.stages, stageIndex, stepIndex, execution.userName, execution.origin)
                    return <article key={step.id} className="min-w-0 rounded-xl border border-[#eeeaf4] bg-white p-3">
                      <div className="flex items-start gap-2.5">
                        <AIAgentAvatar agent={stepAgent || { initials: "AI", color: "from-[#5e51a8] to-[#bf2d99]" }} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] font-extrabold text-[#514786]">{stepAgent?.name || step.agentId}</p>
                              <p className="mt-0.5 text-[8px] text-[#9690a4]">{stepAgent?.department || "AI Team"} · {stepAgent?.title || "Agent step"}</p>
                            </div>
                            <StepStatus status={step.status} />
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[8px] font-semibold text-[#89839a]">
                            <span className="inline-flex items-center gap-1"><Clock3 size={10} /> {formatLatency(step.durationMs)}</span><span>·</span><span>{formatCompact(step.tokens)} tokens</span><span>·</span><span>{formatUsd(step.estimatedCostUsd)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg bg-[#f8f6fb] px-2.5 py-2 text-[8px]">
                        <span className="font-semibold text-[#89839a]">Passed from</span><span className="font-bold text-[#65588c]">{upstream}</span><ArrowRight size={10} className="text-[#a39ab7]" /><span className="font-bold text-[#514786]">{stepAgent?.name || step.agentId}</span>
                        {stage.mode === "parallel" && stage.steps.length > 1 && <span className="ml-auto rounded-full bg-white px-2 py-1 font-bold text-[#77718f]">Branch {stepIndex + 1} of {stage.steps.length}</span>}
                      </div>

                      <p className="mt-2 text-[9px] leading-relaxed text-[#77718f]">{step.detail}</p>
                      {step.tools.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1"><span className="mr-1 text-[8px] font-bold text-[#9690a4]">Tools</span>{step.tools.map((tool) => <code key={tool} className="rounded-md bg-[#f7f4fc] px-1.5 py-1 text-[8px] font-semibold text-[#6d6291]">{tool}</code>)}</div>}

                      <details className="mt-3 border-t border-[#f1eef5] pt-2.5">
                        <summary className="cursor-pointer list-inside text-[9px] font-bold text-[#7969b7]">Expand prompt sent and response received</summary>
                        <div className="mt-2 grid gap-2 lg:grid-cols-2">
                          <TextPayload label="Prompt / context sent (sample)" value={step.promptSent} />
                          <TextPayload label="Response received (sample)" value={step.responseReceived} />
                          <NodePayload label="Structured input passed to agent" value={step.input} />
                          <NodePayload label="Structured response returned" value={step.output} />
                        </div>
                        {stepAgent && <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[8px] text-[#9690a4]"><span>Agent model</span><AIModelBadge model={stepAgent.model} /><span className="font-mono">{stepAgent.version}</span><span>· prompt {stepAgent.promptVersion}</span></div>}
                      </details>
                    </article>
                  })}
                </div>
              </section>
            })}
          </div>}
        </AIPanel>

        {execution.reasoningSummary && <AIPanel title="Decision summary" description="A short, reviewable explanation saved with this sample, not hidden chain-of-thought."><p className="text-[10px] leading-relaxed text-[#665f78]">{execution.reasoningSummary}</p></AIPanel>}
        {execution.error && <AIPanel title="Error details" description="Failure recorded by this sample."><div className="rounded-xl border border-rose-100 bg-rose-50 px-3 py-2.5 text-[10px] leading-relaxed text-rose-800">{execution.error}</div></AIPanel>}
      </div>

      <aside className="min-w-0 space-y-3">
        <AIPanel title="Final result" description="What this execution returned and whether it records an external send.">
          <div className={`flex items-start gap-2 rounded-xl border p-3 ${delivery.sent ? "border-emerald-100 bg-emerald-50" : "border-[#e9e5ef] bg-[#fbfaff]"}`}>
            <Send size={13} className={`mt-0.5 shrink-0 ${delivery.sent ? "text-emerald-700" : "text-[#7969b7]"}`} />
            <div><p className={`text-[9px] font-extrabold ${delivery.sent ? "text-emerald-800" : "text-[#514786]"}`}>{delivery.title}</p><p className="mt-1 text-[8px] leading-relaxed text-[#77718f]">{delivery.description}</p></div>
          </div>
          <div className="mt-2"><NodePayload label="Final output payload" value={execution.output} /></div>
        </AIPanel>

        <AIPanel title="Conversation and routing" description="Where the run began, which agents participated, and its intended target.">
          <div className="space-y-2">
            <ContextRow label="Origin" value={execution.origin} />
            <ContextRow label="Requested target" value={execution.recipient} />
            <ContextRow label="Started by" value={`${execution.userName} · ${execution.userEmail}`} />
            <ContextRow label="Account" value={`${execution.accountName} · ${execution.accountEmail}`} />
          </div>
          <div className="mt-3 border-t border-[#f0edf5] pt-3">
            <p className="mb-2 text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Stage path</p>
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5"><span className="rounded-lg bg-[#f1edf8] px-2 py-1.5 text-[8px] font-bold text-[#65588c]">{execution.userName}</span><span className="text-[8px] text-[#9690a4]">started this run</span></div>
              {execution.stages.map((stage, index) => {
                const names = [...new Set(stage.steps.map((step) => getAITeamAgent(step.agentId)?.name || step.agentId))]
                return <div key={stage.id} className="pl-1">
                  <div className="mb-1 flex items-center gap-1.5 text-[#aaa4b5]"><ArrowRight size={10} /><span className="text-[7px] font-bold uppercase tracking-wide">Stage {index + 1} · {stage.label}</span></div>
                  <div className="flex flex-wrap gap-1.5 pl-3.5">{names.map((name) => <span key={name} className="rounded-lg border border-[#eeeaf4] bg-white px-2 py-1.5 text-[8px] font-bold text-[#514786]">{name}{stage.mode === "parallel" ? " · parallel" : ""}</span>)}</div>
                </div>
              })}
            </div>
          </div>
          {execution.parentExecutionId && <Link to={`/adm/ai-team/executions/${execution.parentExecutionId}`} className="mt-3 flex items-center gap-2 rounded-xl border border-[#eeeaf4] bg-white p-2.5 hover:bg-[#fbfaff]"><GitBranch size={12} className="shrink-0 text-[#7969b7]" /><span className="min-w-0"><span className="block text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">Parent execution</span><span className="mt-0.5 block break-all font-mono text-[8px] font-bold text-[#5e51a8]">{execution.parentExecutionId}</span></span></Link>}
        </AIPanel>

        <DataPanel title="Structured decisions" data={execution.structuredDecisions} empty="No structured decisions were recorded." />
        <AIPanel title="Retry history" description="Retry count and final outcome for this execution."><div className="flex items-center gap-2"><RotateCcw size={14} className="text-[#7969b7]" /><p className="text-[10px] font-semibold text-[#514786]">{execution.retries} {execution.retries === 1 ? "retry" : "retries"} · final status {execution.status}</p></div><p className="mt-2 text-[9px] leading-relaxed text-[#9690a4]">Individual retry payloads are not included in this preview record.</p></AIPanel>
      </aside>
    </div>
    <p className="mt-3 text-[9px] text-[#aaa4b5]">Total tokens: {formatCompact(tokens)} · Estimated cost: {formatUsd(execution.estimatedCostUsd)}. These are mock preview values.</p>
  </>
}

function getRequestText(input: Record<string, unknown>) {
  const promptKeys = ["request", "prompt", "message", "question", "query", "intent", "task"]
  const prompt = promptKeys.map((key) => input[key]).find((value) => typeof value === "string" && value.trim())
  return typeof prompt === "string" ? prompt : JSON.stringify(input, null, 2)
}

function getUpstreamLabel(stages: Array<{ mode: "single" | "sequential" | "parallel"; steps: Array<{ agentId: string }> }>, stageIndex: number, stepIndex: number, userName: string, origin: string) {
  if (stageIndex === 0 && stepIndex === 0) return `${userName} · ${origin}`
  const currentStage = stages[stageIndex]
  if (currentStage.mode === "sequential" && stepIndex > 0) {
    // The step order is the preview's sequence; parallel siblings are never shown as calling one another.
    const previousStep = currentStage.steps[stepIndex - 1]
    return getAITeamAgent(previousStep.agentId)?.name || previousStep.agentId
  }
  if (stageIndex === 0) return `${userName} · ${origin}`
  const previousStage = stages[stageIndex - 1]
  const upstreamNames = [...new Set(previousStage.steps.map((step) => getAITeamAgent(step.agentId)?.name || step.agentId))]
  return upstreamNames.length ? upstreamNames.join(" + ") : "Execution router"
}

function getDeliveryState(output: Record<string, unknown>) {
  const keys = ["sent", "messageSent", "replySent", "externalActionTaken"]
  const values = keys.filter((key) => Object.prototype.hasOwnProperty.call(output, key)).map((key) => output[key])
  if (values.some((value) => value === true)) return { sent: true, title: "External action marked in output", description: "The recorded output contains a true send/action flag. Confirm delivery status in the connected messaging or email provider." }
  if (values.some((value) => value === false) || output.draftCreated === true) return { sent: false, title: "Draft or analysis only · not sent", description: "This execution output indicates a draft or internal result; it does not record an external email or message send." }
  return { sent: false, title: "No external delivery recorded", description: "There is no send or delivery event in this execution output." }
}

function Info({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return <div className="min-w-0 rounded-xl border border-[#eeeaf4] bg-[#fbfaff] px-3 py-2.5"><p className="mb-1 text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">{label}</p><span className={`${mono ? "break-all font-mono" : "break-words"} text-[9px] font-semibold leading-relaxed text-[#514786]`}>{value}</span></div>
}
function ContextRow({ label, value }: { label: string; value: string }) { return <div className="rounded-lg border border-[#eeeaf4] bg-[#fbfaff] px-2.5 py-2"><p className="text-[7px] font-extrabold uppercase tracking-wide text-[#9690a4]">{label}</p><p className="mt-1 break-words text-[9px] font-semibold leading-relaxed text-[#514786]">{value}</p></div> }
function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) { return <div className="rounded-xl bg-[#f7f4fc] px-3 py-2.5"><div className="flex items-center gap-1.5 text-[#7969b7]">{icon}<span className="text-[8px] font-bold uppercase tracking-wide text-[#89839a]">{label}</span></div><p className="mt-1.5 truncate text-xs font-extrabold tabular-nums text-[#514786]">{value}</p></div> }
function StepStatus({ status }: { status: "Succeeded" | "Failed" | "Skipped" }) { return <span className={`shrink-0 rounded-full px-1.5 py-1 text-[8px] font-bold ${status === "Succeeded" ? "bg-emerald-50 text-emerald-700" : status === "Failed" ? "bg-rose-50 text-rose-700" : "bg-[#f4f1f7] text-[#89839a]"}`}>{status}</span> }
function TextPayload({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><p className="mb-1 text-[7px] font-extrabold uppercase tracking-wide text-[#9690a4]">{label}</p><pre className="max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#f8f6fb] p-2.5 text-[8px] leading-relaxed text-[#514786] [scrollbar-width:thin]">{value || "No text payload recorded."}</pre></div> }
function NodePayload({ label, value }: { label: string; value: Record<string, unknown> }) { return <div className="min-w-0"><p className="mb-1 text-[7px] font-extrabold uppercase tracking-wide text-[#9690a4]">{label}</p><pre className="max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#211d36] p-2.5 text-[8px] leading-relaxed text-[#ece8f7] [scrollbar-width:thin]">{Object.keys(value).length ? JSON.stringify(value, null, 2) : "No payload recorded."}</pre></div> }
function DataPanel({ title, data, empty = "No fields in this payload." }: { title: string; data: Record<string, unknown>; empty?: string }) {
  const hasData = Object.keys(data).length > 0
  return <AIPanel title={title} description="Structured data saved with this sample."><pre className="max-h-[320px] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#211d36] p-3 text-[9px] leading-relaxed text-[#ece8f7] [scrollbar-width:thin]">{hasData ? JSON.stringify(data, null, 2) : empty}</pre></AIPanel>
}
