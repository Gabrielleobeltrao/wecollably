import { ArrowRight, GitBranch, Network, Route, Sparkles, Zap } from "lucide-react"
import { Link } from "react-router-dom"
import { AIAgentAvatar, AIPanel, AIPageHeader, AIStatusBadge, formatCompact, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_AGENTS, AI_TEAM_ORGANIZATION, getAITeamAgent } from "../../../lib/aiTeamMockData"

type RouteNodeKind = "product" | "coordinator" | "department" | "specialist" | "response" | "parallel"
type RouteNode = { kind: Exclude<RouteNodeKind, "parallel">; label: string; agentId?: string }
type RouteStep = RouteNode | { kind: "parallel"; label: string; agents: string[] }
type RoutingExample = { title: string; useWhen: string; overhead: string; icon: typeof Route; steps: RouteStep[] }

const ROUTING_EXAMPLES: RoutingExample[] = [
  {
    title: "Known action · route directly",
    useWhen: "The product action already identifies the task, such as suggesting an inbox category.",
    overhead: "Lowest routing overhead",
    icon: Zap,
    steps: [
      { kind: "product", label: "Inbox · Suggest category" },
      { kind: "specialist", label: "Inbox Classifier", agentId: "inbox-classifier" },
      { kind: "response", label: "Return label suggestion" },
    ],
  },
  {
    title: "Coordinator · direct specialist",
    useWhen: "The request is clear, but needs the coordinator to interpret it and choose one specialist.",
    overhead: "Skips the department manager",
    icon: Route,
    steps: [
      { kind: "product", label: "User request" },
      { kind: "coordinator", label: "General Manager", agentId: AI_TEAM_ORGANIZATION.generalManagerId },
      { kind: "specialist", label: "Brand Researcher", agentId: "brand-researcher" },
      { kind: "response", label: "Return result" },
    ],
  },
  {
    title: "Department · specialist",
    useWhen: "The task needs domain planning, more than one step, or a department-level review.",
    overhead: "Adds domain coordination",
    icon: GitBranch,
    steps: [
      { kind: "product", label: "User request" },
      { kind: "coordinator", label: "General Manager", agentId: AI_TEAM_ORGANIZATION.generalManagerId },
      { kind: "department", label: "Creator Experience Manager", agentId: "creator-experience-manager" },
      { kind: "specialist", label: "Pitch Writer", agentId: "pitch-writer" },
      { kind: "response", label: "Return reviewed draft" },
    ],
  },
  {
    title: "Parallel specialists · synthesis",
    useWhen: "Independent work can happen at the same time, then the coordinator combines the results.",
    overhead: "More specialist work · less serial waiting",
    icon: Sparkles,
    steps: [
      { kind: "product", label: "Cross-domain request" },
      { kind: "coordinator", label: "General Manager", agentId: AI_TEAM_ORGANIZATION.generalManagerId },
      { kind: "parallel", label: "Run independent tasks", agents: ["brand-researcher", "pitch-writer"] },
      { kind: "coordinator", label: "General Manager synthesizes", agentId: AI_TEAM_ORGANIZATION.generalManagerId },
      { kind: "response", label: "Return combined result" },
    ],
  },
]

