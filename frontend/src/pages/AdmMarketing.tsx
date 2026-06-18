import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Megaphone, Mail, Plus, Send, Clock, CheckCircle2, X, Trash2, Edit3,
  Play, Pause, RefreshCw, Users, AlertCircle, Calendar,
} from "lucide-react"
import Portal from "../components/Portal"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import Toast from "../components/Toast"
import {
  isAdmin,
  listMarketingCampaigns, createMarketingCampaign, updateMarketingCampaign,
  sendMarketingCampaign, deleteMarketingCampaign, previewMarketingRecipients,
  listEmailTriggers, createEmailTrigger, updateEmailTrigger,
  deleteEmailTrigger, runEmailTrigger,
  type MarketingCampaign, type EmailTrigger, type MarketingRecipientFilter, type EmailTriggerCondition,
  type PlanName,
} from "../lib/api"

const PLAN_OPTIONS: PlanName[] = ["free", "pro", "plus", "max"]

type Tab = "campaigns" | "triggers"

export default function AdmMarketing() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>("campaigns")
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([])
  const [triggers, setTriggers] = useState<EmailTrigger[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [editingCampaign, setEditingCampaign] = useState<MarketingCampaign | null>(null)
  const [campaignModalOpen, setCampaignModalOpen] = useState(false)
  const [editingTrigger, setEditingTrigger] = useState<EmailTrigger | null>(null)
  const [triggerModalOpen, setTriggerModalOpen] = useState(false)

  useEffect(() => {
    if (!isAdmin()) {
      navigate("/HomeCreator")
      return
    }
    refresh()
  }, [])

  async function refresh() {
    setLoading(true)
    try {
      const [c, t] = await Promise.all([listMarketingCampaigns(), listEmailTriggers()])
      setCampaigns(c)
      setTriggers(t)
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to load" })
    } finally {
      setLoading(false)
    }
  }

  function openNewCampaign() {
    setEditingCampaign(null)
    setCampaignModalOpen(true)
  }
  function openEditCampaign(c: MarketingCampaign) {
    setEditingCampaign(c)
    setCampaignModalOpen(true)
  }
  function openNewTrigger() {
    setEditingTrigger(null)
    setTriggerModalOpen(true)
  }
  function openEditTrigger(t: EmailTrigger) {
    setEditingTrigger(t)
    setTriggerModalOpen(true)
  }

  async function handleDeleteCampaign(id: string) {
    if (!confirm("Delete (cancel) this campaign? Sent campaigns can't be deleted.")) return
    try {
      await deleteMarketingCampaign(id)
      setToast({ type: "success", message: "Canceled" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }
  async function handleSendNow(id: string) {
    if (!confirm("Send this campaign now to all matching recipients?")) return
    try {
      await sendMarketingCampaign(id)
      setToast({ type: "info", message: "Dispatching — will reflect in stats in a moment" })
      setTimeout(refresh, 2500)
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }
  async function handleDeleteTrigger(id: string) {
    if (!confirm("Delete this trigger? Past sends are kept.")) return
    try {
      await deleteEmailTrigger(id)
      setToast({ type: "success", message: "Deleted" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }
  async function handleToggleTrigger(t: EmailTrigger) {
    try {
      await updateEmailTrigger(t.id, { isActive: !t.isActive })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }
  async function handleRunTrigger(id: string) {
    if (!confirm("Run this trigger now? Will skip users who already received it.")) return
    try {
      const r = await runEmailTrigger(id)
      setToast({ type: "success", message: `Sent ${r.sent}, skipped ${r.skipped}, failed ${r.failed}` })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  return (
    <main className="min-h-dvh bg-[#f8f9fb]">
      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />

      <div className="max-w-5xl mx-auto px-6 lg:px-10 py-8">
        <header className="flex items-center justify-between gap-3 mb-6 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold text-[#2f2b54] flex items-center gap-2.5">
              <Megaphone size={22} className="text-[#5e51a8]" /> Email Marketing
            </h1>
            <p className="text-xs text-[#64748b] mt-1">
              Broadcasts to users + auto-triggers (e.g. "no send 1d after signup"). All emails respect opt-out & include an unsubscribe link.
            </p>
          </div>
          <button
            onClick={refresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6] transition"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </header>

        <div className="flex items-center gap-1 bg-[#f0f2f6] p-1 rounded-full w-fit mb-6">
          {(["campaigns", "triggers"] as const).map(k => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`px-4 h-8 rounded-full text-xs font-bold transition ${
                tab === k ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"
              }`}
            >
              {k === "campaigns" ? "Broadcasts" : "Triggers"}
            </button>
          ))}
        </div>

        {tab === "campaigns" && (
          <CampaignsTab
            campaigns={campaigns}
            loading={loading}
            onNew={openNewCampaign}
            onEdit={openEditCampaign}
            onDelete={handleDeleteCampaign}
            onSendNow={handleSendNow}
          />
        )}

        {tab === "triggers" && (
          <TriggersTab
            triggers={triggers}
            loading={loading}
            onNew={openNewTrigger}
            onEdit={openEditTrigger}
            onDelete={handleDeleteTrigger}
            onToggle={handleToggleTrigger}
            onRun={handleRunTrigger}
          />
        )}
      </div>

      {campaignModalOpen && (
        <CampaignModal
          campaign={editingCampaign}
          onClose={() => setCampaignModalOpen(false)}
          onSaved={() => { setCampaignModalOpen(false); refresh() }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {triggerModalOpen && (
        <TriggerModal
          trigger={editingTrigger}
          onClose={() => setTriggerModalOpen(false)}
          onSaved={() => { setTriggerModalOpen(false); refresh() }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}
    </main>
  )
}

// ============================================================
// CAMPAIGNS TAB
// ============================================================
function CampaignsTab({ campaigns, loading, onNew, onEdit, onDelete, onSendNow }: {
  campaigns: MarketingCampaign[]
  loading: boolean
  onNew: () => void
  onEdit: (c: MarketingCampaign) => void
  onDelete: (id: string) => void
  onSendNow: (id: string) => void
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm text-[#64748b]">{campaigns.length} broadcast{campaigns.length === 1 ? "" : "s"}</p>
        <button
          onClick={onNew}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-xs font-bold hover:opacity-90 transition"
        >
          <Plus size={13} /> New broadcast
        </button>
      </div>
      {loading && campaigns.length === 0 ? (
        <p className="text-sm text-[#64748b] py-10 text-center">Loading…</p>
      ) : campaigns.length === 0 ? (
        <div className="border-2 border-dashed border-[#e6e8ec] rounded-3xl p-10 text-center">
          <Mail size={28} className="text-[#98a2b3] mx-auto mb-2" />
          <p className="text-sm text-[#64748b]">No broadcasts yet. Click "New broadcast" to create one.</p>
        </div>
      ) : (
        <ul className="rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6]">
          {campaigns.map(c => (
            <li key={c.id} className="px-4 py-3 flex items-center gap-3 flex-wrap">
              <StatusBadge status={c.status} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-[#2f2b54] truncate">{c.name}</div>
                <div className="text-[11px] text-[#64748b] truncate">{c.subject}</div>
                {(c.status === "sent" || c.status === "sending") && (
                  <div className="text-[10px] text-[#98a2b3] mt-0.5">
                    {c.stats?.sent || 0} sent · {c.stats?.skippedOptOut || 0} opted-out
                    {c.stats?.failed ? ` · ${c.stats.failed} failed` : ""}
                  </div>
                )}
                {c.scheduledAt && c.status === "scheduled" && (
                  <div className="text-[10px] text-amber-600 mt-0.5 inline-flex items-center gap-1">
                    <Calendar size={10} /> {new Date(c.scheduledAt).toLocaleString()}
                  </div>
                )}
              </div>
              {(c.status === "draft" || c.status === "scheduled") && (
                <>
                  <button
                    onClick={() => onEdit(c)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99]"
                  >
                    <Edit3 size={11} /> Edit
                  </button>
                  <button
                    onClick={() => onSendNow(c.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:opacity-80"
                  >
                    <Send size={11} /> Send now
                  </button>
                  <button
                    onClick={() => onDelete(c.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:opacity-80"
                  >
                    <Trash2 size={11} />
                  </button>
                </>
              )}
              {(c.status === "sent" || c.status === "canceled") && (
                <button
                  onClick={() => onEdit(c)}
                  className="text-[11px] font-bold text-[#64748b] hover:text-[#2f2b54]"
                >
                  View
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function StatusBadge({ status }: { status: MarketingCampaign["status"] }) {
  const map: Record<typeof status, { color: string; label: string; icon: any }> = {
    draft:    { color: "bg-[#f0f2f6] text-[#64748b]",          label: "Draft",     icon: Edit3 },
    scheduled:{ color: "bg-amber-50 text-amber-700 border border-amber-200", label: "Scheduled", icon: Clock },
    sending:  { color: "bg-blue-50 text-blue-700 border border-blue-200",    label: "Sending",   icon: RefreshCw },
    sent:     { color: "bg-emerald-50 text-emerald-700 border border-emerald-200", label: "Sent", icon: CheckCircle2 },
    canceled: { color: "bg-red-50 text-red-700 border border-red-200",       label: "Canceled",  icon: X },
  } as any
  const { color, label, icon: Icon } = map[status]
  return (
    <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${color}`}>
      <Icon size={9} className={status === "sending" ? "animate-spin" : ""} /> {label}
    </span>
  )
}

// ============================================================
// TRIGGERS TAB
// ============================================================
function TriggersTab({ triggers, loading, onNew, onEdit, onDelete, onToggle, onRun }: {
  triggers: EmailTrigger[]
  loading: boolean
  onNew: () => void
  onEdit: (t: EmailTrigger) => void
  onDelete: (id: string) => void
  onToggle: (t: EmailTrigger) => void
  onRun: (id: string) => void
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm text-[#64748b]">{triggers.length} trigger{triggers.length === 1 ? "" : "s"}</p>
        <button
          onClick={onNew}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-xs font-bold hover:opacity-90 transition"
        >
          <Plus size={13} /> New trigger
        </button>
      </div>
      {loading && triggers.length === 0 ? (
        <p className="text-sm text-[#64748b] py-10 text-center">Loading…</p>
      ) : triggers.length === 0 ? (
        <div className="border-2 border-dashed border-[#e6e8ec] rounded-3xl p-10 text-center">
          <AlertCircle size={28} className="text-[#98a2b3] mx-auto mb-2" />
          <p className="text-sm text-[#64748b]">No triggers yet. Triggers run automatically every 15 min for users that match the condition.</p>
        </div>
      ) : (
        <ul className="rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6]">
          {triggers.map(t => (
            <li key={t.id} className="px-4 py-3 flex items-center gap-3 flex-wrap">
              <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                t.isActive ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-[#f0f2f6] text-[#64748b]"
              }`}>
                {t.isActive ? <Play size={9} /> : <Pause size={9} />}
                {t.isActive ? "Active" : "Paused"}
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-[#2f2b54] truncate">{t.name}</div>
                <div className="text-[11px] text-[#64748b] truncate">{t.subject}</div>
                <div className="text-[10px] text-[#98a2b3] mt-0.5">
                  {conditionLabel(t.condition)} · {t.stats.totalSent || 0} sent total
                  {t.stats.lastRunAt && ` · last run ${new Date(t.stats.lastRunAt).toLocaleString()}`}
                </div>
              </div>
              <button onClick={() => onToggle(t)} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99]">
                {t.isActive ? <><Pause size={11} /> Pause</> : <><Play size={11} /> Activate</>}
              </button>
              <button onClick={() => onRun(t.id)} className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:opacity-80">
                <Send size={11} /> Run
              </button>
              <button onClick={() => onEdit(t)} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#64748b] hover:text-[#2f2b54]">
                <Edit3 size={11} /> Edit
              </button>
              <button onClick={() => onDelete(t.id)} className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:opacity-80">
                <Trash2 size={11} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function conditionLabel(c: EmailTriggerCondition): string {
  const days = c.daysAfter || 1
  switch (c.type) {
    case "signup_no_send":   return `${days}d after signup, no email sent`
    case "signup_no_verify": return `${days}d after signup, email not verified`
    case "verify_no_send":   return `${days}d after verify, no email sent`
    case "quota_threshold":  return `quota at ${c.quotaPercent || 80}%`
    default:                 return c.type
  }
}

// ============================================================
// CAMPAIGN MODAL
// ============================================================
function CampaignModal({ campaign, onClose, onSaved, onError }: {
  campaign: MarketingCampaign | null
  onClose: () => void
  onSaved: () => void
  onError: (msg: string) => void
}) {
  const readOnly = !!campaign && (campaign.status === "sent" || campaign.status === "sending" || campaign.status === "canceled")
  const [name, setName] = useState(campaign?.name || "")
  const [subject, setSubject] = useState(campaign?.subject || "")
  const [html, setHtml] = useState(campaign?.html || "")
  const [filter, setFilter] = useState<MarketingRecipientFilter>(campaign?.filter || {})
  const [scheduledAt, setScheduledAt] = useState<string>(campaign?.scheduledAt ? toLocalInput(campaign.scheduledAt) : "")
  const [preview, setPreview] = useState<{ total: number; optOut: number; effective: number } | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [saving, setSaving] = useState(false)

  async function runPreview() {
    setPreviewing(true)
    try {
      const r = await previewMarketingRecipients(filter)
      setPreview(r)
    } catch (e: any) {
      onError(e?.message || "Preview failed")
    } finally {
      setPreviewing(false)
    }
  }

  async function save(opts: { sendNow?: boolean } = {}) {
    if (!name.trim() || !subject.trim() || !html.trim()) {
      onError("Name, subject and body are all required.")
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        subject: subject.trim(),
        html,
        filter,
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        sendNow: opts.sendNow,
      }
      if (campaign) {
        await updateMarketingCampaign(campaign.id, payload)
        if (opts.sendNow) await sendMarketingCampaign(campaign.id)
      } else {
        await createMarketingCampaign(payload)
      }
      onSaved()
    } catch (e: any) {
      onError(e?.message || "Save failed")
      setSaving(false)
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose() }}>
        <div className="w-full max-w-3xl max-h-[calc(100svh-1rem)] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{campaign ? (readOnly ? "View broadcast" : "Edit broadcast") : "New broadcast"}</h2>
            <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 flex flex-col gap-4">
            <Field label="Internal name">
              <input value={name} onChange={(e) => setName(e.target.value)} disabled={readOnly} placeholder="e.g. Q3 newsletter" className={inputCls(readOnly)} />
            </Field>
            <Field label="Email subject">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} disabled={readOnly} placeholder="What recipients see in their inbox" className={inputCls(readOnly)} />
            </Field>
            <Field label="Body">
              {readOnly
                ? <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
                : <SimpleEmailEditor value={html} onChange={setHtml} />}
            </Field>

            <FilterEditor filter={filter} onChange={setFilter} disabled={readOnly} />

            <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide flex items-center gap-1.5"><Users size={12} /> Preview recipients</span>
                <button type="button" onClick={runPreview} disabled={previewing} className="text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99]">
                  {previewing ? "Counting…" : "Count now"}
                </button>
              </div>
              {preview ? (
                <p className="text-xs text-[#64748b]">
                  <strong className="text-[#2f2b54]">{preview.effective}</strong> users will receive it
                  <span className="text-[#cbd5e1]"> · </span>
                  {preview.total} match · {preview.optOut} opted-out
                </p>
              ) : (
                <p className="text-xs text-[#98a2b3]">Click "Count now" to preview audience size.</p>
              )}
            </div>

            {!readOnly && (
              <Field label="Schedule (optional)">
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className={inputCls(false)}
                />
                <p className="text-[11px] text-[#98a2b3] mt-1">Leave empty to save as draft. Sends automatically at the chosen time.</p>
              </Field>
            )}
          </div>

          {!readOnly && (
            <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center gap-2 bg-[#fafbfc]">
              <button onClick={onClose} disabled={saving} className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50">Cancel</button>
              <div className="flex-1" />
              <button onClick={() => save()} disabled={saving} className="px-4 h-10 rounded-full text-sm font-bold text-[#5e51a8] hover:bg-[#f7f3ff] transition disabled:opacity-50">
                {scheduledAt ? "Save schedule" : "Save draft"}
              </button>
              <button onClick={() => save({ sendNow: true })} disabled={saving} className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50">
                {saving ? <><RefreshCw size={14} className="animate-spin" /> Working…</> : <><Send size={14} /> Send now</>}
              </button>
            </div>
          )}
        </div>
      </div>
    </Portal>
  )
}

// ============================================================
// TRIGGER MODAL
// ============================================================
function TriggerModal({ trigger, onClose, onSaved, onError }: {
  trigger: EmailTrigger | null
  onClose: () => void
  onSaved: () => void
  onError: (msg: string) => void
}) {
  const [name, setName] = useState(trigger?.name || "")
  const [subject, setSubject] = useState(trigger?.subject || "")
  const [html, setHtml] = useState(trigger?.html || "")
  const [condition, setCondition] = useState<EmailTriggerCondition>(trigger?.condition || {
    type: "signup_no_send", daysAfter: 1, requireNoSend: true,
  })
  const [filter, setFilter] = useState<MarketingRecipientFilter>(trigger?.filter || {})
  const [isActive, setIsActive] = useState(trigger?.isActive ?? false)
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!name.trim() || !subject.trim() || !html.trim()) {
      onError("Name, subject and body are required.")
      return
    }
    setSaving(true)
    try {
      if (trigger) {
        await updateEmailTrigger(trigger.id, { name, subject, html, condition, filter, isActive })
      } else {
        await createEmailTrigger({ name, subject, html, condition, filter, isActive })
      }
      onSaved()
    } catch (e: any) {
      onError(e?.message || "Save failed")
      setSaving(false)
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose() }}>
        <div className="w-full max-w-3xl max-h-[calc(100svh-1rem)] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{trigger ? "Edit trigger" : "New trigger"}</h2>
            <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 flex flex-col gap-4">
            <Field label="Internal name">
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls(false)} placeholder="e.g. Reactivate inactive signups" />
            </Field>
            <Field label="Email subject">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls(false)} placeholder="What recipients see" />
            </Field>
            <Field label="Body">
              <SimpleEmailEditor value={html} onChange={setHtml} />
            </Field>

            <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-3">
              <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">When to fire</span>
              <div className="flex flex-col sm:flex-row gap-3">
                <select value={condition.type} onChange={(e) => setCondition({ ...condition, type: e.target.value as any })} className={inputCls(false)}>
                  <option value="signup_no_send">After signup, no email sent</option>
                  <option value="signup_no_verify">After signup, email not verified</option>
                  <option value="verify_no_send">After verify, no email sent</option>
                </select>
                <div className="flex items-center gap-2">
                  <input type="number" min={1} max={365} value={condition.daysAfter || 1} onChange={(e) => setCondition({ ...condition, daysAfter: Number(e.target.value) || 1 })} className="w-20 h-11 px-3 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40" />
                  <span className="text-xs text-[#64748b]">days</span>
                </div>
              </div>
              <p className="text-[11px] text-[#98a2b3]">
                Runs every 15 min in the background. Each user receives this trigger at most once.
              </p>
            </div>

            <FilterEditor filter={filter} onChange={setFilter} />

            <label className="inline-flex items-center gap-2 text-sm text-[#2f2b54] cursor-pointer">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="w-4 h-4 accent-[#5e51a8]" />
              <span className="font-semibold">Active</span>
              <span className="text-[11px] text-[#98a2b3]">(scheduler will pick it up)</span>
            </label>
          </div>

          <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center gap-2 bg-[#fafbfc]">
            <button onClick={onClose} disabled={saving} className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50">Cancel</button>
            <div className="flex-1" />
            <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50">
              {saving ? <><RefreshCw size={14} className="animate-spin" /> Saving…</> : "Save"}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

// ============================================================
// SHARED — Filter editor + helpers
// ============================================================
function FilterEditor({ filter, onChange, disabled }: {
  filter: MarketingRecipientFilter
  onChange: (f: MarketingRecipientFilter) => void
  disabled?: boolean
}) {
  const plans = filter.plans || []
  function togglePlan(p: PlanName) {
    if (disabled) return
    const next = plans.includes(p) ? plans.filter(x => x !== p) : [...plans, p]
    onChange({ ...filter, plans: next })
  }
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-3">
      <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Recipient filter</span>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold text-[#64748b]">Plans (empty = all)</span>
        <div className="flex flex-wrap gap-1.5">
          {PLAN_OPTIONS.map(p => {
            const on = plans.includes(p)
            return (
              <button
                key={p}
                type="button"
                onClick={() => togglePlan(p)}
                disabled={disabled}
                className={`text-[10px] font-bold uppercase tracking-wider px-2.5 h-7 rounded-full transition border ${
                  on
                    ? "bg-[#f7f3ff] border-[#5e51a8] text-[#5e51a8]"
                    : "bg-white border-[#e6e8ec] text-[#98a2b3] hover:border-[#5e51a8]/40 hover:text-[#64748b]"
                }`}
              >
                {p}
              </button>
            )
          })}
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-xs text-[#2f2b54]">
        <input
          type="checkbox"
          checked={!!filter.verifiedOnly}
          onChange={(e) => onChange({ ...filter, verifiedOnly: e.target.checked })}
          disabled={disabled}
          className="w-4 h-4 accent-[#5e51a8]"
        />
        Verified users only
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-[#64748b] uppercase tracking-wider">Min days since signup</span>
          <input
            type="number" min={0}
            value={filter.minDaysSinceSignup ?? ""}
            onChange={(e) => onChange({ ...filter, minDaysSinceSignup: e.target.value ? Number(e.target.value) : null })}
            disabled={disabled}
            placeholder="any"
            className={inputCls(!!disabled)}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-[#64748b] uppercase tracking-wider">Max days since signup</span>
          <input
            type="number" min={0}
            value={filter.maxDaysSinceSignup ?? ""}
            onChange={(e) => onChange({ ...filter, maxDaysSinceSignup: e.target.value ? Number(e.target.value) : null })}
            disabled={disabled}
            placeholder="any"
            className={inputCls(!!disabled)}
          />
        </label>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">{label}</label>
      {children}
    </div>
  )
}

function inputCls(disabled: boolean): string {
  return `w-full h-11 px-4 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition ${disabled ? "opacity-60" : ""}`
}

function toLocalInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
