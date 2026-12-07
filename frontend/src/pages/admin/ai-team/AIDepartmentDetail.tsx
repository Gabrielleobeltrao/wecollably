import { ArrowLeft, ArrowRight, ArrowUpRight, Wrench } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { AIAgentAvatar, AIModelBadge, AIPanel, AIPageHeader, AIStatusBadge, formatCompact, formatDateTime, formatLatency, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_EXECUTIONS, AI_TEAM_ORGANIZATION, getAITeamAgent, getExecutionAgentName } from "../../../lib/aiTeamMockData"

export default function AIDepartmentDetail() {
  const { departmentId = "" } = useParams()
  const department = AI_TEAM_ORGANIZATION.departments.find((item) => item.id === departmentId)
  if (!department) return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-6"><p className="text-sm font-bold text-[#2f2b54]">Department not found</p><Link to="/adm/ai-team/organization" className="mt-3 inline-flex text-xs font-bold text-[#5e51a8]">Back to organization</Link></div>

  const manager = getAITeamAgent(department.managerId)!
  const specialists = department.agentIds.map((id) => getAITeamAgent(id)!).filter(Boolean)
  const members = [manager, ...specialists]
  const memberIds = new Set(members.map((agent) => agent.id))
  const recentExecutions = AI_TEAM_EXECUTIONS.filter((execution) => memberIds.has(execution.agentId) || execution.stages.some((stage) => stage.steps.some((step) => memberIds.has(step.agentId)))).sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
  const totals = members.reduce((sum, agent) => ({ calls: sum.calls + agent.metrics.calls, failures: sum.failures + agent.metrics.failures, tokens: sum.tokens + agent.metrics.tokens, cost: sum.cost + agent.metrics.estimatedCostUsd }), { calls: 0, failures: 0, tokens: 0, cost: 0 })
  const tools = [...new Map(members.flatMap((agent) => agent.tools).map((tool) => [tool.name, tool])).values()]

  return <>
    <AIPageHeader eyebrow="Organization · department" title={department.name} description={department.summary} action={<Link to="/adm/ai-team/organization" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc] sm:text-xs"><ArrowLeft size={13} /> Organization</Link>} />

    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Summary label="Agents" value={String(members.length)} /><Summary label="Preview calls" value={formatCompact(totals.calls)} /><Summary label="Failures" value={String(totals.failures)} /><Summary label="Estimated cost" value={formatUsd(totals.cost, true)} /></div>

    <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]">
      <AIPanel title="Department manager" description="Coordinates this department's workflow.">
        <Link to={`/adm/ai-team/agents/${manager.id}`} className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#e9e5ef] bg-[#fbfaff] p-3 transition hover:border-[#cfc4e4]"><AIAgentAvatar agent={manager} size="md" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="truncate text-[11px] font-extrabold text-[#514786]">{manager.name}</span><AIStatusBadge status={manager.status} /></div><p className="mt-1 truncate text-[9px] text-[#89839a]">{manager.title}</p></div><ArrowUpRight size={13} className="text-[#968eaa]" /></Link>
        <p className="mt-3 text-[10px] leading-relaxed text-[#77718f]">{manager.summary}</p>
        <div className="mt-3 grid grid-cols-2 gap-2"><SmallMetric label="Model" value={manager.model} /><SmallMetric label="Version" value={manager.version} /><SmallMetric label="Success rate" value={`${manager.metrics.successRate}%`} /><SmallMetric label="Average time" value={formatLatency(manager.metrics.averageDurationMs)} /></div>
        <h4 className="mt-4 text-[9px] font-extrabold uppercase tracking-wide text-[#9690a4]">Responsibilities</h4>
        <ul className="mt-2 space-y-1.5">{manager.responsibilities.map((item) => <li key={item} className="flex gap-2 text-[9px] leading-relaxed text-[#6f687f]"><span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[#9587bb]" />{item}</li>)}</ul>
      </AIPanel>

      <AIPanel title="Specialists" description="Click an agent to inspect its prompt, tools, permissions, and execution history." action={<span className="rounded-full bg-[#f1edf8] px-2.5 py-1.5 text-[9px] font-bold text-[#5e51a8]">{specialists.length} agents</span>}>
        <div className="grid gap-2 md:grid-cols-2">{specialists.map((agent) => <Link key={agent.id} to={`/adm/ai-team/agents/${agent.id}`} className="min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-3 transition hover:border-[#cfc4e4] hover:shadow-sm">
          <div className="flex min-w-0 items-center gap-2.5"><AIAgentAvatar agent={agent} size="sm" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><h3 className="truncate text-[10px] font-extrabold text-[#514786]">{agent.name}</h3><AIStatusBadge status={agent.status} /></div><p className="mt-0.5 truncate text-[8px] text-[#9690a4]">{agent.title}</p></div></div>
          <p className="mt-2 min-h-[30px] text-[9px] leading-relaxed text-[#77718f]">{agent.summary}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5"><AIModelBadge model={agent.model} /><span className="rounded-lg bg-[#f8f7fb] px-2 py-1 font-mono text-[8px] font-semibold text-[#77718f]">{agent.version}</span></div>
          <div className="mt-2 grid grid-cols-3 gap-1.5"><SmallMetric label="Calls" value={formatCompact(agent.metrics.calls)} /><SmallMetric label="Failures" value={String(agent.metrics.failures)} /><SmallMetric label="Cost" value={formatUsd(agent.metrics.estimatedCostUsd, true)} /></div>
        </Link>)}</div>
      </AIPanel>
    </div>

    <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[.8fr_1.2fr]">
      <AIPanel title="Tool access" description="Tools declared by this manager and its specialists." action={<Link to="/adm/ai-team/tools" className="inline-flex items-center gap-1 text-[9px] font-bold text-[#5e51a8] hover:underline">Tool registry <ArrowRight size={11} /></Link>}>
        {tools.length ? <div className="space-y-2">{tools.map((tool) => <div key={tool.name} className="flex min-w-0 items-start gap-2 rounded-xl border border-[#eeeaf4] bg-[#fbfaff] p-2.5"><span className="mt-0.5 text-[#7969b7]"><Wrench size={12} /></span><div className="min-w-0 flex-1"><code className="break-all text-[9px] font-bold text-[#514786]">{tool.name}</code><p className="mt-0.5 text-[8px] leading-relaxed text-[#89839a]">{tool.purpose}</p></div><span className="shrink-0 rounded-md bg-white px-1.5 py-1 text-[8px] font-bold text-[#77718f]">{tool.access}</span></div>)}</div> : <p className="text-[9px] text-[#89839a]">No tools configured in this preview.</p>}
        <p className="mt-3 text-[8px] leading-relaxed text-[#a29bad]">Combined estimated tokens: {formatCompact(totals.tokens)}. Configuration is static preview data.</p>
      </AIPanel>
      <AIPanel title="Recent department activity" description="Execution samples where a manager or specialist in this department participated." action={<Link to={`/adm/ai-team/executions?period=all`} className="text-[9px] font-bold text-[#5e51a8] hover:underline">Open all logs</Link>}>
        {recentExecutions.length ? <div className="divide-y divide-[#f0edf5]">{recentExecutions.slice(0, 6).map((execution) => { const agent = getAITeamAgent(execution.agentId); return <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} className="flex min-w-0 items-center gap-2.5 py-2.5 first:pt-0 last:pb-0"><span className={`h-2 w-2 shrink-0 rounded-full ${execution.status === "Succeeded" ? "bg-emerald-500" : execution.status === "Failed" ? "bg-rose-500" : "bg-amber-400"}`} /><AIAgentAvatar agent={agent || { initials: "AI", color: "from-[#5e51a8] to-[#bf2d99]" }} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514786]">{getExecutionAgentName(execution.agentId)} · {execution.origin}</span><span className="mt-0.5 block truncate text-[8px] text-[#9690a4]">{execution.userName} · {formatDateTime(execution.startedAt)}</span></span><AIStatusBadge status={execution.status} /><ArrowUpRight size={11} className="shrink-0 text-[#a29bad]" /></Link>})}</div> : <p className="text-[9px] text-[#89839a]">No matching preview executions.</p>}
      </AIPanel>
    </div>
    <p className="mt-3 rounded-xl bg-[#f8f7fb] px-3 py-2.5 text-[9px] leading-relaxed text-[#89839a]">Department metrics and execution activity are mock data. The page does not invoke tools or delegate agent work.</p>
  </>
}

function Summary({ label, value }: { label: string; value: string }) { return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.035)]"><p className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</p><p className="mt-1.5 truncate text-base font-extrabold tabular-nums text-[#514786]">{value}</p></div> }
function SmallMetric({ label, value }: { label: string; value: string }) { return <div className="min-w-0 rounded-lg bg-[#f8f7fb] px-2 py-1.5"><p className="text-[7px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-0.5 truncate text-[8px] font-extrabold tabular-nums text-[#514786]">{value}</p></div> }
