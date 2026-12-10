import { useEffect, useState } from "react"
import { ArrowLeft, ArrowUpRight, ClipboardList, KeyRound, LockKeyhole, Wrench } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { AIAgentAvatar, AIDomainTags, AIEmptyState, AIModelBadge, AIPanel, AIPageHeader, AIRequestError, AIStatusBadge, AILoadingState, formatCompact, formatDateTime, formatLatency } from "../../../components/admin/ai-team/AITeamUI"
import { listAdminAiTeamExecutions, type AiTeamExecution } from "../../../lib/api"
import { aiAgentDisplayName, aiAgentFunction, aiAgentType } from "../../../lib/aiAgentDisplay"
import { useAiTeamAdminCatalog, avatarAgent, statusForCalls } from "./useAiTeamAdmin"

export default function AIAgentDetail() {
  const { agentId = "" } = useParams()
  const { catalog, loading, error, reload } = useAiTeamAdminCatalog()
  const [executions, setExecutions] = useState<AiTeamExecution[]>([])
  const [executionError, setExecutionError] = useState("")
  useEffect(() => { let active = true; listAdminAiTeamExecutions({ page: 1, limit: 50, agentId }).then((result) => { if (active) setExecutions(result.data) }).catch((cause: any) => { if (active) setExecutionError(cause?.message || "Could not load executions.") }); return () => { active = false } }, [agentId])
  if (loading) return <><AIPageHeader eyebrow="Agent detail" title="Agent" description="Agent specification and actual runtime history." /><AILoadingState /></>
  if (error || !catalog) return <><AIPageHeader eyebrow="Agent detail" title="Agent" description="Agent specification and actual runtime history." /><AIRequestError message={error || "AI Team catalog is unavailable."} onRetry={() => void reload()} /></>
  const agent = catalog.agents.find((item) => item.id === agentId)
  if (!agent) return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-6"><p className="text-sm font-bold text-[#2f2b54]">Agent not configured</p><Link to="/adm/ai-team/agents" className="mt-3 inline-flex text-xs font-bold text-[#5e51a8]">Back to agents</Link></div>
  const assignedTools = catalog.tools.filter((tool) => tool.agentIds.includes(agent.id))
  const isWorkflowService = agent.kind === "Workflow Service"
  const assignedAutomations = catalog.automations.filter((automation) => automation.sequence.some((step) => step.toLowerCase().includes(agent.name.toLowerCase())))
  const coordinatorHandoffs = agent.id === catalog.organization.generalManagerId
    ? catalog.organization.managerHandoffAgentIds.flatMap((id) => {
      const specialist = catalog.agents.find((item) => item.id === id)
      return specialist?.inputContract ? [{ agent: specialist, contract: specialist.inputContract }] : []
    })
    : []
  const successRate = agent.metrics.calls ? `${(((agent.metrics.calls - agent.metrics.failures) / agent.metrics.calls) * 100).toFixed(1)}%` : "—"
  const agentStatus = agent.availability === "Planned" ? "Planned" : statusForCalls(agent.metrics.calls, agent.metrics.failures)

  return <>
    <AIPageHeader eyebrow={`${tierLabel(agent.kind)} · ${agent.department}`} title={agent.name} description={agent.summary} action={<Link to="/adm/ai-team/agents" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc] sm:text-xs"><ArrowLeft size={13} /> All agents</Link>} />
    <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(270px,.65fr)]">
      <div className="min-w-0 space-y-3">
    <AIPanel title={isWorkflowService ? "Workflow profile" : "Agent profile"} description={agent.availability === "Active" ? isWorkflowService ? "Deterministic server-side workflow and its recorded tool activity. It does not make an LLM call." : "Runtime configuration and persisted usage for this agent." : "Recovered from the original AI Team architecture. It is not connected to runtime yet."} action={<AIStatusBadge status={agentStatus} />}>
          <div className="flex min-w-0 flex-wrap items-center gap-3"><AIAgentAvatar agent={avatarAgent(agent)} size="lg" /><div className="min-w-0 flex-1"><h3 className="text-sm font-extrabold text-[#2f2b54]">{agent.title}</h3><p className="mt-1 text-[10px] text-[#89839a]">{tierLabel(agent.kind)} · {agent.department}</p><AIDomainTags tags={agent.tags} className="mt-2" /><p className="mt-1 rounded-lg bg-[#f7f4fb] px-2.5 py-2 text-[9px] font-semibold leading-relaxed text-[#66558f]">Manager chat label: {aiAgentDisplayName(agent.id, agent.name)} — {aiAgentType(agent.kind)} · {aiAgentFunction(agent.id, agent.title)}</p>{agent.kind === "Specialist" && <p className="mt-1 text-[9px] leading-relaxed text-[#77718f]">Fixed scope: receives one assigned task, executes it, and returns the result. It does not coordinate or delegate to other agents.</p>}</div>{isWorkflowService ? <span className="rounded-lg bg-[#f1edf8] px-2 py-1 text-[9px] font-bold text-[#5e51a8]">No LLM call</span> : <AIModelBadge model={agent.model} />}<span className="rounded-lg bg-[#f8f7fb] px-2 py-1 font-mono text-[9px] font-semibold text-[#77718f]">{agent.version}</span></div>
          {agent.availability === "Active" && !isWorkflowService ? <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><Metric label="Recorded model steps" value={formatCompact(agent.metrics.calls)} /><Metric label="Success rate" value={successRate} /><Metric label="Failed steps" value={String(agent.metrics.failures)} /><Metric label="Tokens" value={formatCompact(agent.metrics.tokens)} /><Metric label="Average duration" value={agent.metrics.calls ? formatLatency(agent.metrics.averageDurationMs) : "—"} /><Metric label="Est. cost" value={agent.metrics.estimatedCostUsd == null ? "Not configured" : `$${agent.metrics.estimatedCostUsd.toFixed(5)}`} /><Metric label="Prompt version" value={agent.promptVersion} /><Metric label="Tool assignments" value={String(assignedTools.length)} /></div> : agent.availability === "Active" ? <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3"><Metric label="Logged backend steps" value={formatCompact(agent.metrics.calls)} /><Metric label="Assigned tools" value={String(assignedTools.length)} /><Metric label="Model calls" value="None" /></div> : <div className="mt-4 rounded-xl border border-dashed border-[#ddd6eb] bg-[#faf9fc] px-3 py-3 text-[9px] leading-relaxed text-[#89839a]">This entry is not connected to the live runtime and has no recorded calls or costs yet.</div>}
        </AIPanel>
        <AIPanel title="Current configuration" description="Read-only configuration from code; edit the source catalog to change these values.">
          <div className="grid gap-3 md:grid-cols-2"><ConfigBlock title={isWorkflowService ? "Workflow definition" : "Prompt"} icon={<KeyRound size={13} />}><p className="text-[10px] font-bold text-[#514786]">{agent.promptVersion}</p><p className="mt-1 text-[10px] leading-relaxed text-[#77718f]">{agent.promptSummary}</p></ConfigBlock><ConfigBlock title={isWorkflowService ? "Execution type" : "Model and version"}><div className="flex flex-wrap gap-2"><AIModelBadge model={agent.model} />{agent.reasoningEffort && <span className="rounded-lg bg-white px-2 py-1 text-[9px] text-[#77718f]">Reasoning {agent.reasoningEffort}</span>}<span className="rounded-lg bg-white px-2 py-1 font-mono text-[9px] text-[#77718f]">{agent.version}</span></div><p className="mt-2 text-[10px] leading-relaxed text-[#77718f]">{isWorkflowService ? "This deterministic server workflow does not call an LLM; its tool steps are logged without model tokens or model cost." : "The provider model and reasoning effort are configured independently for this agent."}</p></ConfigBlock><ConfigBlock title="Tools" icon={<Wrench size={13} />}>{agent.tools.length ? <ul className="space-y-2">{agent.tools.map((tool) => <li key={tool.name} className="flex items-start justify-between gap-2"><span className="min-w-0"><code className="break-all text-[9px] font-bold text-[#514786]">{tool.name}</code><span className="mt-0.5 block text-[9px] leading-relaxed text-[#89839a]">{tool.purpose}</span></span><span className="shrink-0 rounded-md bg-white px-1.5 py-1 text-[8px] font-extrabold text-[#77718f]">{tool.access}</span></li>)}</ul> : <p className="text-[9px] text-[#89839a]">No tools declared for this agent.</p>}</ConfigBlock><ConfigBlock title="Permissions" icon={<LockKeyhole size={13} />}><ul className="space-y-1.5">{agent.permissions.map((permission) => <li key={permission} className="flex gap-2 text-[9px] leading-relaxed text-[#77718f]"><span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[#9a8ac5]" />{permission}</li>)}</ul></ConfigBlock></div>
          <div className="mt-3 rounded-2xl border border-[#eeeaf4] bg-[#fbfaff] p-3.5"><p className="text-[10px] font-extrabold text-[#514786]">Responsibilities</p><div className="mt-2 flex flex-wrap gap-2">{agent.responsibilities.map((item) => <span key={item} className="rounded-full border border-[#e9e5ef] bg-white px-2.5 py-1.5 text-[9px] font-semibold text-[#6b647c]">{item}</span>)}</div></div>
        </AIPanel>
        <AIPanel title="Input contract" description="What this agent or workflow needs, where each value comes from, and what it returns. The coordinator receives this contract for routes it can select.">
          {agent.inputContract ? <>
            <div className="rounded-2xl border border-[#e8e2f1] bg-[#fbfaff] p-3.5">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 rounded-lg bg-white p-2 text-[#6757a6]"><ClipboardList size={14} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold leading-relaxed text-[#514786]">{agent.inputContract.summary}</p>
                  {agent.availability === "Planned" && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[9px] font-semibold leading-relaxed text-amber-800">Design contract only. This agent is not connected to a runtime workflow yet.</p>}
                </div>
              </div>
            </div>
            <div className="mt-3 grid min-w-0 gap-2 md:grid-cols-2">
              {agent.inputContract.fields.map((field) => <section key={field.name} className="min-w-0 rounded-2xl border border-[#eeeaf4] bg-white p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <code className="break-all text-[10px] font-extrabold text-[#423a72]">{field.name}</code>
                  <ContractRequirementBadge requirement={field.requirement} />
                  <span className="rounded-full bg-[#f5f3f9] px-2 py-0.5 text-[8px] font-bold text-[#79728c]">{contractStageLabel(field.stage)}</span>
                </div>
                {field.condition && <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[9px] leading-relaxed text-amber-800">{field.condition}</p>}
                <dl className="mt-2 space-y-1.5 text-[9px] leading-relaxed">
                  <div><dt className="inline font-bold text-[#827b91]">Type: </dt><dd className="inline break-words text-[#59536d]">{field.type}</dd></div>
                  <div><dt className="inline font-bold text-[#827b91]">Format: </dt><dd className="inline break-words text-[#59536d]">{field.format}</dd></div>
                  <div><dt className="inline font-bold text-[#827b91]">Source: </dt><dd className="inline break-words text-[#59536d]">{field.source}</dd></div>
                </dl>
                <p className="mt-2 border-t border-[#f1eef5] pt-2 text-[9px] leading-relaxed text-[#77718f]">{field.description}</p>
              </section>)}
            </div>
            <div className="mt-3 rounded-2xl border border-[#ddd6eb] bg-[#f7f4fb] p-3.5">
              <p className="text-[9px] font-extrabold uppercase tracking-wide text-[#756b91]">Expected output</p>
              <p className="mt-1.5 text-[10px] leading-relaxed text-[#514786]">{agent.inputContract.outputFormat}</p>
            </div>
            <p className="mt-2 text-[8px] leading-relaxed text-[#948da2]">Runtime fields are injected and validated by the backend. They are shown for traceability; they are not all sent to the model.</p>
          </> : isWorkflowService ? <AIEmptyState title="No model handoff contract" description="This is deterministic backend code, not an agent prompt. Its server function validates typed input and account scope before using assigned tools." /> : <AIEmptyState title="Input contract not defined" description="This agent has no registered handoff schema yet. Add its required and optional fields to the central catalog before routing work to it." />}
        </AIPanel>
        {coordinatorHandoffs.length > 0 && <AIPanel title="Specialist handoffs" description="The General Manager receives these canonical contracts in its planning context. Server-owned inputs are loaded at runtime; the coordinator supplies only request-specific fields.">
          <div className="grid gap-2 md:grid-cols-2">
            {coordinatorHandoffs.map(({ agent: specialist, contract }) => {
              const required = contract.fields.filter((field) => field.requirement === "required")
              const conditional = contract.fields.filter((field) => field.requirement === "conditional")
              const optional = contract.fields.filter((field) => field.requirement === "optional")
              return <Link key={specialist.id} to={`/adm/ai-team/agents/${specialist.id}`} className="min-w-0 rounded-2xl border border-[#eeeaf4] bg-white p-3 transition hover:border-[#cfc4e4] hover:bg-[#fcfbfe]">
                <span className="flex items-center gap-2"><AIAgentAvatar agent={avatarAgent(specialist)} size="sm" /><span className="min-w-0 flex-1 truncate text-[10px] font-extrabold text-[#514786]">{specialist.name}</span><ArrowUpRight size={12} className="shrink-0 text-[#968eaa]" /></span>
                <p className="mt-2 text-[9px] leading-relaxed text-[#77718f]">{contract.summary}</p>
                <div className="mt-2 space-y-1 text-[8px] leading-relaxed">
                  <p><span className="font-extrabold text-[#33734c]">Required: </span><span className="text-[#655f74]">{required.map((field) => field.name).join(", ") || "None"}</span></p>
                  {conditional.length > 0 && <p><span className="font-extrabold text-[#9a6a18]">Conditional: </span><span className="text-[#655f74]">{conditional.map((field) => field.name).join(", ")}</span></p>}
                  {optional.length > 0 && <p><span className="font-extrabold text-[#77718f]">Optional: </span><span className="text-[#655f74]">{optional.map((field) => field.name).join(", ")}</span></p>}
                </div>
              </Link>
            })}
          </div>
        </AIPanel>}
      </div>

      <div className="min-w-0 space-y-3">
        <AIPanel title="Dependencies" description="Declared dependencies in the active catalog.">{agent.dependencies.length ? <div className="space-y-2">{agent.dependencies.map((dependency) => { const related = catalog.agents.find((item) => item.id === dependency); return related ? <Link key={dependency} to={`/adm/ai-team/agents/${related.id}`} className="flex items-center gap-2.5 rounded-xl border border-[#eeeaf4] p-2.5 hover:border-[#cfc4e4]"><AIAgentAvatar agent={avatarAgent(related)} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-bold text-[#514786]">{related.name}</span><span className="block truncate text-[9px] text-[#89839a]">{related.department}</span></span><ArrowUpRight size={12} className="text-[#968eaa]" /></Link> : <span key={dependency} className="text-[10px] text-[#89839a]">{dependency}</span>})}</div> : <p className="text-[10px] text-[#89839a]">No dependencies declared.</p>}
          <h4 className="mt-4 text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Automation references</h4>{assignedAutomations.length ? <div className="mt-2 space-y-1">{assignedAutomations.map((automation) => <p key={automation.id} className="rounded-lg bg-[#faf9fc] px-2.5 py-2 text-[9px] font-semibold text-[#514786]">{automation.name}</p>)}</div> : <p className="mt-2 text-[9px] text-[#89839a]">No workflow references in the configured sequences.</p>}
        </AIPanel>
        <AIPanel title="Recent executions" description="Only persisted execution records are shown." action={agent.availability === "Active" ? <Link to={`/adm/ai-team/executions?agentId=${agent.id}`} className="text-[9px] font-bold text-[#5e51a8] hover:underline">View logs</Link> : undefined}>
          {agent.availability === "Planned" ? <AIEmptyState title="Not connected to runtime" description="This agent is part of the restored architecture plan. It will appear in execution logs after its workflow is implemented." /> : executionError ? <p className="text-[9px] text-rose-700">{executionError}</p> : executions.length ? <div className="divide-y divide-[#f0edf5]">{executions.slice(0, 8).map((execution) => <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} className="flex min-w-0 items-center gap-2 py-2.5 first:pt-0 last:pb-0"><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514786]">{execution.intent || execution.automationId || "Manager request"}</span><span className="mt-0.5 block truncate text-[8px] text-[#89839a]">{formatDateTime(execution.createdAt)} · {execution.totalTokens} tokens</span></span><AIStatusBadge status={execution.status} /></Link>)}</div> : <AIEmptyState title="No executions recorded" description="Calls for this agent will appear after the first real run." />}
        </AIPanel>
      </div>
    </div>
  </>
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="rounded-xl bg-[#faf9fc] px-2.5 py-2"><p className="text-[8px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-1 truncate text-[10px] font-extrabold text-[#514786]">{value}</p></div> }
function ConfigBlock({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) { return <section className="min-w-0 rounded-2xl border border-[#eeeaf4] bg-[#fbfaff] p-3.5"><h4 className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold text-[#514786]">{icon}{title}</h4>{children}</section> }

function ContractRequirementBadge({ requirement }: { requirement: "required" | "optional" | "conditional" }) {
  const styles = requirement === "required"
    ? "border-[#d3eadc] bg-[#eff8f2] text-[#33734c]"
    : requirement === "conditional"
      ? "border-[#f1dfb8] bg-[#fff8e9] text-[#9a6a18]"
      : "border-[#e5e1eb] bg-[#f7f6f9] text-[#77718f]"
  const label = requirement === "required" ? "Required" : requirement === "conditional" ? "Conditional" : "Optional"
  return <span className={`rounded-full border px-2 py-0.5 text-[8px] font-extrabold ${styles}`}>{label}</span>
}

function contractStageLabel(stage: "coordinator" | "runtime" | "model") {
  if (stage === "coordinator") return "Coordinator input"
  if (stage === "runtime") return "Backend context"
  return "Model input"
}

function tierLabel(kind: string) {
  if (kind === "General Manager") return "Tier 1 · Orchestrator"
  if (kind === "Department Manager") return "Tier 2 · Department Manager"
  if (kind === "Workflow Service") return "Backend workflow · no LLM call"
  return "Tier 3 · Specialist"
}
