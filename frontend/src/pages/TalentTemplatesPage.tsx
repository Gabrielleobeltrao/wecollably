import { useEffect, useMemo, useState } from "react"
import { AtSign, Eye, FileText, Mail, Plus, Repeat, Trash2, X } from "lucide-react"
import { deleteTalentEmailTemplate, listTalentEmailTemplateVariables, listTalentEmailTemplates, saveTalentEmailTemplate, type TalentEmailTemplate, type TalentEmailTemplateType, type TalentEmailTemplateVariable } from "../lib/api"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import Portal from "../components/Portal"
import Toast from "../components/Toast"

const categories: Array<{ type: TalentEmailTemplateType; title: string; help: string; icon: typeof Mail; color: string }> = [
  { type: "initial", title: "Initial outreach", help: "First email to a brand", icon: Mail, color: "bg-[#f0eaff] text-[#5e51a8]" },
  { type: "followup", title: "Follow-ups", help: "Continue the same conversation", icon: Repeat, color: "bg-pink-50 text-[#bf2d99]" },
  { type: "opened_noreply", title: "Opened · no reply", help: "A reminder after the brand opens", icon: Eye, color: "bg-cyan-50 text-cyan-700" },
  { type: "signature", title: "Signatures", help: "Reusable email footers", icon: AtSign, color: "bg-emerald-50 text-emerald-700" },
]
function preview(html: string) { const text = String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(); return text.length > 150 ? `${text.slice(0, 150)}…` : text }

