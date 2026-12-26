import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import BusinessSelect from "../../components/business/BusinessSelect"
import { useNavigate } from "react-router-dom"
import {
  ArrowUpRight, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, DollarSign, Eye,
  Mail, Megaphone, MessageCircle, Pencil, Plus, UsersRound, X,
  Trash2,
} from "lucide-react"
import Portal from "../../components/Portal"
import BusinessCreatorContactModal from "../../components/business/BusinessCreatorContactModal"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import {
  createBusinessCampaign, decideBusinessCampaignApplication, getBusinessCampaign,
  listBusinessCampaigns, listBusinessEmailForms, saveBusinessEmailForm, updateBusinessCampaign, updateBusinessCampaignStatus,
  toPublicUrl, type BusinessCampaign, type BusinessCampaignApplication,
  type BusinessCampaignPayload, type CampaignDeliverable, type EmailForm, type EmailFormField,
} from "../../lib/api"

type CampaignFilter = "all" | BusinessCampaign["status"]
type CampaignFormState = {
  title: string
  description: string
  compensationType: "paid" | "gift" | "unpaid"
  minUsd: string
  maxUsd: string
  compensationDetails: string
  deliverables: CampaignDeliverable[]
  deliverableNotes: string
  creatorSlots: string
  applicationDeadline: string
  applicationFormId: string
  status: "draft" | "open"
}

const DELIVERABLE_OPTIONS: Array<{ id: CampaignDeliverable; label: string }> = [
  { id: "video", label: "Video" }, { id: "stories", label: "Stories" },
  { id: "reels", label: "Reels" }, { id: "post", label: "Post" },
  { id: "in_person", label: "In person" }, { id: "event", label: "Event" },
  { id: "other", label: "Other" },
]
const FILTERS: Array<{ id: CampaignFilter; label: string }> = [
  { id: "all", label: "All campaigns" }, { id: "open", label: "Open" },
  { id: "draft", label: "Drafts" }, { id: "closed", label: "Closed" },
  { id: "archived", label: "Archived" },
]

function emptyForm(): CampaignFormState {
  return {
    title: "", description: "", compensationType: "paid", minUsd: "", maxUsd: "",
    compensationDetails: "", deliverables: [], deliverableNotes: "", creatorSlots: "",
    applicationDeadline: "", applicationFormId: "", status: "draft",
  }
}

function newApplicationField(): EmailFormField {
  return { id: `field_${Math.random().toString(36).slice(2, 10)}`, label: "New question", type: "text", required: false, options: [] }
}

function campaignForm(campaign: BusinessCampaign): CampaignFormState {
  return {
    title: campaign.title, description: campaign.description,
    compensationType: campaign.compensation.type,
    minUsd: campaign.compensation.minUsd == null ? "" : String(campaign.compensation.minUsd),
    maxUsd: campaign.compensation.maxUsd == null ? "" : String(campaign.compensation.maxUsd),
    compensationDetails: campaign.compensation.details || "",
    deliverables: campaign.deliverables, deliverableNotes: campaign.deliverableNotes || "",
    creatorSlots: campaign.creatorSlots == null ? "" : String(campaign.creatorSlots),
    applicationDeadline: campaign.applicationDeadline ? new Date(campaign.applicationDeadline).toISOString().slice(0, 10) : "",
    applicationFormId: campaign.applicationForm?.id || "",
    status: campaign.status === "open" ? "open" : "draft",
  }
}

function toPayload(form: CampaignFormState): BusinessCampaignPayload {
  const paid = form.compensationType === "paid"
  return {
    title: form.title.trim(), description: form.description.trim(),
    compensation: {
      type: form.compensationType,
      minUsd: paid && form.minUsd !== "" ? Number(form.minUsd) : null,
      maxUsd: paid && form.maxUsd !== "" ? Number(form.maxUsd) : null,
      details: paid ? "" : form.compensationDetails.trim(),
    },
    deliverables: form.deliverables, deliverableNotes: form.deliverableNotes.trim(),
    creatorSlots: form.creatorSlots === "" ? null : Number(form.creatorSlots),
    applicationDeadline: form.applicationDeadline ? new Date(`${form.applicationDeadline}T23:59:59`).toISOString() : null,
    applicationFormId: form.applicationFormId || null,
    status: form.status,
  }
}

function statusLabel(status: BusinessCampaign["status"]) {
  return status === "open" ? "Open" : status === "draft" ? "Draft" : status === "closed" ? "Closed" : "Archived"
}

function money(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value)
}

function dateLabel(value?: string | null) {
  if (!value) return "No deadline"
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return "No deadline"
  return `Apply by ${date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
}

function compensationLabel(campaign: BusinessCampaign) {
  if (campaign.compensation.type === "paid") {
    if (campaign.compensation.minUsd == null || campaign.compensation.maxUsd == null) return "Paid collaboration"
    return campaign.compensation.minUsd === campaign.compensation.maxUsd
      ? money(campaign.compensation.minUsd)
      : `${money(campaign.compensation.minUsd)}–${money(campaign.compensation.maxUsd)}`
  }
  return campaign.compensation.type === "gift" ? "Gifted collaboration" : "Unpaid collaboration"
}

function ApplicationStatus({ status }: { status: BusinessCampaignApplication["status"] }) {
  const styles = status === "accepted" ? "bg-emerald-50 text-emerald-700" : status === "declined" ? "bg-slate-100 text-slate-600" : status === "withdrawn" ? "bg-amber-50 text-amber-700" : "bg-violet-50 text-violet-700"
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold ${styles}`}>{status[0].toUpperCase() + status.slice(1)}</span>
}

type BusinessCampaignsProps = {
  modalOnly?: boolean
  initialCampaignId?: string
  initialApplicationId?: string
  onModalClose?: () => void
}

