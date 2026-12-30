import { useEffect, useMemo, useState } from "react"
import { ArrowLeft, ArrowRight, Wrench } from "lucide-react"
import { Link, useParams } from "react-router-dom"
import { AIAgentAvatar, AIEmptyState, AIModelBadge, AIPanel, AIPageHeader, AIRequestError, AIStatusBadge, AILoadingState, formatCompact, formatDateTime, formatLatency } from "../../../components/admin/ai-team/AITeamUI"
import { listAdminAiTeamExecutions, type AiTeamExecution } from "../../../lib/api"
import { aiCollabRoleLabel } from "../../../lib/aiAgentDisplay"
import { useAiTeamAdminCatalog, avatarAgent, statusForCalls } from "./useAiTeamAdmin"

export default function AIDepartmentDetail() {
  const { departmentId = "" } = useParams()
  const { catalog, loading, error, reload } = useAiTeamAdminCatalog()
  const [executions, setExecutions] = useState<AiTeamExecution[]>([])
  const [executionError, setExecutionError] = useState("")
  useEffect(() => { let active = true; listAdminAiTeamExecutions({ page: 1, limit: 50 }).then((result) => { if (active) setExecutions(result.data) }).catch((cause: any) => { if (active) setExecutionError(cause?.message || "Could not load executions.") }); return () => { active = false } }, [])
  const department = catalog?.organization.departments.find((item) => item.id === departmentId)
  const manager = department?.managerId ? catalog?.agents.find((agent) => agent.id === department.managerId) : undefined
  const specialists = catalog?.agents.filter((agent) => department?.agentIds.includes(agent.id)) || []
  const memberIds = useMemo(() => new Set([manager?.id, ...specialists.map((agent) => agent.id)].filter(Boolean)), [manager?.id, specialists])
  const recent = executions.filter((execution) => execution.steps.some((step) => memberIds.has(step.agentId))).slice(0, 8)
  const tools = catalog?.tools.filter((tool) => tool.agentIds.some((id) => memberIds.has(id))) || []

  if (loading) return <><AIPageHeader eyebrow="Organization · department" title="Department" description="Current configured department detail." /><AILoadingState /></>
  if (error || !catalog) return <><AIPageHeader eyebrow="Organization · department" title="Department" description="Current configured department detail." /><AIRequestError message={error || "AI Studio catalog is unavailable."} onRetry={() => void reload()} /></>
  if (!department) return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-6"><p className="text-sm font-bold text-[#2f2b54]">Department not configured</p><Link to="/adm/ai-team/organization" className="mt-3 inline-flex text-xs font-bold text-[#5e51a8]">Back to organization</Link></div>

  const members = [manager, ...specialists].filter(Boolean)
  const recordedSteps = [manager, ...specialists].reduce((sum, agent) => sum + (agent?.metrics.calls || 0), 0)
  const failedSteps = [manager, ...specialists].reduce((sum, agent) => sum + (agent?.metrics.failures || 0), 0)
  const tokens = [manager, ...specialists].reduce((sum, agent) => sum + (agent?.metrics.tokens || 0), 0)

  return <>
    <AIPageHeader eyebrow="Organization · department" title={department.name} description={department.summary} action={<Link to="/adm/ai-team/organization" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f8f5fc] sm:text-xs"><ArrowLeft size={13} /> Organization</Link>} />
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Summary label="Configured agents" value={String(members.length)} /><Summary label="Recorded steps" value={formatCompact(recordedSteps)} /><Summary label="Failed steps" value={String(failedSteps)} /><Summary label="Tokens" value={formatCompact(tokens)} /></div>

    <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]">
      <AIPanel title={manager ? "Department manager" : "Routing"} description={manager ? "The configured owner for this workflow." : "This department uses direct specialist routing without an extra manager call."}>
        {manager ? <Link to={`/adm/ai-team/agents/${manager.id}`} className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#e9e5ef] bg-[#fbfaff] p-3 transition hover:border-[#cfc4e4]"><AIAgentAvatar agent={avatarAgent(manager)} size="md" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="truncate text-[11px] font-extrabold text-[#514786]">{manager.collabIdentity.name}</span><AIStatusBadge status={manager.availability === "Planned" ? "Planned" : statusForCalls(manager.metrics.calls, manager.metrics.failures)} /></div><p className="mt-1 truncate text-[9px] text-[#89839a]">{aiCollabRoleLabel(manager.collabIdentity.role)} · {manager.title}</p></div><ArrowRight size={13} className="text-[#968eaa]" /></Link> : <div className="rounded-2xl border border-[#e9e5ef] bg-[#fbfaff] p-3"><p className="text-[10px] font-extrabold text-[#514786]">General Manager → specialist</p><p className="mt-1 text-[9px] leading-relaxed text-[#77718f]">Creator Pitch Workflow loads context and calls Pitch Writer. Creator AI buttons call the writing specialist directly.</p></div>}
        {manager && <><p className="mt-3 text-[10px] leading-relaxed text-[#77718f]">{manager.summary}</p><div className="mt-3 grid grid-cols-2 gap-2"><SmallMetric label="Model" value={manager.model} /><SmallMetric label="Version" value={manager.version} /><SmallMetric label="Recorded steps" value={formatCompact(manager.metrics.calls)} /><SmallMetric label="Average time" value={manager.metrics.calls ? formatLatency(manager.metrics.averageDurationMs) : "—"} /></div><List title="Responsibilities" items={manager.responsibilities} /></>}
      </AIPanel>

      <AIPanel title="Specialists" description="Configured specialists assigned to this department." action={<span className="rounded-full bg-[#f1edf8] px-2.5 py-1.5 text-[9px] font-bold text-[#5e51a8]">{specialists.length}</span>}>
        {specialists.length ? <div className="grid gap-2 md:grid-cols-2">{specialists.map((agent) => <Link key={agent.id} to={`/adm/ai-team/agents/${agent.id}`} className="min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-3 transition hover:border-[#cfc4e4] hover:shadow-sm"><div className="flex min-w-0 items-center gap-2.5"><AIAgentAvatar agent={avatarAgent(agent)} size="sm" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><h3 className="truncate text-[10px] font-extrabold text-[#514786]">{agent.collabIdentity.name}</h3><AIStatusBadge status={agent.availability === "Planned" ? "Planned" : statusForCalls(agent.metrics.calls, agent.metrics.failures)} /></div><p className="mt-0.5 truncate text-[8px] text-[#9690a4]">{aiCollabRoleLabel(agent.collabIdentity.role)} · {agent.title}</p></div></div><p className="mt-2 min-h-[30px] text-[9px] leading-relaxed text-[#77718f]">{agent.summary}</p><div className="mt-2 flex flex-wrap gap-1.5"><AIModelBadge model={agent.model} />{agent.reasoningEffort && <span className="rounded-lg bg-[#f8f7fb] px-2 py-1 text-[8px] font-semibold text-[#77718f]">Reasoning {agent.reasoningEffort}</span>}<span className="rounded-lg bg-[#f8f7fb] px-2 py-1 font-mono text-[8px] font-semibold text-[#77718f]">{agent.version}</span></div></Link>)}</div> : <AIEmptyState title="No specialists assigned" description="This department has no specialist IDs configured." />}
      </AIPanel>
    </div>

    <div className="mt-3 grid min-w-0 gap-3 xl:grid-cols-[.8fr_1.2fr]">
      <AIPanel title="Tool access" description="Tools declared for this department.">
        {tools.length ? <div className="space-y-2">{tools.map((tool) => <Link key={tool.name} to={`/adm/ai-team/tools/${encodeURIComponent(tool.name)}`} className="flex min-w-0 items-start gap-2 rounded-xl border border-[#eeeaf4] bg-[#fbfaff] p-2.5 hover:border-[#d5cce4]"><span className="mt-0.5 text-[#7969b7]"><Wrench size={12} /></span><div className="min-w-0 flex-1"><code className="break-all text-[9px] font-bold text-[#514786]">{tool.name}</code><p className="mt-0.5 text-[8px] leading-relaxed text-[#89839a]">{tool.purpose}</p></div><span className="shrink-0 rounded-md bg-white px-1.5 py-1 text-[8px] font-bold text-[#77718f]">{tool.access} · {tool.executionCount}</span></Link>)}</div> : <AIEmptyState title="No tools assigned" description="Tool links are taken from the live backend catalog." />}
      </AIPanel>
      <AIPanel title="Recent department executions" description="Only persisted traces with a step from this department are shown." action={<Link to="/adm/ai-team/executions" className="text-[9px] font-bold text-[#5e51a8] hover:underline">All logs</Link>}>
        {executionError ? <p className="text-[10px] text-rose-700">{executionError}</p> : recent.length ? <div className="divide-y divide-[#f0edf5]">{recent.map((execution) => <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} className="flex min-w-0 items-center gap-2.5 py-2.5 first:pt-0 last:pb-0"><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514786]">{execution.intent || execution.automationId || "Manager request"}</span><span className="mt-0.5 block truncate text-[8px] text-[#9690a4]">{execution.userName} · {formatDateTime(execution.createdAt)}</span></span><AIStatusBadge status={execution.status} /></Link>)}</div> : <AIEmptyState title="No executions yet" description="Department activity appears after a real run is recorded." />}
      </AIPanel>
    </div>
  </>
}

function Summary({ label, value }: { label: string; value: string }) { return <div className="rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.035)]"><p className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</p><p className="mt-1.5 truncate text-base font-extrabold tabular-nums text-[#514786]">{value}</p></div> }
function SmallMetric({ label, value }: { label: string; value: string }) { return <div className="min-w-0 rounded-lg bg-[#f8f7fb] px-2 py-1.5"><p className="text-[7px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-0.5 truncate text-[8px] font-extrabold text-[#514786]">{value}</p></div> }
function List({ title, items }: { title: string; items: string[] }) { return <><h4 className="mt-4 text-[9px] font-extrabold uppercase tracking-wide text-[#9690a4]">{title}</h4><ul className="mt-2 space-y-1.5">{items.map((item) => <li key={item} className="flex gap-2 text-[9px] leading-relaxed text-[#6f687f]"><span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[#9587bb]" />{item}</li>)}</ul></>}
