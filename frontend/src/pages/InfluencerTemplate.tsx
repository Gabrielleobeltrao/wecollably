import { useEffect, useMemo, useState } from "react"
import { Plus, Trash2, X, FileText } from "lucide-react"
import InputText from "../components/InputText"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import Portal from "../components/Portal"
import { deleteTemplate, saveTemplate } from "../lib/api"
import UpgradePlan from "../components/UpgradePlan"
import Toast from "../components/Toast"

type Template = {
  id: string
  name: string
  title: string
  body: string
}

const EMPTY_TEMPLATE: Template = {
  id: "",
  name: "",
  title: "",
  body: "<p>Email text</p>",
}

function htmlPreview(html: string, maxLen = 140): string {
  const text = (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  return text.length > maxLen ? text.slice(0, maxLen) + "…" : text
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

  const used = allTemplates.length
  const remaining = useMemo(() => Math.max(templateLimit - used, 0), [templateLimit, used])
  const canCreate = remaining > 0

  function openNew() {
    if (!canCreate) {
      setShowUpgrade(true)
      return
    }
    setEditing({ ...EMPTY_TEMPLATE })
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
      <div className="mt-10 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-[#2f2b54]">Templates</h1>
          <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
            canCreate ? "bg-[#f0f2f6] text-[#2f2b54]" : "bg-amber-100 text-amber-700"
          }`}>
            {used}/{templateLimit}
          </span>
        </div>
        <button
          onClick={openNew}
          className="flex items-center gap-2 h-[40px] px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition"
        >
          <Plus size={16} strokeWidth={2.5} />
          New template
        </button>
      </div>

      {/* Empty state */}
      {allTemplates.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-20 gap-3">
          <div className="w-16 h-16 rounded-full bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
            <FileText size={28} />
          </div>
          <h2 className="text-base font-bold text-[#2f2b54]">No templates yet</h2>
          <p className="text-sm text-[#64748b] max-w-sm">
            Templates are reusable email drafts. Create your first one to speed up outreach.
          </p>
          <button
            onClick={openNew}
            className="mt-2 flex items-center gap-2 h-[40px] px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition"
          >
            <Plus size={16} strokeWidth={2.5} />
            New template
          </button>
        </div>
      ) : (
        /* GRID de cards */
        <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 mt-6 mb-10">
          {allTemplates.map(t => {
            const bodyPreview = htmlPreview(t.body, 160)
            return (
              <button
                key={t.id}
                onClick={() => openEdit(t)}
                className="text-left flex flex-col gap-2 p-5 rounded-2xl border border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 hover:shadow-md transition"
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
              </button>
            )
          })}

          {/* Card "New" sempre por último (oculta se já no limite) */}
          {canCreate && (
            <button
              onClick={openNew}
              className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-dashed border-[#cbd5e1] text-[#64748b] hover:border-[#2f2b54] hover:text-[#2f2b54] hover:bg-[#f8f9fb] transition min-h-[160px]"
            >
              <Plus size={20} strokeWidth={2.5} />
              <span className="text-xs font-semibold">New template</span>
            </button>
          )}
        </div>
      )}

      {/* ===================== EDIT MODAL ===================== */}
      {editing && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={closeModal}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-3xl max-h-[92vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[#2f2b54] truncate">
                    {editing.id ? `Edit "${editing.name || "untitled"}"` : "New template"}
                  </h2>
                  <p className="text-xs text-[#64748b] mt-0.5">
                    Use <code className="font-mono bg-[#f0f2f6] px-1 rounded text-[10px]">{"{{firstName}}"}</code>{" "}
                    and <code className="font-mono bg-[#f0f2f6] px-1 rounded text-[10px]">{"{{companyName}}"}</code> to personalize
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
                  <InputText
                    placeholder="e.g. First outreach"
                    className="w-full"
                    value={editing.name}
                    onChange={(e) => setEditing(prev => prev && { ...prev, name: e.target.value })}
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                    Email subject
                  </label>
                  <InputText
                    placeholder="e.g. Quick intro — {{firstName}}"
                    className="w-full"
                    value={editing.title}
                    onChange={(e) => setEditing(prev => prev && { ...prev, title: e.target.value })}
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">
                    Body
                  </label>
                  <SimpleEmailEditor
                    value={editing.body}
                    onChange={(html) => setEditing(prev => prev && { ...prev, body: html })}
                  />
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