export default function BusinessCampaigns({ modalOnly = false, initialCampaignId, initialApplicationId, onModalClose }: BusinessCampaignsProps = {}) {
  const { overview } = useBusinessWorkspace()
  const navigate = useNavigate()
  const permissions = overview.membership.permissions
  const canCreateCampaigns = permissions.canCreateCampaigns === true
  const canManageCampaignApplications = permissions.canManageCampaignApplications === true
  const canSendCampaignContact = ["owner", "admin"].includes(overview.membership.role)
    || overview.mailboxes.some((mailbox) => {
      if (!mailbox.isActive) return false
      if (permissions.mailboxPermissions) return permissions.mailboxPermissions.some((item) => item.mailboxId === mailbox.id && item.canSendEmail)
      const inScope = permissions.mailboxIds === null || permissions.mailboxIds.includes(mailbox.id)
      return permissions.canReadInbox && permissions.canSendEmail && inScope
    })
  const [filter, setFilter] = useState<CampaignFilter>("all")
  const [campaigns, setCampaigns] = useState<BusinessCampaign[]>([])
  const [selectedId, setSelectedId] = useState(() => initialCampaignId || new URLSearchParams(window.location.search).get("campaignId") || "")
  const [selectedApplicationId, setSelectedApplicationId] = useState(() => initialApplicationId || new URLSearchParams(window.location.search).get("applicationId") || "")
  const [selected, setSelected] = useState<BusinessCampaign | null>(null)
  const [detailsCollapsed, setDetailsCollapsed] = useState(false)
  const [applications, setApplications] = useState<BusinessCampaignApplication[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [decisionId, setDecisionId] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [contactCreator, setContactCreator] = useState<{
    applicationId: string
    name: string
    platformEmail: string
    applicationConversationId: string | null
    applicationMailboxId: string | null
  } | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<BusinessCampaign | null>(null)
  const [form, setForm] = useState<CampaignFormState>(emptyForm)
  const [applicationForms, setApplicationForms] = useState<EmailForm[]>([])
  const [quickFormOpen, setQuickFormOpen] = useState(false)
  const [quickFormSaving, setQuickFormSaving] = useState(false)
  const [quickFormName, setQuickFormName] = useState("")
  const [quickFormDescription, setQuickFormDescription] = useState("")
  const [quickFormFields, setQuickFormFields] = useState<EmailFormField[]>([newApplicationField()])
  const [quickFormError, setQuickFormError] = useState("")
  const detailRequestRef = useRef(0)

  const refreshList = useCallback(async () => {
    setListLoading(true)
    try {
      const result = await listBusinessCampaigns("all")
      setCampaigns(result.campaigns)
      setError("")
    } catch (cause: any) {
      setError(cause?.message || "Could not load campaigns.")
    } finally {
      setListLoading(false)
    }
  }, [])

  const refreshDetail = useCallback(async (id: string) => {
    const requestId = ++detailRequestRef.current
    if (!id) { setSelected(null); setApplications([]); setDetailLoading(false); return }
    setSelected(null)
    setApplications([])
    setDetailLoading(true)
    try {
      const result = await getBusinessCampaign(id)
      if (requestId !== detailRequestRef.current) return
      setSelected(result.campaign)
      setApplications(result.applications)
      setError("")
    } catch (cause: any) {
      if (requestId !== detailRequestRef.current) return
      setError(cause?.message || "Could not load this campaign.")
    } finally {
      if (requestId === detailRequestRef.current) setDetailLoading(false)
    }
  }, [])

  useEffect(() => { if (!modalOnly) void refreshList() }, [modalOnly, refreshList])
  useEffect(() => { if (!modalOnly) listBusinessEmailForms().then((result) => setApplicationForms(result.forms.filter((item) => item.isActive && !item.isDeleted))).catch(() => setApplicationForms([])) }, [modalOnly])
  useEffect(() => { void refreshDetail(selectedId) }, [selectedId, refreshDetail])
  useEffect(() => {
    if (!selectedApplicationId || !applications.length) return
    const applicationCard = Array.from(document.querySelectorAll<HTMLElement>("[data-application-id]"))
      .find((element) => element.dataset.applicationId === selectedApplicationId)
    applicationCard?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [applications, selectedApplicationId])

  useEffect(() => {
    if (!selectedId) return
    let active = true
    const timer = window.setInterval(() => {
      getBusinessCampaign(selectedId).then((result) => {
        if (active) setApplications(result.applications)
      }).catch(() => {})
    }, 20_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [selectedId])

  const visibleCampaigns = useMemo(() => filter === "all" ? campaigns : campaigns.filter((campaign) => campaign.status === filter), [campaigns, filter])
  const applicationCount = useMemo(() => campaigns.reduce((sum, campaign) => sum + campaign.applicationCount, 0), [campaigns])

  function closeCampaignOverview() {
    setSelectedId("")
    setSelectedApplicationId("")
    if (modalOnly) onModalClose?.()
  }

  function openCreate() {
    if (!canCreateCampaigns) return
    setSelectedId(""); setEditing(null); setForm(emptyForm()); setError(""); setNotice(""); setFormOpen(true)
  }

  function openEdit(campaign: BusinessCampaign) {
    if (!canCreateCampaigns) return
    setSelectedId(""); setEditing(campaign); setForm(campaignForm(campaign)); setError(""); setNotice(""); setFormOpen(true)
  }

  async function saveCampaign(event: FormEvent) {
    event.preventDefault()
    if (saving || !canCreateCampaigns) return
    setSaving(true); setError("")
    try {
      const payload = toPayload(form)
      const result = editing
        ? await updateBusinessCampaign(editing.id, payload)
        : await createBusinessCampaign(payload)
      setSelectedId(result.campaign.id)
      setFormOpen(false)
      setNotice(editing ? "Campaign updated." : "Campaign created.")
      await refreshList()
      await refreshDetail(result.campaign.id)
    } catch (cause: any) {
      setError(cause?.message || "Could not save this campaign.")
    } finally { setSaving(false) }
  }

  function openQuickForm() {
    setQuickFormName(""); setQuickFormDescription(""); setQuickFormFields([newApplicationField()]); setQuickFormError(""); setQuickFormOpen(true)
  }

  async function saveQuickForm(event: FormEvent) {
    event.preventDefault()
    if (quickFormSaving || !quickFormFields.length) return
    setQuickFormSaving(true); setQuickFormError("")
    try {
      const result = await saveBusinessEmailForm({ name: quickFormName.trim(), description: quickFormDescription.trim(), fields: quickFormFields })
      setApplicationForms((current) => [result.form, ...current.filter((item) => item.id !== result.form.id)])
      setForm((current) => ({ ...current, applicationFormId: result.form.id }))
      setQuickFormOpen(false)
    } catch (cause: any) {
      setQuickFormError(cause?.message || "Could not save this form.")
    } finally { setQuickFormSaving(false) }
  }

  async function changeStatus(status: BusinessCampaign["status"]) {
    if (!selected || !canCreateCampaigns) return
    setSaving(true); setError("")
    try {
      await updateBusinessCampaignStatus(selected.id, status)
      await refreshList()
      await refreshDetail(selected.id)
      setNotice(`Campaign ${statusLabel(status).toLowerCase()}.`)
    } catch (cause: any) { setError(cause?.message || "Could not update this campaign.") }
    finally { setSaving(false) }
  }

  async function decide(application: BusinessCampaignApplication, status: "accepted" | "declined") {
    if (decisionId || !canManageCampaignApplications) return
    setDecisionId(application.id); setError("")
    try {
      const result = await decideBusinessCampaignApplication(application.id, status)
      await refreshDetail(selectedId)
      await refreshList()
      setNotice(result.notificationSent
        ? `Application ${status}. The creator was notified in their WeCollab inbox.`
        : `Application ${status}. The decision was saved; the creator notification could not be delivered.`)
    } catch (cause: any) { setError(cause?.message || "Could not update this application.") }
    finally { setDecisionId("") }
  }

  function openCreatorContact(application: BusinessCampaignApplication) {
    const username = String(application.creator.username || "").trim().toLowerCase()
    const domain = String(overview.mailDomain || "").trim().toLowerCase()
    if (!username || !domain) {
      setError("This creator’s WeCollab contact address is unavailable.")
      return
    }
    setError("")
    setContactCreator({
      applicationId: application.id,
      name: application.creator.name,
      platformEmail: `${username}@${domain}`,
      applicationConversationId: application.applicationConversationId,
      applicationMailboxId: application.applicationMailboxId,
    })
  }

  function openApplicationConversation(application: BusinessCampaignApplication) {
    if (!application.businessContactConversationId || !application.businessContactMailboxId) return
    const params = new URLSearchParams({
      conversationId: application.businessContactConversationId,
      mailboxId: application.businessContactMailboxId,
    })
    navigate(`/business/inbox?${params.toString()}`)
  }

  function handleContactSent(result?: { conversationId: string; mailboxId: string }) {
    if (result && contactCreator) {
      setApplications((current) => current.map((application) => application.id === contactCreator.applicationId
        ? {
          ...application,
          businessContactConversationId: result.conversationId,
          businessContactMailboxId: result.mailboxId,
          conversationUnreadCount: 0,
        }
        : application))
    }
    setNotice(import.meta.env.DEV
      ? `Demo complete for ${contactCreator?.name}. No email was sent.`
      : `Email sent to ${contactCreator?.name}. Replies will appear in the selected Business inbox.`)
  }

  function toggleDeliverable(id: CampaignDeliverable) {
    setForm((current) => ({ ...current, deliverables: current.deliverables.includes(id) ? current.deliverables.filter((item) => item !== id) : [...current.deliverables, id] }))
  }

  const pendingApplicationCount = applications.filter((application) => application.status === "pending").length

  return <main className={`${modalOnly ? "hidden" : "mx-auto flex w-full max-w-[1500px] flex-col gap-5 px-4 py-5 sm:px-6 lg:px-10 lg:py-7"}`}>
    <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-[#2f2b54]">Campaigns</h1>
        <p className="mt-1 max-w-2xl text-sm leading-5 text-[#77718f]">Create opportunities and review creator applications.</p>
      </div>
      {canCreateCampaigns && <button type="button" onClick={openCreate} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1] px-4 text-xs font-bold text-white transition hover:opacity-90"><Plus size={15} /> Create campaign</button>}
    </header>

    <section className="grid gap-3 sm:grid-cols-3" aria-label="Campaign overview">
      <div className="flex items-center gap-3 rounded-2xl border border-[#e8e5f0] bg-white px-4 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><CheckCircle2 size={17} /></span><div><div className="text-[11px] font-semibold text-[#8b849c]">Open campaigns</div><div className="text-xl font-extrabold leading-6 text-[#2f2b54]">{campaigns.filter((item) => item.status === "open").length}</div></div></div>
      <div className="flex items-center gap-3 rounded-2xl border border-[#e8e5f0] bg-white px-4 py-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#fbf4e8] text-[#ad7a29]"><UsersRound size={17} /></span><div><div className="text-[11px] font-semibold text-[#8b849c]">Creator applications</div><div className="text-xl font-extrabold leading-6 text-[#2f2b54]">{applicationCount}</div></div></div>
    </section>

    {(error || notice) && <div className={`flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-xs ${error ? "border border-red-100 bg-red-50 text-red-700" : "border border-emerald-100 bg-emerald-50 text-emerald-800"}`} role={error ? "alert" : "status"}><span>{error || notice}</span><button type="button" onClick={() => { setError(""); setNotice("") }} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100"><X size={14} /></button></div>}

    <section aria-label="Your campaigns">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-base font-bold text-[#2f2b54]">Your campaigns</h2><p className="mt-0.5 text-xs text-[#928ba0]">{visibleCampaigns.length} {visibleCampaigns.length === 1 ? "campaign" : "campaigns"}</p></div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter campaigns">
          {FILTERS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={filter === item.id} onClick={() => { setFilter(item.id); setSelectedId(""); setSelectedApplicationId("") }} className={`rounded-full px-3.5 py-2 text-[11px] font-bold transition ${filter === item.id ? "bg-[#2f2b54] text-white" : "border border-[#e8e5f0] bg-white text-[#77718f] hover:border-[#b7add4] hover:text-[#2f2b54]"}`}>{item.label}</button>)}
        </div>
      </div>

      {listLoading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((item) => <div key={item} className="h-64 animate-pulse rounded-3xl bg-[#f6f4fa]" />)}</div>
        : visibleCampaigns.length === 0 ? <div className="rounded-3xl border border-dashed border-[#ddd7ea] bg-white px-5 py-12 text-center"><div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f2eef9] text-[#6c5ca6]"><Megaphone size={20} /></div><p className="mt-3 text-sm font-bold text-[#2f2b54]">{filter === "all" ? "No campaigns yet" : `No ${statusLabel(filter).toLowerCase()} campaigns`}</p><p className="mt-1 text-xs leading-5 text-[#8b849c]">{canCreateCampaigns ? "Create an opportunity to invite creators to apply." : "Campaigns created by your Business will appear here."}</p>{filter === "all" && canCreateCampaigns && <button type="button" onClick={openCreate} className="mt-4 text-xs font-bold text-[#5e51a8] hover:underline">Create a campaign</button>}</div>
          : <div className="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visibleCampaigns.map((campaign) => <button key={campaign.id} type="button" onClick={() => { setSelectedApplicationId(""); setSelectedId(campaign.id) }} className="group flex min-h-[270px] flex-col rounded-3xl border border-[#e8e5f0] bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#c9c1dd] hover:shadow-md">
              <div className="flex items-center justify-between gap-2"><div className="flex min-w-0 flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${campaign.status === "open" ? "bg-emerald-50 text-emerald-700" : campaign.status === "draft" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{statusLabel(campaign.status)}</span></div><span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-[#9a94a7]"><CalendarDays size={12} />{dateLabel(campaign.applicationDeadline)}</span></div>
              <h3 className="mt-4 line-clamp-2 text-lg font-extrabold leading-6 text-[#2f2b54]">{campaign.title}</h3>
              {campaign.pendingApplicationCount > 0 && <div className="mt-2 inline-flex w-fit max-w-full items-center gap-1.5 rounded-lg bg-[#fff5dc] px-2.5 py-1.5 text-[10px] font-extrabold text-[#805914]"><Clock3 size={12} className="shrink-0"/><span>{campaign.pendingApplicationCount} {campaign.pendingApplicationCount === 1 ? "creator waiting" : "creators waiting"} for review</span></div>}
              <p className="mt-2 line-clamp-3 flex-1 text-xs leading-5 text-[#77718f]">{campaign.description}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">{campaign.deliverables.slice(0, 3).map((item) => <span key={item} className="rounded-full bg-[#f6f3fa] px-2.5 py-1 text-[10px] font-semibold capitalize text-[#695d91]">{DELIVERABLE_OPTIONS.find((option) => option.id === item)?.label || item.replace("_", " ")}</span>)}{campaign.deliverables.length > 3 && <span className="rounded-full bg-[#f6f3fa] px-2.5 py-1 text-[10px] font-semibold text-[#695d91]">+{campaign.deliverables.length - 3}</span>}</div>
              <div className="mt-3 min-w-0 text-[10px] text-[#817a92]"><span className="font-semibold text-[#9a94a7]">Application form:</span> <span className="font-semibold text-[#5d576e]">{campaign.applicationForm?.name || "Standard application"}</span></div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#f0edf4] pt-4"><div className="min-w-0"><div className="text-[9px] font-bold uppercase tracking-wide text-[#9a94a7]">Compensation</div><div className="truncate text-xs font-bold text-[#4a4360]">{compensationLabel(campaign)}</div></div><div className="flex shrink-0 items-center gap-3 text-[10px] font-semibold text-[#77718f]"><span className="inline-flex items-center gap-1"><UsersRound size={13} />{campaign.applicationCount}</span><span className="inline-flex items-center gap-1"><Eye size={13} />{campaign.viewCount}</span></div></div>
              <div className="mt-3 flex items-center justify-between text-[11px] font-bold text-[#5e51a8]"><span>View campaign</span><span className="transition group-hover:translate-x-0.5">→</span></div>
            </button>)}
          </div>}
    </section>

    {selectedId && <Portal><div className="fixed inset-0 z-[1300] flex items-center justify-center bg-[#211d36]/55 p-0 backdrop-blur-sm sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) closeCampaignOverview() }}>
      <section role="dialog" aria-modal="true" aria-labelledby="campaign-detail-title" className="flex h-[100dvh] w-full max-w-5xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#eeeaf4] px-5 py-4 sm:px-7"><div className="min-w-0"><div className="mb-1 flex flex-wrap items-center gap-2"><span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8f83b4]">Campaign overview</span>{selected && <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${selected.status === "open" ? "bg-emerald-50 text-emerald-700" : selected.status === "draft" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{statusLabel(selected.status)}</span>}</div><h2 id="campaign-detail-title" className="truncate text-lg font-extrabold text-[#2f2b54]">{selected?.title || "Campaign details"}</h2></div><div className="flex shrink-0 items-center gap-2">{!modalOnly && selected && canCreateCampaigns && <><button type="button" onClick={() => openEdit(selected)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#e6e1ef] px-3.5 text-xs font-bold text-[#5e51a8] hover:bg-[#faf8ff]"><Pencil size={13} /> Edit</button>{selected.status === "open" ? <button type="button" disabled={saving} onClick={() => void changeStatus("closed")} className="h-9 rounded-full border border-[#e6e1ef] px-3.5 text-xs font-bold text-[#64748b] hover:bg-[#f8f9fb] disabled:opacity-50">Close</button> : selected.status !== "archived" && <button type="button" disabled={saving} onClick={() => void changeStatus("open")} className="h-9 rounded-full bg-[#2f2b54] px-3.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50">Open campaign</button>}</>}<button type="button" onClick={closeCampaignOverview} aria-label="Close campaign details" className="flex h-9 w-9 items-center justify-center rounded-full text-[#817a92] hover:bg-[#f5f3f8]"><X size={18} /></button></div></header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6 lg:flex lg:flex-col lg:overflow-hidden">
          {detailLoading || !selected ? <div className="space-y-4 animate-pulse lg:min-h-0 lg:flex-1"><div className="grid gap-3 sm:grid-cols-2">{[1, 2, 3, 4].map((item) => <div key={item} className="h-20 rounded-2xl bg-[#f4f1f8]" />)}</div><div className="h-32 rounded-2xl bg-[#f8f6fb]" /><div className="h-48 rounded-2xl bg-[#f8f6fb]" /></div>
            : <>
              {(error || notice) && <div className={`mb-4 shrink-0 rounded-xl px-4 py-3 text-xs ${error ? "border border-red-100 bg-red-50 text-red-700" : "border border-emerald-100 bg-emerald-50 text-emerald-800"}`} role={error ? "alert" : "status"}>{error || notice}</div>}
              <div className="mb-3 flex justify-end lg:hidden"><button type="button" onClick={() => setDetailsCollapsed((value) => !value)} aria-expanded={!detailsCollapsed} aria-controls="campaign-detail-columns" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#e4deee] px-3 text-[10px] font-bold text-[#5e51a8]">{detailsCollapsed ? "Show campaign details" : "Hide campaign details"}{detailsCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}</button></div>
              <div id="campaign-detail-columns" className={`grid gap-5 lg:min-h-0 lg:flex-1 lg:gap-0 lg:grid-rows-[minmax(0,1fr)] ${detailsCollapsed ? "lg:grid-cols-[52px_minmax(0,1fr)]" : "lg:grid-cols-[minmax(0,0.85fr)_52px_minmax(0,1.15fr)]"}`}>
                {!detailsCollapsed && <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-3">
                <section className="rounded-2xl border border-[#eeeaf4] p-4 sm:p-5"><div className="mb-4 flex items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-[#2f2b54]">Campaign details</h3><p className="mt-1 text-[10px] text-[#9a94a7]">Created {dateLabel(selected.createdAt).replace("Apply by ", "")}</p></div></div>
                  <div className="grid grid-cols-2 gap-2"><div className="rounded-xl bg-[#faf9fc] p-3"><div className="text-[9px] font-bold uppercase tracking-wide text-[#9a94a7]">Compensation</div><div className="mt-1 text-xs font-bold text-[#2f2b54]">{compensationLabel(selected)}</div>{selected.compensation.details && <p className="mt-1 text-[10px] leading-4 text-[#817a92]">{selected.compensation.details}</p>}</div><div className="rounded-xl bg-[#faf9fc] p-3"><div className="text-[9px] font-bold uppercase tracking-wide text-[#9a94a7]">Apply by</div><div className="mt-1 text-xs font-bold text-[#2f2b54]">{dateLabel(selected.applicationDeadline).replace("Apply by ", "")}</div></div></div>
                  <div className="mt-3 rounded-xl border border-[#eeeaf4] bg-white p-3"><div className="text-[9px] font-bold uppercase tracking-wide text-[#9a94a7]">Application form</div><div className="mt-1 truncate text-xs font-bold text-[#2f2b54]">{selected.applicationForm?.name || "Standard application"}</div><p className="mt-1 text-[10px] text-[#817a92]">{selected.applicationForm ? `${selected.applicationForm.fields.length} questions · Creators fill this out when applying.` : "No custom form linked to this campaign."}</p></div>
                  <div className="mt-4"><h4 className="text-[10px] font-bold uppercase tracking-wide text-[#9a94a7]">Opportunity</h4><p className="mt-1.5 whitespace-pre-wrap text-xs leading-5 text-[#5d576e]">{selected.description}</p></div>
                  <div className="mt-4"><h4 className="text-[10px] font-bold uppercase tracking-wide text-[#9a94a7]">Deliverables</h4><div className="mt-2 flex flex-wrap gap-1.5">{selected.deliverables.map((item) => <span key={item} className="rounded-full border border-[#e9e5f0] bg-white px-2.5 py-1 text-[10px] font-semibold capitalize text-[#5e51a8]">{DELIVERABLE_OPTIONS.find((option) => option.id === item)?.label || item.replace("_", " ")}</span>)}</div>{selected.deliverableNotes && <p className="mt-2 text-[10px] leading-4 text-[#817a92]">{selected.deliverableNotes}</p>}</div>
                </section>
                </div>}

                <div className="relative hidden min-h-0 items-center justify-center lg:flex">
                  <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#e8e3ee]" />
                  <button type="button" onClick={() => setDetailsCollapsed((value) => !value)} aria-label={detailsCollapsed ? "Show campaign details" : "Hide campaign details"} aria-expanded={!detailsCollapsed} aria-controls="campaign-detail-columns" title={detailsCollapsed ? "Show campaign details" : "Hide campaign details"} className="relative z-10 flex h-9 w-9 items-center justify-center rounded-full border border-[#e3ddec] bg-white text-[#685b8b] shadow-sm transition hover:border-[#bdafd8] hover:bg-[#faf8fd] hover:text-[#51418d]">
                    {detailsCollapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
                  </button>
                </div>

                <section className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pl-3 lg:pr-1">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-2xl bg-[#faf9fc] p-4"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-[#928ba0]"><Eye size={14} /> Creator views</div><div className="mt-2 text-2xl font-extrabold text-[#2f2b54]">{selected.viewCount}</div><p className="mt-1 text-[10px] text-[#817a92]">Unique creator accounts</p></div>
                    <div className="rounded-2xl bg-[#faf9fc] p-4"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-[#928ba0]"><UsersRound size={14} /> Creators applied</div><div className="mt-2 text-2xl font-extrabold text-[#2f2b54]">{selected.applicationCount}</div><p className="mt-1 text-[10px] text-[#817a92]">Applications received</p></div>
                    <div className="rounded-2xl bg-[#faf9fc] p-4"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-[#928ba0]"><Clock3 size={14} /> Pending review</div><div className="mt-2 text-2xl font-extrabold text-[#2f2b54]">{pendingApplicationCount}</div><p className="mt-1 text-[10px] text-[#817a92]">Waiting for your decision</p></div>
                    <div className="rounded-2xl bg-[#faf9fc] p-4"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-[#928ba0]"><CheckCircle2 size={14} /> Creators selected</div><div className="mt-2 text-2xl font-extrabold text-[#2f2b54]">{selected.acceptedCount}{selected.creatorSlots == null ? "" : ` / ${selected.creatorSlots}`}</div><p className="mt-1 text-[10px] text-[#817a92]">{selected.creatorSlots == null ? "No fixed creator limit" : "Accepted campaign spots"}</p></div>
                  </div>
                  <div className="mt-5 flex items-center justify-between gap-3"><div><h3 className="text-sm font-bold text-[#2f2b54]">Creator applications</h3><p className="mt-1 text-[10px] text-[#9a94a7]">Contact creators, then accept or decline their applications.</p></div><span className="shrink-0 rounded-full bg-[#f2eef9] px-3 py-1.5 text-[10px] font-bold text-[#5e51a8]">{applications.length}</span></div>
                  {applications.length === 0 ? <div className="mt-4 rounded-2xl border border-dashed border-[#e5e0ed] px-4 py-10 text-center text-xs text-[#9992a8]">No applications yet. New applications will appear here and in your Business inbox.</div> : <div className={`mt-4 grid items-start gap-3 ${detailsCollapsed ? "lg:grid-cols-2" : "lg:grid-cols-1"}`}>{applications.map((application) => <article key={application.id} data-application-id={application.id} className={`min-w-0 rounded-2xl border bg-white p-4 ${selectedApplicationId === application.id ? "border-[#c9b6e8] ring-2 ring-[#eee7fa]" : "border-[#efedf3]"}`}>
                    <div className="flex flex-wrap items-start gap-3"><div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#f1b33d] via-[#bf2d99] to-[#6f4bad]">{application.creator.profilePhotoUrl ? <img src={toPublicUrl(application.creator.profilePhotoUrl)} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-sm font-bold text-white">{application.creator.name.slice(0, 1).toUpperCase()}</span>}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="text-sm font-bold text-[#2f2b54]">{application.creator.name}</span><ApplicationStatus status={application.status} /></div><div className="mt-0.5 text-[10px] text-[#918aa1]">@{application.creator.username || "creator"} · Applied {new Date(application.createdAt).toLocaleDateString()}</div></div>{application.proposedRateUsd != null && <span className="inline-flex items-center gap-1 rounded-full bg-[#faf7ef] px-3 py-1.5 text-xs font-bold text-[#9b6a15]"><DollarSign size={13} />{money(application.proposedRateUsd)} proposed</span>}</div>
                    {application.message && <p className="mt-5 whitespace-pre-wrap rounded-xl bg-[#faf9fc] px-4 py-3 text-xs leading-5 text-[#5d576e]">{application.message}</p>}
                    {application.fieldsSnapshot?.length > 0 && <section className="mt-3 rounded-xl border border-[#eeeaf4] bg-[#fcfbfd] p-3"><h4 className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#8b849c]">{application.formName || "Application answers"}</h4><dl className="space-y-2">{application.fieldsSnapshot.map((field) => { const answer = application.answers?.[field.id]; return answer == null || answer === "" || answer === false ? null : <div key={field.id} className="text-xs"><dt className="font-semibold text-[#514b63]">{field.label}</dt><dd className="mt-0.5 whitespace-pre-wrap text-[#6f687e]">{answer === true ? "Yes" : String(answer)}</dd></div> })}</dl></section>}
                    {application.decisionNote && <p className="mt-2 text-xs text-[#77718f]">Your note: {application.decisionNote}</p>}
                    <div className="mt-3 flex flex-wrap justify-end gap-2">{application.businessContactConversationId && application.businessContactMailboxId
                      ? <button type="button" onClick={() => openApplicationConversation(application)} className="relative inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ded6ed] px-3.5 text-xs font-bold text-[#5e51a8] hover:bg-[#f8f5fc]"><MessageCircle size={14} /> Open conversation{application.conversationUnreadCount > 0 && <span aria-label={`${application.conversationUnreadCount} unread replies`} className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-[#bf2d99] px-1.5 py-0.5 text-[9px] font-extrabold leading-none text-white">{application.conversationUnreadCount > 99 ? "99+" : application.conversationUnreadCount}</span>}</button>
                      : <button type="button" disabled={!application.creator.username || !overview.mailDomain || !canSendCampaignContact} title={!application.creator.username ? "Creator contact address unavailable" : !canSendCampaignContact ? "No active inbox has Send permission for your account" : "Contact this creator"} onClick={() => openCreatorContact(application)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ded6ed] px-3.5 text-xs font-bold text-[#5e51a8] hover:bg-[#f8f5fc] disabled:cursor-not-allowed disabled:opacity-50"><Mail size={14} /> Contact creator</button>}{application.status === "pending" && canManageCampaignApplications && <><button type="button" disabled={!!decisionId} onClick={() => void decide(application, "declined")} className="h-9 rounded-full border border-[#e6e1ef] px-4 text-xs font-bold text-[#6f687d] hover:bg-[#f8f7fa] disabled:opacity-50">{decisionId === application.id ? "Saving…" : "Decline"}</button><button type="button" disabled={!!decisionId} onClick={() => void decide(application, "accepted")} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"><Check size={14} /> Accept</button></>}</div>
                  </article>)}</div>}
                </section>
              </div>
            </>}
        </div>
      </section>
    </div></Portal>}

    {contactCreator && <BusinessCreatorContactModal creator={{
      name: contactCreator.name,
      platformEmail: contactCreator.platformEmail,
      campaignApplicationId: contactCreator.applicationId,
      existingConversationId: contactCreator.applicationConversationId,
      existingMailboxId: contactCreator.applicationMailboxId,
    }} mailboxes={overview.mailboxes} permissions={overview.membership.permissions} role={overview.membership.role} onClose={() => setContactCreator(null)} onSent={handleContactSent} />}

    {formOpen && <Portal><div className="fixed inset-0 z-[1400] flex items-center justify-center bg-[#211d36]/55 p-0 backdrop-blur-sm sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setFormOpen(false) }}>
      <form onSubmit={saveCampaign} role="dialog" aria-modal="true" aria-labelledby="campaign-form-title" className="flex h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[92vh] sm:rounded-3xl">
        <header className="flex shrink-0 items-center justify-between border-b border-[#eeeaf4] px-5 py-4 sm:px-7"><div><div className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8f83b4]">Business campaigns</div><h2 id="campaign-form-title" className="mt-1 text-lg font-black text-[#2f2b54]">{editing ? "Edit campaign" : "Create a campaign"}</h2></div><button type="button" onClick={() => setFormOpen(false)} disabled={saving} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-[#817a92] hover:bg-[#f5f3f8]"><X size={18} /></button></header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-7">
          {error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">{error.replaceAll("_", " ")}</p>}
          <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#49435d]">Campaign name</span><input required minLength={3} maxLength={120} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Summer skincare creators" className="h-11 w-full rounded-xl border border-[#e6e1ef] px-3 text-sm text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label>
          <label className="block"><span className="mb-1.5 block text-xs font-bold text-[#49435d]">Opportunity details</span><textarea required minLength={20} maxLength={2000} rows={5} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Tell creators about the brand, campaign goals, audience, timeline, and what you are looking for." className="w-full resize-y rounded-xl border border-[#e6e1ef] px-3 py-3 text-sm leading-5 text-[#2f2b54] outline-none focus:border-[#8273b7]" /><span className="mt-1 block text-right text-[10px] text-[#a29bad]">{form.description.length} / 2000</span></label>
          <section className="rounded-2xl border border-[#e8e3f0] bg-[#fbf9fd] p-4"><div className="text-xs font-bold text-[#49435d]">Creator application form <span className="font-normal text-[#928ba0]">(optional)</span></div><p className="mt-1 text-[11px] leading-5 text-[#817a92]">Creators open and complete this form inside WeCollab when they apply. To invite someone by email, include a link to this campaign; the form itself is not embedded in external email.</p><div className="mt-3 flex flex-wrap items-center gap-2"><BusinessSelect aria-label="Application form" value={form.applicationFormId} onChange={(event) => setForm({ ...form, applicationFormId: event.target.value })} className="h-10 min-w-0 flex-1 rounded-xl border border-[#e6e1ef] bg-white px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8273b7]"><option value="">No form — use the standard application</option>{applicationForms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</BusinessSelect><button type="button" onClick={openQuickForm} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#2f2b54] px-4 text-[11px] font-bold text-white hover:opacity-90"><Plus size={13} /> Create form</button><button type="button" onClick={() => navigate("/business/forms?view=templates")} className="h-10 rounded-full border border-[#ded6ed] px-4 text-[11px] font-bold text-[#5e51a8] hover:bg-white">Manage</button></div>{form.applicationFormId && <p className="mt-2 text-[10px] text-[#8b849c]">{applicationForms.find((item) => item.id === form.applicationFormId)?.fields.length || 0} questions will appear in the application pop-up.</p>}</section>
          <div className="grid gap-4 sm:grid-cols-2"><fieldset className="min-w-0"><legend className="mb-2 text-xs font-bold text-[#49435d]">Compensation</legend><div className="flex flex-wrap gap-2">{(["paid", "gift", "unpaid"] as const).map((type) => <button key={type} type="button" onClick={() => setForm({ ...form, compensationType: type })} className={`rounded-full px-3 py-2 text-[11px] font-bold capitalize ${form.compensationType === type ? "bg-[#2f2b54] text-white" : "border border-[#e6e1ef] text-[#6c657b] hover:bg-[#faf9fc]"}`}>{type === "gift" ? "Gift / product" : type === "unpaid" ? "Unpaid" : "Paid"}</button>)}</div>{form.compensationType === "paid" ? <div className="mt-3 grid grid-cols-2 gap-2"><label className="text-[10px] font-semibold text-[#817a92]">From ($)<input required type="number" min="0" max="1000000" step="1" value={form.minUsd} onChange={(event) => setForm({ ...form, minUsd: event.target.value })} className="mt-1 h-10 w-full rounded-xl border border-[#e6e1ef] px-3 text-sm text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label><label className="text-[10px] font-semibold text-[#817a92]">To ($)<input required type="number" min={form.minUsd || "0"} max="1000000" step="1" value={form.maxUsd} onChange={(event) => setForm({ ...form, maxUsd: event.target.value })} className="mt-1 h-10 w-full rounded-xl border border-[#e6e1ef] px-3 text-sm text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label></div> : <label className="mt-3 block text-[10px] font-semibold text-[#817a92]">What is included?<input required minLength={3} maxLength={1200} value={form.compensationDetails} onChange={(event) => setForm({ ...form, compensationDetails: event.target.value })} placeholder={form.compensationType === "gift" ? "Product, shipping, and any details" : "Explain the unpaid opportunity"} className="mt-1 h-10 w-full rounded-xl border border-[#e6e1ef] px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label>}</fieldset>
            <fieldset><legend className="mb-2 text-xs font-bold text-[#49435d]">Creator slots and deadline</legend><label className="block text-[10px] font-semibold text-[#817a92]">Number of creators <span className="font-normal">(optional)</span><input type="number" min="1" max="1000" value={form.creatorSlots} onChange={(event) => setForm({ ...form, creatorSlots: event.target.value })} placeholder="No fixed limit" className="mt-1 h-10 w-full rounded-xl border border-[#e6e1ef] px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label><label className="mt-3 block text-[10px] font-semibold text-[#817a92]">Application deadline <span className="font-normal">(optional)</span><input type="date" min={new Date().toISOString().slice(0, 10)} value={form.applicationDeadline} onChange={(event) => setForm({ ...form, applicationDeadline: event.target.value })} className="mt-1 h-10 w-full rounded-xl border border-[#e6e1ef] px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label></fieldset></div>
          <fieldset><legend className="mb-2 text-xs font-bold text-[#49435d]">What are you looking for?</legend><div className="flex flex-wrap gap-2">{DELIVERABLE_OPTIONS.map(({ id, label }) => <button key={id} type="button" onClick={() => toggleDeliverable(id)} className={`rounded-full px-3 py-2 text-[11px] font-semibold transition ${form.deliverables.includes(id) ? "bg-[#f0ebfa] text-[#51418d] ring-1 ring-[#9788c2]" : "border border-[#e6e1ef] text-[#77718f] hover:bg-[#faf9fc]"}`}>{form.deliverables.includes(id) ? "✓ " : "+ "}{label}</button>)}</div><textarea maxLength={1200} rows={2} value={form.deliverableNotes} onChange={(event) => setForm({ ...form, deliverableNotes: event.target.value })} placeholder="Optional details, such as number of stories or event location" className="mt-3 w-full resize-y rounded-xl border border-[#e6e1ef] px-3 py-2.5 text-xs leading-5 text-[#2f2b54] outline-none focus:border-[#8273b7]" /></fieldset>
          <fieldset><legend className="mb-2 text-xs font-bold text-[#49435d]">Visibility</legend><div className="flex gap-2"><button type="button" onClick={() => setForm({ ...form, status: "draft" })} className={`rounded-xl border px-3 py-2 text-left ${form.status === "draft" ? "border-[#8273b7] bg-[#f8f5ff]" : "border-[#e6e1ef]"}`}><span className="block text-xs font-bold text-[#2f2b54]">Save as draft</span><span className="mt-0.5 block text-[10px] text-[#817a92]">Creators cannot see it yet.</span></button><button type="button" onClick={() => setForm({ ...form, status: "open" })} className={`rounded-xl border px-3 py-2 text-left ${form.status === "open" ? "border-[#8273b7] bg-[#f8f5ff]" : "border-[#e6e1ef]"}`}><span className="block text-xs font-bold text-[#2f2b54]">Publish now</span><span className="mt-0.5 block text-[10px] text-[#817a92]">Show it to creators.</span></button></div></fieldset>
        </div>
        <footer className="flex shrink-0 justify-end gap-2 border-t border-[#eeeaf4] bg-white px-5 py-4 sm:px-7"><button type="button" disabled={saving} onClick={() => setFormOpen(false)} className="h-10 rounded-full px-4 text-xs font-bold text-[#77718f] hover:bg-[#f8f7fa]">Cancel</button><button type="submit" disabled={saving || !form.deliverables.length} className="inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1] px-5 text-xs font-bold text-white disabled:opacity-50">{saving ? "Saving…" : <>{editing ? "Save changes" : "Create campaign"}<ArrowUpRight size={14} /></>}</button></footer>
      </form>
    </div></Portal>}

    {quickFormOpen && <Portal><div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#211d36]/60 p-0 backdrop-blur-sm sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !quickFormSaving) setQuickFormOpen(false) }}>
      <form onSubmit={saveQuickForm} role="dialog" aria-modal="true" aria-labelledby="quick-application-form-title" className="flex h-[100dvh] w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-3xl">
        <header className="flex shrink-0 items-center justify-between border-b border-[#eeeaf4] px-5 py-4 sm:px-6"><div><div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8f83b4]">Campaign application</div><h2 id="quick-application-form-title" className="mt-1 text-lg font-black text-[#2f2b54]">Create a form</h2></div><button type="button" onClick={() => setQuickFormOpen(false)} disabled={quickFormSaving} aria-label="Close form creator" className="flex h-9 w-9 items-center justify-center rounded-full text-[#817a92] hover:bg-[#f5f3f8]"><X size={18} /></button></header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {quickFormError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">{quickFormError.replaceAll("_", " ")}</p>}
          <label className="block"><span className="mb-1.5 block text-[11px] font-bold text-[#514b63]">Form name</span><input required maxLength={120} value={quickFormName} onChange={(event) => setQuickFormName(event.target.value)} placeholder="Creator application" className="h-10 w-full rounded-xl border border-[#e6e1ef] px-3 text-xs text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label>
          <label className="block"><span className="mb-1.5 block text-[11px] font-bold text-[#514b63]">Description <span className="font-normal text-[#9a94a7]">(optional)</span></span><textarea maxLength={500} rows={2} value={quickFormDescription} onChange={(event) => setQuickFormDescription(event.target.value)} placeholder="Tell creators what information to include." className="w-full rounded-xl border border-[#e6e1ef] px-3 py-2.5 text-xs leading-5 text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label>
          <section><div className="mb-2 flex items-center justify-between gap-2"><div><h3 className="text-xs font-bold text-[#514b63]">Questions</h3><p className="mt-0.5 text-[10px] text-[#928ba0]">These appear when a creator applies.</p></div><button type="button" disabled={quickFormFields.length >= 30} onClick={() => setQuickFormFields((current) => [...current, newApplicationField()])} className="inline-flex h-8 items-center gap-1 rounded-full border border-[#ded6ed] px-3 text-[10px] font-bold text-[#5e51a8] disabled:opacity-40"><Plus size={12} /> Add question</button></div>
            <div className="space-y-2">{quickFormFields.map((field, index) => <article key={field.id} className="rounded-xl border border-[#e8e3ef] p-3"><div className="mb-2 flex items-center justify-between"><span className="text-[9px] font-bold uppercase tracking-wide text-[#928ba0]">Question {index + 1}</span><button type="button" disabled={quickFormFields.length === 1} onClick={() => setQuickFormFields((current) => current.filter((item) => item.id !== field.id))} aria-label={`Remove ${field.label}`} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-[#a34d58] hover:bg-red-50 disabled:opacity-40"><Trash2 size={12} /> Remove</button></div>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_160px]"><label><span className="mb-1 block text-[9px] font-semibold text-[#77718f]">Question label</span><input required maxLength={120} value={field.label} onChange={(event) => setQuickFormFields((current) => current.map((item) => item.id === field.id ? { ...item, label: event.target.value } : item))} className="h-9 w-full rounded-lg border border-[#e6e1ef] px-2.5 text-xs text-[#2f2b54] outline-none focus:border-[#8273b7]" /></label><label><span className="mb-1 block text-[9px] font-semibold text-[#77718f]">Answer type</span><BusinessSelect value={field.type} onChange={(event) => { const type = event.target.value as EmailFormField["type"]; setQuickFormFields((current) => current.map((item) => item.id === field.id ? { ...item, type, options: type === "select" && !item.options.length ? ["Option 1"] : type === "select" ? item.options : [] } : item)) }} className="h-9 w-full rounded-lg border border-[#e6e1ef] bg-white px-2.5 text-xs text-[#2f2b54]">{(["text", "email", "number", "textarea", "select", "checkbox"] as EmailFormField["type"][]).map((type) => <option key={type} value={type}>{type === "textarea" ? "Long answer" : type === "select" ? "Choose from a list" : type === "checkbox" ? "Yes / No" : type[0].toUpperCase() + type.slice(1)}</option>)}</BusinessSelect></label></div>
              {field.type === "select" && <label className="mt-2 block"><span className="mb-1 block text-[9px] font-semibold text-[#77718f]">Options, separated by commas</span><input required value={field.options.join(", ")} onChange={(event) => setQuickFormFields((current) => current.map((item) => item.id === field.id ? { ...item, options: event.target.value.split(",").map((option) => option.trim()).filter(Boolean) } : item))} placeholder="Option 1, Option 2" className="h-9 w-full rounded-lg border border-[#e6e1ef] px-2.5 text-xs text-[#2f2b54]" /></label>}
              <label className="mt-2 inline-flex items-center gap-2 text-[10px] text-[#514b63]"><input type="checkbox" checked={field.required} onChange={(event) => setQuickFormFields((current) => current.map((item) => item.id === field.id ? { ...item, required: event.target.checked } : item))} className="accent-[#655393]" /> Required question</label>
            </article>)}</div>
          </section>
        </div>
        <footer className="flex shrink-0 justify-end gap-2 border-t border-[#eeeaf4] px-5 py-4 sm:px-6"><button type="button" disabled={quickFormSaving} onClick={() => setQuickFormOpen(false)} className="h-10 rounded-full px-4 text-xs font-bold text-[#77718f] hover:bg-[#f8f7fa]">Cancel</button><button type="submit" disabled={quickFormSaving || !quickFormFields.length} className="h-10 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1] px-5 text-xs font-bold text-white disabled:opacity-50">{quickFormSaving ? "Saving…" : "Save and select form"}</button></footer>
      </form>
    </div></Portal>}
  </main>
}