export default function AIOrganization() {
  const generalManager = getAITeamAgent(AI_TEAM_ORGANIZATION.generalManagerId)!

  return <>
    <AIPageHeader
      eyebrow="Team structure and routing"
      title="Organization"
      description="Departments define ownership. Execution can route directly to a specialist, through a department manager, or across parallel specialists."
      action={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]"><Network size={13} /> {AI_TEAM_AGENTS.length} agents</span>}
    />

    <AIPanel title="Execution routing" description="These are allowed paths, not a mandatory ladder. Choose the lightest path that can complete the request safely." action={<span className="rounded-full border border-[#e9e5ef] bg-[#faf9fc] px-2.5 py-1.5 text-[8px] font-bold text-[#77718f]">Routing design preview</span>}>
      <div className="grid min-w-0 gap-2.5 xl:grid-cols-2">
        {ROUTING_EXAMPLES.map((example) => {
          const Icon = example.icon
          return <article key={example.title} className="min-w-0 rounded-2xl border border-[#e9e5ef] bg-[#fcfbfe] p-3.5 sm:p-4">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f1edf8] text-[#6d5da7]"><Icon size={15} /></span>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-[10px] font-extrabold text-[#2f2b54] sm:text-[11px]">{example.title}</h3><span className="rounded-full bg-white px-2 py-1 text-[7px] font-bold text-[#7969b7]">{example.overhead}</span></div><p className="mt-1 text-[8px] leading-relaxed text-[#89839a]">{example.useWhen}</p></div>
            </div>
            <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5" aria-label={`${example.title} path`}>
              {example.steps.map((step, index) => <span key={`${example.title}-${index}`} className="contents">
                {index > 0 && <ArrowRight size={11} className="shrink-0 text-[#aaa4b5]" aria-hidden="true" />}
                <RouteStepView step={step} />
              </span>)}
            </div>
          </article>
        })}
      </div>
      <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#e9e5ef] bg-white px-3 py-2.5 text-[8px] leading-relaxed text-[#89839a] sm:text-[9px]">
        <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-[#8d7bbb]" />
        <p><strong className="text-[#65588c]">Routing rule:</strong> use a direct specialist for a narrow, known task; add a department manager when the work needs domain planning or review; use parallel specialists only for independent subtasks. Keep permissions and approval checks enforced by the application on every path.</p>
      </div>
    </AIPanel>

    <section aria-labelledby="ownership-map-title" className="mt-4">
      <TierHeading id="ownership-map-title" number="01" title="Ownership map" description="This is who owns each area and its specialist capabilities. Ownership does not require every request to pass through each manager." />
      <Link to={`/adm/ai-team/agents/${generalManager.id}`} className="mx-auto mt-3 flex max-w-[620px] min-w-0 items-center gap-3 rounded-2xl border border-[#d9d1eb] bg-gradient-to-br from-white via-[#fbfaff] to-[#f4f0fc] p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.04)] transition hover:-translate-y-0.5 hover:border-[#bdb1d7] hover:shadow-md sm:rounded-3xl sm:p-4">
        <AIAgentAvatar agent={generalManager} size="md" />
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-xs font-extrabold text-[#2f2b54]">{generalManager.name}</h3><AIStatusBadge status={generalManager.status} /></div><p className="mt-1 truncate text-[9px] text-[#77718f]">Cross-domain coordinator · can choose a department, specialist, or parallel route</p></div>
        <div className="hidden shrink-0 text-right sm:block"><p className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">Department ownership</p><p className="mt-1 text-[10px] font-extrabold text-[#514786]">{AI_TEAM_ORGANIZATION.departments.length} domains · {AI_TEAM_AGENTS.filter((item) => item.kind === "Specialist").length} specialists</p></div>
        <ArrowRight size={15} className="shrink-0 text-[#7969b7]" />
      </Link>

      <div className="my-4 flex items-center gap-2 text-[8px] font-bold uppercase tracking-[.12em] text-[#9a93a8]"><span className="h-px flex-1 bg-[#e9e5ef]" />Domain ownership · optional execution hop<span className="h-px flex-1 bg-[#e9e5ef]" /></div>

      <div className="grid min-w-0 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {AI_TEAM_ORGANIZATION.departments.map((department) => {
          const manager = getAITeamAgent(department.managerId)!
          const specialists = department.agentIds.map((id) => getAITeamAgent(id)!).filter(Boolean)
          const members = [manager, ...specialists]
          const activeCount = members.filter((agent) => agent.status === "Active").length
          const calls = members.reduce((sum, agent) => sum + agent.metrics.calls, 0)
          const failures = members.reduce((sum, agent) => sum + agent.metrics.failures, 0)
          const cost = members.reduce((sum, agent) => sum + agent.metrics.estimatedCostUsd, 0)

          return <Link key={department.id} to={`/adm/ai-team/organization/${department.id}`} className="group flex min-w-0 flex-col rounded-2xl border border-[#e9e5ef] bg-white p-3.5 transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-md sm:p-4">
            <div className="flex min-w-0 items-center gap-2.5"><AIAgentAvatar agent={manager} size="sm" /><div className="min-w-0 flex-1"><p className="truncate text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Department</p><h3 className="mt-0.5 truncate text-[11px] font-extrabold text-[#2f2b54]">{department.name}</h3></div><ArrowRight size={14} className="shrink-0 text-[#a29bad] transition group-hover:translate-x-0.5 group-hover:text-[#5e51a8]" /></div>
            <p className="mt-3 min-h-[32px] text-[9px] leading-relaxed text-[#77718f]">{department.summary}</p>
            <div className="mt-3 flex min-w-0 items-center gap-2 border-t border-[#f0edf5] pt-3"><span className="text-[8px] font-bold uppercase tracking-wide text-[#9690a4]">Domain lead</span><span className="min-w-0 flex-1 truncate text-[9px] font-semibold text-[#514786]">{manager.name}</span><AIStatusBadge status={manager.status} /></div>
            <div className="mt-3 grid grid-cols-3 gap-1.5"><MiniStat label="Members" value={String(members.length)} /><MiniStat label="Active" value={`${activeCount}/${members.length}`} /><MiniStat label="Failures" value={String(failures)} /></div>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-[#faf9fc] px-2.5 py-2"><span className="text-[8px] font-semibold text-[#89839a]">{formatCompact(calls)} sample calls</span><span className="text-[9px] font-extrabold tabular-nums text-[#514786]">{formatUsd(cost, true)}</span></div>
            <div className="mt-3 flex items-center justify-between border-t border-[#f0edf5] pt-2.5"><span className="text-[8px] font-semibold text-[#9690a4]">{specialists.length} specialists · directly addressable</span><span className="text-[9px] font-bold text-[#5e51a8]">View department</span></div>
          </Link>
        })}
      </div>
    </section>

    <p className="mt-3 rounded-xl bg-[#f8f7fb] px-3 py-2.5 text-[9px] leading-relaxed text-[#89839a]">This page describes the proposed routing architecture using preview data. It does not launch agent calls; the runtime, route policy, and audit persistence still need backend implementation.</p>
  </>
}

function RouteStepView({ step }: { step: RouteStep }) {
  if (step.kind === "parallel") {
    return <span className="min-w-0 rounded-xl border border-dashed border-[#cfc4e2] bg-white p-2">
      <span className="mb-1 block text-[7px] font-extrabold uppercase tracking-wide text-[#7969b7]">Parallel · independent tasks</span>
      <span className="grid grid-cols-2 gap-1">{step.agents.map((agentId) => {
        const agent = getAITeamAgent(agentId)
        return <span key={agentId} className="flex min-w-0 items-center gap-1 rounded-lg bg-[#f8f6fb] px-1.5 py-1"><AIAgentAvatar agent={agent || { initials: "AI", color: "from-[#5e51a8] to-[#bf2d99]" }} size="sm" /><span className="min-w-0 truncate text-[7px] font-bold text-[#514786]">{agent?.name || agentId}</span></span>
      })}</span>
    </span>
  }

  const agent = step.agentId ? getAITeamAgent(step.agentId) : null
  const palette: Record<Exclude<RouteNodeKind, "parallel">, string> = {
    product: "border-[#e9e5ef] bg-white text-[#77718f]",
    coordinator: "border-[#d9d1eb] bg-[#f4f0fc] text-[#514786]",
    department: "border-[#f0dfca] bg-[#fff8ee] text-[#8a5b2a]",
    specialist: "border-[#d6e9e8] bg-[#f0faf9] text-[#327477]",
    response: "border-[#e9e5ef] bg-[#faf9fc] text-[#77718f]",
  }
  return <span className={`inline-flex min-h-9 max-w-[150px] min-w-0 items-center gap-1.5 rounded-xl border px-2 py-1.5 text-[7px] font-bold leading-tight ${palette[step.kind]}`}>
    {agent && <AIAgentAvatar agent={agent} size="sm" />}
    <span className="min-w-0 break-words">{step.label}</span>
  </span>
}

function TierHeading({ id, number, title, description }: { id?: string; number: string; title: string; description: string }) {
  return <div className="min-w-0"><p className="text-[8px] font-extrabold uppercase tracking-[.16em] text-[#9a93a8]">{number}</p><h2 id={id} className="mt-1 text-xs font-extrabold text-[#2f2b54] sm:text-sm">{title}</h2><p className="mt-1 max-w-3xl text-[9px] leading-relaxed text-[#89839a]">{description}</p></div>
}
function MiniStat({ label, value }: { label: string; value: string }) { return <div className="min-w-0 rounded-lg bg-[#f8f7fb] px-2 py-1.5"><p className="text-[7px] font-bold uppercase tracking-wide text-[#a29bad]">{label}</p><p className="mt-0.5 truncate text-[9px] font-extrabold tabular-nums text-[#514786]">{value}</p></div> }
