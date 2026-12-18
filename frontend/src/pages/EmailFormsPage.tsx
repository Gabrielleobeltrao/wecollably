import { useEffect, useMemo, useState, type FormEvent } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { ArrowRight, Check, ChevronLeft, ChevronRight, Eye, FileText, Pencil, Plus, Search, Trash2, X } from "lucide-react"
import { deleteAdminEmailForm, deleteBusinessEmailForm, listAdminEmailForms, listAdminEmailFormResponses, listBusinessEmailForms, listBusinessEmailFormResponses, saveAdminEmailForm, saveBusinessEmailForm, type EmailForm, type EmailFormField, type EmailFormResponseRow } from "../lib/api"
import BusinessCampaigns from "./business/BusinessCampaigns"

type Props = { scope: "admin" | "business" }
type Section = "overview" | "templates" | "responses"
type ResponseSource = "all" | "email" | "campaign"
type Summary = { sent: number; viewed: number; visits: number; submitted: number }
type CampaignSummary = { total: number; pending: number; accepted: number; declined: number; withdrawn: number }
const emptyField = (): EmailFormField => ({ id: `field_${Math.random().toString(36).slice(2, 9)}`, label: "New question", type: "text", required: false, options: [] })
const fieldTypes: EmailFormField["type"][] = ["text", "email", "number", "textarea", "select", "checkbox"]
const emptySummary: Summary = { sent: 0, viewed: 0, visits: 0, submitted: 0 }
const emptyCampaignSummary: CampaignSummary = { total: 0, pending: 0, accepted: 0, declined: 0, withdrawn: 0 }