export default function TalentTemplatesPage() {
  const [templates, setTemplates] = useState<TalentEmailTemplate[]>([])
  const [variables, setVariables] = useState<TalentEmailTemplateVariable[]>([])
  const [activeType, setActiveType] = useState<TalentEmailTemplateType>("initial")
  const [editing, setEditing] = useState<TalentEmailTemplate | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  async function refresh() {
    setLoading(true); setError("")
    try { const [rows, vars] = await Promise.all([listTalentEmailTemplates(), listTalentEmailTemplateVariables()]); setTemplates(rows); setVariables(vars) }
    catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not load templates") }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [])
  const activeCategory = categories.find((item) => item.type === activeType) || categories[0]
  const visibleTemplates = templates.filter((item) => (item.type || "initial") === activeType)
  const signatureVariables: TalentEmailTemplateVariable[] = templates.filter((item) => item.type === "signature" && item.signatureKey).map((item) => ({ key: `signature_${item.signatureKey}`, label: item.name, group: "Email signatures", description: `Insert the saved ${item.name} signature.` }))
  const variableGroups = useMemo(() => {
    const groups = new Map<string, Array<{ key: string; label: string; hint?: string }>>()
    const allVariables = [...variables, ...signatureVariables]
    allVariables.forEach((item) => { const rows = groups.get(item.group) || []; rows.push({ key: item.key, label: item.sensitive ? `${item.label} · sensitive` : item.label, hint: item.description }); groups.set(item.group, rows) })
    return [...groups.entries()].map(([title, items]) => ({ title, enabled: true, items }))
  }, [variables, templates])

  function openNew() { setEditing({ id: "", name: "", type: activeType, subject: "", body: "", createdAt: "", updatedAt: "" }); setConfirmDelete(false); setError("") }
  function openEdit(item: TalentEmailTemplate) { setEditing({ ...item, type: item.type || "initial" }); setConfirmDelete(false); setError("") }
  function closeEditor() { if (saving || deleting) return; setEditing(null); setConfirmDelete(false); setError("") }
  async function handleSave() {
    if (!editing) return
    if (editing.name.trim().length < 2 || (editing.type === "initial" && !editing.subject.trim()) || !preview(editing.body)) { setToast({ type: "error", message: editing.type === "initial" ? "Add a name, subject, and email body." : "Add a template name and email body." }); return }
    setSaving(true); setError("")
    try { const saved = await saveTalentEmailTemplate({ id: editing.id || undefined, name: editing.name, type: editing.type, subject: editing.type === "initial" ? editing.subject : "", body: editing.body }); setTemplates((current) => [saved, ...current.filter((item) => item.id !== saved.id)]); setEditing(null); setToast({ type: "success", message: editing.id ? "Template updated." : "Template created." }) }
    catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not save template") }
    finally { setSaving(false) }
  }
  async function handleDelete() { if (!editing?.id) return; setDeleting(true); setError(""); try { await deleteTalentEmailTemplate(editing.id); setTemplates((current) => current.filter((item) => item.id !== editing.id)); setEditing(null); setConfirmDelete(false); setToast({ type: "success", message: "Template deleted." }) } catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not delete template") } finally { setDeleting(false) } }

  return <div className="flex min-h-full flex-col pb-8">
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e6e8ec] pb-5"><div><div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.16em] text-[#8b82a0]"><Mail size={13}/>Talent manager</div><h1 className="mt-1 text-2xl font-black tracking-tight text-[#2f2b54]">Email templates</h1><p className="mt-1 text-sm text-[#77718f]">Organize messages and signatures by the stage of your brand outreach.</p></div><div className="rounded-2xl border border-[#e6e8ec] bg-white p-3"><div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f0eaff] text-[#5e51a8]"><FileText size={15}/></span><div><p className="text-xs font-bold text-[#2f2b54]">{templates.length} saved</p><p className="text-[10px] text-[#98a2b3]">Shared by this Talent manager</p></div></div></div></header>
    {error && !editing && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}
    <nav className="mt-6 grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Template categories">{categories.map((category) => { const Icon = category.icon; const count = templates.filter((item) => (item.type || "initial") === category.type).length; const active = activeType === category.type; return <button key={category.type} type="button" onClick={() => setActiveType(category.type)} aria-pressed={active} className={`flex min-w-0 items-center gap-2.5 rounded-xl border p-3 text-left transition ${active ? "border-[#9a86c6] bg-[#f8f5fc] shadow-sm" : "border-[#e8e5ed] bg-white hover:border-[#c9bddb]"}`}><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${category.color}`}><Icon size={15}/></span><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-extrabold text-[#39334f]">{category.title}</span><span className="block truncate text-[9px] text-[#8a8498]">{category.help}</span></span><span className="rounded-full bg-[#f2eff6] px-2 py-0.5 text-[9px] font-bold text-[#766d88]">{count}</span></button> })}</nav>
    <section className="mt-6" aria-labelledby="talent-template-list-title"><div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><div className="flex items-center gap-2"><h2 id="talent-template-list-title" className="text-sm font-bold text-[#2f2b54]">{activeCategory.title}</h2><span className="rounded-full bg-[#f0eaff] px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#5e51a8]">{visibleTemplates.length}</span></div><p className="mt-0.5 text-xs text-[#64748b]">{activeCategory.help}. These templates are scoped to your Talent manager account.</p></div><button type="button" onClick={openNew} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] px-4 text-xs font-bold text-white"><Plus size={14}/>New {activeType === "signature" ? "signature" : "template"}</button></div>
      {loading ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0,1,2].map((n) => <div key={n} className="h-[190px] animate-pulse rounded-2xl bg-[#f0edf4]" />)}</div> : visibleTemplates.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{visibleTemplates.map((item) => <button key={item.id} type="button" onClick={() => openEdit(item)} className="group flex min-h-[190px] min-w-0 flex-col gap-2 overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white p-5 text-left transition hover:border-[#2f2b54]/40 hover:shadow-md"><h3 className="w-full truncate text-sm font-bold text-[#2f2b54]">{item.name || "(no name)"}</h3>{item.type === "initial" && <p className="w-full truncate text-xs text-[#64748b]"><span className="font-semibold">Subject:</span> {item.subject}</p>}{item.signatureKey && <code className="w-fit rounded-md bg-emerald-50 px-2 py-1 text-[10px] text-emerald-800">{`{{signature_${item.signatureKey}}}`}</code>}<p className="w-full break-words text-xs leading-relaxed text-[#64748b]" style={{ display: "-webkit-box", WebkitLineClamp: 5, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{preview(item.body) || "(empty)"}</p><div className="mt-auto flex w-full justify-end pt-3"><span className="text-[11px] font-bold text-[#5e51a8] group-hover:underline">Edit →</span></div></button>)}</div> : <div className="rounded-2xl border border-dashed border-[#ded9e7] bg-white px-5 py-12 text-center"><p className="text-sm font-bold text-[#514a68]">No {activeType === "signature" ? "signatures" : "templates"} yet</p><p className="mt-1 text-xs text-[#8a8498]">Create one here; it will be available in the matching email step.</p><button type="button" onClick={openNew} className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#68559a]"><Plus size={13}/>Create {activeType === "signature" ? "signature" : "template"}</button></div>}
    </section>
    {editing && <Portal><div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-0 sm:p-4" onClick={closeEditor}><div onClick={(event) => event.stopPropagation()} className="relative flex h-full w-full flex-col overflow-hidden rounded-none bg-white shadow-2xl sm:h-auto sm:max-h-[92vh] sm:max-w-3xl sm:rounded-[24px]">
      <div className="flex shrink-0 items-center justify-between border-b border-[#e6e8ec] px-5 py-4"><div className="min-w-0"><h2 className="truncate text-base font-bold text-[#2f2b54]">{editing.id ? `Edit “${editing.name || "untitled"}”` : `New ${editing.type === "signature" ? "signature" : "email template"}`}</h2><p className="mt-0.5 text-xs text-[#64748b]">Use Insert variable to personalize the message for each selected creator.</p></div><button type="button" onClick={closeEditor} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#64748b] hover:bg-[#f0f2f6]"><X size={18}/></button></div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5"><div><label className="mb-2 block text-xs font-bold uppercase tracking-wide text-[#2f2b54]">Template type</label><select value={editing.type} disabled={!!editing.id} onChange={(event) => setEditing((current) => current && { ...current, type: event.target.value as TalentEmailTemplateType, subject: "" })} className="h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-sm text-[#2f2b54]">{categories.map((category) => <option key={category.type} value={category.type}>{category.title}</option>)}</select></div>
        <div><label className="mb-2 block text-xs font-bold uppercase tracking-wide text-[#2f2b54]">Template name</label><input value={editing.name} maxLength={80} onChange={(event) => setEditing((current) => current && { ...current, name: event.target.value })} placeholder={editing.type === "signature" ? "e.g. Professional sign-off" : "e.g. First outreach"} className="h-11 w-full rounded-2xl border border-[#e6e8ec] bg-white px-4 text-sm text-[#2f2b54] outline-none focus:border-[#2f2b54]/40"/></div>
        {editing.type === "initial" && <div><label className="mb-2 block text-xs font-bold uppercase tracking-wide text-[#2f2b54]">Email subject</label><input value={editing.subject} maxLength={500} onChange={(event) => setEditing((current) => current && { ...current, subject: event.target.value })} placeholder="e.g. Quick intro — {{creatorName}}" className="h-11 w-full rounded-2xl border border-[#e6e8ec] bg-white px-4 text-sm text-[#2f2b54] outline-none focus:border-[#2f2b54]/40"/></div>}
        {editing.type === "signature" && editing.signatureKey && <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs text-emerald-900">Insert this reusable signature into an email with <code className="font-bold">{`{{signature_${editing.signatureKey}}}`}</code>.</div>}
        <div><label className="mb-2 block text-xs font-bold uppercase tracking-wide text-[#2f2b54]">{editing.type === "signature" ? "Signature body" : "Email body"}</label><SimpleEmailEditor value={editing.body} subject={editing.subject} variableGroups={variableGroups} onChange={(html) => setEditing((current) => current && { ...current, body: html })}/></div>
        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[#e6e8ec] px-5 py-4">{editing.id ? confirmDelete ? <div className="flex items-center gap-2"><span className="text-xs text-[#64748b]">Delete this template?</span><button type="button" onClick={() => void handleDelete()} disabled={deleting} className="h-9 rounded-full bg-red-500 px-3 text-xs font-bold text-white">{deleting ? "Deleting…" : "Yes, delete"}</button><button type="button" onClick={() => setConfirmDelete(false)} className="h-9 px-3 text-xs font-semibold text-[#64748b]">Cancel</button></div> : <button type="button" onClick={() => setConfirmDelete(true)} className="flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-red-500 hover:bg-red-50"><Trash2 size={14}/>Delete</button> : <div/>}<div className="flex items-center gap-2"><button type="button" onClick={closeEditor} disabled={saving || deleting} className="h-10 rounded-full px-4 text-sm font-semibold text-[#64748b]">Cancel</button><button type="button" onClick={() => void handleSave()} disabled={saving || deleting} className="h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] px-5 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving…" : editing.id ? "Save changes" : `Create ${editing.type === "signature" ? "signature" : "template"}`}</button></div></div>
    </div></div></Portal>}
    <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)}/>
  </div>
}
