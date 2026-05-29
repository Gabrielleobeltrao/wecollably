import { useEffect, useMemo, useRef, useState } from "react"
import { Plus, Trash2, X, FileText, Paperclip, AlertTriangle, Crown } from "lucide-react"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import Portal from "../components/Portal"
import { deleteTemplate, saveTemplate } from "../lib/api"
import UpgradePlan from "../components/UpgradePlan"
import Toast from "../components/Toast"

type TemplateAttachment = { filename: string; contentType?: string; content: string; size?: number }

type TemplateType = "initial" | "followup"

type Template = {
  id: string
  name: string
  title: string
  body: string
  type?: TemplateType
  attachments?: TemplateAttachment[]
  updatedAt?: string
  createdAt?: string
}

const EMPTY_TEMPLATE: Template = {
  id: "",
  name: "",
  title: "",
  body: "<p>Email text</p>",
  type: "initial",
  attachments: [],
}

function htmlPreview(html: string, maxLen = 140): string {
  const text = (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  return text.length > maxLen ? text.slice(0, maxLen) + "…" : text
}

function formatRelative(iso?: string): string {
  if (!iso) return ""
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1)  return "just now"
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d}d ago`
  return new Date(iso).toLocaleDateString()
}

export default function InfluencerTemplate() {
  const [editing, setEditing] = useState<Template | null>(null)
  const [allTemplates, setAllTemplates] = useState<Template[]>([])
  const [refreshKey, setRefreshKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const [showUpgrade, setShowUpgrade] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [user, setUser] = useState<{
    plan: "free" | "pro"
    monthEmailsSent?: number
    emailsPerMonthLimit?: number
  } | null>(null)

  const [plan, setPlan] = useState<"free" | "pro">("free")
  const [templateLimit, setTemplateLimit] = useState<number>(3)

  useEffect(() => {
    const userData = localStorage.getItem("user")
    if (userData) {
      const parsed = JSON.parse(userData)
      if (Array.isArray(parsed.templates)) setAllTemplates(parsed.templates)
      if (parsed.plan) setPlan(parsed.plan)
      if (typeof parsed.templateLimit === "number") setTemplateLimit(parsed.templateLimit)
      setUser({
        plan: parsed?.plan === "pro" ? "pro" : "free",
        monthEmailsSent: parsed?.monthEmailsSent ?? 0,
        emailsPerMonthLimit: parsed?.emailsPerMonthLimit ?? 0,
      })
    }
  }, [refreshKey])

  const initialTemplates  = useMemo(() => allTemplates.filter((t) => (t.type || "initial") === "initial"), [allTemplates])
  const followupTemplates = useMemo(() => allTemplates.filter((t) => t.type === "followup"), [allTemplates])

  const used = allTemplates.length
  const remaining = useMemo(() => Math.max(templateLimit - used, 0), [templateLimit, used])
  const canCreate = remaining > 0

  function openNew(type: TemplateType = "initial") {
    if (!canCreate) {
      setShowUpgrade(true)
      return
    }
    setEditing({ ...EMPTY_TEMPLATE, type })
    setConfirmDelete(false)
  }

  function openEdit(t: Template) {
    setEditing({ ...t })
    setConfirmDelete(false)
  }

  function closeModal() {
    if (saving || deleting) return
    setEditing(null)
    setConfirmDelete(false)
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  function pickFiles() { fileInputRef.current?.click() }
  function removeAttachment(idx: number) {
    setEditing(prev => prev ? ({ ...prev, attachments: (prev.attachments || []).filter((_, i) => i !== idx) }) : prev)
  }
  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || [])
    e.target.value = ""
    if (!editing) return
    const MAX_TOTAL = 10 * 1024 * 1024
    const MAX_FILES = 5
    const current = editing.attachments || []
    const currentBytes = current.reduce((s, a) => s + (a.size || 0), 0)
    const remaining = MAX_FILES - current.length
    if (remaining <= 0) { setToast({ type: "info", message: `Max ${MAX_FILES} files per template.` }); return }
    const toAdd: TemplateAttachment[] = []
    let running = currentBytes
    for (const f of files.slice(0, remaining)) {
      if (running + f.size > MAX_TOTAL) {
        setToast({ type: "info", message: "Attachments exceed 10MB total." }); break
      }
      running += f.size
      const content = await fileToBase64(f)
      toAdd.push({ filename: f.name, contentType: f.type || "application/octet-stream", content, size: f.size })
    }
    if (toAdd.length > 0) {
      setEditing(prev => prev ? ({ ...prev, attachments: [...(prev.attachments || []), ...toAdd] }) : prev)
    }
  }

  async function handleSave() {
    if (!editing) return
    const isCreating = !editing.id
    if (isCreating && !canCreate) {
      setShowUpgrade(true)
      return
    }
    if (!editing.name.trim()) {
      setToast({ type: "info", message: "Give your template a name." })
      return
    }
    try {
      setSaving(true)
      await saveTemplate({
        id: editing.id,
        name: editing.name,
        title: editing.title,
        body: editing.body,
        type: editing.type || "initial",
        attachments: editing.attachments || [],
      })
      setEditing(null)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Template saved." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Error saving template." })
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!editing?.id) {
      setEditing(null)
      return
    }
    try {
      setDeleting(true)
      await deleteTemplate(editing.id)
      setEditing(null)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Template deleted." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Error deleting template." })
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <main className="flex flex-col w-full h-full overflow-y-auto px-4 lg:px-10">
      {/* Header */}
      <div className="mt-10 flex items-start justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-[#2f2b54]">Templates</h1>
          <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
            canCreate ? "bg-[#f0f2f6] text-[#2f2b54]" : "bg-amber-100 text-amber-700"
          }`}>
            {used}/{templateLimit}
          </span>
        </div>
      </div>

      {/* ===== Limit reached warning ===== */}
      {!canCreate && (
        <div className="mt-5 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 p-4 flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle size={16} />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-bold text-[#2f2b54]">
              You hit your {plan === "pro" ? "Pro" : "Free"} plan template limit ({used}/{templateLimit})
            </h3>
            <p className="text-xs text-[#64748b] mt-0.5">
              {plan === "free"
                ? "Upgrade to Pro to create up to 10 templates and unlock automatic follow-ups."
                : "Delete an existing template to free up a slot, or contact us if you need a higher limit."}
            </p>
          </div>
          {plan === "free" && (
            <button
              type="button"
              onClick={() => setShowUpgrade(true)}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-white text-xs font-bold hover:opacity-90 shadow-sm shrink-0"
            >
              <Crown size={12} /> Upgrade
            </button>
          )}
        </div>
      )}

      {/* ===== Initial outreach templates ===== */}
      <TemplateSection
        title="Initial outreach"
        subtitle="Sent as the first email to brand contacts. Subject required."
        templates={initialTemplates}
        canCreate={canCreate}
        onCreate={() => openNew("initial")}
        onEdit={openEdit}
        emptyHint="Create your first outreach template to speed up sending."
      />

      {/* ===== Follow-up templates (sempre abaixo) ===== */}
      <TemplateSection
        title="Follow-ups"
        subtitle="Sent on the same thread as the initial email — no subject."
        templates={followupTemplates}
        canCreate={canCreate}
        onCreate={() => openNew("followup")}
        onEdit={openEdit}
        emptyHint="Follow-up templates ping the brand again on the same thread. Pro plan auto-sends them based on a cadence you choose per send."
        accent="pink"
      />

      {/* ===================== EDIT MODAL ===================== */}
      {editing && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
            onClick={closeModal}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-3xl max-h-[calc(100svh-1rem)] sm:max-h-[92vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-[#2f2b54] truncate">
                      {editing.id ? `Edit "${editing.name || "untitled"}"` : `New ${editing.type === "followup" ? "follow-up" : "initial"} template`}
                    </h2>
                    <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase tracking-wider shrink-0 ${
                      editing.type === "followup"
                        ? "bg-pink-100 text-pink-700 border border-pink-200"
                        : "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]"
                    }`}>
                      {editing.type === "followup" ? "Follow-up" : "Initial"}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748b] mt-0.5">
                    {editing.type === "followup"
                      ? "Sent on the same thread as your initial email — no new subject."
                      : "Click "}
                    {editing.type !== "followup" && (
                      <>
                        <span className="font-bold text-[#5e51a8]">✨ Insert variable</span> in the editor toolbar to personalize with brand &amp; creator data.
                      </>
                    )}
                  </p>
                </div>
                <button
                  onClick={closeModal}
                  aria-label="Close"
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Form body */}
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 flex flex-col gap-5">
                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                    Template name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. First outreach"
                    value={editing.name}
                    onChange={(e) => setEditing(prev => prev && { ...prev, name: e.target.value })}
                    className="w-full h-11 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
                  />
                </div>

                {/* Subject só faz sentido pra initial; follow-up vai na mesma thread */}
                {editing.type !== "followup" && (
                  <div>
                    <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                      Email subject
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Quick intro — {{firstName}}"
                      value={editing.title}
                      onChange={(e) => setEditing(prev => prev && { ...prev, title: e.target.value })}
                      className="w-full h-11 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition"
                    />
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                    Body
                  </label>
                  <SimpleEmailEditor
                    value={editing.body}
                    onChange={(html) => setEditing(prev => prev && { ...prev, body: html })}
                  />
                </div>

                {/* Attachments */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">
                      Attachments
                      <span className="ml-2 normal-case text-[10px] font-semibold text-[#98a2b3]">
                        max 5 · 10MB total · saved with the template
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={pickFiles}
                      disabled={(editing.attachments || []).length >= 5}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6f6aa1] hover:text-[#2f2b54] disabled:opacity-50"
                    >
                      <Paperclip size={12} /> Add file
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={handleFilesSelected}
                    />
                  </div>
                  {(editing.attachments || []).length === 0 ? (
                    <div className="border-2 border-dashed border-[#e6e8ec] rounded-2xl p-4 text-center text-xs text-[#98a2b3]">
                      No attachments yet — they go out with every email sent using this template.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {(editing.attachments || []).map((a, i) => (
                        <div key={i} className="inline-flex items-center gap-1.5 bg-[#f0f2f6] border border-[#e6e8ec] rounded-full pl-2.5 pr-1 py-1 text-xs">
                          <FileText size={11} className="text-[#6f6aa1]" />
                          <span className="font-semibold text-[#2f2b54] max-w-[200px] truncate">{a.filename}</span>
                          {a.size != null && <span className="text-[#98a2b3] tabular-nums">{fmtSize(a.size)}</span>}
                          <button
                            type="button"
                            onClick={() => removeAttachment(i)}
                            aria-label="Remove attachment"
                            className="w-5 h-5 rounded-full hover:bg-white flex items-center justify-center text-[#64748b]"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-4 flex items-center justify-between gap-3">
                {/* Delete (só pra existentes) */}
                {editing.id ? (
                  confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#64748b]">Confirm?</span>
                      <button
                        onClick={handleDelete}
                        disabled={deleting}
                        className="px-3 h-9 rounded-full bg-red-500 text-white text-xs font-bold hover:bg-red-600 transition disabled:opacity-50"
                      >
                        {deleting ? "Deleting…" : "Yes, delete"}
                      </button>
                      <button
                        onClick={() => setConfirmDelete(false)}
                        className="px-3 h-9 text-xs font-semibold text-[#64748b] hover:text-[#2f2b54]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDelete(true)}
                      className="flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold text-red-500 hover:bg-red-50 transition"
                    >
                      <Trash2 size={14} />
                      Delete
                    </button>
                  )
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    onClick={closeModal}
                    disabled={saving || deleting}
                    className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving || deleting}
                    className="flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50"
                  >
                    {saving ? "Saving…" : editing.id ? "Save changes" : "Create template"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        user={{
          plan: user?.plan,
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
        reason={`You've reached your ${plan} plan template limit.`}
        ctaLabel={plan === "free" ? "Upgrade to Pro" : "Increase limit"}
      />
      <Toast
        open={!!toast}
        type={toast?.type}
        message={toast?.message || ""}
        onClose={() => setToast(null)}
      />
    </main>
  )
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => {
      const s = String(r.result || "")
      const i = s.indexOf("base64,")
      resolve(i >= 0 ? s.slice(i + 7) : s)
    }
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// ===== Template section — header + grid (com "New" card no fim) =====
type TemplateSectionProps = {
  title: string
  subtitle: string
  templates: Template[]
  canCreate: boolean
  onCreate: () => void
  onEdit: (t: Template) => void
  emptyHint: string
  accent?: "default" | "pink"
}

function TemplateSection({
  title, subtitle, templates, canCreate, onCreate, onEdit, emptyHint, accent = "default",
}: TemplateSectionProps) {
  const pillCls = accent === "pink"
    ? "bg-pink-100 text-pink-700 border border-pink-200"
    : "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]"

  return (
    <section className="mt-8">
      {/* Header da seção — em mobile, button vai full-width abaixo do título; desktop fica inline à direita */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-[#2f2b54]">{title}</h2>
            <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 tabular-nums ${pillCls}`}>
              {templates.length}
            </span>
          </div>
          <p className="text-xs text-[#64748b] mt-0.5">{subtitle}</p>
        </div>
        {canCreate && (
          <button
            onClick={onCreate}
            className="flex items-center justify-center gap-2 h-10 px-4 rounded-full gradient-brand text-white text-sm font-bold hover:opacity-90 transition shadow-sm shadow-fuchsia-500/20 shrink-0 w-full sm:w-auto"
          >
            <Plus size={16} strokeWidth={2.5} />
            New {accent === "pink" ? "follow-up" : "initial"} template
          </button>
        )}
      </div>

      {templates.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] px-5 py-8 text-center">
          <p className="text-xs text-[#64748b] max-w-md mx-auto">{emptyHint}</p>
          {canCreate && (
            <button
              onClick={onCreate}
              className="mt-4 inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full gradient-brand text-white text-sm font-bold hover:opacity-90 transition shadow-sm shadow-fuchsia-500/20"
            >
              <Plus size={14} strokeWidth={2.5} />
              Create the first one
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => {
            const bodyPreview = htmlPreview(t.body, 160)
            return (
              <button
                key={t.id}
                onClick={() => onEdit(t)}
                className="group text-left flex flex-col gap-2 p-5 rounded-2xl border border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 hover:shadow-md transition min-h-[200px]"
              >
                <h3 className="text-sm font-bold text-[#2f2b54] truncate">
                  {t.name || "(no name)"}
                </h3>
                {t.title && (
                  <p className="text-xs text-[#64748b] truncate">
                    <span className="font-semibold">Subject:</span> {t.title}
                  </p>
                )}
                <p
                  className="text-xs text-[#64748b] leading-relaxed"
                  style={{ display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}
                >
                  {bodyPreview || "(empty)"}
                </p>
                <div className="mt-auto pt-3 w-full flex items-center justify-between gap-3">
                  <span className="text-[11px] text-[#98a2b3] truncate min-w-0">
                    {t.updatedAt ? `Updated ${formatRelative(t.updatedAt)}` : "—"}
                  </span>
                  <span className="text-[11px] font-bold text-[#5e51a8] inline-flex items-center gap-0.5 shrink-0 transition-all group-hover:gap-1.5">
                    Edit <span aria-hidden>→</span>
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
