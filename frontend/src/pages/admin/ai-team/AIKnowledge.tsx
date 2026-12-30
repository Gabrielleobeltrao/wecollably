import { useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { AlertTriangle, BookOpen, Check, CircleHelp, FileText, Globe2, LockKeyhole, Plus, Save, Search, ShieldCheck, Sparkles, Trash2, Upload, X } from "lucide-react"
import { AIDomainTags, AIPanel, AIEmptyState, AIPageHeader, AIRequestError, AILoadingState } from "../../../components/admin/ai-team/AITeamUI"
import {
  createAdminAiKnowledge, deleteAdminAiKnowledge, getAdminAiKnowledge, publishAdminAiKnowledge,
  unpublishAdminAiKnowledge, updateAdminAiKnowledge,
  type AiKnowledgeContent, type AiKnowledgeDocument, type AiKnowledgeLibrary, type AiKnowledgeStep,
} from "../../../lib/api"

type LibraryTab = "library" | "guardrails"
type StatusFilter = "all" | AiKnowledgeDocument["status"]

const ICON_OPTIONS = ["help", "home", "profile", "brands", "inbox", "templates", "settings", "search", "email", "upload", "sparkles", "campaign"]
const ICON_LABEL: Record<string, string> = { help: "Help", home: "Home", profile: "Profile", brands: "Brands", inbox: "Inbox", templates: "Templates", settings: "Settings", search: "Search", email: "Email", upload: "Upload", sparkles: "AI", campaign: "Campaigns" }
const ICON_COMPONENTS = { help: CircleHelp, home: BookOpen, profile: FileText, brands: Globe2, inbox: FileText, templates: FileText, settings: LockKeyhole, search: Search, email: FileText, upload: Upload, sparkles: Sparkles, campaign: Globe2 }

function emptyContent(): AiKnowledgeContent {
  return { title: "", kind: "tutorial", topic: "Product basics", audience: "creator", language: "both", tags: [], summary: "", body: "", steps: [{ title: "", body: "", icon: "help", path: "" }] }
}

function contentStatusLabel(status: AiKnowledgeDocument["status"]) {
  return status === "draft_update" ? "Draft changes" : status === "published" ? "Published" : status === "archived" ? "Archived" : "Draft"
}

function contentTone(status: AiKnowledgeDocument["status"]) {
  return status === "published" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : status === "draft_update" ? "border-amber-200 bg-amber-50 text-amber-700" : "border-[#e5dff0] bg-[#f7f3fb] text-[#75658f]"
}

function dateLabel(value: string | null | undefined) {
  if (!value) return "Not published"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "Not published" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

export default function AIKnowledge() {
  const [library, setLibrary] = useState<AiKnowledgeLibrary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [tab, setTab] = useState<LibraryTab>("library")
  const [query, setQuery] = useState("")
  const [kindFilter, setKindFilter] = useState("all")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorId, setEditorId] = useState<string | null>(null)
  const [draft, setDraft] = useState<AiKnowledgeContent>(emptyContent)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    setLoading(true); setError("")
    try { setLibrary(await getAdminAiKnowledge()) }
    catch (cause: any) { setError(cause?.message || "Could not load platform knowledge.") }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void reload() }, [reload])

  const documents = library?.documents || []
  const filtered = useMemo(() => documents.filter((document) => {
    const current = document.draft
    const haystack = `${current.title} ${current.topic} ${current.summary} ${current.body} ${current.tags.join(" ")}`.toLowerCase()
    return (!query.trim() || haystack.includes(query.trim().toLowerCase()))
      && (kindFilter === "all" || current.kind === kindFilter)
      && (statusFilter === "all" || document.status === statusFilter)
  }), [documents, query, kindFilter, statusFilter])

  function openNew() { setEditorId(null); setDraft(emptyContent()); setNotice(""); setEditorOpen(true) }
  function openEdit(document: AiKnowledgeDocument) { setEditorId(document.id); setDraft({ ...document.draft, tags: [...document.draft.tags], steps: document.draft.steps.map((step) => ({ ...step })) }); setNotice(""); setEditorOpen(true) }
  function closeEditor() { if (busy) return; setEditorOpen(false); setEditorId(null) }
  function updateDraft<K extends keyof AiKnowledgeContent>(key: K, value: AiKnowledgeContent[K]) { setDraft((current) => ({ ...current, [key]: value })) }
  function updateStep(index: number, patch: Partial<AiKnowledgeStep>) { setDraft((current) => ({ ...current, steps: current.steps.map((step, stepIndex) => stepIndex === index ? { ...step, ...patch } : step) })) }
  function removeStep(index: number) { setDraft((current) => ({ ...current, steps: current.steps.filter((_step, stepIndex) => stepIndex !== index) })) }
  function addStep() { setDraft((current) => current.steps.length >= 12 ? current : ({ ...current, steps: [...current.steps, { title: "", body: "", icon: "help", path: "" }] })) }

  async function saveDraft() {
    setBusy(true); setNotice("")
    try {
      const response = editorId ? await updateAdminAiKnowledge(editorId, draft) : await createAdminAiKnowledge(draft)
      setEditorId(response.document.id)
      setNotice("Draft saved. The Manager will continue using the published version until you publish these changes.")
      await reload()
    } catch (cause: any) { setNotice(errorText(cause)) }
    finally { setBusy(false) }
  }

  async function saveAndPublish() {
    setBusy(true); setNotice("")
    try {
      const response = editorId ? await updateAdminAiKnowledge(editorId, draft) : await createAdminAiKnowledge(draft)
      const published = await publishAdminAiKnowledge(response.document.id)
      setEditorId(published.document.id)
      setNotice(published.embedded ? `Published version ${published.document.publishedVersion} with a stored Voyage vector.` : `Published version ${published.document.publishedVersion}; lexical retrieval remains available, but no vector was stored for this version.`)
      await reload()
    } catch (cause: any) { setNotice(errorText(cause)) }
    finally { setBusy(false) }
  }

  async function unpublish(document: AiKnowledgeDocument) {
    if (!window.confirm(`Unpublish “${document.draft.title}”? The Manager will stop retrieving it immediately.`)) return
    setBusy(true); setError("")
    try { await unpublishAdminAiKnowledge(document.id); setNotice("Guide unpublished."); await reload(); setEditorOpen(false) }
    catch (cause: any) { setError(errorText(cause)) }
    finally { setBusy(false) }
  }

  async function removeDocument(document: AiKnowledgeDocument) {
    if (!window.confirm(`Delete “${document.draft.title}” permanently? This cannot be undone.`)) return
    setBusy(true); setError("")
    try { await deleteAdminAiKnowledge(document.id); setNotice("Knowledge entry deleted."); await reload(); setEditorOpen(false) }
    catch (cause: any) { setError(errorText(cause)) }
    finally { setBusy(false) }
  }

  if (loading && !library) return <><AIPageHeader eyebrow="Shared AI context" title="Knowledge & Guides" description="Publish product tutorials and strategy playbooks for Manager chat; inspect code-enforced guardrails separately." /><AILoadingState label="Loading the shared knowledge library…" /></>
  if (error && !library) return <><AIPageHeader eyebrow="Shared AI context" title="Knowledge & Guides" description="Publish product tutorials and strategy playbooks for Manager chat; inspect code-enforced guardrails separately." /><AIRequestError message={error} onRetry={() => void reload()} /></>

  return <>
    <AIPageHeader eyebrow="Shared AI context" title="Knowledge & Guides" description="Published Creator or shared tutorials and playbooks can be retrieved for guidance requests by the current Context Engine. Drafts and guardrails are separate; guides never grant permissions." action={<button type="button" onClick={openNew} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-[#514786] to-[#8a579b] px-4 text-xs font-bold text-white shadow-sm hover:brightness-105"><Plus size={15} /> New guide</button>} />

    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      <LayerCard number="01" title="Product tutorials" detail="Exact navigation steps, icon labels, and internal links the user can open." icon={BookOpen} />
      <LayerCard number="02" title="Strategy playbooks" detail="Reviewed guidance such as PR and paid-collaboration strategies; grow it over time." icon={Sparkles} />
      <LayerCard number="03" title="Platform guardrails" detail="Read-only system policy and server checks. Knowledge can never grant permissions or bypass action validation." icon={ShieldCheck} />
    </div>

    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-[#e9e5ef] bg-white px-3.5 py-3 text-[10px] text-[#77718f] shadow-[0_2px_10px_rgba(47,43,84,0.025)]">
      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-bold ${library?.semanticConfigured ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}><span className={`h-1.5 w-1.5 rounded-full ${library?.semanticConfigured ? "bg-emerald-500" : "bg-amber-500"}`} />{library?.semanticConfigured ? "Voyage embedding provider configured" : "Keyword retrieval fallback"}</span>
      <span>{documents.filter((document) => document.published && document.embedded).length} published entries have stored vectors. For qualifying guidance requests, the Context Engine combines lexical matching with local cosine scoring of compatible stored embeddings; it does not query Atlas Vector Search for this library. Provider configuration alone does not prove complete coverage or a successful live request.</span>
      <span className="ml-auto inline-flex items-center gap-1 font-semibold text-[#8b849b]"><LockKeyhole size={11} /> Shared editorial knowledge · no user inbox/profile data</span>
    </div>

    <div className="mb-4 flex gap-1 rounded-2xl border border-[#e9e5ef] bg-white p-1.5 shadow-sm" role="tablist" aria-label="Knowledge sections">
      <button type="button" role="tab" aria-selected={tab === "library"} onClick={() => setTab("library")} className={`inline-flex h-9 items-center gap-2 rounded-xl px-3 text-[10px] font-bold ${tab === "library" ? "bg-[#f1edf8] text-[#514786]" : "text-[#77718f] hover:bg-[#faf9fc]"}`}><BookOpen size={13} /> Guides & playbooks <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[8px]">{documents.length}</span></button>
      <button type="button" role="tab" aria-selected={tab === "guardrails"} onClick={() => setTab("guardrails")} className={`inline-flex h-9 items-center gap-2 rounded-xl px-3 text-[10px] font-bold ${tab === "guardrails" ? "bg-[#f1edf8] text-[#514786]" : "text-[#77718f] hover:bg-[#faf9fc]"}`}><ShieldCheck size={13} /> Guardrails <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[8px]">{library?.guardrails.length || 0}</span></button>
    </div>

    {notice && <p role="status" className="mb-3 rounded-xl border border-[#e5dff0] bg-[#faf8fd] px-3 py-2 text-[10px] leading-relaxed text-[#5f547a]">{notice}</p>}
    {error && <div className="mb-3"><AIRequestError message={error} onRetry={() => void reload()} /></div>}

    {tab === "library" ? <>
      <AIPanel title="Knowledge library" description="Draft changes stay private to Admin until published. Publishing creates a versioned snapshot for chat retrieval." action={<span className="rounded-full bg-[#f1edf8] px-2.5 py-1.5 text-[9px] font-bold text-[#5e51a8]">{filtered.length} entries</span>}>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="relative block sm:col-span-1"><span className="sr-only">Search knowledge entries</span><Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, topic, content, tags…" className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-white pl-9 pr-3 text-xs outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]" /></label>
          <select value={kindFilter} onChange={(event) => setKindFilter(event.target.value)} aria-label="Filter knowledge type" className="h-10 rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option value="all">All types</option><option value="tutorial">Tutorials</option><option value="playbook">Strategy playbooks</option></select>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} aria-label="Filter publication status" className="h-10 rounded-xl border border-[#e9e5ef] bg-white px-3 text-xs font-semibold text-[#5d5670] outline-none focus:border-[#a99aca]"><option value="all">All statuses</option><option value="published">Published</option><option value="draft_update">Draft changes</option><option value="draft">Draft only</option></select>
        </div>
      </AIPanel>
      {filtered.length ? <div className="mt-4 grid gap-3 md:grid-cols-2">{filtered.map((document) => <button key={document.id} type="button" onClick={() => openEdit(document)} className="group min-w-0 rounded-2xl border border-[#e9e5ef] bg-white p-4 text-left shadow-[0_2px_10px_rgba(47,43,84,0.035)] transition hover:-translate-y-0.5 hover:border-[#cfc4e4] hover:shadow-md sm:rounded-3xl sm:p-5"><div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#f1edf8] text-[#5e51a8]">{document.draft.kind === "tutorial" ? <BookOpen size={17} /> : <Sparkles size={17} />}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 flex-1 text-xs font-extrabold text-[#2f2b54]">{document.draft.title}</h3><span className={`rounded-full border px-2 py-1 text-[8px] font-bold ${contentTone(document.status)}`}>{contentStatusLabel(document.status)}</span></div><p className="mt-1 text-[9px] font-semibold text-[#7969b7]">{document.draft.kind === "tutorial" ? "Product tutorial" : "Strategy playbook"} · {document.draft.topic}</p><p className="mt-2 line-clamp-2 text-[10px] leading-relaxed text-[#77718f]">{document.draft.summary || document.draft.body}</p></div></div><AIDomainTags tags={document.draft.tags} className="mt-3" /><div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0edf5] pt-3 text-[8px] text-[#9690a4]"><span>{audienceLabel(document.draft.audience)} · {document.draft.language.toUpperCase()} · {library?.semanticConfigured && document.embedded ? "semantic + keyword" : "keyword matching"}</span><span>{document.published ? `v${document.publishedVersion} · ${dateLabel(document.publishedAt)}` : "Not published"}</span></div></button>)}</div> : <div className="mt-4"><AIEmptyState title={documents.length ? "No entries match" : "Your shared knowledge library is empty"} description={documents.length ? "Change the search or filters, or add a new guide or playbook." : "Add reviewed tutorials and strategy guidance here. The Manager will only retrieve an entry after you publish it."} /></div>}
    </> : <div className="grid gap-3 md:grid-cols-2">{(library?.guardrails || []).map((item) => <article key={item.id} className="rounded-2xl border border-[#e9e5ef] bg-white p-4 shadow-[0_2px_10px_rgba(47,43,84,0.035)] sm:rounded-3xl sm:p-5"><div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f1edf8] text-[#5e51a8]"><ShieldCheck size={16} /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-xs font-extrabold text-[#2f2b54]">{item.title}</h3><span className="inline-flex items-center gap-1 rounded-full bg-[#f7f5fa] px-2 py-1 text-[7px] font-bold text-[#77718f]"><LockKeyhole size={9} /> Code enforced</span></div><p className="mt-2 text-[10px] leading-relaxed text-[#77718f]">{item.detail}</p><div className="mt-3 grid gap-2 rounded-xl bg-[#faf9fc] p-3 sm:grid-cols-2"><div><p className="text-[7px] font-extrabold uppercase tracking-wide text-[#9690a4]">Enforcement</p><p className="mt-1 text-[9px] leading-relaxed text-[#514786]">{item.enforcement}</p></div><div><p className="text-[7px] font-extrabold uppercase tracking-wide text-[#9690a4]">Applies to</p><p className="mt-1 text-[9px] leading-relaxed text-[#514786]">{item.source}</p></div></div></div></div></article>)}</div>}

    {editorOpen && createPortal(<div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/40 p-2.5 sm:p-5" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) closeEditor() }}><section role="dialog" aria-modal="true" aria-labelledby="knowledge-editor-title" className="flex max-h-[min(940px,calc(100dvh-20px))] w-full max-w-[1180px] flex-col overflow-hidden rounded-[22px] border border-[#e9e5ef] bg-white shadow-[0_24px_80px_rgba(30,23,57,.28)] sm:rounded-[28px]"><header className="flex items-start gap-3 border-b border-[#f0edf5] px-4 py-3.5 sm:px-6"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f1edf8] text-[#5e51a8]"><BookOpen size={16} /></span><div className="min-w-0 flex-1"><p className="text-[8px] font-extrabold uppercase tracking-[.14em] text-[#9690a4]">Shared knowledge editor</p><h2 id="knowledge-editor-title" className="mt-0.5 text-sm font-extrabold text-[#2f2b54]">{editorId ? "Edit guide or playbook" : "Create guide or playbook"}</h2><p className="mt-1 text-[9px] leading-relaxed text-[#89839a]">Editing a published entry creates a draft; chat keeps using the current published version until you publish.</p></div><button type="button" onClick={closeEditor} disabled={busy} aria-label="Close editor" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#89839a] hover:bg-[#f6f3f9]"><X size={16} /></button></header>
      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,.8fr)]"><form className="min-w-0 space-y-4 p-4 sm:p-6" onSubmit={(event) => { event.preventDefault(); void saveDraft() }}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Title"><input required maxLength={140} value={draft.title} onChange={(event) => updateDraft("title", event.target.value)} placeholder={draft.kind === "tutorial" ? "How to update your creator bio" : "A realistic path to PR collaborations"} className={inputClass} /></Field><Field label="Topic"><input required maxLength={80} value={draft.topic} onChange={(event) => updateDraft("topic", event.target.value)} placeholder="Profile, PR, paid campaigns…" className={inputClass} /></Field><Field label="Content type"><select value={draft.kind} onChange={(event) => { const kind = event.target.value as AiKnowledgeContent["kind"]; updateDraft("kind", kind); updateDraft("steps", kind === "tutorial" ? (draft.steps.length ? draft.steps : [{ title: "", body: "", icon: "help", path: "" }]) : []) }} className={inputClass}><option value="tutorial">Product tutorial</option><option value="playbook">Strategy playbook</option></select></Field><Field label="Audience"><select value={draft.audience} onChange={(event) => updateDraft("audience", event.target.value as AiKnowledgeContent["audience"])} className={inputClass}><option value="creator">Creators</option><option value="business">Business</option><option value="both">Both workspaces</option></select></Field><Field label="Language"><select value={draft.language} onChange={(event) => updateDraft("language", event.target.value as AiKnowledgeContent["language"])} className={inputClass}><option value="both">Português and English</option><option value="pt">Português</option><option value="en">English</option></select></Field><Field label="Tags · comma separated"><input value={draft.tags.join(", ")} onChange={(event) => updateDraft("tags", [...new Set(event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean))].slice(0, 12))} placeholder="Profile, onboarding" className={inputClass} /></Field></div>
        <Field label="Short summary"><textarea maxLength={700} rows={2} value={draft.summary} onChange={(event) => updateDraft("summary", event.target.value)} placeholder="A concise description to help retrieval and cite the guidance in chat." className={`${inputClass} h-auto resize-y py-2`} /></Field>
        <Field label={draft.kind === "tutorial" ? "Guidance and context" : "Strategy playbook"}><textarea required maxLength={16000} rows={draft.kind === "tutorial" ? 6 : 10} value={draft.body} onChange={(event) => updateDraft("body", event.target.value)} placeholder={draft.kind === "tutorial" ? "Explain the purpose, what the user should expect, and any important caveats." : "Add reviewed, practical guidance. Be specific about prerequisites, timing, follow-ups, and what is not guaranteed."} className={`${inputClass} h-auto resize-y py-2`} /></Field>
        {draft.kind === "tutorial" && <section className="space-y-2 rounded-2xl border border-[#e9e5ef] bg-[#fcfbfe] p-3 sm:p-4"><div className="flex items-center justify-between gap-2"><div><h3 className="text-[10px] font-extrabold text-[#514786]">Navigation steps</h3><p className="mt-0.5 text-[8px] text-[#89839a]">Attach a familiar icon and an optional in-app destination.</p></div><button type="button" onClick={addStep} disabled={draft.steps.length >= 12} className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#e5dff0] bg-white px-2.5 text-[8px] font-bold text-[#5e51a8] disabled:opacity-40"><Plus size={11} /> Add step</button></div>{draft.steps.map((step, index) => <div key={index} className="grid gap-2 rounded-xl border border-[#eeeaf4] bg-white p-2.5 sm:grid-cols-[minmax(0,1fr)_145px_36px]"><div className="grid gap-2 sm:grid-cols-2"><input aria-label={`Step ${index + 1} title`} required maxLength={120} value={step.title} onChange={(event) => updateStep(index, { title: event.target.value })} placeholder={`Step ${index + 1} title`} className={inputClass} /><select aria-label={`Step ${index + 1} icon`} value={step.icon} onChange={(event) => updateStep(index, { icon: event.target.value })} className={inputClass}>{ICON_OPTIONS.map((icon) => <option key={icon} value={icon}>{ICON_LABEL[icon]}</option>)}</select><textarea aria-label={`Step ${index + 1} description`} required maxLength={1200} rows={2} value={step.body} onChange={(event) => updateStep(index, { body: event.target.value })} placeholder="What to click or do" className={`${inputClass} h-auto resize-y py-2 sm:col-span-2`} /><input aria-label={`Step ${index + 1} in-app path`} maxLength={240} value={step.path} onChange={(event) => updateStep(index, { path: event.target.value })} placeholder="Optional app path, e.g. /profile" className={`${inputClass} sm:col-span-2`} /></div><span className="hidden text-[8px] text-[#9690a4] sm:block">Only internal paths starting with / are accepted.</span><button type="button" onClick={() => removeStep(index)} disabled={draft.steps.length <= 1} aria-label={`Remove step ${index + 1}`} className="grid h-8 w-8 place-items-center rounded-lg text-[#9690a4] hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"><Trash2 size={13} /></button></div>)}</section>}
        {notice && <p role="status" className="rounded-xl border border-[#e5dff0] bg-[#faf8fd] px-3 py-2 text-[9px] leading-relaxed text-[#5f547a]">{notice}</p>}
      </form>
      <aside className="min-w-0 border-t border-[#f0edf5] bg-[#fbf9fd] p-4 lg:border-l lg:border-t-0 sm:p-6"><div className="flex items-center justify-between gap-2"><div><p className="text-[8px] font-extrabold uppercase tracking-wide text-[#9690a4]">Preview</p><h3 className="mt-1 text-xs font-extrabold text-[#2f2b54]">{draft.title || "Untitled knowledge entry"}</h3></div><span className="rounded-full bg-white px-2 py-1 text-[7px] font-bold text-[#75658f]">{draft.kind === "tutorial" ? "Tutorial" : "Playbook"}</span></div><p className="mt-3 whitespace-pre-wrap text-[9px] leading-relaxed text-[#77718f]">{draft.summary || draft.body || "Your summary and published content preview will appear here."}</p>{draft.kind === "tutorial" && <ol className="mt-3 space-y-2">{draft.steps.map((step, index) => { const Icon = ICON_COMPONENTS[step.icon as keyof typeof ICON_COMPONENTS] || CircleHelp; return <li key={index} className="flex items-start gap-2 rounded-xl border border-[#eeeaf4] bg-white p-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[#f1edf8] text-[#5e51a8]"><Icon size={12} /></span><div className="min-w-0"><p className="text-[8px] font-bold text-[#514786]">{step.title || `Step ${index + 1}`}</p><p className="mt-0.5 whitespace-pre-wrap text-[8px] leading-relaxed text-[#77718f]">{step.body || "Step description"}</p>{step.path && <p className="mt-1 truncate text-[7px] font-semibold text-[#7969b7]">{step.path}</p>}</div></li> })}</ol>}<div className="mt-4 flex flex-wrap gap-1.5"><span className="rounded-full border border-[#e6e0ef] bg-white px-2 py-1 text-[7px] font-bold text-[#6b5a9c]">{audienceLabel(draft.audience)}</span><span className="rounded-full border border-[#e6e0ef] bg-white px-2 py-1 text-[7px] font-bold text-[#6b5a9c]">{draft.language.toUpperCase()}</span>{draft.tags.map((tag) => <span key={tag} className="rounded-full border border-[#e6e0ef] bg-white px-2 py-1 text-[7px] font-bold text-[#6b5a9c]">{tag}</span>)}</div><div className="mt-4 rounded-xl border border-amber-100 bg-amber-50/70 p-2.5 text-[8px] leading-relaxed text-amber-900"><AlertTriangle size={11} className="mr-1 inline" />Preview only. The Manager reads the published snapshot; it does not treat this content as an action or permission.</div></aside></div>
      <footer className="flex flex-col-reverse gap-2 border-t border-[#f0edf5] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"><div className="flex flex-wrap gap-2">{editorId && documents.find((document) => document.id === editorId)?.published && <button type="button" disabled={busy} onClick={() => { const current = documents.find((document) => document.id === editorId); if (current) void unpublish(current) }} className="h-9 rounded-xl border border-amber-200 px-3 text-[9px] font-bold text-amber-700 hover:bg-amber-50 disabled:opacity-50">Unpublish</button>}{editorId && <button type="button" disabled={busy} onClick={() => { const current = documents.find((document) => document.id === editorId); if (current) void removeDocument(current) }} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-200 px-3 text-[9px] font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-50"><Trash2 size={12} /> Delete</button>}</div><div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} onClick={closeEditor} className="h-9 rounded-xl border border-[#e7e2ef] px-3 text-[9px] font-bold text-[#716a83] hover:bg-[#faf9fc] disabled:opacity-50">Cancel</button><button type="button" disabled={busy} onClick={() => void saveDraft()} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#e2dcec] bg-white px-3 text-[9px] font-bold text-[#5e51a8] hover:bg-[#faf8fd] disabled:opacity-50">{busy ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#a99aca] border-t-transparent" /> : <Save size={12} />} Save draft</button><button type="button" disabled={busy} onClick={() => void saveAndPublish()} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#514786] to-[#8a579b] px-3.5 text-[9px] font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-50">{busy ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/80 border-t-transparent" /> : <Check size={12} />} Save & publish</button></div></footer>
    </section></div>, document.body)}
  </>
}

function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block min-w-0"><span className="mb-1.5 block text-[8px] font-extrabold uppercase tracking-wide text-[#89839a]">{label}</span>{children}</label> }
function LayerCard({ number, title, detail, icon: Icon }: { number: string; title: string; detail: string; icon: ComponentType<{ size?: number }> }) { return <article className="rounded-2xl border border-[#e9e5ef] bg-white p-3.5 shadow-[0_2px_10px_rgba(47,43,84,0.025)]"><div className="flex items-start gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f1edf8] text-[#5e51a8]"><Icon size={14} /></span><div className="min-w-0"><div className="flex items-center gap-1.5"><span className="text-[7px] font-extrabold text-[#a39bad]">{number}</span><h3 className="text-[10px] font-extrabold text-[#2f2b54]">{title}</h3></div><p className="mt-1 text-[8px] leading-relaxed text-[#89839a]">{detail}</p></div></div></article> }
function audienceLabel(audience: AiKnowledgeContent["audience"]) { return audience === "both" ? "Creator + Business" : audience === "business" ? "Business" : "Creator" }
function errorText(error: any) {
  const code = String(error?.code || error?.message || "")
  const messages: Record<string, string> = { ai_knowledge_title_invalid: "Add a title within 140 characters.", ai_knowledge_kind_invalid: "Choose a valid content type.", ai_knowledge_topic_invalid: "Add a topic within 80 characters.", ai_knowledge_audience_invalid: "Choose a valid audience.", ai_knowledge_language_invalid: "Choose a language.", ai_knowledge_content_too_long: "The summary or body is too long.", ai_knowledge_body_required: "Add the body content before saving.", ai_knowledge_too_many_steps: "A tutorial can have up to 12 steps.", ai_knowledge_step_invalid: "Complete each step title and description; keep them within the field limits.", ai_knowledge_step_path_invalid: "Use an internal path beginning with /, such as /profile.", ai_knowledge_tutorial_steps_required: "Add at least one complete navigation step to a tutorial.", ai_knowledge_draft_incomplete: "Complete the title and body before publishing." }
  return messages[code] || error?.message || "Could not save this knowledge entry."
}

const inputClass = "h-10 w-full rounded-xl border border-[#e9e5ef] bg-white px-3 text-[10px] text-[#514a66] outline-none placeholder:text-[#aaa4b5] focus:border-[#a99aca]"
