import { ArrowDown, ArrowRight, Bot, GitBranch, Layers3, Network, Sparkles, Wrench } from "lucide-react"
import { Link } from "react-router-dom"
import { AIAgentAvatar, AIEmptyState, AIPanel, AIPageHeader, AIRequestError, AIStatusBadge, AILoadingState, formatCompact } from "../../../components/admin/ai-team/AITeamUI"
import { aiCollabRoleLabel } from "../../../lib/aiAgentDisplay"
import { useAiTeamAdminCatalog, avatarAgent } from "./useAiTeamAdmin"

export default function AIOrganization() {
  const { catalog, loading, error, reload } = useAiTeamAdminCatalog()
  if (loading) return <><AIPageHeader eyebrow="Team structure and routing" title="Organization" description="See the AI Team by role, responsibility, and the paths requests can take." /><AILoadingState /></>
  if (error || !catalog) return <><AIPageHeader eyebrow="Team structure and routing" title="Organization" description="See the AI Team by role, responsibility, and the paths requests can take." /><AIRequestError message={error || "AI Team catalog is unavailable."} onRetry={() => void reload()} /></>

  const manager = catalog.agents.find((agent) => agent.id === catalog.organization.generalManagerId)
  const departmentManagers = catalog.agents.filter((agent) => agent.collabIdentity.role === "MANAGER")
  const specialists = catalog.agents.filter((agent) => agent.collabIdentity.role === "SPECIALIST")
  const workflowServices = catalog.agents.filter((agent) => agent.kind === "Workflow Service" && agent.collabIdentity.role !== "MANAGER")
  const activeSpecialists = specialists.filter((agent) => agent.availability === "Active").length
  const modelAgentCount = catalog.agents.filter((agent) => !["Backend workflow", "Backend tools", "Backend retrieval"].includes(agent.model)).length

  return <>
    <AIPageHeader eyebrow="Team structure and routing" title="Organization" description="Roles show responsibility; each manager or specialist may use a model or deterministic backend workflow, as shown on its profile." action={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]"><Network size={13} /> {modelAgentCount} model-backed agents · {workflowServices.length} backend services</span>} />

    <AIPanel title="Collab hierarchy" description="Tier 2 managers coordinate a complete domain workflow. Clear, supported work can run deterministically and skip an extra model call; ambiguous work can still use a specialist configured for that task.">
      <TierHeading number="1" title="Orchestration" subtitle="Understands the request, checks scope and permissions, and selects the route." />
      {manager ? <Link to={`/adm/ai-team/agents/${manager.id}`} className="mx-auto mt-2 flex max-w-[680px] min-w-0 items-center gap-3 rounded-2xl border border-[#d9d1eb] bg-[#f7f3fc] p-3.5 transition hover:border-[#bdb1d7] hover:shadow-sm sm:rounded-3xl sm:p-4">
        <AIAgentAvatar agent={avatarAgent(manager)} size="md" />
        <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><strong className="text-[11px] font-extrabold text-[#514786]">{manager.collabIdentity.name}</strong><AIStatusBadge status={manager.availability} /></span><span className="mt-1 block text-[9px] leading-relaxed text-[#77718f]">{aiCollabRoleLabel(manager.collabIdentity.role)} · routes to specialists, domain workflows, or combines supported results.</span></span>
        <ArrowRight size={15} className="shrink-0 text-[#8d80b3]" />
      </Link> : <AIEmptyState title="No General Manager configured" description="Register the General Manager in the backend catalog." />}

      <div className="flex justify-center py-2"><ArrowDown size={15} className="text-[#b2a8c6]" /></div>
      <TierHeading number="2" title="Domain managers" subtitle="Managers own an end-to-end area. Some coordinate with a model; deterministic workflows keep simple steps in code and reuse existing specialists." />
      <div className="mt-2 grid min-w-0 gap-2 md:grid-cols-3">
        {departmentManagers.length ? departmentManagers.map((agent) => {
          const department = catalog.organization.departments.find((item) => item.managerId === agent.id)
          const assigned = catalog.agents.filter((item) => department?.agentIds.includes(item.id))
          return <Link key={agent.id} to={`/adm/ai-team/agents/${agent.id}`} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-3 transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-sm sm:rounded-3xl sm:p-3.5">
            <div className="flex min-w-0 items-center gap-2"><AIAgentAvatar agent={avatarAgent(agent)} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-extrabold text-[#514786]">{agent.collabIdentity.name}</span><span className="mt-0.5 block truncate text-[8px] font-semibold text-[#9690a4]">{aiCollabRoleLabel(agent.collabIdentity.role)} · {department?.name || agent.department}</span></span><AIStatusBadge status={agent.availability} /></div>
            <p className="mt-2 min-h-[32px] text-[9px] leading-relaxed text-[#77718f]">{agent.summary}</p>
            <div className="mt-2 flex items-center justify-between border-t border-[#f0edf5] pt-2 text-[8px]"><span className="font-semibold text-[#89839a]">Coordinates {assigned.length} specialist{assigned.length === 1 ? "" : "s"}</span><span className="font-bold text-[#514786]">{formatCompact(agent.metrics.calls)} steps</span></div>
          </Link>
        }) : <AIEmptyState title="No department managers" description="Department managers are registered in the backend catalog." />}
      </div>

      <div className="flex justify-center py-2"><ArrowDown size={15} className="text-[#b2a8c6]" /></div>
      <TierHeading number="3" title="Specialists" subtitle="Each specialist has one defined area of work. It does not route requests or delegate to other agents; it performs its task and returns the result." action={<span className="rounded-full bg-[#f1edf8] px-2.5 py-1 text-[8px] font-bold text-[#5e51a8]">{activeSpecialists} active · {specialists.length - activeSpecialists} planned</span>} />
      <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {specialists.map((agent) => {
          const department = catalog.organization.departments.find((item) => item.agentIds.includes(agent.id))
          return <Link key={agent.id} to={`/adm/ai-team/agents/${agent.id}`} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-3 transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-sm sm:rounded-3xl sm:p-3.5">
            <div className="flex min-w-0 items-center gap-2.5"><AIAgentAvatar agent={avatarAgent(agent)} size="sm" /><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5"><strong className="truncate text-[10px] font-extrabold text-[#514786]">{agent.collabIdentity.name}</strong><AIStatusBadge status={agent.availability} /></span><span className="mt-0.5 block truncate text-[8px] font-semibold text-[#9690a4]">{aiCollabRoleLabel(agent.collabIdentity.role)} · {department?.name || agent.department}</span></span><ArrowRight size={12} className="shrink-0 text-[#a29bad] transition group-hover:translate-x-0.5 group-hover:text-[#5e51a8]" /></div>
            <p className="mt-2 min-h-[34px] text-[9px] leading-relaxed text-[#77718f]">{agent.summary}</p>
            <div className="mt-2 flex items-center justify-between border-t border-[#f0edf5] pt-2 text-[8px]"><span className="font-semibold text-[#89839a]">Fixed scope · returns result</span><span className="font-bold text-[#514786]">{formatCompact(agent.metrics.calls)} steps</span></div>
          </Link>
        })}
      </div>

      <div className="mt-4 border-t border-[#f0edf5] pt-4">
        <TierHeading number="—" title="Backend workflows" subtitle="Server routines that validate permissions, load or save data, and invoke a specialist when needed. They do not reason with an LLM." action={<span className="rounded-full bg-[#f1edf8] px-2.5 py-1 text-[8px] font-bold text-[#5e51a8]">{workflowServices.length} services</span>} />
        <div className="mt-2 grid min-w-0 gap-2 md:grid-cols-2 xl:grid-cols-4">
          {workflowServices.map((service) => <Link key={service.id} to={`/adm/ai-team/agents/${service.id}`} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-[#fbfaff] p-3 transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-sm sm:rounded-3xl sm:p-3.5">
            <div className="flex min-w-0 items-center gap-2"><AIAgentAvatar agent={avatarAgent(service)} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-extrabold text-[#514786]">{service.collabIdentity.name}</span><span className="mt-0.5 block truncate text-[8px] font-semibold text-[#9690a4]">{aiCollabRoleLabel(service.collabIdentity.role)} · {service.department} · no model</span></span><ArrowRight size={12} className="shrink-0 text-[#a29bad] transition group-hover:translate-x-0.5 group-hover:text-[#5e51a8]" /></div>
            <p className="mt-2 min-h-[42px] text-[9px] leading-relaxed text-[#77718f]">{service.summary}</p>
            <div className="mt-2 flex items-center justify-between border-t border-[#f0edf5] pt-2 text-[8px]"><span className="font-semibold text-[#89839a]">{service.tools.length} assigned tools</span><span className="font-bold text-[#514786]">{formatCompact(service.metrics.calls)} logged steps</span></div>
          </Link>)}
        </div>
      </div>

      <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#e9e5ef] bg-[#fbfaff] px-3 py-2.5 text-[9px] leading-relaxed text-[#77718f]"><Wrench size={13} className="mt-0.5 shrink-0 text-[#7969b7]" /><span><strong className="text-[#514786]">Tools are capabilities, not agents.</strong> Backend workflows and model agents use permission-scoped tools to read or change platform data. A tool performs an operation; it does not make decisions by itself.</span></div>
    </AIPanel>

    <AIPanel className="mt-4" title="How a request is routed" description="The hierarchy describes responsibility. A route can skip a department when the request already matches one specialist's defined scope.">
      <div className="grid min-w-0 gap-2 md:grid-cols-2 xl:grid-cols-3">
        <RouteCard icon={<Sparkles size={14} />} title="Direct specialist route" path="General Manager → Profile Bio Writer" detail="A focused bio request skips Tier 2. The specialist reads only allowed profile facts and returns a draft for approval. Inbox categorization calls its classifier directly too." state="Live" />
        <RouteCard icon={<Wrench size={14} />} title="Direct account operation" path="General Manager → Creator Account Tools" detail="Clear profile reads, exact edits, and username checks go straight to server tools. The backend enforces account scope and required confirmations." state="Live" />
        <RouteCard icon={<Sparkles size={14} />} title="Direct Plus AI writing" path="Creator AI button → Pitch / Follow-up Writer" detail="The writing action calls one fixed specialist, uses that agent's model and logs its cost. It bypasses the Max Manager and returns copy for review." state="Live · Plus/Max credits" />
        <RouteCard icon={<GitBranch size={14} />} title="Tier 2 account reasoning" path="General Manager → Creator Account Manager → Tools / Bio Writer" detail="Only ambiguous or compound account requests add this model call. The manager interprets the task, then the server runs a scoped operation or calls the bio specialist." state="Live · model call" />
        <RouteCard icon={<Layers3 size={14} />} title="Parallel specialists" path="General Manager → Specialist A + Specialist B" detail="Independent tasks can run together and have their results combined. This route is still planned." state="Planned" />
      </div>
      <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-2.5 text-[9px] leading-relaxed text-emerald-800"><strong>Inbox Classifier example:</strong> it belongs to the Inbox Operations department, but remains a Tier 3 specialist. The categorization workflow calls it directly because it does not need a department manager to decide the steps.</div>
    </AIPanel>

    <section className="mt-5">
      <div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="text-sm font-extrabold text-[#2f2b54]">Department ownership</h3><p className="mt-1 text-[10px] text-[#89839a]">Departments group specialists, tools, and execution history; only some need a separate manager.</p></div><span className="inline-flex items-center gap-1.5 rounded-full border border-[#e9e5ef] bg-white px-2.5 py-1.5 text-[8px] font-semibold text-[#77718f]"><Bot size={11} className="text-[#7969b7]" /> {catalog.organization.departments.length} departments</span></div>
      <div className="mt-3 grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {catalog.organization.departments.map((department) => {
          const departmentManager = department.managerId ? catalog.agents.find((agent) => agent.id === department.managerId) : undefined
          const departmentSpecialists = catalog.agents.filter((agent) => department.agentIds.includes(agent.id))
          const activeMembers = [departmentManager, ...departmentSpecialists].filter((agent) => agent?.availability === "Active").length
          const recorded = [departmentManager, ...departmentSpecialists].reduce((sum, agent) => sum + (agent?.metrics.calls || 0), 0)
          return <Link key={department.id} to={`/adm/ai-team/organization/${department.id}`} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-4 transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-md sm:rounded-3xl">
            <div className="flex min-w-0 items-center gap-2.5">{departmentManager ? <AIAgentAvatar agent={avatarAgent(departmentManager)} size="sm" /> : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f1edf8] text-[#7969b7]"><GitBranch size={15} /></span>}<div className="min-w-0 flex-1"><p className="text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">{departmentManager ? `${departmentManager.collabIdentity.name} · ${aiCollabRoleLabel(departmentManager.collabIdentity.role)}` : "Direct specialist routes"}</p><h4 className="mt-0.5 truncate text-[11px] font-extrabold text-[#2f2b54]">{department.name}</h4></div><AIStatusBadge status={department.availability} /><ArrowRight size={14} className="text-[#a29bad] transition group-hover:translate-x-0.5 group-hover:text-[#5e51a8]" /></div>
            <p className="mt-3 min-h-[34px] text-[9px] leading-relaxed text-[#77718f]">{department.summary}</p>
            <div className="mt-3 flex items-center justify-between border-t border-[#f0edf5] pt-3 text-[9px]"><span className="font-semibold text-[#89839a]">{departmentSpecialists.length} specialists · {activeMembers} live</span><span className="font-bold text-[#514786]">{formatCompact(recorded)} real steps</span></div>
          </Link>
        })}
      </div>
    </section>
  </>
}

function TierHeading({ number, title, subtitle, action }: { number: string; title: string; subtitle: string; action?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#5e51a8] text-[9px] font-extrabold text-white">{number}</span><div className="min-w-0 flex-1"><h3 className="text-[10px] font-extrabold uppercase tracking-wide text-[#514786]">{title}</h3><p className="mt-0.5 text-[9px] leading-relaxed text-[#89839a]">{subtitle}</p></div>{action}</div>
}

function RouteCard({ icon, title, path, detail, state }: { icon: React.ReactNode; title: string; path: string; detail: string; state: string }) {
  return <div className="min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-3"><div className="flex items-center gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#f1edf8] text-[#7969b7]">{icon}</span><h4 className="text-[10px] font-extrabold text-[#514786]">{title}</h4></div><p className="mt-2 rounded-lg bg-[#fbfaff] px-2 py-1.5 text-[8px] font-bold text-[#66558f]">{path}</p><p className="mt-2 min-h-[38px] text-[9px] leading-relaxed text-[#77718f]">{detail}</p><span className="mt-2 inline-flex rounded-full bg-[#f1edf8] px-2 py-1 text-[8px] font-bold text-[#75669f]">{state}</span></div>
}