export default function EmailFormsPage({ scope }: Props) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const sectionKey = scope === "admin" ? "formsView" : "view"
  const requestedSection = searchParams.get(sectionKey)
  const section: Section = requestedSection === "templates" || requestedSection === "responses" || requestedSection === "overview" ? requestedSection : "overview"
  const [forms, setForms] = useState<EmailForm[]>([])
  const [rows, setRows] = useState<EmailFormResponseRow[]>([])
  const [stats, setStats] = useState<Summary>(emptySummary)
  const [campaignStats, setCampaignStats] = useState<CampaignSummary>(emptyCampaignSummary)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [selectedForm, setSelectedForm] = useState(() => new URLSearchParams(window.location.search).get("formId") || "")
  const [source, setSource] = useState<ResponseSource>(() => scope === "business" && ["email", "campaign"].includes(new URLSearchParams(window.location.search).get("source") || "") ? new URLSearchParams(window.location.search).get("source") as ResponseSource : "all")
  const [overviewSource, setOverviewSource] = useState<Exclude<ResponseSource, "all"> | "all">("all")
  const [status, setStatus] = useState(() => new URLSearchParams(window.location.search).get("status") || "")
  const [searchDraft, setSearchDraft] = useState("")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [editing, setEditing] = useState<EmailForm | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [fields, setFields] = useState<EmailFormField[]>([])
  const [selectedResponse, setSelectedResponse] = useState<EmailFormResponseRow | null>(null)
  const [campaignReview, setCampaignReview] = useState<{ campaignId: string; applicationId: string } | null>(null)
  const [previewForm, setPreviewForm] = useState<EmailForm | null>(null)
  const pageSize = 25

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(searchDraft.trim()); setPage(1) }, 250)
    return () => window.clearTimeout(timer)
  }, [searchDraft])

  async function refresh() {
    setLoading(true); setError("")
    try {
      const formData = scope === "admin" ? await listAdminEmailForms(section === "responses") : await listBusinessEmailForms(section === "responses")
      setForms(formData.forms)
      if (section !== "templates") {
        const filters = { formId: selectedForm, source: section === "overview" ? (scope === "business" ? overviewSource : "email" as const) : source, status, search, page: section === "overview" ? 1 : page, limit: section === "overview" ? 5 : pageSize }
        const responseData = scope === "admin" ? await listAdminEmailFormResponses(filters) : await listBusinessEmailFormResponses(filters)
        setRows(responseData.responses); setTotal(responseData.total); setStats(responseData.stats || emptySummary); setCampaignStats(responseData.campaignStats || emptyCampaignSummary)
      }
    } catch (cause: any) { setError(cause?.message || "Could not load forms") }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [scope, section, selectedForm, source, overviewSource, status, search, page])

  const maxPages = Math.max(1, Math.ceil(total / pageSize))
  const conversionRate = stats.sent ? Math.round((stats.submitted / stats.sent) * 100) : 0
  const selectedFormName = forms.find((form) => form.id === selectedForm)?.name

  function startEdit(form?: EmailForm) {
    setEditing(form || null); setName(form?.name || ""); setDescription(form?.description || "")
    setFields(form?.fields.map((field) => ({ ...field, options: [...field.options] })) || [emptyField()]); setEditOpen(true); setError("")
  }
  function updateField(id: string, patch: Partial<EmailFormField>) { setFields((current) => current.map((field) => field.id === id ? { ...field, ...patch } : field)) }
  async function save(event: FormEvent) {
    event.preventDefault(); setError("")
    try {
      const payload = { name: name.trim(), description: description.trim(), fields }
      if (scope === "admin") await saveAdminEmailForm(payload, editing?.id)
      else await saveBusinessEmailForm(payload, editing?.id)
      setEditOpen(false); setNotice("Form template saved"); await refresh()
    } catch (cause: any) { setError(cause?.message || "Could not save form template") }
  }
  async function remove(form: EmailForm) {
    if (!window.confirm(`Delete “${form.name}”? Existing form requests and responses will remain available in Forms.`)) return
    try {
      if (scope === "admin") await deleteAdminEmailForm(form.id)
      else await deleteBusinessEmailForm(form.id)
      setNotice("Form template deleted. Existing requests and responses were kept.")
      if (selectedForm === form.id) setSelectedForm("")
      await refresh()
    } catch (cause: any) { setError(cause?.message || "Could not delete form template") }
  }
  function openActivity(formId = "") {
    setSelectedForm(formId); setPage(1)
    const query = new URLSearchParams(searchParams)
    if (scope === "admin") query.set("tab", "forms")
    query.set(sectionKey, "responses")
    query.delete("status")
    setStatus("")
    if (!formId) query.delete("formId")
    if (formId) query.set("formId", formId)
    navigate(`${scope === "admin" ? "/adm/marketing" : "/business/forms"}?${query.toString()}`)
  }
  function setSection(next: Section) {
    const query = new URLSearchParams(searchParams)
    if (scope === "admin") query.set("tab", "forms")
    query.set(sectionKey, next)
    if (next !== "responses") {
      query.delete("formId")
      query.delete("status")
      setStatus("")
      setSearchDraft("")
      setSearch("")
    }
    setSelectedForm(next === "responses" ? (query.get("formId") || "") : "")
    setPage(1)
    setSearchParams(query)
  }

  function changeSource(next: ResponseSource) {
    setSource(next); setPage(1)
    const query = new URLSearchParams(searchParams)
    if (next === "all") query.delete("source")
    else query.set("source", next)
    setSearchParams(query)
  }

  return <section className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-7">
    <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div><div className="flex items-center gap-2 text-[#5e51a8]"><FileText size={18}/><span className="text-[10px] font-bold uppercase tracking-[.14em]">{scope === "admin" ? "Admin Email Center" : "WeCollab Business"}</span></div><h1 className="mt-1 text-xl font-bold text-[#2f2b54]">Forms</h1><p className="mt-1 text-xs text-[#64748b]">Manage reusable forms and review how recipients respond.</p></div>
      {section === "templates" && <button type="button" onClick={() => startEdit()} className="inline-flex h-9 items-center gap-2 rounded-full bg-[#2f2b54] px-4 text-xs font-bold text-white"><Plus size={14}/> New form template</button>}
    </header>
    <nav aria-label="Form sections" className="mb-5 flex w-full gap-1 overflow-x-auto rounded-xl border border-[#e6e8ec] bg-white p-1 sm:w-fit">{([{ id: "overview", label: "Overview" }, { id: "templates", label: "Form templates" }, { id: "responses", label: "Responses" }] as const).map((item) => <button key={item.id} type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => setSection(item.id)} className={`shrink-0 rounded-lg px-4 py-2 text-xs font-bold transition ${section === item.id ? "bg-[#f3effb] text-[#5e51a8]" : "text-[#77718f] hover:bg-[#faf9fc]"}`}>{item.label}</button>)}</nav>
    {error && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{error}</div>}{notice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">{notice}</div>}

    {section === "templates" ? <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {loading ? <p className="col-span-full rounded-2xl border border-[#e6e8ec] bg-white p-8 text-center text-xs text-[#64748b]">Loading templates…</p> : forms.length === 0 ? <div className="col-span-full rounded-2xl border border-dashed border-[#d9d3e6] bg-white p-10 text-center"><FileText size={26} className="mx-auto text-[#9a8bbd]"/><h2 className="mt-3 text-sm font-bold text-[#2f2b54]">No form templates yet</h2><p className="mt-1 text-xs text-[#64748b]">Create one here, then select it when composing an email.</p></div> : forms.map((form) => <article key={form.id} className="rounded-2xl border border-[#e6e8ec] bg-white p-4 shadow-sm"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><h2 className="truncate text-sm font-bold text-[#2f2b54]">{form.name}</h2><p className="mt-1 line-clamp-2 min-h-8 text-[11px] leading-4 text-[#64748b]">{form.description || "No description"}</p></div><span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-bold ${form.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{form.isActive ? "Active" : "Paused"}</span></div><div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#faf9fc] p-3"><Metric label="Sent" value={form.metrics?.sent || 0}/><Metric label="Visited" value={form.metrics?.viewed || 0}/><Metric label="Submitted" value={form.metrics?.submitted || 0}/></div><div className="mt-3 flex items-center justify-between gap-2"><span className="text-[10px] text-[#8c8699]">{form.fields.length} questions · {form.metrics?.visits || 0} total visits</span><div className="flex shrink-0 items-center gap-1"><button type="button" onClick={() => setPreviewForm(form)} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f7f3ff]"><Eye size={13}/> Preview</button><button type="button" onClick={() => openActivity(form.id)} className="h-8 rounded-lg px-2 text-[10px] font-bold text-[#64748b] hover:bg-[#f0f2f6]">Responses</button><button type="button" title="Edit template" onClick={() => startEdit(form)} className="grid h-8 w-8 place-items-center rounded-lg text-[#64748b] hover:bg-[#f0f2f6]"><Pencil size={13}/></button><button type="button" title="Delete template" onClick={() => void remove(form)} className="grid h-8 w-8 place-items-center rounded-lg text-[#b42318] hover:bg-red-50"><Trash2 size={13}/></button></div></div></article>)}
    </section> : section === "overview" ? <>
      <section className={`mb-5 grid grid-cols-2 gap-2 ${scope === "business" ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}><SummaryCard label="Email requests sent" value={stats.sent} detail="Email form requests"/><SummaryCard label="Email recipients visited" value={stats.viewed} detail={`${stats.visits} total visits`}/><SummaryCard label="Email responses" value={stats.submitted} detail={`${conversionRate}% of requests`}/><SummaryCard label="Awaiting email response" value={Math.max(0, stats.sent - stats.submitted)} detail="Email forms only"/>{scope === "business" && <SummaryCard label="Campaign applications" value={campaignStats.total} detail={`${campaignStats.pending} pending review`}/>}</section>
      <section className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eef0f3] px-4 py-3"><div><h2 className="text-sm font-bold text-[#2f2b54]">Recent form activity</h2><p className="mt-0.5 text-[10px] text-[#64748b]">{scope === "business" ? "The latest email responses and campaign applications" : "The latest email form responses"}</p></div><div className="flex flex-wrap items-center gap-4">{scope === "business" && <div role="group" aria-label="Quick filter activity" className="flex rounded-lg border border-[#e6e1ef] bg-[#faf9fc] p-0.5"><button type="button" aria-pressed={overviewSource === "all"} onClick={() => setOverviewSource("all")} className={`h-7 rounded-md px-2.5 text-[10px] font-bold transition ${overviewSource === "all" ? "bg-white text-[#51418d] shadow-sm" : "text-[#817a92] hover:text-[#51418d]"}`}>All</button><button type="button" aria-pressed={overviewSource === "email"} onClick={() => setOverviewSource("email")} className={`h-7 rounded-md px-2.5 text-[10px] font-bold transition ${overviewSource === "email" ? "bg-white text-[#51418d] shadow-sm" : "text-[#817a92] hover:text-[#51418d]"}`}>Email</button><button type="button" aria-pressed={overviewSource === "campaign"} onClick={() => setOverviewSource("campaign")} className={`h-7 rounded-md px-2.5 text-[10px] font-bold transition ${overviewSource === "campaign" ? "bg-white text-[#51418d] shadow-sm" : "text-[#817a92] hover:text-[#51418d]"}`}>Campaigns</button></div>}<button type="button" onClick={() => openActivity()} className="text-[10px] font-bold text-[#5e51a8] hover:underline">View all responses</button></div></div>{loading ? <p className="p-6 text-center text-xs text-[#64748b]">Loading…</p> : rows.length === 0 ? <div className="p-7 text-center"><p className="text-xs font-semibold text-[#514a68]">No form activity yet</p><p className="mt-1 text-[10px] text-[#9690a4]">Create a template, then use it in an email or campaign.</p><button type="button" onClick={() => setSection("templates")} className="mt-3 h-8 rounded-full border border-[#e6e8ec] px-3 text-[10px] font-bold text-[#5e51a8]">Browse templates</button></div> : <div className="divide-y divide-[#eef0f3]">{rows.map((row) => <ResponseActivityItem key={row.id} row={row} onOpen={() => setSelectedResponse(row)} />)}</div>}</section>
      <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => setSection("templates")} className="inline-flex h-9 items-center gap-2 rounded-full border border-[#e6e8ec] bg-white px-4 text-xs font-bold text-[#5e51a8]"><FileText size={14}/> Manage templates</button><button type="button" onClick={() => openActivity()} className="inline-flex h-9 items-center gap-2 rounded-full gradient-brand px-4 text-xs font-bold text-white">Review responses <ArrowRight size={14}/></button></div>
    </> : <>
      {scope !== "business" || source === "email" ? <section className="mb-5 grid grid-cols-2 gap-2 lg:grid-cols-4"><SummaryCard label="Requests sent" value={stats.sent} detail="Email forms"/><SummaryCard label="Unique recipients visited" value={stats.viewed} detail={`${stats.visits} total visits`}/><SummaryCard label="Responses submitted" value={stats.submitted} detail={`${conversionRate}% of email requests`}/><SummaryCard label="Awaiting response" value={Math.max(0, stats.sent - stats.submitted)} detail="Email forms only"/></section> : source === "campaign" ? <section className="mb-5 grid grid-cols-2 gap-2 lg:grid-cols-4"><SummaryCard label="Campaign applications" value={campaignStats.total} detail="Submitted forms"/><SummaryCard label="Pending review" value={campaignStats.pending} detail="Awaiting a decision"/><SummaryCard label="Accepted" value={campaignStats.accepted} detail="Campaign applications"/><SummaryCard label="Declined" value={campaignStats.declined} detail="Campaign applications"/></section> : <section className="mb-5 grid grid-cols-2 gap-2 lg:grid-cols-4"><SummaryCard label="Email requests" value={stats.sent} detail={`${stats.submitted} submitted`}/><SummaryCard label="Email visits" value={stats.viewed} detail={`${stats.visits} total visits`}/><SummaryCard label="Campaign applications" value={campaignStats.total} detail="Submitted application forms"/><SummaryCard label="Pending campaigns" value={campaignStats.pending} detail="Awaiting a decision"/></section>}
      <section aria-label="Filter responses" className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#e6e8ec] bg-white p-2"><label className="relative min-w-[180px] flex-1"><Search size={13} className="absolute left-3 top-2.5 text-[#98a2b3]"/><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search responses" className="h-8 w-full rounded-lg border border-transparent bg-[#faf9fc] pl-9 pr-3 text-[11px] outline-none focus:border-[#ded6ed]"/></label>{scope === "business" && <select aria-label="Filter by response source" value={source} onChange={(event) => changeSource(event.target.value as ResponseSource)} className="h-8 rounded-lg border border-[#e6e8ec] bg-white px-2 text-[11px] text-[#514a68]"><option value="all">All responses</option><option value="email">Email forms</option><option value="campaign">Campaign applications</option></select>}<select aria-label="Filter by form" value={selectedForm} onChange={(event) => { setSelectedForm(event.target.value); setPage(1) }} className="h-8 max-w-[45%] rounded-lg border border-[#e6e8ec] bg-white px-2 text-[11px] text-[#514a68] sm:max-w-xs"><option value="">All forms</option>{forms.map((form) => <option key={form.id} value={form.id}>{form.name}{form.isDeleted ? " · Deleted" : ""}</option>)}</select></section>
      <section className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white shadow-sm"><div className="flex items-center justify-between border-b border-[#eef0f3] px-4 py-3"><h2 className="text-sm font-bold text-[#2f2b54]">{scope === "business" && source === "campaign" ? "Campaign applications" : scope === "business" && source === "all" ? "Responses and campaign applications" : "Form responses"}</h2><span className="text-[10px] text-[#64748b]">{total} total</span></div>{loading ? <p className="p-8 text-center text-xs text-[#64748b]">Loading…</p> : rows.length === 0 ? <p className="p-8 text-center text-xs text-[#64748b]">No responses match these filters.</p> : <div className="divide-y divide-[#eef0f3]">{rows.map((row) => <ResponseActivityItem key={row.id} row={row} onOpen={() => setSelectedResponse(row)} />)}</div>}
        {total > pageSize && <footer className="flex items-center justify-between border-t border-[#eef0f3] px-4 py-3"><span className="text-[10px] text-[#64748b]">Page {page} of {maxPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} className="grid h-8 w-8 place-items-center rounded-full border border-[#e6e8ec] disabled:opacity-40"><ChevronLeft size={14}/></button><button type="button" disabled={page >= maxPages} onClick={() => setPage((value) => value + 1)} className="grid h-8 w-8 place-items-center rounded-full border border-[#e6e8ec] disabled:opacity-40"><ChevronRight size={14}/></button></div></footer>}
      </section>
    </>}

    {editOpen && <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#201b3c]/45 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditOpen(false) }}><form onSubmit={(event) => void save(event)} className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-3"><div><span className="text-[9px] font-bold uppercase tracking-[.14em] text-[#8173a8]">Form templates</span><h2 className="mt-1 text-lg font-bold text-[#2f2b54]">{editing ? "Edit form template" : "Create a form template"}</h2><p className="mt-1 text-xs text-[#64748b]">Set up the form people will receive from your email.</p></div><button type="button" onClick={() => setEditOpen(false)} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-[#f0f2f6]"><X size={18}/></button></div>
      <div className="rounded-2xl border border-[#e6e8ec] bg-[#fcfbfe] p-4"><h3 className="mb-3 text-xs font-bold text-[#514a68]">Form details</h3><label className="mb-3 block"><span className="mb-1 block text-[10px] font-semibold text-[#77718f]">Template name</span><input required value={name} onChange={(event) => setName(event.target.value)} placeholder="For example, Creator partnership inquiry" className="h-10 w-full rounded-xl border border-[#e6e8ec] bg-white px-3 text-xs outline-none focus:border-[#b7a9d5]"/></label><label className="block"><span className="mb-1 block text-[10px] font-semibold text-[#77718f]">Description for recipients</span><textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Explain what this form is for" rows={2} className="w-full rounded-xl border border-[#e6e8ec] bg-white px-3 py-2 text-xs outline-none focus:border-[#b7a9d5]"/></label></div>
      <div className="mt-5"><div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-xs font-bold text-[#514a68]">Questions</h3><p className="mt-0.5 text-[10px] text-[#9690a4]">{fields.length} {fields.length === 1 ? "question" : "questions"} in this form</p></div><button type="button" onClick={() => setFields((current) => [...current, emptyField()])} className="inline-flex h-8 items-center gap-1 rounded-full border border-[#ded6ed] px-3 text-[10px] font-bold text-[#5e51a8]"><Plus size={12}/> Add question</button></div>
        <div className="space-y-2">{fields.map((field, index) => <article key={field.id} className="rounded-2xl border border-[#e6e8ec] p-3 sm:p-4"><div className="mb-2 flex items-center justify-between"><span className="text-[9px] font-bold uppercase tracking-wide text-[#9690a4]">Question {index + 1}</span><button type="button" aria-label={`Remove ${field.label}`} onClick={() => setFields((current) => current.filter((item) => item.id !== field.id))} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-[#a34d58] hover:bg-red-50"><Trash2 size={12}/> Remove</button></div><div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_160px]"><label><span className="mb-1 block text-[9px] font-semibold text-[#77718f]">Question label</span><input required value={field.label} onChange={(event) => updateField(field.id, { label: event.target.value })} placeholder="What would you like to know?" className="h-9 w-full rounded-lg border border-[#e6e8ec] px-2.5 text-xs outline-none focus:border-[#b7a9d5]"/></label><label><span className="mb-1 block text-[9px] font-semibold text-[#77718f]">Answer type</span><select value={field.type} onChange={(event) => updateField(field.id, { type: event.target.value as EmailFormField["type"], options: event.target.value === "select" && !field.options.length ? ["Option 1"] : field.options })} className="h-9 w-full rounded-lg border border-[#e6e8ec] bg-white px-2.5 text-xs">{fieldTypes.map((type) => <option key={type} value={type}>{type === "textarea" ? "Long answer" : type === "select" ? "Choose from a list" : type === "checkbox" ? "Yes / No" : type[0].toUpperCase() + type.slice(1)}</option>)}</select></label></div>{field.type === "select" && <label className="mt-2 block"><span className="mb-1 block text-[9px] font-semibold text-[#77718f]">Options, separated by commas</span><input value={field.options.join(", ")} onChange={(event) => updateField(field.id, { options: event.target.value.split(",").map((part) => part.trim()).filter(Boolean) })} placeholder="Option 1, Option 2" className="h-9 w-full rounded-lg border border-[#e6e8ec] px-2.5 text-xs"/></label>}<label className="mt-3 inline-flex items-center gap-2 text-[10px] font-medium text-[#514a68]"><input type="checkbox" checked={field.required} onChange={(event) => updateField(field.id, { required: event.target.checked })} className="accent-[#655393]"/>Required question</label></article>)}</div>
      </div><div className="mt-5 flex justify-end gap-2 border-t border-[#eef0f3] pt-4"><button type="button" onClick={() => setEditOpen(false)} className="h-9 rounded-full px-4 text-xs text-[#64748b]">Cancel</button><button type="submit" className="inline-flex h-9 items-center gap-1.5 rounded-full gradient-brand px-4 text-xs font-bold text-white"><Check size={13}/> Save template</button></div></form></div>}
    {previewForm && <FormPreviewModal form={previewForm} onClose={() => setPreviewForm(null)} onEdit={() => { const form = previewForm; setPreviewForm(null); startEdit(form) }} />}
    {selectedResponse && <ResponseModal response={selectedResponse} scope={scope} onClose={() => setSelectedResponse(null)} onReviewCampaign={(campaignId, applicationId) => { setSelectedResponse(null); setCampaignReview({ campaignId, applicationId }) }} />}
    {scope === "business" && campaignReview && <BusinessCampaigns modalOnly initialCampaignId={campaignReview.campaignId} initialApplicationId={campaignReview.applicationId} onModalClose={() => setCampaignReview(null)} />}
  </section>
}

function FormPreviewModal({ form, onClose, onEdit }: { form: EmailForm; onClose: () => void; onEdit: () => void }) {
  return <div className="fixed inset-0 z-[1505] flex items-center justify-center bg-[#201b3c]/45 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section role="dialog" aria-modal="true" aria-label={`Preview ${form.name}`} className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl"><header className="flex items-start justify-between gap-3 border-b border-[#eef0f3] px-5 py-4"><div><span className="text-[9px] font-bold uppercase tracking-[.14em] text-[#8173a8]">Form preview</span><h2 className="mt-1 text-base font-bold text-[#2f2b54]">{form.name}</h2>{form.description && <p className="mt-1 text-xs leading-5 text-[#64748b]">{form.description}</p>}</div><button type="button" onClick={onClose} aria-label="Close preview" className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-[#f0f2f6]"><X size={17}/></button></header><div className="space-y-3 bg-[#fcfbfe] p-5">{form.fields.map((field, index) => <div key={field.id} className="rounded-xl border border-[#e6e8ec] bg-white p-3.5"><label className="mb-2 block text-xs font-semibold text-[#514a68]">{field.label || `Question ${index + 1}`} {field.required && <span className="text-[#b65063">*</span>}</label>{field.type === "textarea" ? <div className="h-20 rounded-lg border border-[#e6e8ec] bg-[#faf9fc]"/> : field.type === "select" ? <div className="flex h-9 items-center justify-between rounded-lg border border-[#e6e8ec] px-3 text-[10px] text-[#9690a4]"><span>Select an option</span><ChevronRight size={13}/></div> : field.type === "checkbox" ? <div className="flex items-center gap-2 text-[10px] text-[#77718f]"><span className="h-4 w-4 rounded border border-[#d7d3df]"/>Yes</div> : <div className="h-9 rounded-lg border border-[#e6e8ec] bg-[#faf9fc]"/>}{field.type === "select" && field.options.length > 0 && <p className="mt-2 text-[9px] text-[#9690a4]">Options: {field.options.join(" · ")}</p>}</div>)}</div><footer className="flex justify-end gap-2 border-t border-[#eef0f3] px-5 py-4"><button type="button" onClick={onClose} className="h-9 rounded-full px-4 text-xs text-[#64748b]">Close</button><button type="button" onClick={onEdit} className="inline-flex h-9 items-center gap-1.5 rounded-full gradient-brand px-4 text-xs font-bold text-white"><Pencil size={13}/> Edit template</button></footer></section></div>
}

function Metric({ label, value }: { label: string; value: number }) { return <div><div className="text-[9px] text-[#888197]">{label}</div><div className="mt-0.5 text-sm font-bold text-[#2f2b54]">{Number(value || 0).toLocaleString()}</div></div> }
function SummaryCard({ label, value, detail }: { label: string; value: number; detail: string }) { return <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 shadow-sm"><div className="text-[10px] font-semibold text-[#64748b]">{label}</div><div className="mt-1 text-2xl font-bold text-[#2f2b54]">{Number(value || 0).toLocaleString()}</div><div className="mt-1 text-[9px] text-[#9690a4]">{detail}</div></div> }
function ResponseActivityItem({ row, onOpen }: { row: EmailFormResponseRow; onOpen: () => void }) {
  const campaign = row.source === "campaign"
  const statusStyle = campaign
    ? row.applicationStatus === "accepted" ? "bg-emerald-50 text-emerald-700" : row.applicationStatus === "declined" || row.applicationStatus === "withdrawn" ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-800"
    : row.deliveryStatus === "failed" ? "bg-red-50 text-red-700" : row.submittedAt ? "bg-emerald-50 text-emerald-700" : row.firstViewedAt ? "bg-violet-50 text-violet-700" : "bg-amber-50 text-amber-700"
  const statusLabel = campaign ? row.applicationStatus[0].toUpperCase() + row.applicationStatus.slice(1)
    : row.deliveryStatus === "failed" ? "Send failed" : row.submittedAt ? "Submitted" : row.firstViewedAt ? "Visited" : row.deliveryStatus === "pending" ? "Sending" : "Sent"
  return <button type="button" onClick={onOpen} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-[#fbfaff]"><span className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] font-bold ${statusStyle}`}>{statusLabel}</span><span className="min-w-[170px] flex-1"><strong className="block truncate text-xs text-[#2f2b54]">{row.recipientName || row.recipientEmail || "Creator"}</strong><span className="mt-0.5 block truncate text-[10px] text-[#64748b]"><span className={`font-semibold ${campaign ? "text-[#5e51a8]" : "text-[#7c758d]"}`}>{campaign ? "Campaign application" : "Email form"}</span> · {campaign ? `${row.formName} · ${row.campaignTitle}${row.creatorUsername ? ` · @${row.creatorUsername}` : ""}` : `${row.formName} · ${row.subject || "No subject"}`}</span></span><span className="shrink-0 text-[10px] text-[#64748b]">{campaign ? `Applied ${new Date(row.createdAt).toLocaleDateString()}` : row.firstViewedAt ? `Visited ${new Date(row.firstViewedAt).toLocaleDateString()}` : `Sent ${new Date(row.createdAt).toLocaleDateString()}`}{!campaign && row.viewCount > 1 ? ` · ${row.viewCount} visits` : ""}</span><ChevronRight size={14} className="shrink-0 text-[#98a2b3]" /></button>
}
function ResponseModal({ response, scope, onClose, onReviewCampaign }: { response: EmailFormResponseRow; scope: "admin" | "business"; onClose: () => void; onReviewCampaign: (campaignId: string, applicationId: string) => void }) {
  const navigate = useNavigate()
  const labels = useMemo(() => new Map(response.fields.map((field) => [field.id, field.label])), [response.fields])
  const answers = response.answers || {}
  const campaignResponse = response.source === "campaign"
  return <div className="fixed inset-0 z-[1510] flex items-center justify-center bg-[#201b3c]/45 p-3" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section role="dialog" aria-modal="true" className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><span className={`inline-flex rounded-full px-2.5 py-1 text-[9px] font-bold ${campaignResponse ? "bg-[#f1edf8] text-[#5e51a8]" : "bg-slate-50 text-slate-500"}`}>{campaignResponse ? "Campaign application" : "Email form response"}</span><h2 className="mt-2 text-base font-bold text-[#2f2b54]">{campaignResponse ? `${response.recipientName || "Creator"} · ${response.formName}` : response.formName}</h2>{campaignResponse ? <><p className="mt-1 text-xs text-[#64748b]">{response.creatorUsername ? `@${response.creatorUsername} · ` : ""}{response.campaignTitle}</p><p className="mt-1 text-[10px] text-[#8c8699]">Applied {new Date(response.createdAt).toLocaleString()} · Status: {response.applicationStatus}</p></> : <><p className="mt-1 text-xs text-[#64748b]">{response.recipientName ? `${response.recipientName} · ` : ""}{response.recipientEmail}</p><p className="mt-1 text-[10px] text-[#8c8699]">{response.deliveryStatus === "failed" ? "Email send failed" : response.deliveryStatus === "pending" ? "Email send pending" : `Sent ${new Date(response.createdAt).toLocaleString()}`}{response.firstViewedAt ? ` · First visited ${new Date(response.firstViewedAt).toLocaleString()}` : " · Not visited"}{response.submittedAt ? ` · Submitted ${new Date(response.submittedAt).toLocaleString()}` : ""}</p></>}</div><button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-[#f0f2f6]"><X size={17}/></button></div>
    <div className="mt-4 space-y-2">{response.answers ? response.fields.map((field) => <div key={field.id} className="rounded-xl bg-[#f8f7fb] p-3"><div className="text-[10px] font-bold text-[#64748b]">{labels.get(field.id) || field.id}</div><div className="mt-1 break-words text-xs text-[#2f2b54]">{typeof answers[field.id] === "boolean" ? (answers[field.id] ? "Yes" : "No") : answers[field.id] || "—"}</div></div>) : <p className="text-xs text-[#64748b]">No response submitted yet.</p>}
      {scope === "business" && campaignResponse && response.campaignId && <button type="button" onClick={() => { const applicationId = response.applicationId || response.id.replace(/^campaign:/, ""); onReviewCampaign(response.campaignId!, applicationId) }} className="mt-2 inline-flex h-9 items-center gap-2 rounded-full bg-[#2f2b54] px-4 text-xs font-bold text-white">Review in Campaigns <ChevronRight size={14}/></button>}
      {scope === "business" && !campaignResponse && response.conversationId && <button type="button" onClick={() => { onClose(); navigate(`/business/inbox?conversationId=${encodeURIComponent(response.conversationId!)}`) }} className="mt-2 h-9 rounded-full border border-[#ded6ed] px-4 text-xs font-bold text-[#5e51a8]">Open email conversation</button>}
    </div>
  </section></div>
}
