import { useCallback, useEffect, useState } from "react"
import { Link, useLocation, useParams } from "react-router-dom"
import { BookOpen, Check, GraduationCap, Search, Settings2, Sparkles, Users, X } from "lucide-react"
import { AIPanel, AIPageHeader, AIEmptyState, AILoadingState, AIRequestError, AIMetricCard } from "../../../components/admin/ai-team/AITeamUI"
import { createLearningExample, getLearningAgents, getLearningCreators, getLearningExamples, getLearningFeedback, getLearningFeedbackDetail, getLearningOverview, getLearningPolicy, reviewLearningFeedback, updateAdminCreatorMemory, updateLearningExample, updateLearningPolicy } from "../../../lib/api"

const inputClass = "h-9 rounded-xl border border-[#e6e1ed] bg-white px-3 text-[11px] text-[#443c60] outline-none focus:border-[#9583c4]"
const buttonClass = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-xl bg-[#5e51a8] px-3 text-[10px] font-bold text-white disabled:opacity-50"
const dateLabel = (value: string) => new Date(value).toLocaleString()
const CORE_PREFERENCE_CATALOG: Record<string, Array<{ key: string; label: string; aliases: string[]; definedKey?: string }>> = {
  "pitch-writer": [
    { key: "tone", label: "Tone", aliases: ["tone", "writing_tone", "pitch_tone"], definedKey: "tone" },
    { key: "length", label: "Length", aliases: ["length", "writing_length", "pitch_length"], definedKey: "length" },
    { key: "language", label: "Language", aliases: ["language", "content_language", "pitch_language"], definedKey: "language" },
    { key: "format", label: "Format", aliases: ["format", "writing_format", "pitch_format"], definedKey: "format" },
    { key: "emoji", label: "Emojis", aliases: ["emoji", "emojis", "emoji_preference"], definedKey: "emoji" },
    { key: "writing_style", label: "Writing style", aliases: ["writing_style", "style", "pitch_style"] },
    { key: "emotional_style", label: "Emotional style", aliases: ["emotional_style", "style_emotional", "emotional_tone"] },
    { key: "commercial_objective", label: "Commercial objective", aliases: ["commercial_objective", "commercial_goal", "objective", "goal"], definedKey: "commercialObjective" },
  ],
}

export default function AILearningCenter() {
  const { section = "overview", agentId = "pitch-writer", agentSection = "overview" } = useParams()
  const location = useLocation()
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [search, setSearch] = useState("")
  const [filters, setFilters] = useState({ agentId: "", creatorId: "", evaluatorId: "", outcome: "", kind: "", evaluatorRole: "", model: "", language: "", niche: "", from: "", to: "" })
  const [preferenceFilters, setPreferenceFilters] = useState({ search: "", category: "", source: "", status: "" })
  const [detail, setDetail] = useState<any>(null)
  const [policy, setPolicy] = useState<any>(null)
  const [expandedAgentId, setExpandedAgentId] = useState("")
  const [expandedAgentData, setExpandedAgentData] = useState<any>(null)
  const [expandedAgentLoading, setExpandedAgentLoading] = useState(false)
  const [draft, setDraft] = useState({ kind: "contextual", content: "", niche: "", objective: "", language: "", explanation: "", anonymized: false })

  const reload = useCallback(async () => {
    setLoading(true); setError("")
    try {
      if (section === "agents" && location.pathname.includes("/agents/")) {
        const results = await Promise.all([getLearningPolicy(agentId), getLearningFeedback(new URLSearchParams({ agentId }).toString()), getLearningExamples(new URLSearchParams({ agentId }).toString()), getLearningCreators("", agentId)])
        setPolicy(results[0].policy); setData({ feedback: results[1].feedback, examples: results[2].examples, policy: results[0].policy, creators: results[3].creators })
      } else if (section === "overview") setData(await getLearningOverview())
      else if (section === "agents") setData(await getLearningAgents())
      else if (section === "feedback") {
        const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value))
        setData(await getLearningFeedback(params.toString()))
      } else if (section === "examples") setData(await getLearningExamples(new URLSearchParams({ ...(filters.agentId ? { agentId: filters.agentId } : {}), ...(filters.kind ? { kind: filters.kind } : {}) }).toString()))
      else if (section === "creators") {
        const [creatorResult, agentResult] = await Promise.all([getLearningCreators(search, filters.agentId || "pitch-writer"), getLearningAgents()])
        setData({ ...creatorResult, agents: agentResult.agents })
      }
      else if (section === "settings") { const result = await getLearningPolicy("global"); setPolicy(result.policy); setData(result) }
    } catch (cause: any) { setError(cause?.message || "Could not load Learning Center data") }
    finally { setLoading(false) }
  }, [section, agentId, agentSection, filters, search, location.pathname])
  useEffect(() => { void reload() }, [reload])

  const title = section === "overview" ? "Learning Overview" : section === "agents" ? (location.pathname.split("/").length > 5 ? "Agent Learning" : "Learning Agents") : section === "creators" ? "Learning Creators" : section === "feedback" ? "Learning Feedback" : section === "examples" ? "Professional Examples" : "Learning Settings"
  const isAgentDetail = section === "agents" && location.pathname.includes("/agents/")
  const pathBase = `/adm/ai-team/learning/agents/${agentId}`

  async function savePolicy() {
    if (!policy) return
    setNotice("")
    try { const result = await updateLearningPolicy(section === "settings" ? "global" : agentId, policy); setPolicy(result.policy); setNotice("Learning policy saved with a new version."); await reload() }
    catch (cause: any) { setNotice(cause?.message || "Could not save policy") }
  }
  async function saveExampleStatus(id: string, status: string) {
    try { await updateLearningExample(id, { status }); setNotice(`Example ${status}.`); await reload() }
    catch (cause: any) { setNotice(cause?.message || "Could not update example") }
  }
  async function toggleAgentOverview(id: string) {
    if (expandedAgentId === id) { setExpandedAgentId(""); setExpandedAgentData(null); return }
    setExpandedAgentId(id); setExpandedAgentLoading(true); setExpandedAgentData(null)
    try {
      const [overview, feedback, examples, policyResult] = await Promise.all([
        getLearningOverview(id),
        getLearningFeedback(new URLSearchParams({ agentId: id }).toString()),
        getLearningExamples(new URLSearchParams({ agentId: id }).toString()),
        getLearningPolicy(id),
      ])
      setExpandedAgentData({ overview, feedback: feedback.feedback || [], examples: examples.examples || [], policy: policyResult.policy })
    } catch (cause: any) { setNotice(cause?.message || "Could not load this agent overview") }
    finally { setExpandedAgentLoading(false) }
  }

  return <div>
    <AIPageHeader eyebrow="AI Studio · supervised learning" title={title} description={isAgentDetail ? `Learning records and settings for ${agentId}. The current pilot enables Learning for Draft / Pitch Writer only.` : "A workspace wide view across the official agent catalog. Learning can expand to other agents; today Draft / Pitch Writer is the only active pilot."} action={<span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[9px] font-bold text-violet-700"><GraduationCap size={12} /> {data?.enabledAgents ?? 1} active agent{(data?.enabledAgents ?? 1) === 1 ? "" : "s"}</span>} />
    <nav className="mb-4 flex flex-wrap gap-1 rounded-2xl border border-[#ebe7f2] bg-white p-1.5">{[["Overview", ""], ["Agents", "/agents"], ["Creators", "/creators"], ["Feedback", "/feedback"], ["Examples", "/examples"], ["Settings", "/settings"]].map(([label, path]) => <Link key={label} to={`/adm/ai-team/learning${path}`} className={`rounded-xl px-3 py-2 text-[10px] font-bold ${section === (path ? path.slice(1) : "overview") ? "bg-[#f1edf8] text-[#514786]" : "text-[#77718f] hover:bg-[#faf9fc]"}`}>{label}</Link>)}</nav>
    {loading ? <AILoadingState label="Loading Learning records" /> : error ? <AIRequestError message={error} onRetry={() => void reload()} /> : <>
      {notice && <div role="status" className="mb-3 rounded-xl border border-violet-200 bg-violet-50 p-3 text-[10px] text-violet-800">{notice}</div>}
      {section === "overview" && <div className="space-y-4">
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-[10px] leading-relaxed text-violet-900"><strong>Workspace wide view.</strong> Counts combine Learning records across the official agent catalog. Today Draft / Pitch Writer is the only active pilot. {data?.demoData?.participants ? `Development demo: ${data.demoData.participants} creators, ${data.demoData.generations} generations, ${data.demoData.feedback} feedback records, and ${data.demoData.examples} examples. ` : ""}Pilot accounts are enabled by an admin; shared feedback and examples still need each creator’s separate permission ({data?.consentedParticipants ?? 0} currently authorized for shared Learning).</div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Pilot accounts", data?.participants ?? 0, "Admin-enabled accounts; creator permission is separate", Users], ["Agent generations", data?.generations ?? 0, "Successful or partial runs by catalog agents", Sparkles], ["Positive feedback", data?.positive ?? 0, "Human content evaluations marked helpful", Check], ["Negative feedback", data?.negative ?? 0, "Human content evaluations marked not helpful", X]].map(([label, value, description, icon]: any) => <AIMetricCard key={label} label={label} value={String(value)} detail={description} icon={icon} />)}</div>
        {!!data?.demoData?.participants && <AIPanel title="Development demonstration · simulated records" description="This seed-only summary is separate from workspace totals. Tokens and cost are synthetic review values; no provider call or AI Credits ledger entry was made."><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{[["Creators", data.demoData.participants], ["Generations", data.demoData.generations], ["Positive ratings", data.demoData.positive], ["Negative ratings", data.demoData.negative], ["Not evaluated", data.demoData.notEvaluated], ["Tokens (simulated)", data.demoData.tokens], ["Cost (simulated)", `$${Number(data.demoData.estimatedCostUsd || 0).toFixed(6)}`], ["Published examples", data.demoData.examples]].map(([label, value]: any) => <div key={label} className="rounded-lg bg-[#faf9fc] p-3"><div className="text-[8px] uppercase text-slate-500">{label}</div><strong className="mt-1 block text-sm">{value}</strong></div>)}</div><div className="mt-3 max-h-52 space-y-1 overflow-auto">{data.demoData.history.map((row: any) => <div key={row.date} className="grid grid-cols-5 gap-2 border-b border-slate-100 py-1.5 text-[8px]"><strong>{row.date}</strong><span>+{row.positive} / −{row.negative}</span><span>{row.tokens} tokens</span><span>${Number(row.estimatedCostUsd || 0).toFixed(6)}</span><span>0 credits</span></div>)}</div></AIPanel>}
        <div className="grid gap-4 lg:grid-cols-2"><AIPanel title="Approval" description="No denominator is shown as a percentage when there are no content ratings."><div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-[#faf9fc] p-3"><div className="text-[9px] text-slate-500">Simple approval</div><strong className="text-lg">{data?.approvalRate == null ? "No data" : `${(data.approvalRate * 100).toFixed(1)}%`}</strong></div><div className="rounded-xl bg-[#faf9fc] p-3"><div className="text-[9px] text-slate-500">Weighted approval</div><strong className="text-lg">{data?.weightedApprovalRate == null ? "No data" : `${(data.weightedApprovalRate * 100).toFixed(1)}%`}</strong></div><p className="col-span-2 text-[9px] text-slate-500">{data?.notEvaluated ?? 0} generations have no content evaluation. Satisfaction is not a commercial outcome.</p></div></AIPanel>
          <AIPanel title="History" description="Recorded daily feedback and associated token/credit fields.">{data?.history?.length ? <div className="max-h-64 space-y-2 overflow-auto">{data.history.map((row: any) => <div key={row.date} className="grid grid-cols-5 gap-2 border-b border-slate-100 py-2 text-[9px]"><strong>{row.date}</strong><span>+{row.positive}</span><span>−{row.negative}</span><span>{row.tokens} tokens</span><span>{row.credits} credits</span></div>)}</div> : <AIEmptyState title="No history available" description="Daily trends appear after feedback is recorded." />}</AIPanel></div>
      </div>}
      {section === "agents" && !location.pathname.includes("/agents/") && <AIPanel title="Official agent catalog" description="Select an agent to expand its Learning overview here. Use Open agent details for its feedback, examples, personalization, and settings. Agent names come from the official AI Studio catalog.">
        <div className="mb-3 flex gap-2"><Search size={15} className="mt-2 text-slate-400" /><input className={`${inputClass} flex-1`} placeholder="Search agents" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
        <div className="space-y-2">{(data?.agents || []).filter((agent: any) => `${agent.id} ${agent.name} ${agent.department}`.toLowerCase().includes(search.toLowerCase())).map((agent: any) => <article key={agent.id} className="overflow-hidden rounded-xl border border-[#eeeaf4]">
          <button type="button" aria-expanded={expandedAgentId === agent.id} onClick={() => void toggleAgentOverview(agent.id)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-[#fbfaff]">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-violet-50 text-violet-700"><GraduationCap size={15} /></span>
            <span className="flex-1"><strong className="block text-xs">{agent.name}</strong><small className="text-slate-500">{agent.department} · {agent.id}</small></span>
            <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${agent.enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{agent.enabled ? "Learning active" : "Learning disabled"}</span>
            <span className="text-[10px] font-bold text-[#5e51a8]">{expandedAgentId === agent.id ? "Close overview" : "View overview"}</span>
          </button>
          {expandedAgentId === agent.id && <div className="border-t border-[#eeeaf4] bg-[#fcfbfe] p-3">
            {expandedAgentLoading ? <AILoadingState label={`Loading ${agent.name} overview`} /> : expandedAgentData ? <>
              <div className="mb-3 flex items-center justify-between gap-2"><p className="text-[10px] text-slate-600">Overview for <strong>{agent.name}</strong>. Learning status: {expandedAgentData.policy?.enabled ? "active" : "disabled"}. {expandedAgentData.overview?.demoData?.generations ? "DEMO DATA is included below and excluded from runtime Learning." : ""}</p><Link className={`${buttonClass} shrink-0`} to={`/adm/ai-team/learning/agents/${agent.id}`}>Open agent details</Link></div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <AIMetricCard label="Generations" value={String(expandedAgentData.overview?.generations ?? 0)} detail="Successful or partial agent runs" icon={Sparkles} />
                <AIMetricCard label="Positive feedback" value={String(expandedAgentData.overview?.positive ?? 0)} detail="Human ratings marked helpful" icon={Check} />
                <AIMetricCard label="Negative feedback" value={String(expandedAgentData.overview?.negative ?? 0)} detail="Human ratings marked not helpful" icon={X} />
                <AIMetricCard label="Published examples" value={String(expandedAgentData.overview?.publishedExamples ?? 0)} detail={`${expandedAgentData.examples.length} total examples across statuses`} icon={BookOpen} />
              </div>
              <div className="mt-2 rounded-lg bg-white px-3 py-2 text-[9px] text-slate-600">{expandedAgentData.overview?.notEvaluated ?? 0} generations have no content rating · policy v{expandedAgentData.policy?.policyVersion || 1}</div>
            </> : <AIEmptyState title="No overview data" description="This agent does not have Learning records yet. Its catalog entry is available, but the pilot currently enables Learning only for Draft / Pitch Writer." />}
          </div>}
        </article>)}</div>
      </AIPanel>}
      {section === "agents" && location.pathname.includes("/agents/") && <><div className="mb-3 flex flex-wrap gap-2">{["overview", "feedback", "examples", "personalization", "settings"].map((tab) => <Link key={tab} to={`${pathBase}/${tab}`} className={`rounded-lg px-3 py-2 text-[10px] font-bold ${agentSection === tab ? "bg-[#5e51a8] text-white" : "border border-slate-200 text-slate-600"}`}>{tab}</Link>)}</div>{agentSection === "settings" ? <PolicyEditor policy={policy} setPolicy={setPolicy} onSave={() => void savePolicy()} /> : agentSection === "personalization" ? <AIPanel title="Creator preferences" description="Private pilot preferences are isolated by creator and agent.">{data?.creators?.length ? data.creators.map((creator: any) => <div key={creator.id} className="mb-3 rounded-xl border border-slate-200 p-3"><strong className="text-xs">{creator.name}</strong><div className="mt-2 grid gap-2 md:grid-cols-2">{creator.preferences.map((memory: any) => <PreferenceRecord key={memory.id} creator={creator} memory={memory} label={preferenceLabel(memory.key)} agentId={agentId} reload={reload} />)}</div>{!creator.preferences.length && <p className="mt-2 text-[9px] text-slate-400">No preferences stored for this agent.</p>}</div>) : <AIEmptyState title="No participating creators" description="No Draft pilot accounts are currently enrolled." />}</AIPanel> : agentSection === "examples" ? <ExampleList examples={data?.examples || []} onStatus={saveExampleStatus} onEdit={async (item: any) => { const content = window.prompt("Edit example content", item.content); if (content !== null && content.trim()) { await updateLearningExample(item.id, { content }); await reload() } }} /> : agentSection === "overview" ? <div>{(data?.feedback || []).some((row: any) => row.isDemo) && <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[9px] text-amber-900">DEMO DATA: these records are isolated fixtures and excluded from runtime Learning retrieval.</div>}<div className="grid gap-3 md:grid-cols-3"><AIMetricCard label="Feedback rows" value={String(data?.feedback?.length || 0)} detail="Persisted feedback for this agent" icon={Sparkles} /><AIMetricCard label="Examples" value={String(data?.examples?.length || 0)} detail="Draft, approved, published, or archived" icon={BookOpen} /><AIMetricCard label="Policy" value={`v${policy?.policyVersion || 1}`} detail={policy?.enabled ? "Learning enabled" : "Learning disabled"} icon={Settings2} /></div></div> : <FeedbackList rows={data?.feedback || []} onOpen={(id: string) => void getLearningFeedbackDetail(id).then((value) => setDetail(value.feedback))} />}</>}
      {section === "feedback" && <AIPanel title="Feedback: human evaluations" description="A feedback record is a person’s evaluation of generated content (helpful or not helpful). Timeouts and other technical errors are separate and are not counted as content feedback. Open a row to inspect the request and exact pitch when creator permission allows it."><FilterForm filters={filters} setFilters={setFilters} showKind /><FeedbackList rows={data?.feedback || []} onOpen={(id: string) => void getLearningFeedbackDetail(id).then((value) => setDetail(value.feedback))} /></AIPanel>}
      {section === "creators" && <AIPanel title="Creator Learning details" description="Each creator is shown in three separate views: profile context already stored on the account, core preferences known to the selected agent, and dynamically discovered preference keys. Profile fields are read only and are not copied into learned memory.">
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <input className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search creators" />
          <input className={inputClass} value={preferenceFilters.search} onChange={(event) => setPreferenceFilters({ ...preferenceFilters, search: event.target.value })} placeholder="Search preference names or values" />
          <select className={inputClass} value={filters.agentId || "pitch-writer"} onChange={(event) => setFilters({ ...filters, agentId: event.target.value })}><option value="pitch-writer">Draft · Pitch Writer</option>{(data?.agents || []).filter((agent: any) => agent.id !== "pitch-writer").map((agent: any) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select>
          <select className={inputClass} value={preferenceFilters.category} onChange={(event) => setPreferenceFilters({ ...preferenceFilters, category: event.target.value })}><option value="">All categories</option>{["creator_preference", "representation", "communication", "business_rule", "goal", "other"].map((item) => <option key={item} value={item}>{item.replaceAll("_", " ")}</option>)}</select>
          <select className={inputClass} value={preferenceFilters.source} onChange={(event) => setPreferenceFilters({ ...preferenceFilters, source: event.target.value })}><option value="">All sources</option><option value="explicit">Explicit</option><option value="inferred">Inferred</option><option value="admin">Administrative</option><option value="observed">Observed</option><option value="legacy">Legacy / unknown</option></select>
          <select className={inputClass} value={preferenceFilters.status} onChange={(event) => setPreferenceFilters({ ...preferenceFilters, status: event.target.value })}><option value="">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option><option value="forgotten">Forgotten</option></select>
        </div>
        {data?.creators?.length ? <div className="space-y-3">{data.creators.map((creator: any) => <CreatorLearningDetail key={creator.id} creator={creator} agentId={filters.agentId || "pitch-writer"} preferenceFilters={preferenceFilters} reload={reload} onOpenFeedback={(id: string) => void getLearningFeedbackDetail(id).then((value) => setDetail(value.feedback))} />)}</div> : <AIEmptyState title="No pilot creators found" description="No creators match this search and agent." />}
      </AIPanel>}
      {section === "examples" && <div className="space-y-4"><AIPanel title="Add professional example" description="Examples are carefully reviewed pitch samples used to guide future writing. Positive examples show what worked; negative examples include what to avoid; contextual examples provide situation-specific guidance. New examples stay drafts until an administrator approves and publishes them."><div className="grid gap-2 md:grid-cols-3"><select className={inputClass} value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value })}><option value="positive">Positive</option><option value="negative">Negative</option><option value="contextual">Contextual</option></select><input className={inputClass} placeholder="Niche" value={draft.niche} onChange={(event) => setDraft({ ...draft, niche: event.target.value })} /><input className={inputClass} placeholder="Language" value={draft.language} onChange={(event) => setDraft({ ...draft, language: event.target.value })} /></div><textarea className="mt-2 min-h-28 w-full rounded-xl border border-slate-200 p-3 text-xs" placeholder="Example content with direct identifiers removed" value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} /><textarea className="mt-2 min-h-16 w-full rounded-xl border border-slate-200 p-3 text-xs" placeholder="Professional explanation" value={draft.explanation} onChange={(event) => setDraft({ ...draft, explanation: event.target.value })} /><label className="mt-2 flex items-start gap-2 text-[9px] text-slate-600"><input type="checkbox" checked={draft.anonymized} onChange={(event) => setDraft({ ...draft, anonymized: event.target.checked })} />I reviewed this example and removed direct personal identifiers.</label><button className={`${buttonClass} mt-2`} disabled={!draft.anonymized || !draft.content.trim()} onClick={async () => { try { await createLearningExample({ agentId: filters.agentId || "pitch-writer", ...draft }); setDraft({ ...draft, content: "" }); setNotice("Draft example created."); await reload() } catch (cause: any) { setNotice(cause?.message || "Could not create example") } }}>Save draft example</button></AIPanel><ExampleList examples={data?.examples || []} onStatus={saveExampleStatus} onEdit={async (item: any) => { const content = window.prompt("Edit example content", item.content); if (content !== null && content.trim()) { await updateLearningExample(item.id, { content }); await reload() } }} /></div>}
      {section === "settings" && <PolicyEditor policy={policy} setPolicy={setPolicy} onSave={() => void savePolicy()} />}
    </>}
    {detail && <FeedbackModal feedback={detail} onClose={() => setDetail(null)} onReview={async (note: string) => { await reviewLearningFeedback(detail.id, note); setDetail(null); setNotice("Feedback review saved."); await reload() }} onExample={async () => { await createLearningExample({ agentId: detail.agentId, kind: detail.outcome, sourceFeedbackId: detail.id, explanation: detail.reviewNote || "Review this pitch before publication." }); setDetail(null); setNotice("An anonymized draft example was created for review."); await reload() }} />}
  </div>
}

function PolicyEditor({ policy, setPolicy, onSave }: any) {
  if (!policy) return <AIEmptyState title="Policy unavailable" description="No policy data could be loaded." />
  const fields = [["creatorWeight", "Creator weight", 0, 20], ["professionalWeight", "Talent Manager weight", 0, 20], ["adminWeight", "Admin / AI Reviewer weight", 0, 20], ["minEvidence", "Minimum evidence", 1, 100], ["minDistinctEvaluators", "Minimum distinct evaluators", 1, 20], ["maxExamples", "Examples per generation", 0, 3], ["maxContextTokens", "Additional context token budget", 0, 600]] as const
  return <AIPanel title={`${policy.agentId === "global" ? "Global" : "Agent"} policy · v${policy.policyVersion}`} description="These controls configure Learning storage and retrieval budgets. They do not add model calls in this stage."><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{fields.map(([key, label, min, max]) => <label key={key} className="text-[10px] font-bold text-slate-600">{label}<input type="number" min={min} max={max} className={`${inputClass} mt-1 block w-full`} value={policy[key] ?? ""} onChange={(event) => setPolicy({ ...policy, [key]: Number(event.target.value) })} /></label>)}</div>{policy.agentId !== "global" && <label className="mt-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={policy.enabled === true} disabled={policy.agentId !== "pitch-writer"} onChange={(event) => setPolicy({ ...policy, enabled: event.target.checked })} />Learning enabled for this agent</label>}<button className={`${buttonClass} mt-4`} onClick={onSave}><Settings2 size={13} /> Save versioned policy</button><div className="mt-4"><strong className="text-[10px]">Policy history</strong>{policy.policyHistory?.length ? policy.policyHistory.slice().reverse().map((item: any, index: number) => <div key={index} className="mt-2 rounded-lg bg-slate-50 p-2 text-[9px]">v{item.version} · {dateLabel(item.changedAt || item.at)} · creator {item.creatorWeight} / talent {item.professionalWeight} / admin {item.adminWeight}</div>) : <p className="mt-1 text-[9px] text-slate-400">No policy changes recorded.</p>}</div></AIPanel>
}

function FilterForm({ filters, setFilters, showKind = false }: any) {
  return <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{[["agentId", "Agent ID"], ["creatorId", "Creator ID"], ["evaluatorId", "Evaluator ID"], ["outcome", "Rating"], ["evaluatorRole", "Evaluator role"], ["model", "Model"], ["language", "Language"], ["niche", "Niche"], ["from", "From (ISO date)"], ["to", "To (ISO date)"], ...(showKind ? [["kind", "Feedback type"]] : [])].map(([key, label]: any) => <input key={key} className={inputClass} placeholder={label} value={filters[key]} onChange={(event) => setFilters({ ...filters, [key]: event.target.value })} />)}</div>
}

function FeedbackList({ rows, onOpen }: any) {
  return rows.length ? <div className="divide-y divide-slate-100">{rows.map((row: any) => <button key={row.id} onClick={() => onOpen(row.id)} className="flex w-full flex-wrap items-center gap-2 py-3 text-left"><span className="min-w-0 flex-1"><strong className="block text-[10px]">{row.creator} {row.isDemo && <span className="ml-1 rounded bg-amber-100 px-1 text-[8px] text-amber-800">DEMO</span>}</strong><small className="text-[9px] text-slate-500">{row.agentId} · {row.evaluatorRole} · {row.model || "model unavailable"} · {dateLabel(row.createdAt)}</small></span><span className="rounded-lg bg-slate-100 px-2 py-1 text-[9px]">{row.kind}</span><span className="rounded-lg bg-violet-50 px-2 py-1 text-[9px]">{row.outcome} · {row.weight}x</span></button>)}</div> : <AIEmptyState title="No feedback records" description="No persisted evaluations match these filters." />
}

function FeedbackModal({ feedback, onClose, onReview, onExample }: any) {
  const [note, setNote] = useState(feedback.reviewNote || "")
  return <div className="fixed inset-0 z-[80] grid place-items-center bg-black/40 p-4"><div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-2xl bg-white p-4 shadow-xl"><div className="flex justify-between"><h3 className="font-bold">Feedback · {feedback.kind} · {feedback.outcome} {feedback.isDemo && <span className="ml-2 rounded bg-amber-100 px-2 py-1 text-[9px] text-amber-800">DEMO DATA</span>}</h3><button onClick={onClose}><X size={18} /></button></div><div className="mt-3 grid gap-3 md:grid-cols-2"><section><strong className="text-[10px]">Original request</strong><pre className="mt-1 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-[10px]">{feedback.request}</pre></section><section><strong className="text-[10px]">Exact evaluated pitch</strong><pre className="mt-1 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-[10px]">{feedback.pitch}</pre></section></div><p className="mt-2 break-all text-[9px] text-slate-500">Hash {feedback.pitchHash || "unavailable"} · policy v{feedback.policyVersion} · {feedback.weight}x</p><textarea className="mt-3 min-h-20 w-full rounded-xl border border-slate-200 p-2 text-xs" placeholder="Administrative review note" value={note} onChange={(event) => setNote(event.target.value)} /><div className="mt-2 flex gap-2"><button className={buttonClass} onClick={() => void onReview(note)}>Save review</button><button className="rounded-xl border border-slate-200 px-3 text-[10px] font-bold" onClick={() => void onExample()}>Create example candidate</button></div></div></div>
}

function ExampleList({ examples, onStatus, onEdit }: any) {
  return examples.length ? <AIPanel title="Examples" description="Only published records can be retrieved by the Learning service; transitions require administrator action."><div className="space-y-2">{examples.map((item: any) => <article key={item.id} className="rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap justify-between gap-2"><strong className="text-[10px]">{item.agentId} · {item.kind} · v{item.version}{item.isDemo ? " · DEMO DATA" : ""}</strong><span className="text-[9px]">{item.status}</span></div><p className="mt-2 whitespace-pre-wrap text-[10px]">{item.content}</p>{item.explanation && <p className="mt-2 text-[9px] text-slate-500">Review: {item.explanation}</p>}<div className="mt-2 flex flex-wrap gap-2"><button className="rounded-xl border border-slate-200 px-3 text-[10px]" onClick={() => void onEdit?.(item)}>Edit</button>{item.status === "draft" && <button className={buttonClass} onClick={() => void onStatus(item.id, "approved")}>Approve</button>}{item.status === "approved" && <button className={buttonClass} onClick={() => void onStatus(item.id, "published")}>Publish</button>}{item.status !== "archived" && <button className="rounded-xl border border-slate-200 px-3 text-[10px]" onClick={() => void onStatus(item.id, "archived")}>Archive</button>}{item.status === "archived" && <button className="rounded-xl border border-slate-200 px-3 text-[10px]" onClick={() => void onStatus(item.id, "draft")}>Restore to draft</button>}</div></article>)}</div></AIPanel> : <AIEmptyState title="No examples available" description="Approved and draft examples will appear here after an administrator creates or reviews one." />
}

function CreatorLearningDetail({ creator, agentId, preferenceFilters, reload, onOpenFeedback }: any) {
  const catalog = CORE_PREFERENCE_CATALOG[agentId] || []
  const knownKeys = new Set(catalog.flatMap((item) => item.aliases))
  const memories = creator.preferences || []
  const matches = (memory: any, label = memory.key) => {
    const source = memory.evidence?.some((item: any) => item.kind === "admin_correction") ? "admin" : memory.sourceType || "legacy"
    const status = memory.status === "forgotten" ? "forgotten" : memory.enabled === false ? "disabled" : "active"
    const search = String(preferenceFilters.search || "").trim().toLowerCase()
    return (!search || `${label} ${memory.key} ${memory.value}`.toLowerCase().includes(search))
      && (!preferenceFilters.category || memory.category === preferenceFilters.category)
      && (!preferenceFilters.source || source === preferenceFilters.source)
      && (!preferenceFilters.status || status === preferenceFilters.status)
  }
  const core = catalog.map((item) => {
    const saved = creator.definedPreferences?.[item.definedKey || ""] || ""
    const memory = memories.find((row: any) => item.aliases.includes(String(row.key).toLowerCase()))
    return { ...item, saved, memory }
  }).filter((item) => {
    if (!preferenceFilters.category && !preferenceFilters.source && !preferenceFilters.status && !preferenceFilters.search) return true
    if (item.memory) return matches(item.memory, item.label)
    const search = String(preferenceFilters.search || "").toLowerCase()
    return (!preferenceFilters.category || preferenceFilters.category === "creator_preference") && !preferenceFilters.source && !preferenceFilters.status && (!search || `${item.label} ${item.key} ${item.saved}`.toLowerCase().includes(search))
  })
  const discovered = memories.filter((memory: any) => !knownKeys.has(String(memory.key).toLowerCase()) && matches(memory))
  const profile = [
    ["Niche", creator.profileContext?.niche], ["Bio", creator.profileContext?.bio], ["Content style", creator.profileContext?.contentStyle],
    ["Languages", Array.isArray(creator.profileContext?.languages) && creator.profileContext.languages.length ? creator.profileContext.languages.join(", ") : ""],
  ].filter(([, value]) => Boolean(value))

  return <article className="rounded-xl border border-slate-200 bg-white">
    <details>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 p-3"><strong className="text-xs">{creator.name}</strong>{creator.isDemo && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[8px] font-bold text-amber-800">DEMO</span>}<span className="text-[9px] text-slate-500">{creator.email} · {creator.profileContext?.niche || "Profile niche unavailable"}</span><span className={`ml-auto rounded-full px-2 py-1 text-[8px] ${creator.personalizationAuthorized ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{creator.personalizationAuthorized ? "Personalization permission active" : "Personalization permission inactive"}</span></summary>
      <div className="space-y-3 border-t border-slate-100 p-3">
        {!creator.personalizationAuthorized && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[9px] text-amber-900">Personal preference values are hidden because the creator has not authorized individual personalization. Profile Context below is account profile data, not learned memory.</div>}
        <section className="rounded-xl border border-slate-100 p-3"><h3 className="text-[10px] font-extrabold">Profile Context <span className="font-normal text-slate-500">· account data, read only</span></h3><p className="mt-1 text-[9px] text-slate-500">These fields already exist in the creator profile. They are not copied into learned preferences.</p>{profile.length ? <dl className="mt-2 grid gap-2 sm:grid-cols-2">{profile.map(([label, value]) => <div key={String(label)} className="rounded-lg bg-slate-50 p-2"><dt className="text-[8px] uppercase text-slate-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap text-[10px] text-slate-800">{value}</dd></div>)}</dl> : <p className="mt-2 text-[9px] text-slate-400">No relevant profile context is available.</p>}</section>
        <section className="rounded-xl border border-slate-100 p-3"><h3 className="text-[10px] font-extrabold">Core Preferences <span className="font-normal text-slate-500">· {agentId} catalog</span></h3><p className="mt-1 text-[9px] text-slate-500">Known preference slots for this agent. “Saved default” comes from the existing generator settings; “learned” comes from authorized creator memory.</p><div className="mt-2 grid gap-2 lg:grid-cols-2">{core.map((item: any) => item.memory ? <PreferenceRecord key={item.key} creator={creator} memory={item.memory} label={item.label} agentId={agentId} reload={reload} savedValue={item.saved} /> : <div key={item.key} className="rounded-lg border border-slate-100 p-2"><div className="flex flex-wrap justify-between gap-1"><strong className="text-[9px]">{item.label}</strong><span className="font-mono text-[8px] text-slate-400">{item.key}</span></div><p className="mt-1 text-[9px] text-slate-500">{item.saved ? `Saved default: ${item.saved}` : "Unknown · no saved value or learned preference"}</p><p className="mt-1 text-[8px] text-slate-400">Category: creator preference · Agent: {agentId} · Context: Draft pitch writing</p></div>)}</div>{!core.length && <AIEmptyState title="No core preference catalog" description="This agent has no configured core preference slots yet. Dynamic discovered preferences remain available below." />}</section>
        <section className="rounded-xl border border-slate-100 p-3"><h3 className="text-[10px] font-extrabold">Discovered Preferences <span className="font-normal text-slate-500">· dynamic memory keys</span></h3><p className="mt-1 text-[9px] text-slate-500">Any stored key not in the agent’s core catalog appears here. New keys do not require a schema or UI change.</p>{discovered.length ? <div className="mt-2 grid gap-2 lg:grid-cols-2">{discovered.map((memory: any) => <PreferenceRecord key={memory.id} creator={creator} memory={memory} label={preferenceLabel(memory.key)} agentId={agentId} reload={reload} />)}</div> : <p className="mt-2 text-[9px] text-slate-400">No discovered preferences match the current filters.</p>}</section>
        <details className="rounded-xl border border-slate-100 p-3"><summary className="cursor-pointer text-[9px] font-bold">Feedback history ({creator.feedback.length})</summary>{creator.feedback.length ? <div className="mt-2 space-y-1">{creator.feedback.map((row: any) => <button key={row.id} className="flex w-full justify-between rounded-lg bg-slate-50 px-2 py-1.5 text-left text-[9px]" onClick={() => onOpenFeedback(row.id)}><span>{row.kind === "content" ? `Content rating: ${row.outcome === "positive" ? "positive" : "negative"}` : "Technical issue"} · {row.active ? "active" : "removed"}</span><span>{dateLabel(row.createdAt)}</span></button>)}</div> : <p className="mt-2 text-[9px] text-slate-400">No feedback recorded for this creator and agent.</p>}</details>
      </div>
    </details>
  </article>
}

function preferenceLabel(key: string) {
  return String(key || "").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function PreferenceRecord({ creator, memory, label, agentId, reload, savedValue }: any) {
  const [value, setValue] = useState(memory.value)
  const source = memory.evidence?.some((item: any) => item.kind === "admin_correction") ? "Administrative" : ({ explicit: "Explicit", inferred: "Inferred", observed: "Observed", legacy: "Legacy / unknown" } as any)[memory.sourceType] || memory.sourceType || "Legacy / unknown"
  const recordStatus = memory.status === "forgotten" ? "forgotten" : memory.enabled === false ? "disabled" : "active"
  const status = `Learned · ${recordStatus}`
  const run = async (action: string) => { await updateAdminCreatorMemory(creator.id, memory.id, { action: action as any, ...(action === "update" ? { value } : {}) }); await reload() }
  return <article className="rounded-lg border border-slate-200 p-2"><div className="flex flex-wrap items-start justify-between gap-2"><div><strong className="block text-[9px]">{label}</strong><span className="font-mono text-[8px] text-slate-500">{memory.key}</span></div><span className="rounded bg-slate-100 px-2 py-0.5 text-[8px]">{status}</span></div><div className="mt-1 grid gap-x-3 gap-y-1 text-[8px] text-slate-500 sm:grid-cols-2"><span>Category: {memory.category}</span><span>Agent: {agentId}</span><span>Origin: {source}</span><span>Confidence: {typeof memory.confidence === "number" ? `${Math.round(memory.confidence * 100)}%` : "Not recorded"}</span><span>Created: {memory.createdAt ? dateLabel(memory.createdAt) : "Not recorded"}</span><span>Updated: {memory.updatedAt ? dateLabel(memory.updatedAt) : "Not recorded"}</span><span>Last mention: {memory.lastMentionedAt ? dateLabel(memory.lastMentionedAt) : "Not recorded"}</span><span>Last used: {memory.lastUsedAt ? dateLabel(memory.lastUsedAt) : "No verified usage in telemetry"}</span></div>{savedValue && <p className="mt-1 text-[8px] text-slate-500">Saved generator default: {savedValue}</p>}<p className="mt-2 text-[8px] font-semibold text-slate-500">Current value</p><textarea className="mt-1 min-h-12 w-full rounded-lg border border-slate-100 p-1.5 text-[9px]" value={value} onChange={(event) => setValue(event.target.value)} /><p className="mt-1 text-[8px] text-slate-500">Application context: {memory.lastUsedAt ? `referenced by a ${agentId} execution at ${dateLabel(memory.lastUsedAt)}` : "no application event is recorded"}</p><div className="mt-2"><strong className="text-[8px]">Evidence ({memory.evidence?.length || 0})</strong>{memory.evidence?.length ? memory.evidence.map((item: any, index: number) => <p key={`${item.sourceId || "evidence"}-${index}`} className="mt-1 text-[8px] text-slate-500">{item.kind || "Evidence"}{item.note ? ` · ${item.note}` : ""}{item.observedAt ? ` · ${dateLabel(item.observedAt)}` : ""}</p>) : <p className="mt-1 text-[8px] text-slate-400">No evidence details recorded.</p>}</div><details className="mt-2"><summary className="cursor-pointer text-[8px] font-semibold">Revision history ({memory.revisions?.length || 0})</summary>{memory.revisions?.length ? memory.revisions.map((revision: any, index: number) => <p key={`${revision.changedAt || "revision"}-${index}`} className="mt-1 whitespace-pre-wrap text-[8px] text-slate-500">{revision.changedAt ? dateLabel(revision.changedAt) : "Date unavailable"} · {revision.value}</p>) : <p className="mt-1 text-[8px] text-slate-400">No revisions recorded.</p>}</details><div className="mt-2 flex flex-wrap gap-1"><button className={buttonClass} disabled={!creator.personalizationAuthorized || !value.trim()} onClick={() => void run("update")}>Correct</button>{recordStatus === "forgotten" ? <button className="rounded-lg border px-2 text-[9px]" onClick={() => void run("restore")}>Restore</button> : <button className="rounded-lg border px-2 text-[9px]" onClick={() => void run(memory.enabled ? "disable" : "enable")}>{memory.enabled ? "Disable" : "Enable"}</button>}<button className="rounded-lg border px-2 text-[9px]" disabled={recordStatus === "forgotten"} onClick={() => void run("forget")}>Forget</button></div></article>
}
