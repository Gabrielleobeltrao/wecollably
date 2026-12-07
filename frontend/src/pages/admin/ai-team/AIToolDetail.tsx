import { ArrowLeft, ArrowUpRight, Clock3, Code2, Wrench } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { AIAgentAvatar, AIPanel, AIPageHeader, AIReadOnlyTag, AIStatusBadge, formatCompact, formatDateTime, formatLatency } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_EXECUTIONS, AI_TEAM_TOOL_CATALOG, getAITeamAgent } from "../../../lib/aiTeamMockData"

export default function AIToolDetail() {
  const { toolName = "" } = useParams()
  const tool = AI_TEAM_TOOL_CATALOG.find((item) => item.name === toolName)
  if (!tool) return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-6"><p className="text-sm font-bold text-[#2f2b54]">Tool not found</p><Link to="/adm/ai-team/tools" className="mt-3 inline-flex text-xs font-bold text-[#5e51a8]">Back to tools</Link></div>

  const calls = AI_TEAM_EXECUTIONS.flatMap((execution) => execution.stages.flatMap((stage) => stage.steps
    .filter((step) => step.tools.includes(tool.name))
    .map((step) => ({ execution, stage, step }))))
    .sort((a, b) => new Date(b.execution.startedAt).getTime() - new Date(a.execution.startedAt).getTime())
  const callers = [...new Set([...tool.declaredAgentIds, ...tool.executionAgentIds])]
    .map((agentId) => {
      const agent = getAITeamAgent(agentId)
      if (!agent) return null
      const declaredTool = agent.tools.find((item) => item.name === tool.name)
      const agentCalls = calls.filter((call) => call.step.agentId === agentId)
      return { agent, access: declaredTool?.access || null, calls: agentCalls.length, recentAt: agentCalls[0]?.execution.startedAt || null }
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => b.calls - a.calls || a.agent.name.localeCompare(b.agent.name))
  const observedCallers = callers.filter((caller) => caller.calls > 0).length

  return <>
    <AIPageHeader
      eyebrow="Tool specification"
      title={tool.name}
      description={tool.purpose}
      action={<Link to="/adm/ai-team/tools" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc] sm:text-xs"><ArrowLeft size={13} /> All tools</Link>}
    />

    <div className="mb-3 flex items-start gap-2 rounded-2xl border border-[#e8e1f2] bg-[#f8f5fc] px-3.5 py-3 text-[9px] leading-relaxed text-[#685b8f] sm:text-[10px]">
      <Wrench size={14} className="mt-0.5 shrink-0 text-[#7969b7]" />
      <p><strong>Preview registry:</strong> specifications and call history below come from local agent configuration and sample execution traces. This page does not invoke the tool.</p>
    </div>

    <AIPanel title="Tool overview" description="Current registry information and observed use." action={<AIReadOnlyTag />}>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#f1edf8] text-[#5e51a8]"><Wrench size={20} /></span>
        <div className="min-w-0 flex-1"><h3 className="break-all font-mono text-sm font-extrabold text-[#2f2b54]">{tool.name}</h3><p className="mt-1 text-[10px] leading-relaxed text-[#77718f]">{tool.purpose}</p></div>
        <AccessBadge access={tool.access} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Calls" value={formatCompact(tool.executionCount)} />
        <Metric label="Assigned agents" value={String(tool.declaredAgentIds.length)} />
        <Metric label="Observed callers" value={String(observedCallers)} />
        <Metric label="Last call" value={tool.recentExecutionAt ? formatDateTime(tool.recentExecutionAt) : "No sample call"} />
      </div>
    </AIPanel>

    <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[minmax(0,.82fr)_minmax(0,1.18fr)]">
      <AIPanel title="Specification" description="Fields currently registered for this tool.">
        <div className="space-y-2">
          <SpecRow label="Name" value={tool.name} mono />
          <SpecRow label="Access level" value={tool.access} />
          <SpecRow label="Purpose" value={tool.purpose} />
          <SpecRow label="Configured agents" value={tool.declaredAgentIds.length ? String(tool.declaredAgentIds.length) : "None"} />
          <SpecRow label="Observed invocations" value={`${tool.executionCount} across ${tool.recentExecutionIds.length} sample executions`} />
        </div>
        <div className="mt-3 rounded-xl border border-dashed border-[#ded8e9] bg-[#fbfaff] p-3">
          <div className="flex items-center gap-1.5 text-[9px] font-extrabold text-[#514786]"><Code2 size={12} /> Input and output schema</div>
          <p className="mt-1.5 text-[9px] leading-relaxed text-[#89839a]">No standalone tool schema is registered in this preview catalog. Invocation context and step results are shown in the trace records.</p>
        </div>
      </AIPanel>

      <AIPanel title="Who calls this tool" description="Configured access and observed calls are shown separately." action={<span className="rounded-full bg-[#f1edf8] px-2.5 py-1.5 text-[9px] font-bold text-[#5e51a8]">{callers.length} agents</span>}>
        {callers.length ? <div className="divide-y divide-[#f0edf5]">{callers.map(({ agent, access, calls: agentCallCount, recentAt }) => <Link key={agent.id} to={`/adm/ai-team/agents/${agent.id}`} className="flex min-w-0 items-center gap-2.5 py-2.5 first:pt-0 last:pb-0">
          <AIAgentAvatar agent={agent} size="sm" />
          <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5"><span className="truncate text-[10px] font-bold text-[#514786]">{agent.name}</span><span className="rounded-full bg-[#f8f7fb] px-1.5 py-0.5 text-[7px] font-bold text-[#77718f]">{agent.department}</span></span><span className="mt-0.5 block truncate text-[8px] text-[#9690a4]">{access ? `${access} access configured` : "Observed in traces · no current access declaration"}{recentAt ? ` · last call ${formatDateTime(recentAt)}` : " · no calls in sample logs"}</span></span>
          <span className="shrink-0 text-right"><span className="block text-[10px] font-extrabold tabular-nums text-[#514786]">{formatCompact(agentCallCount)}</span><span className="text-[7px] font-bold uppercase tracking-wide text-[#a29bad]">calls</span></span>
          <ArrowUpRight size={12} className="shrink-0 text-[#a29bad]" />
        </Link>)}</div> : <p className="text-[10px] text-[#89839a]">No agents are assigned to this tool.</p>}
      </AIPanel>
    </div>

    <AIPanel className="mt-3" title="Invocation history" description="Each row is a recorded tool call within a sample agent execution." action={<span className="inline-flex items-center gap-1 rounded-full bg-[#f8f7fb] px-2.5 py-1.5 text-[8px] font-bold text-[#77718f]"><Clock3 size={10} /> {calls.length} calls</span>}>
      {calls.length ? <div className="space-y-2">{calls.map(({ execution, stage, step }) => {
        const agent = getAITeamAgent(step.agentId)
        return <details key={`${execution.id}-${step.id}`} className="group rounded-xl border border-[#eeeaf4] bg-white open:bg-[#fcfbfe]">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2.5 p-2.5 [&::-webkit-details-marker]:hidden">
            <AIAgentAvatar agent={agent || { initials: "AI", color: "from-[#5e51a8] to-[#bf2d99]" }} size="sm" />
            <span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514786]">{agent?.name || step.agentId} · {stage.label}</span><span className="mt-0.5 block truncate text-[8px] text-[#9690a4]">{execution.origin} · {formatDateTime(execution.startedAt)}</span></span>
            <AIStatusBadge status={execution.status} />
            <span className="shrink-0 text-[8px] font-semibold text-[#77718f]">{formatLatency(step.durationMs)}</span>
          </summary>
          <div className="border-t border-[#f0edf5] px-3 py-3">
            <p className="text-[9px] leading-relaxed text-[#77718f]">{step.detail}</p>
            <div className="mt-2 grid gap-2 md:grid-cols-2"><Payload label="Recorded step input" value={step.input} /><Payload label="Recorded step output" value={step.output} /></div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="font-mono text-[8px] text-[#9690a4]">{execution.id} · {step.id}</span><Link to={`/adm/ai-team/executions/${execution.id}`} className="inline-flex items-center gap-1 text-[8px] font-bold text-[#5e51a8] hover:underline">Open full trace <ArrowUpRight size={10} /></Link></div>
          </div>
        </details>
      })}</div> : <p className="text-[10px] text-[#89839a]">No sample execution has invoked this tool yet.</p>}
    </AIPanel>
  </>
}

function AccessBadge({ access }: { access: string }) {
  const style = access === "Internal" ? "bg-[#f0edfa] text-[#6551a8]" : access === "Write" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"
  return <span className={`rounded-full px-2.5 py-1.5 text-[9px] font-extrabold ${style}`}>{access} access</span>
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0 rounded-xl bg-[#faf9fc] px-2.5 py-2"><p className="text-[8px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-1 truncate text-[10px] font-extrabold tabular-nums text-[#514786]">{value}</p></div>
}

function SpecRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-2 rounded-xl bg-[#faf9fc] px-3 py-2.5"><span className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</span><span className={`min-w-0 break-words text-[9px] font-semibold text-[#514786] ${mono ? "font-mono" : ""}`}>{value}</span></div>
}

function Payload({ label, value }: { label: string; value: Record<string, unknown> }) {
  return <div className="min-w-0 rounded-lg border border-[#eeeaf4] bg-white p-2.5"><p className="mb-1 text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</p><pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[8px] leading-relaxed text-[#655b81]">{JSON.stringify(value, null, 2)}</pre></div>
}
