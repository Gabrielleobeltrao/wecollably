import { ArrowLeft, ArrowUpRight, Clock3, KeyRound, LockKeyhole, Wrench } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { AIAgentAvatar, AIModelBadge, AIPanel, AIPageHeader, AIReadOnlyTag, AIStatusBadge, formatCompact, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_EXECUTIONS, getAITeamAgent } from "../../../lib/aiTeamMockData"

export default function AIAgentDetail() {
  const { agentId = "" } = useParams()
  const agent = getAITeamAgent(agentId)
  if (!agent) return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-6"><p className="text-sm font-bold text-[#2f2b54]">Agent not found</p><Link to="/adm/ai-team/agents" className="mt-3 inline-flex text-xs font-bold text-[#5e51a8]">Back to agents</Link></div>
  const executions = AI_TEAM_EXECUTIONS.filter((execution) => execution.agentId === agent.id || execution.stages.some((stage) => stage.steps.some((step) => step.agentId === agent.id))).slice(0, 6)

  return <>
    <AIPageHeader eyebrow={`${agent.department} · ${agent.kind}`} title={agent.name} description={agent.summary} action={<Link to="/adm/ai-team/agents" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc] sm:text-xs"><ArrowLeft size={13} /> All agents</Link>} />
    <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(270px,.65fr)]">
      <div className="min-w-0 space-y-3">
        <AIPanel title="Agent profile" description="Read-only identity and current preview status." action={<AIReadOnlyTag />}>
          <div className="flex min-w-0 flex-wrap items-center gap-3"><AIAgentAvatar agent={agent} size="lg" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-extrabold text-[#2f2b54]">{agent.title}</h3><AIStatusBadge status={agent.status} /></div><p className="mt-1 text-[10px] text-[#89839a]">{agent.department} · {agent.kind}</p></div><AIModelBadge model={agent.model} /><span className="rounded-lg bg-[#f8f7fb] px-2 py-1 font-mono text-[9px] font-semibold text-[#77718f]">{agent.version}</span></div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6"><Metric label="Calls" value={formatCompact(agent.metrics.calls)} /><Metric label="Success" value={`${agent.metrics.successRate}%`} /><Metric label="Failures" value={String(agent.metrics.failures)} /><Metric label="Tokens" value={formatCompact(agent.metrics.tokens)} /><Metric label="Est. cost" value={formatUsd(agent.metrics.estimatedCostUsd, true)} /><Metric label="Avg. duration" value={formatLatency(agent.metrics.averageDurationMs)} /></div>
        </AIPanel>
        <AIPanel title="Configuration" description="Configuration is illustrative and cannot be edited here.">
          <div className="grid gap-3 md:grid-cols-2">
            <ConfigBlock title="Prompt" icon={<KeyRound size={13} />}><p className="text-[10px] font-bold text-[#514786]">{agent.promptVersion}</p><p className="mt-1 text-[10px] leading-relaxed text-[#77718f]">{agent.promptSummary}</p><ReadOnly /></ConfigBlock>
            <ConfigBlock title="Model and version"><div className="flex flex-wrap gap-2"><AIModelBadge model={agent.model} /><span className="rounded-lg bg-[#f8f7fb] px-2 py-1 font-mono text-[9px] font-semibold text-[#77718f]">{agent.version}</span></div><p className="mt-2 text-[10px] leading-relaxed text-[#77718f]">Provider configuration is not connected in preview mode.</p><ReadOnly /></ConfigBlock>
            <ConfigBlock title="Tools" icon={<Wrench size={13} />}><ul className="space-y-2">{agent.tools.map((tool) => <li key={tool.name} className="flex items-start justify-between gap-2"><div className="min-w-0"><code className="break-all text-[9px] font-bold text-[#514786]">{tool.name}</code><p className="mt-0.5 text-[9px] leading-relaxed text-[#89839a]">{tool.purpose}</p></div><span className="shrink-0 rounded-md bg-white px-1.5 py-1 text-[8px] font-extrabold text-[#77718f]">{tool.access}</span></li>)}</ul><ReadOnly /></ConfigBlock>
            <ConfigBlock title="Permissions" icon={<LockKeyhole size={13} />}><ul className="space-y-1.5">{agent.permissions.map((permission) => <li key={permission} className="flex gap-2 text-[9px] leading-relaxed text-[#77718f]"><span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[#9a8ac5]" />{permission}</li>)}</ul><ReadOnly /></ConfigBlock>
          </div>
          <div className="mt-3 rounded-2xl border border-[#eeeaf4] bg-[#fbfaff] p-3.5"><p className="text-[10px] font-extrabold text-[#514786]">Responsibilities</p><div className="mt-2 flex flex-wrap gap-2">{agent.responsibilities.map((responsibility) => <span key={responsibility} className="rounded-full border border-[#e9e5ef] bg-white px-2.5 py-1.5 text-[9px] font-semibold text-[#6b647c]">{responsibility}</span>)}</div></div>
        </AIPanel>
      </div>

      <div className="min-w-0 space-y-3">
        <AIPanel title="Dependencies" description="Declared agent dependencies in the preview roster.">
          {agent.dependencies.length ? <div className="space-y-2">{agent.dependencies.map((dependency) => { const related = getAITeamAgent(dependency); return related ? <Link key={dependency} to={`/adm/ai-team/agents/${related.id}`} className="flex items-center gap-2.5 rounded-xl border border-[#eeeaf4] p-2.5 hover:border-[#cfc4e4]"><AIAgentAvatar agent={related} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-bold text-[#514786]">{related.name}</span><span className="block truncate text-[9px] text-[#89839a]">{related.department}</span></span><ArrowUpRight size={12} className="text-[#968eaa]" /></Link> : <span key={dependency} className="text-[10px] text-[#89839a]">{dependency}</span>})}</div> : <p className="text-[10px] text-[#89839a]">No dependencies declared.</p>}
        </AIPanel>
        <AIPanel title="Recent executions" description="Runs where this agent was the primary or a delegated step." action={<Link to={`/adm/ai-team/executions?agent=${agent.id}`} className="text-[9px] font-bold text-[#5e51a8] hover:underline">View logs</Link>}>
          {executions.length ? <div className="divide-y divide-[#f0edf5]">{executions.map((execution) => <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} className="flex min-w-0 items-center gap-2 py-3 first:pt-0 last:pb-0"><span className={`h-2 w-2 shrink-0 rounded-full ${execution.status === "Succeeded" ? "bg-emerald-500" : execution.status === "Failed" ? "bg-rose-500" : "bg-amber-400"}`} /><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514786]">{execution.id}</span><span className="mt-0.5 block truncate text-[9px] text-[#89839a]">{execution.origin}</span></span><span className="shrink-0 text-[9px] font-semibold text-[#77718f]">{execution.status}</span></Link>)}</div> : <p className="text-[10px] text-[#89839a]">No execution samples for this agent.</p>}
        </AIPanel>
      </div>
    </div>
  </>
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="rounded-xl bg-[#faf9fc] px-2.5 py-2"><p className="text-[8px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-1 truncate text-[11px] font-extrabold tabular-nums text-[#514786]">{value}</p></div> }
function ReadOnly() { return <span className="mt-2 inline-flex items-center gap-1 text-[8px] font-bold text-[#aaa4b5]"><Clock3 size={9} /> Read only</span> }
function ConfigBlock({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) { return <section className="min-w-0 rounded-2xl border border-[#eeeaf4] bg-[#fbfaff] p-3.5"><h4 className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold text-[#514786]">{icon}{title}</h4>{children}</section> }
