import { ArrowRight, Boxes, BrainCircuit, Database, GitBranch, Layers3, Search, Sparkles, Wrench } from "lucide-react"
import { Link } from "react-router-dom"
import { AIAgentAvatar, AIEmptyState, AIPanel, AIPageHeader, AIRequestError, AIStatusBadge, AILoadingState, formatCompact } from "../../../components/admin/ai-team/AITeamUI"
import { useAiTeamAdminCatalog, avatarAgent } from "./useAiTeamAdmin"

export default function AIOrganization() {
  const { catalog, loading, error, reload } = useAiTeamAdminCatalog()
  if (loading) return <><AIPageHeader eyebrow="Runtime architecture" title="Organization" description="The deployed LLM-first Hub and its shared execution components." /><AILoadingState /></>
  if (error || !catalog) return <><AIPageHeader eyebrow="Runtime architecture" title="Organization" description="The deployed LLM-first Hub and its shared execution components." /><AIRequestError message={error || "AI Studio catalog is unavailable."} onRetry={() => void reload()} /></>

  const hub = catalog.agents.find((agent) => agent.id === "general-manager")
  const specialists = catalog.agents.filter((agent) => agent.kind === "Specialist")
  const services = catalog.agents.filter((agent) => agent.kind === "Workflow Service")
  const workflows = catalog.automations.filter((automation) => automation.availability === "Active")
  const onDemand = specialists.filter((agent) => agent.availability === "Active")

  return <>
    <AIPageHeader eyebrow="Runtime architecture" title="Organization" description="The Responses Hub is the conversation orchestrator. Registry capabilities connect it to secured handlers and existing workflow services." action={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#f1edf8] px-3 py-2 text-[10px] font-bold text-[#5e51a8]"><BrainCircuit size={13} /> llm-first-v1</span>} />

    <div className="grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(300px,.85fr)]">
      <AIPanel title="Conversation and execution path" description="Specialists are optional capabilities. The Hub decides whether a turn needs a direct answer, a capability, or a multi-step workflow.">
        <div className="rounded-2xl border border-[#d9d1eb] bg-gradient-to-r from-[#f7f3fc] to-[#fff8fd] p-3.5 sm:p-4">
          <div className="flex items-center gap-3">{hub ? <AIAgentAvatar agent={avatarAgent(hub)} size="md" /> : <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#5e51a8] text-white"><BrainCircuit size={19} /></span>}<div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-xs font-extrabold text-[#514786]">Creator ↔ Responses Hub</h3><AIStatusBadge status={hub?.availability || "Active"} /></div><p className="mt-1 text-[9px] leading-relaxed text-[#77718f]">Primary conversational intelligence · interprets messages, discovers registered capabilities, reads receipts, and writes the final response.</p></div><Link to="/adm/ai-team/agents/general-manager" className="inline-flex shrink-0 items-center gap-1 text-[9px] font-bold text-[#5e51a8]">Hub details <ArrowRight size={11} /></Link></div>
        </div>
        <div className="my-2 flex justify-center text-[#a79db9]"><ArrowRight size={15} /></div>
        <div className="grid gap-2 sm:grid-cols-2">
          <ArchitectureNode icon={<Layers3 size={15} />} title="Context Engine" detail="Recent conversation, summary, persistent memory, retrieved knowledge, operational state, and structured result references are kept as distinct inputs." />
          <ArchitectureNode icon={<Boxes size={15} />} title="Capability Registry" detail="Server-owned capability definitions and deferred schemas are discovered through Responses API tool_search. Permissions stay in the backend." />
          <ArchitectureNode icon={<GitBranch size={15} />} title="Workflow Engine" detail="Validates registered transitions, evidence, task state, idempotency, confirmations, and stops at input or approval boundaries." />
          <ArchitectureNode icon={<Wrench size={15} />} title="Adapters, handlers, tools" detail="Existing domain services perform reads and writes. Their structured receipts return to the Hub for interpretation and completion." />
        </div>
      </AIPanel>

      <AIPanel title="Context and retrieval" description="The runtime uses shared persistence and retrieval services; vector readiness is checked against infrastructure at runtime.">
        <div className="space-y-2">
          <ArchitectureNode icon={<Database size={15} />} title="MongoDB Atlas" detail="Conversation history, checkpoints, structured tool results, executions, and application records." />
          <ArchitectureNode icon={<Search size={15} />} title="RAG and Atlas Vector Search" detail="Published platform knowledge and eligible brand or inbox metadata. Inbox retrieval remains scoped by account consent and permissions; textual fallback remains available." />
          <ArchitectureNode icon={<Sparkles size={15} />} title="Voyage Embeddings" detail="Embeddings support semantic retrieval when provider configuration, compatible vectors, and Atlas indexes are available." />
        </div>
        <p className="mt-3 rounded-xl border border-[#eeeaf4] bg-[#fbfaff] px-3 py-2.5 text-[8px] leading-relaxed text-[#89839a]">This view describes connected code paths. Live provider or index health is not inferred from catalog presence; inspect a traced execution for request-level evidence.</p>
      </AIPanel>
    </div>

    <div className="mt-3 grid gap-3 xl:grid-cols-2">
      <AIPanel title={`Specialists available on demand · ${onDemand.length}`} description="These specialists do not form mandatory routing tiers. A capability invokes them when the Hub selects work that needs their domain expertise." action={<Link to="/adm/ai-team/agents" className="text-[9px] font-bold text-[#5e51a8] hover:underline">All agents</Link>}>
        {onDemand.length ? <div className="grid gap-2 sm:grid-cols-2">{onDemand.map((agent) => <Link key={agent.id} to={`/adm/ai-team/agents/${agent.id}`} className="flex min-w-0 items-center gap-2 rounded-xl border border-[#eeeaf4] bg-white p-2.5 hover:border-[#cfc4e4]"><AIAgentAvatar agent={avatarAgent(agent)} size="sm" /><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-[#514786]">{agent.collabIdentity.name}</span><span className="mt-0.5 block truncate text-[8px] text-[#89839a]">{agent.department} · {agent.model}</span></span><span className="text-[8px] text-[#9690a4]">{formatCompact(agent.metrics.calls)} calls</span></Link>)}</div> : <AIEmptyState title="No active specialists in catalog" description="The capability catalog remains authoritative." />}
      </AIPanel>
      <AIPanel title="Backend services and independent workflows" description="These services remain functional infrastructure. Their existence does not imply a conversational hierarchy or that a worker is currently running." action={<Link to="/adm/ai-team/automations" className="text-[9px] font-bold text-[#5e51a8] hover:underline">View automations</Link>}>
        <div className="grid gap-2 sm:grid-cols-2">{services.slice(0, 6).map((service) => <Link key={service.id} to={`/adm/ai-team/agents/${service.id}`} className="rounded-xl border border-[#eeeaf4] bg-white p-2.5 hover:border-[#cfc4e4]"><p className="truncate text-[9px] font-bold text-[#514786]">{service.collabIdentity.name}</p><p className="mt-1 line-clamp-2 text-[8px] leading-relaxed text-[#89839a]">{service.summary}</p><span className="mt-2 inline-flex"><AIStatusBadge status={service.availability} /></span></Link>)}</div>
        <div className="mt-3 flex flex-wrap gap-1.5">{workflows.slice(0, 10).map((workflow) => <Link key={workflow.id} to="/adm/ai-team/automations" className="rounded-lg border border-[#e9e5ef] bg-[#faf9fc] px-2 py-1.5 text-[8px] font-semibold text-[#66558f]">{workflow.name}</Link>)}</div>
      </AIPanel>
    </div>
  </>
}

function ArchitectureNode({ icon, title, detail }: { icon: React.ReactNode; title: string; detail: string }) {
  return <div className="flex min-w-0 items-start gap-2.5 rounded-xl border border-[#eeeaf4] bg-white p-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#f1edf8] text-[#67599a]">{icon}</span><div className="min-w-0"><h3 className="text-[9px] font-extrabold text-[#514786]">{title}</h3><p className="mt-1 text-[8px] leading-relaxed text-[#89839a]">{detail}</p></div></div>
}
