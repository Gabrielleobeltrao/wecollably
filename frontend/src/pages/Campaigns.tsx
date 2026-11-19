import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import {
  Megaphone, Play, Pause, CheckCircle2, Archive, FileText, Mail,
  Repeat, Calendar, AlertCircle, Settings, Building2, Inbox, Clock, Sparkles,
  Search, Ban, Trash2, Plus, ArrowDownAZ, ChevronDown, ChevronLeft,
  Crown, Eye, ShieldCheck, ArrowRight,
} from "lucide-react"
import Toast from "../components/Toast"
import { FloatingSparkles } from "../components/PlanAnimations"
import ModalShell from "../components/ModalShell"
import { buildCampaignScheduleProjection, CampaignScheduleView } from "./CampaignSchedulePage"
import ConfirmDialog from "../components/ConfirmDialog"
import UpgradePlan from "../components/UpgradePlan"
import CampaignNew from "./CampaignNew"
import {
  listCampaigns, getCampaign, getCampaignContactUsage,
  deleteCampaign, getBrand, toPublicUrl, listBrands, updateCampaign, fetchCurrentUser,
  pauseCampaignContact, resumeCampaignContact, pauseAllCampaignContacts, resumeAllCampaignContacts,
  hasCampaigns, planLabel,
  type CampaignSummary, type CampaignDetail, type Brand, type PlanName,
  type ContactState,
} from "../lib/api"
import { gradientFromString, initialOf } from "../lib/brandAvatar"
import { buildContactSchedule, type ContactAssignment } from "../lib/contactSchedule"

function fmtDate(iso?: string | null): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

function fmtDateTime(iso?: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) +
    " · " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
}

function formatHour12(h: number): string {
  const suffix = h < 12 ? "AM" : "PM"
  const hr = h % 12 === 0 ? 12 : h % 12
  return `${hr} ${suffix}`
}

// Mascara emails na UI (mantém primeiras 2 letras + *** + domínio) pra não
// expor contatos. Ex: john.doe@gmail.com → jo***@gmail.com
function maskEmail(email: string): string {
  if (typeof email !== "string" || !email.includes("@")) return "***"
  const [local, domain] = email.split("@")
  if (!local || !domain) return "***"
  const visible = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1)
  return `${visible}***@${domain}`
}

// Escaneia uma string e substitui qualquer email-like substring pela versão
// mascarada. Usado nos logs de campanha (text/detail vêm do backend com email
// completo embutido, ex "Sent to BrandX" detail="jo***@brand.com").
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
function maskEmailsInText(s: string | null | undefined): string {
  if (!s) return ""
  return s.replace(EMAIL_RE, (m) => maskEmail(m))
}

function StatusBadge({ status }: { status: CampaignSummary["status"] }) {
  const cfg = {
    draft:     { label: "Draft",     cls: "bg-[#f0f2f6] text-[#64748b] border border-[#e6e8ec]", icon: <FileText size={10} /> },
    active:    { label: "Active",    cls: "bg-emerald-50 text-emerald-700 border border-emerald-200", icon: <Play size={10} /> },
    paused:    { label: "Paused",    cls: "bg-amber-50 text-amber-700 border border-amber-200", icon: <Pause size={10} /> },
    completed: { label: "Completed", cls: "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]", icon: <CheckCircle2 size={10} /> },
    archived:  { label: "Archived",  cls: "bg-[#f8f9fb] text-[#98a2b3] border border-[#e6e8ec]", icon: <Archive size={10} /> },
  }[status]
  return (
    <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase tracking-wider inline-flex items-center gap-1 ${cfg.cls}`}>
      {cfg.icon} {cfg.label}
    </span>
  )
}

export default function Campaigns() {
  const navigate = useNavigate()
  const [items, setItems] = useState<CampaignSummary[]>([])
  const [configOpen, setConfigOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [listActionBusyId, setListActionBusyId] = useState<string | null>(null)
  const [listDeleteTarget, setListDeleteTarget] = useState<CampaignSummary | null>(null)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [userPlan, setUserPlan] = useState<PlanName>("free")

  useEffect(() => {
    try {
      const cached = JSON.parse(localStorage.getItem("user") || "null")
      if (cached?.plan) setUserPlan(cached.plan as PlanName)
    } catch {}
    fetchCurrentUser().then((u) => {
      if (u?.plan) setUserPlan(u.plan as PlanName)
    }).catch(() => {})
  }, [])

  async function refreshCampaigns() {
    const fresh = await listCampaigns()
    setItems(fresh)
  }

  useEffect(() => {
    let alive = true
    listCampaigns()
      .then((result) => { if (alive) setItems(result) })
      .catch((e) => alive && setErr(e?.message || "Failed to load campaigns"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])

  async function handleCampaignListAction(campaign: CampaignSummary) {
    setListActionBusyId(campaign._id)
    try {
      await deleteCampaign(campaign._id)
      await refreshCampaigns()
      setToast({ type: "success", message: "Campaign updated" })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Could not update campaign" })
    } finally {
      setListActionBusyId(null)
      setListDeleteTarget(null)
    }
  }

  const sortedItems = useMemo(() => {
    const priority: Record<string, number> = { active: 0, paused: 1, draft: 2, completed: 3, archived: 4 }
    return [...items].sort((a, b) => (priority[a.status] ?? 99) - (priority[b.status] ?? 99)
      || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  }, [items])

  if (!hasCampaigns(userPlan)) return <CampaignsLockedPage currentPlan={userPlan} />

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      <div className="mt-10 flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#2f2b54] flex items-center gap-2">
            <Megaphone size={18} className="text-[#5e51a8]" /> Campaigns
          </h1>
          <p className="text-xs text-[#64748b] mt-1">Configure sending rules, then manage each contact through its sequence.</p>
        </div>
        <button type="button" onClick={() => setConfigOpen(true)} className="h-10 px-5 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-1.5 hover:opacity-90 shadow-sm shadow-fuchsia-500/20">
          <Sparkles size={14} /> Create campaign
        </button>
      </div>

      {err && <div className="mt-6 rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{err}</div>}
      {loading ? <DashboardSkeleton /> : sortedItems.length ? (
        <section className="mt-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {sortedItems.map((campaign) => (
            <CampaignTile
              key={campaign._id}
              campaign={campaign}
              busy={listActionBusyId === campaign._id}
              onClick={() => navigate(`/campaigns/${campaign._id}`)}
              onRemove={() => setListDeleteTarget(campaign)}
            />
          ))}
        </section>
      ) : <EmptyState />}

      {listDeleteTarget && (
        <ConfirmDialog
          open
          title={listDeleteTarget.status === "draft" || listDeleteTarget.status === "archived" ? "Delete this campaign?" : "Stop and archive this campaign?"}
          description={listDeleteTarget.status === "draft" || listDeleteTarget.status === "archived" ? "This campaign will be removed permanently." : "This campaign will stop sending and move to your archive. Existing conversations remain in your inbox."}
          note={listDeleteTarget.status === "draft" || listDeleteTarget.status === "archived" ? "This cannot be undone." : "Replies will continue arriving in your inbox."}
          confirmLabel={listActionBusyId === listDeleteTarget._id ? "Updating…" : listDeleteTarget.status === "draft" || listDeleteTarget.status === "archived" ? "Delete campaign" : "Stop and archive"}
          cancelLabel="Cancel"
          busy={listActionBusyId === listDeleteTarget._id}
          onCancel={() => { if (!listActionBusyId) setListDeleteTarget(null) }}
          onConfirm={() => handleCampaignListAction(listDeleteTarget)}
        />
      )}

      {configOpen && (
        <CampaignConfigModal
          campaignId={null}
          onClose={() => setConfigOpen(false)}
          onSaved={async (campaign) => {
            setConfigOpen(false)
            await refreshCampaigns()
            setToast({ type: "success", message: "Campaign settings saved" })
            navigate(`/campaigns/${campaign._id}`)
          }}
        />
      )}
      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

function CampaignTile({ campaign, busy, onClick, onRemove }: {
  campaign: CampaignSummary
  busy: boolean
  onClick: () => void
  onRemove: () => void
}) {
  const total = campaign.brandIds?.length || 0
  const sent = campaign.stats?.totalSent || 0
  const replies = campaign.stats?.totalReplied || 0
  const replyRate = sent > 0 ? Math.round((replies / sent) * 100) : 0
  return (
    <article className="group rounded-2xl border border-[#e6e8ec] bg-white p-4 transition-all hover:border-[#5e51a8]/40 hover:shadow-lg hover:shadow-[#5e51a8]/5">
      <button type="button" onClick={onClick} className="w-full text-left">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0"><Megaphone size={17} /></div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap"><h2 className="text-sm font-bold text-[#2f2b54] truncate">{campaign.name}</h2>{campaign.status !== "paused" && <StatusBadge status={campaign.status} />}</div>
            <p className="text-[11px] text-[#98a2b3] mt-1">Updated {fmtDate(campaign.updatedAt)}</p>
          </div>
          <ArrowRight size={15} className="text-[#cbd5e1] group-hover:text-[#5e51a8] transition-colors" />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <TileMetric label="Brands" value={String(total)} />
          <TileMetric label="Sent" value={String(sent)} />
          <TileMetric label="Replies" value={String(replies)} />
          <TileMetric label="Reply rate" value={`${replyRate}%`} />
        </div>
        <div className="mt-3 flex items-center gap-1.5 text-[10px] text-[#64748b]">
          <Calendar size={11} className="text-[#5e51a8]" /> {campaign.schedule.contactsPerWeek}/week · {formatSendDays(campaign.schedule.sendDays)}
        </div>
      </button>
      <div className="mt-3 flex items-center justify-between border-t border-[#f0f2f6] pt-3">
        <button type="button" onClick={onClick} className="text-[10px] font-bold text-[#5e51a8] hover:text-[#bf2d99]">Manage campaign</button>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onRemove} disabled={busy} title={campaign.status === "draft" || campaign.status === "archived" ? "Delete campaign" : "Stop and archive campaign"} aria-label={campaign.status === "draft" || campaign.status === "archived" ? "Delete campaign" : "Stop and archive campaign"} className="h-8 w-8 rounded-full border border-[#e6e8ec] text-[#98a2b3] inline-flex items-center justify-center hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"><Trash2 size={13} /></button>
        </div>
      </div>
    </article>
  )
}

function TileMetric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl bg-[#fafbfc] px-3 py-2"><div className="text-[9px] uppercase tracking-wider font-bold text-[#98a2b3]">{label}</div><div className="text-sm font-bold text-[#2f2b54] mt-0.5">{value}</div></div>
}

function CampaignConfigModal({ campaignId, onClose, onSaved }: {
  campaignId: string | null
  onClose: () => void
  onSaved: (campaign: CampaignSummary) => void
}) {
  return (
    <CampaignNew
      key={campaignId || "new-campaign"}
      modal
      campaignId={campaignId}
      createNew={!campaignId}
      onClose={onClose}
      onSaved={onSaved}
    />
  )
}

// ============================================================
// DashboardSkeleton — placeholder com a MESMA silhueta do dashboard real
// (stats, barra de config, cards de brand), pra não haver salto de layout
// quando os dados chegam.
// ============================================================
function DashboardSkeleton() {
  return (
    <div className="mt-6 flex flex-col gap-4 animate-pulse" aria-busy="true" aria-label="Loading campaign">
      <div className="rounded-3xl border border-[#e6e8ec] bg-white p-6">
        <div className="h-5 w-48 rounded bg-[#f0f2f6]" />
        <div className="h-3 w-32 rounded bg-[#f6f7f9] mt-3" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <div className="h-3 w-12 rounded bg-[#f0f2f6]" />
            <div className="h-6 w-10 rounded bg-[#f0f2f6] mt-3" />
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-[#e6e8ec] bg-white h-11" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-2xl border border-[#e6e8ec] bg-white p-4 flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#f0f2f6] shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-1/2 rounded bg-[#f0f2f6]" />
              <div className="h-2 w-1/3 rounded bg-[#f6f7f9]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}


// ============================================================
// Empty state — organizado como página: pill de regra + seção
// "What you'll set up" com cards explicativos + nota de rodapé.
// ============================================================
function EmptyState() {
  const steps = [
    {
      icon: <Settings size={16} />,
      title: "Set campaign rules",
      desc: "Choose the sending pace, schedule, follow-ups, and email style once.",
    },
    {
      icon: <Building2 size={16} />,
      title: "Add brands and contacts",
      desc: "Pick the addresses for this campaign and watch each one move through its sequence.",
    },
    {
      icon: <Repeat size={16} />,
      title: "Monitor each sequence",
      desc: "See what was sent, which brands replied, and when the next step is scheduled.",
    },
  ]
  return (
    <div className="mt-6 flex flex-col gap-6">
      {/* Pill da regra — destacada mas integrada à página */}
      <div className="rounded-2xl border border-[#e9e3ff] bg-gradient-to-br from-[#faf7ff] to-white p-4 flex items-start gap-3">
        <div className="w-8 h-8 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
          <Sparkles size={14} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-bold text-[#2f2b54]">Create your first campaign</div>
          <p className="text-xs text-[#64748b] mt-0.5">
            Set the sending rules once, then add brands and follow each contact through its sequence.
          </p>
        </div>
      </div>

      {/* Seção: "What you'll set up" */}
      <section>
        <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-3">
          How it works
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {steps.map((s, i) => (
            <div
              key={s.title}
              className="relative rounded-2xl border border-[#e6e8ec] bg-white p-4 hover:border-[#5e51a8]/30 transition"
            >
              <div className="flex items-center gap-2 mb-2">
                <span className="w-7 h-7 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
                  {s.icon}
                </span>
                <span className="text-[10px] font-bold text-[#98a2b3] tabular-nums">
                  STEP {i + 1}
                </span>
              </div>
              <div className="text-sm font-bold text-[#2f2b54]">{s.title}</div>
              <p className="text-[11px] text-[#64748b] mt-1 leading-relaxed">
                {s.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Microcopy — sem CTA duplicado, o botão no header é o único entry */}
      <p className="text-[11px] text-[#98a2b3] text-center">
        Save the settings first. Add contacts from the campaign panel, then launch when the sequence is ready.
      </p>
    </div>
  )
}

// ============================================================
// Dashboard — campanha rodando (active/paused/draft)
// ============================================================
export function RunningCampaignDashboard({
  campaign: c, busy, onAction, onCampaignChange, onConfigure,
}: {
  campaign: CampaignDetail
  busy: boolean
  onAction: (action: "launch" | "pause" | "resume" | "delete") => void
  onCampaignChange?: (next: CampaignDetail) => void
  onConfigure: () => void
}) {
  const totalBrands = c.brandIds.length
  const sentCount = c.stats.totalSent || 0
  const repliedCount = c.stats.totalReplied
  const replyRate = sentCount > 0 ? Math.round((repliedCount / sentCount) * 100) : 0
  const openCount = c.stats.totalOpened || 0
  const openRate = sentCount > 0 ? Math.round((openCount / sentCount) * 100) : 0
  const campaignMetrics = useMemo(() => {
    let emailLimit: number | null = null
    try {
      const user = JSON.parse(localStorage.getItem("user") || "null") || {}
      if (typeof user.emailsPerMonthLimit === "number" && user.emailsPerMonthLimit > 0) {
        emailLimit = user.emailsPerMonthLimit
      }
    } catch {}
    const now = new Date()
    const projection = buildCampaignScheduleProjection(c, emailLimit, now)
    const monthAssignments = projection.flat.filter((assignment) =>
      assignment.datetime.getFullYear() === now.getFullYear()
      && assignment.datetime.getMonth() === now.getMonth(),
    )
    const newContacts = new Set(
      monthAssignments.filter((assignment) => assignment.kind === "initial")
        .map((assignment) => `${assignment.brandId}|${assignment.email.toLowerCase()}`),
    ).size
    const followups = monthAssignments.filter((assignment) => assignment.kind === "followup").length
    const reEngagements = monthAssignments.filter((assignment) => assignment.kind === "re-initial").length
    const pausedContacts = new Set(
      (c.queue || []).flatMap((item) => (item.pausedEmails || []).map((email) => `${item.brandId}|${email.toLowerCase()}`)),
    ).size
    return { monthlyEmails: monthAssignments.length, newContacts, followups, reEngagements, pausedContacts }
  }, [c])

  // Texto curto de estado. Datas e histórico ficam na sequência/Activity log.
  const statusLine = (() => {
    switch (c.status) {
      case "draft":
        return "Add contacts, review the sequence, then launch when you're ready."
      case "paused":
        return "Campaign paused. Resume it from the campaign list when you're ready."
      case "completed":
        return "Every contact in the rotation has been reached."
      case "archived":
        return "Archived — kept for reference only."
      default:
        return "The campaign is following its sending schedule."
    }
  })()
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const [activeCampaignPanel, setActiveCampaignPanel] = useState<"overview" | "schedule" | null>(null)
  const [contactsBulkBusy, setContactsBulkBusy] = useState(false)
  const [contactsBulkError, setContactsBulkError] = useState<string | null>(null)
  // Brands da campanha carregadas aqui e compartilhadas pelo calendário e
  // pela lista de contatos.
  const [brands, setBrands] = useState<Record<string, Brand | null>>({})
  const [brandsLoading, setBrandsLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setBrandsLoading(true)
    Promise.allSettled(c.brandIds.map((id) => getBrand(id))).then((results) => {
      if (!alive) return
      const map: Record<string, Brand | null> = {}
      c.brandIds.forEach((id, i) => {
        const r = results[i]
        map[id] = r.status === "fulfilled" ? r.value : null
      })
      setBrands(map)
      setBrandsLoading(false)
    })
    return () => { alive = false }
  }, [c.brandIds])
  const cachedUser = (() => {
    try { return JSON.parse(localStorage.getItem("user") || "null") || {} }
    catch { return {} }
  })()
  const totalContacts = new Set((c.queue || []).flatMap((item) =>
    (item.emails || []).map((email) => `${item.brandId}|${email.toLowerCase()}`),
  )).size
  const allContactsPaused = totalContacts > 0 && campaignMetrics.pausedContacts >= totalContacts
  const hasPausedContacts = campaignMetrics.pausedContacts > 0

  async function handleAllContactsPause(paused: boolean) {
    if (contactsBulkBusy) return
    setContactsBulkBusy(true)
    setContactsBulkError(null)
    try {
      if (paused) await pauseAllCampaignContacts(c._id)
      else await resumeAllCampaignContacts(c._id)
      const fresh = await getCampaign(c._id)
      onCampaignChange?.(fresh)
    } catch (error: any) {
      setContactsBulkError(error?.message || "Could not update campaign contacts")
    } finally {
      setContactsBulkBusy(false)
    }
  }

  return (
    <div className="mt-6 flex flex-col gap-4">
      {/* Aviso de créditos de IA — aparece antes do painel da campanha porque
          ficar sem crédito pode pausar os envios automaticamente. */}
      <AiCreditsNotice campaign={c} onUpgrade={() => setUpgradeOpen(true)} onConfigure={onConfigure} />

      <section aria-label="Campaign overview and schedule" className="min-w-0 overflow-hidden rounded-3xl border border-[#e6e8ec] bg-gradient-to-br from-white to-[#faf7ff]">
        <div className="p-4 sm:p-5 lg:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="flex min-w-0 flex-wrap items-center gap-2 text-xl font-bold text-[#2f2b54]">
                <Megaphone size={17} className="shrink-0 text-[#5e51a8]" />
                <span className="truncate">{c.name}</span>
                {c.status !== "paused" && <StatusBadge status={c.status} />}
              </h2>
              <p className="mt-1 text-xs text-[#64748b]">{statusLine}</p>
              {contactsBulkError && <p role="alert" className="mt-1 text-[11px] text-red-600">{contactsBulkError}</p>}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {c.status === "draft" && (
                <button
                  onClick={() => onAction("launch")}
                  disabled={busy || c.queue.reduce((sum, item) => sum + (item.emails || []).length, 0) === 0}
                  title={c.queue.reduce((sum, item) => sum + (item.emails || []).length, 0) === 0 ? "Add at least one contact before launching" : undefined}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full gradient-brand px-4 text-sm font-bold text-white hover:opacity-90 disabled:opacity-50"
                ><Play size={14} /> Launch</button>
              )}
              <button
                type="button"
                onClick={onConfigure}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#e6e8ec] text-[#64748b] hover:border-[#5e51a8]/40 hover:bg-[#f0eaff] hover:text-[#5e51a8]"
                aria-label="Configure campaign"
                title="Configure campaign"
              ><Settings size={14} /></button>
              {totalContacts > 0 && <>
                <button
                  type="button"
                  onClick={() => void handleAllContactsPause(true)}
                  disabled={busy || contactsBulkBusy || allContactsPaused}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-amber-200 bg-white text-amber-700 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Pause all contacts"
                  title={allContactsPaused ? "All contacts are paused" : "Pause all contacts in this campaign"}
                ><Pause size={14} /></button>
                <button
                  type="button"
                  onClick={() => void handleAllContactsPause(false)}
                  disabled={busy || contactsBulkBusy || !hasPausedContacts}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Resume all contacts"
                  title={hasPausedContacts ? "Resume all paused contacts in this campaign" : "No paused contacts to resume"}
                ><Play size={14} /></button>
              </>}
              <button
                type="button"
                onClick={() => onAction("delete")}
                disabled={busy}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#e6e8ec] text-[#98a2b3] hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                aria-label={c.status === "draft" || c.status === "archived" ? "Delete campaign" : "Stop and archive campaign"}
                title={c.status === "draft" || c.status === "archived" ? "Delete campaign" : "Stop and archive campaign"}
              ><Trash2 size={14} /></button>
            </div>
          </div>
        </div>

        <div className="border-t border-[#e6e8ec]/80 p-3 sm:p-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveCampaignPanel((current) => current === "overview" ? null : "overview")}
            aria-expanded={activeCampaignPanel === "overview"}
            aria-controls="campaign-overview-content"
            className={`flex min-h-[58px] min-w-0 items-center gap-2 rounded-2xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5e51a8]/40 ${activeCampaignPanel === "overview" ? "border-[#c9bdf5] bg-[#f6f2ff]" : "border-[#e6e8ec] bg-white hover:border-[#c9bdf5] hover:bg-[#fcfbff]"}`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f0eaff] text-[#5e51a8]"><Megaphone size={15} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold text-[#2f2b54]">Overview</span>
              <span className="block truncate text-[9px] text-[#98a2b3]">Performance and activity</span>
            </span>
            <ChevronDown size={15} className={`shrink-0 text-[#64748b] transition-transform ${activeCampaignPanel === "overview" ? "rotate-180" : ""}`} />
          </button>
          <button
            type="button"
            onClick={() => setActiveCampaignPanel((current) => current === "schedule" ? null : "schedule")}
            aria-expanded={activeCampaignPanel === "schedule"}
            aria-controls="campaign-schedule-content"
            className={`flex min-h-[58px] min-w-0 items-center gap-2 rounded-2xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5e51a8]/40 ${activeCampaignPanel === "schedule" ? "border-[#c9bdf5] bg-[#f6f2ff]" : "border-[#e6e8ec] bg-white hover:border-[#c9bdf5] hover:bg-[#fcfbff]"}`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f0eaff] text-[#5e51a8]"><Calendar size={15} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold text-[#2f2b54]">Schedule</span>
              <span className="block truncate text-[9px] text-[#98a2b3]">Monthly plan and daily sends</span>
            </span>
            <ChevronDown size={15} className={`shrink-0 text-[#64748b] transition-transform ${activeCampaignPanel === "schedule" ? "rotate-180" : ""}`} />
          </button>
        </div>

        <div id="campaign-overview-content" className={`mt-3 overflow-hidden rounded-2xl border border-[#e6e8ec] ${activeCampaignPanel ? "" : "hidden"}`}>
          <div className={activeCampaignPanel === "overview" ? "" : "hidden"}>
            <CampaignOverview
              campaign={c}
              totalBrands={totalBrands}
              sentCount={sentCount}
              openCount={openCount}
              openRate={openRate}
              repliedCount={repliedCount}
              replyRate={replyRate}
              monthlyEmails={campaignMetrics.monthlyEmails}
              pausedContacts={campaignMetrics.pausedContacts}
            />
          </div>
          <div id="campaign-schedule-content" className={activeCampaignPanel === "schedule" ? "bg-[#fafbfc] p-2.5 sm:p-3" : "hidden"}>
            <CampaignScheduleView campaign={c} brands={brands} compact leadingContent={
              <div className="order-3 flex h-full min-w-0 flex-col divide-y divide-[#f0f2f6] overflow-hidden rounded-xl border border-[#e6e8ec] bg-white lg:order-none">
                <div className="flex shrink-0 items-center gap-2 px-3 py-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#f0eaff] text-[#5e51a8]"><Settings size={12} /></span>
                  <span className="text-[11px] font-bold text-[#2f2b54]">Schedule settings</span>
                </div>
                <StatTile icon={<Pause size={13} />} label="Contacts paused" value={String(campaignMetrics.pausedContacts)} accent="pink" layout="row" />
                <StatTile
                  icon={<Calendar size={13} />}
                  label="Emails this month"
                  value={String(campaignMetrics.monthlyEmails)}
                  hint={`${campaignMetrics.newContacts} new · ${campaignMetrics.followups} follow-ups${campaignMetrics.reEngagements ? ` · ${campaignMetrics.reEngagements} re-engage` : ""}`}
                  accent="lavender"
                  layout="row"
                />
                <StatTile icon={<Calendar size={13} />} label="Contacts per week" value={String(c.schedule.contactsPerWeek)} accent="lavender" layout="row" />
                <StatTile icon={<Calendar size={13} />} label="Send days" value={formatSendDays(c.schedule.sendDays)} accent="lavender" layout="row" />
                <StatTile icon={<Clock size={13} />} label="Sending window" value={`${formatHour12(c.schedule.sendHourStart)}–${formatHour12(c.schedule.sendHourEnd)}`} accent="lavender" layout="row" />
              </div>
            } />
          </div>
        </div>
        </div>
      </section>

      {/* Contatos — o conteúdo principal do hub. Cada card é um contato
          (o que o anti-spam de fato governa), com a brand como contexto. */}
      <CampaignContactsList
        campaign={c}
        brands={brands}
        brandsLoading={brandsLoading}
        onCampaignChange={onCampaignChange}
      />

      {/* Activity logs — últimos 3 eventos; histórico completo em /campaigns/logs */}
      <ActivityLogs campaign={c} />

      <UpgradePlan
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        user={{
          plan: cachedUser?.plan,
          monthEmailsSent: cachedUser?.monthEmailsSent,
          emailsPerMonthLimit: cachedUser?.emailsPerMonthLimit,
        }}
        reason="AI-written emails use AI credits. Upgrade for a bigger monthly allowance."
        defaultPlan="max"
      />
    </div>
  )
}

// ============================================================
// AiCreditsNotice — o aviso de crédito da geração por IA.
//
// Três estados, por ordem de gravidade:
//   1. Campanha JÁ pausada por falta de crédito  → vermelho, com as saídas
//   2. Créditos acabando (cobre < 1 semana)      → âmbar, preventivo
//   3. Tudo certo                                → não renderiza nada
//
// Não renderiza quando a IA está desligada — sem geração, sem consumo.
// ============================================================
function AiCreditsNotice({ campaign: c, onUpgrade, onConfigure }: {
  campaign: CampaignDetail
  onUpgrade: () => void
  onConfigure: () => void
}) {
  if (!c.aiGeneration?.enabled) return null

  const pausedByAi = c.status === "paused" && c.pausedReason === "ai_credits_exhausted"
  const credits = c.aiCredits
  if (!pausedByAi && !credits) return null

  const emailsLeft = credits?.emailsLeft ?? 0
  // Envios previstos por semana — referência pra saber se o saldo é urgente.
  const perWeek = c.schedule?.contactsPerWeek ?? 5
  const runningLow = !pausedByAi && emailsLeft > 0 && emailsLeft < perWeek

  if (!pausedByAi && !runningLow) return null

  const resetLabel = credits?.resetAt ? fmtDate(credits.resetAt) : null

  return (
    <section className={`rounded-2xl border p-4 flex items-start gap-3 ${
      pausedByAi ? "border-red-200 bg-red-50" : "border-amber-300 bg-amber-50"
    }`}>
      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
        pausedByAi ? "bg-red-100 text-red-600" : "bg-amber-100 text-amber-700"
      }`}>
        {pausedByAi ? <Ban size={15} /> : <AlertCircle size={15} />}
      </div>
      <div className="flex-1 min-w-0">
        {pausedByAi ? (
          <>
            <div className="text-sm font-bold text-red-800">
              Campaign paused — AI credits ran out
            </div>
            <p className="text-xs text-red-700 mt-1 leading-relaxed">
              You turned on AI-written emails, and your credits are gone, so sending stopped
              instead of falling back to your template.
              {resetLabel && <> Credits renew on <strong>{resetLabel}</strong>.</>}
            </p>
            <div className="mt-2.5 flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onConfigure}
                className="h-8 px-3 rounded-full bg-white border border-red-200 text-[11px] font-bold text-red-700 hover:bg-red-100 inline-flex items-center gap-1.5"
              >
                <Sparkles size={11} /> Turn off AI and resume with my template
              </button>
              <button
                type="button"
                onClick={onUpgrade}
                className="h-8 px-3 rounded-full gradient-brand text-white text-[11px] font-bold hover:opacity-90 inline-flex items-center gap-1.5"
              >
                <Crown size={11} /> Get more credits
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="text-sm font-bold text-amber-900">
              AI credits running low — about {emailsLeft} email{emailsLeft === 1 ? "" : "s"} left
            </div>
            <p className="text-xs text-amber-800 mt-1 leading-relaxed">
              This campaign sends ~{perWeek}/week. When credits hit zero the campaign{" "}
              <strong>pauses automatically</strong> — it won't fall back to your template.
              {resetLabel && <> Renews on <strong>{resetLabel}</strong>.</>}
            </p>
          </>
        )}
      </div>
    </section>
  )
}

// ============================================================
// Compacta dias consecutivos para uso nos cards da lista.
// ============================================================
const DAY_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

// Compacta dias consecutivos: [1,2,3,4,5] → "Mon–Fri"; [1,3,5] → "Mon, Wed, Fri"
function formatSendDays(days: number[]): string {
  const sorted = [...(days || [])].sort((a, b) => a - b)
  if (sorted.length === 0) return "—"
  if (sorted.length === 7) return "Every day"
  const isRun = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1)
  if (isRun && sorted.length > 2) {
    return `${DAY_ABBR[sorted[0]]}–${DAY_ABBR[sorted[sorted.length - 1]]}`
  }
  return sorted.map((d) => DAY_ABBR[d]).join(", ")
}

// ============================================================
// Helpers de tempo relativo — usados nos cards de brand pra comunicar
// "quando" sem obrigar o usuário a fazer conta com datas.
// ============================================================
const MS_DAY = 86_400_000

// "in 3 days" / "tomorrow" / "in 4h" / "any moment now"
function relFuture(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null
  const diff = new Date(iso).getTime() - now
  if (Number.isNaN(diff)) return null
  if (diff <= 0) return "any moment now"
  const days = Math.floor(diff / MS_DAY)
  if (days >= 2) return `in ${days} days`
  const hours = Math.round(diff / 3_600_000)
  if (hours >= 24) return "tomorrow"
  if (hours >= 1) return `in ${hours}h`
  return "in <1h"
}


// ============================================================
// CampaignContactsList — o que a campanha realmente opera são CONTATOS,
// não brands: o cooldown anti-spam, o ciclo e a sequência de follow-ups
// vivem no par (brandId, email). Agrupar por brand achatava justamente
// isso — uma brand pode ter um contato bloqueado por 3 meses e outro em
// pleno follow-up. Cada card é um contato, com a brand como contexto.
// ============================================================
type ContactEntry = {
  key: string
  brandId: string
  email: string
  brand: Brand | null | undefined
  state: ContactState
  cycle: number
}

// Estado default pra contatos que ainda não receberam nenhum envio (não
// aparecem no contactState, que é derivado das Conversations).
function pendingState(cycle: number): ContactState {
  return {
    state: "pending", cycle, conversationId: null, lastMessageAt: null,
    unreadCount: 0, repliedAt: null, nextFollowupAt: null,
    followupIndex: 0, followupMax: 0, blockedUntil: null, blockReason: null,
  }
}

function CampaignContactsList({ campaign: c, brands, brandsLoading, onCampaignChange }: {
  campaign: CampaignDetail
  brands: Record<string, Brand | null>
  brandsLoading: boolean
  onCampaignChange?: (next: CampaignDetail) => void
}) {
  const loading = brandsLoading
  const [addContactsOpen, setAddContactsOpen] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<ContactEntry | null>(null)
  const [contactActionBusy, setContactActionBusy] = useState(false)
  const [contactActionError, setContactActionError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [sortBy, setSortBy] = useState<"next" | "brand" | "email">("next")
  // Filtro por estado: é o eixo que importa aqui (quem respondeu, quem
  // está em sequência, quem ainda não saiu). Tags de brand são coisa do
  // diretório, não desta lista.
  const [stateFilter, setStateFilter] = useState<"all" | "paused" | ContactState["state"]>("all")
  const [expandedContactKey, setExpandedContactKey] = useState<string | null>(null)

  // Index dos emails escolhidos por brand (vem do queue persistido)
  const emailsByBrand = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const q of c.queue || []) {
      map.set(String(q.brandId), Array.isArray(q.emails) ? q.emails : [])
    }
    return map
  }, [c.queue])

  // Achata (brand × emails) numa lista de contatos, ordenada por urgência:
  //   1. respondeu     — a vitória, exige ação no inbox
  //   2. tem envio agendado — mais próximo primeiro
  //   3. o resto       — pendentes e bloqueados
  const contacts = useMemo<ContactEntry[]>(() => {
    const list: ContactEntry[] = []
    for (const brandId of c.brandIds) {
      const queueItem = (c.queue || []).find((item) => String(item.brandId) === brandId)
      const pausedEmails = new Set((queueItem?.pausedEmails || []).map((email) => email.toLowerCase()))
      for (const email of emailsByBrand.get(brandId) || []) {
        const lower = email.toLowerCase()
        const cycle = c.cycleByEmail?.[brandId]?.[lower] || 0
        const state = c.contactState?.[brandId]?.[lower] || pendingState(cycle)
        list.push({
          key: `${brandId}|${lower}`,
          brandId,
          email,
          brand: brands[brandId],
          // O marcador persistido no queue vale também para contatos que já
          // responderam: ao pausar, o controle precisa trocar para Resume/Play.
          state: { ...state, paused: !!state.paused || pausedEmails.has(lower) },
          cycle,
        })
      }
    }
    const rank = (e: ContactEntry) =>
      e.state.state === "replied" ? 0 : e.state.nextFollowupAt ? 1 : 2
    // (usado abaixo pra decidir se a nota do hold aparece)
    const nextAt = (e: ContactEntry) =>
      e.state.nextFollowupAt ? new Date(e.state.nextFollowupAt).getTime() : Infinity
    return list.sort((a, b) => {
      const ra = rank(a), rb = rank(b)
      if (ra !== rb) return ra - rb
      return nextAt(a) - nextAt(b)
    })
  }, [c.brandIds, c.contactState, c.cycleByEmail, emailsByBrand, brands])



  const counts = useMemo(() => {
    const acc = { all: contacts.length, pending: 0, sent: 0, replied: 0, paused: 0 }
    for (const e of contacts) {
      if (e.state.paused) acc.paused++
      else acc[e.state.state]++
    }
    return acc
  }, [contacts])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const result = contacts.filter((e) => {
      if (stateFilter === "paused" ? !e.state.paused : stateFilter !== "all" && (e.state.paused || e.state.state !== stateFilter)) return false
      if (!q) return true
      const brandName = e.brand?.name?.toLowerCase() || ""
      return e.email.toLowerCase().includes(q) || brandName.includes(q)
    })
    return result.sort((a, b) => {
      if (sortBy === "brand") {
        return (a.brand?.name || "").localeCompare(b.brand?.name || "") || a.email.localeCompare(b.email)
      }
      if (sortBy === "email") return a.email.localeCompare(b.email)
      const rank = (entry: ContactEntry) => entry.state.state === "replied" ? 0 : entry.state.nextFollowupAt ? 1 : 2
      const rankDiff = rank(a) - rank(b)
      if (rankDiff) return rankDiff
      const aTime = a.state.nextFollowupAt || a.state.blockedUntil
      const bTime = b.state.nextFollowupAt || b.state.blockedUntil
      return (aTime ? new Date(aTime).getTime() : Infinity) - (bTime ? new Date(bTime).getTime() : Infinity)
    })
  }, [contacts, query, stateFilter, sortBy])

  const plannedByContact = useMemo(() => {
    const planned = new Map<string, ContactAssignment[]>()
    if (["completed", "archived"].includes(c.status)) return planned
    const pending = contacts.filter((entry) => entry.state.state === "pending" && !entry.state.paused)
      .map((entry) => ({ brandId: entry.brandId, email: entry.email }))
    if (!pending.length) return planned

    let monthlyBudget: number | null = null
    try {
      const user = JSON.parse(localStorage.getItem("user") || "null") || {}
      if (typeof user.emailsPerMonthLimit === "number" && user.emailsPerMonthLimit > 0) {
        monthlyBudget = Math.floor(user.emailsPerMonthLimit * (c.campaignQuotaPct ?? 0.8))
      }
    } catch {}
    const today = new Date()
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const configuredStart = c.schedule?.startDate ? new Date(c.schedule.startDate) : todayStart
    const startDate = configuredStart > todayStart ? configuredStart : todayStart
    const followupSteps = c.followup?.enabled
      ? (c.aiGeneration?.enabled ? Number(c.followup.steps) || 0 : (c.followup.templateIds || []).filter(Boolean).length)
      : 0
    const result = buildContactSchedule({
      contacts: pending,
      followupEnabled: !!c.followup?.enabled,
      followupSteps,
      followupDelayDays: c.followup?.delayDays ?? 7,
      loopCooldownDays: c.schedule?.loopCooldownDays ?? 30,
      sendDays: c.schedule?.sendDays || [1, 2, 3, 4, 5],
      sendHourStart: c.schedule?.sendHourStart ?? 9,
      sendHourEnd: c.schedule?.sendHourEnd ?? 18,
      maxPerDay: 15,
      contactsPerWeek: c.schedule?.contactsPerWeek ?? 5,
      monthlyEmailBudget: monthlyBudget,
      startDate,
      maxDays: 366,
    })
    for (const assignment of result.flat) {
      const key = `${assignment.brandId}|${assignment.email.toLowerCase()}`
      planned.set(key, [...(planned.get(key) || []), assignment])
    }
    return planned
  }, [contacts, c])

  const hasHold = visible.some(
    (e) => !!e.state.blockedUntil && new Date(e.state.blockedUntil).getTime() > Date.now(),
  )

  async function handleContactPause(entry: ContactEntry) {
    setContactActionBusy(true)
    setContactActionError(null)
    try {
      if (entry.state.paused) await resumeCampaignContact(c._id, entry.brandId, entry.email)
      else await pauseCampaignContact(c._id, entry.brandId, entry.email)
      const fresh = await getCampaign(c._id)
      onCampaignChange?.(fresh)
    } catch (e: any) {
      setContactActionError(e?.message || "Could not update contact")
    } finally {
      setContactActionBusy(false)
    }
  }

  return (
    // mt-4 extra: os blocos acima (stats, resumo) são linhas compactas; aqui
    // começa o conteúdo principal e ele precisa de respiro pra se separar.
    <section className="mt-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Mail size={14} className="text-[#5e51a8]" />
            <span className="text-xs font-bold text-[#2f2b54]">Contacts in this campaign</span>
          </div>
          <span className="mt-0.5 block text-[10px] text-[#98a2b3] tabular-nums">
            {visible.length < contacts.length
              ? `${visible.length} of ${contacts.length}`
              : `${contacts.length} across ${c.brandIds.length} brand${c.brandIds.length === 1 ? "" : "s"}`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setAddContactsOpen(true)}
          disabled={c.status === "archived" || c.status === "completed"}
          title={c.status === "archived" || c.status === "completed" ? "Create or resume a campaign to add contacts" : undefined}
          className="h-9 shrink-0 px-4 rounded-full gradient-brand text-white text-[11px] font-bold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
        ><Plus size={13} /> Add brands</button>
      </div>

      {/* Busca + filtro por estado. Com dezenas de contatos, achar "aquele
          que respondeu" ou "os da marca X" a olho não escala. */}
      {!loading && contacts.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:flex-row sm:items-center">
          <div className="relative min-w-0 sm:flex-1 sm:min-w-[180px]">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search contact or brand…"
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-[#e6e8ec] bg-white text-xs text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] focus:ring-2 focus:ring-[#e9e3ff] transition"
            />
          </div>
          {/* Rolagem horizontal em vez de quebrar em fileiras: 4 chips com
              contagem viravam 2-3 linhas num telefone. */}
          <div className="col-span-2 row-start-2 flex items-center gap-1 overflow-x-auto -mx-1 px-1 pb-0.5 sm:col-auto sm:row-auto sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
            {([
              ["all",     "All"],
              ["pending", "Queued"],
              ["sent",    "In progress"],
              ["replied", "Replied"],
              ["paused",  "Paused"],
            ] as const).map(([key, label]) => {
              const n = counts[key]
              const active = stateFilter === key
              // Esconde estados vazios — filtro que devolve zero é ruído.
              if (n === 0 && key !== "all") return null
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStateFilter(key)}
                  className={`h-9 px-3 shrink-0 rounded-xl text-[11px] font-bold transition inline-flex items-center gap-1.5 border ${
                    active
                      ? "border-[#5e51a8] bg-[#f0eaff] text-[#5e51a8]"
                      : "border-[#e6e8ec] bg-white text-[#64748b] hover:border-[#5e51a8]/40"
                  }`}
                >
                  {label}
                  <span className="tabular-nums opacity-60">{n}</span>
                </button>
              )
            })}
          </div>
          <label className="relative col-start-2 row-start-1 flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#e6e8ec] bg-white pl-2.5 pr-2 text-[10px] font-semibold text-[#64748b] sm:col-auto sm:row-auto sm:ml-auto">
            <ArrowDownAZ size={13} className="text-[#5e51a8]" />
            <span>Sort</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "next" | "brand" | "email")}
              className="max-w-[125px] cursor-pointer bg-transparent pr-0.5 text-[10px] font-bold text-[#2f2b54] outline-none"
              aria-label="Sort campaign contacts"
            >
              <option value="next">Next action</option>
              <option value="brand">Brand A–Z</option>
              <option value="email">Email A–Z</option>
            </select>
          </label>
        </div>
      )}

      {loading ? (
        <div className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="p-4 animate-pulse">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#f0f2f6] shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-1/2 rounded bg-[#f0f2f6]" />
                  <div className="h-2 w-1/3 rounded bg-[#f6f7f9]" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : contacts.length === 0 ? (
        <p className="text-xs text-[#98a2b3] italic text-center py-8 rounded-2xl border border-dashed border-[#e6e8ec]">
          No contacts selected.
        </p>
      ) : visible.length === 0 ? (
        <div className="text-center py-8 rounded-2xl border border-dashed border-[#e6e8ec]">
          <p className="text-xs text-[#98a2b3] italic">No contact matches this search.</p>
          <button
            type="button"
            onClick={() => { setQuery(""); setStateFilter("all") }}
            className="mt-2 text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99]"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6]">
          <div className="hidden grid-cols-[minmax(240px,0.95fr)_minmax(0,1.55fr)_32px] gap-4 bg-[#fafbfc] px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3] lg:grid xl:px-4">
            <span>Contact</span><span>Contact actions & next step</span><span />
          </div>
          {visible.map((entry) => (
            <div key={entry.key}>
              <ContactCard
                entry={entry}
                campaignId={c._id}
                onRemove={() => setRemoveTarget(entry)}
                onTogglePause={() => handleContactPause(entry)}
                expanded={expandedContactKey === entry.key}
                onToggleExpanded={() => setExpandedContactKey((current) => current === entry.key ? null : entry.key)}
                busy={contactActionBusy}
                plannedAssignments={plannedByContact.get(entry.key) || []}
              />
              {expandedContactKey === entry.key && (
                <ContactPlanPanel campaign={c} entry={entry} assignments={plannedByContact.get(entry.key) || []} />
              )}
            </div>
          ))}
        </div>
      )}

      {/* A regra do hold explicada UMA vez, no rodapé — em cada card virava
          ruído, e o que muda entre eles é só a data. */}
      {!loading && hasHold && (
        <p className="text-[10px] text-[#98a2b3] leading-relaxed">
          <Ban size={10} className="inline -mt-0.5 mr-1" />
          Contacts that replied go on a 3-month anti-spam hold. It applies to that address only —
          other contacts at the same brand keep receiving normally.
        </p>
      )}

      {addContactsOpen && (
        <CampaignAddContactsModal
          campaign={c}
          onClose={() => setAddContactsOpen(false)}
          onSave={async (selection) => {
            setContactActionBusy(true)
            setContactActionError(null)
            try {
              const updated = await updateCampaign(c._id, {
                brandIds: Object.keys(selection),
                brandEmails: selection,
              })
              const fresh = await getCampaign(updated._id)
              onCampaignChange?.(fresh)
              setAddContactsOpen(false)
            } catch (e: any) {
              setContactActionError(e?.message || "Could not add contacts")
            } finally {
              setContactActionBusy(false)
            }
          }}
          busy={contactActionBusy}
        />
      )}
      {removeTarget && (
        <ConfirmDialog
          open
          title="Remove this contact?"
          description={<>{removeTarget.brand?.name || "This brand"} ({maskEmail(removeTarget.email)}) will be removed from this campaign. Existing email history stays in your inbox.</>}
          note="Pending campaign follow-ups for this address will stop."
          confirmLabel={contactActionBusy ? "Removing…" : "Remove contact"}
          cancelLabel="Keep contact"
          busy={contactActionBusy}
          onCancel={() => { if (!contactActionBusy) setRemoveTarget(null) }}
          onConfirm={async () => {
            setContactActionBusy(true)
            setContactActionError(null)
            try {
              const selection: Record<string, string[]> = {}
              for (const item of c.queue || []) selection[String(item.brandId)] = [...(item.emails || [])]
              selection[removeTarget.brandId] = (selection[removeTarget.brandId] || []).filter((email) => email.toLowerCase() !== removeTarget.email.toLowerCase())
              if (selection[removeTarget.brandId].length === 0) delete selection[removeTarget.brandId]
              const updated = await updateCampaign(c._id, { brandIds: Object.keys(selection), brandEmails: selection })
              const fresh = await getCampaign(updated._id)
              onCampaignChange?.(fresh)
              setRemoveTarget(null)
            } catch (e: any) {
              setContactActionError(e?.message || "Could not remove contact")
            } finally {
              setContactActionBusy(false)
            }
          }}
        />
      )}
      {contactActionError && <div role="alert" className="text-xs text-red-600">{contactActionError}</div>}
    </section>
  )
}

function CampaignAddContactsModal({ campaign, onClose, onSave, busy }: {
  campaign: CampaignDetail
  onClose: () => void
  onSave: (selection: Record<string, string[]>) => Promise<void>
  busy: boolean
}) {
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  const [brands, setBrands] = useState<Brand[]>([])
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [selectedBrandId, setSelectedBrandId] = useState<string | null>(null)
  const [otherUsage, setOtherUsage] = useState<Record<string, { contacts: number; campaigns: number }>>({})
  const [usageLoaded, setUsageLoaded] = useState(false)
  const [usageFailed, setUsageFailed] = useState(false)
  const existing = useMemo(() => {
    const pairs = new Set<string>()
    for (const item of campaign.queue || []) {
      for (const email of item.emails || []) pairs.add(`${String(item.brandId)}|${email.toLowerCase()}`)
    }
    return pairs
  }, [campaign.queue])

  useEffect(() => {
    let alive = true
    setUsageLoaded(false)
    setUsageFailed(false)
    setOtherUsage({})
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError(null)
      listBrands({ q: query, page, limit: 24 })
        .then((result) => {
          if (!alive) return
          const pageBrands = result.data || []
          setBrands(pageBrands)
          setTotalPages(result.totalPages || 1)
          return getCampaignContactUsage(pageBrands.map((brand) => brand._id), campaign._id)
            .then((response) => { if (alive) setOtherUsage(response.usage || {}) })
            .catch(() => { if (alive) setUsageFailed(true) })
            .finally(() => { if (alive) setUsageLoaded(true) })
        })
        .catch((e: any) => alive && setError(e?.message || "Could not load brands"))
        .finally(() => alive && setLoading(false))
    }, 220)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [query, page, campaign._id])

  function toggle(brandId: string, email: string) {
    setPicked((prev) => {
      const next = { ...prev }
      const values = [...(next[brandId] || [])]
      const found = values.findIndex((value) => value.toLowerCase() === email.toLowerCase())
      if (found >= 0) values.splice(found, 1)
      else values.push(email.toLowerCase())
      if (values.length) next[brandId] = values
      else delete next[brandId]
      return next
    })
  }

  const pickedCount = Object.values(picked).reduce((sum, list) => sum + list.length, 0)
  const selectedBrand = brands.find((brand) => brand._id === selectedBrandId) || null
  const mergedSelection = () => {
    const merged: Record<string, string[]> = {}
    for (const item of campaign.queue || []) merged[String(item.brandId)] = [...(item.emails || [])]
    for (const [brandId, emails] of Object.entries(picked)) {
      merged[brandId] = [...new Set([...(merged[brandId] || []), ...emails])]
    }
    return merged
  }

  return (
    <ModalShell
      icon={<Building2 size={16} className="text-[#5e51a8] shrink-0" />}
      title={selectedBrand?.name || "Add brands to campaign"}
      subtitle={selectedBrand ? "Select the email contacts to add to this campaign." : "Choose the contact addresses that should enter this campaign's sending sequence."}
      className="h-[90dvh]"
      badges={<span className="text-[10px] font-bold rounded-full px-2 py-1 bg-[#f0eaff] text-[#5e51a8]">{pickedCount} selected</span>}
      onClose={onClose}
      footer={(
        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-[#64748b]">{pickedCount} new contact{pickedCount === 1 ? "" : "s"}</span>
          <button type="button" disabled={!pickedCount || busy} onClick={() => onSave(mergedSelection())} className="h-10 px-5 rounded-full gradient-brand text-white text-xs font-bold disabled:opacity-50">
            {busy ? "Adding…" : "Add to campaign"}
          </button>
        </div>
      )}
    >
      {!selectedBrand && <div className="px-5 py-3 border-b border-[#e6e8ec] bg-[#fafbfc]">
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }} placeholder="Search brands…" className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#e6e8ec] bg-white text-sm outline-none focus:border-[#5e51a8]" />
        </div>
      </div>}
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {error && <p role="alert" className="text-xs text-red-600 mb-3">{error}</p>}
        {selectedBrand ? <div>
          <button type="button" onClick={() => setSelectedBrandId(null)} className="mb-4 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#5e51a8] hover:bg-[#f0edff]"><ChevronLeft size={15} /> Back to brands</button>
          <div className="mb-4 flex items-center gap-3 rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-3">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]">
              {selectedBrand.imageUrl ? <img src={toPublicUrl(selectedBrand.imageUrl)} alt={selectedBrand.name} className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-xl font-bold text-white/60">{initialOf(selectedBrand.name)}</span>}
            </div>
            <div className="min-w-0"><h3 className="truncate text-sm font-bold text-[#2f2b54]">{selectedBrand.name}</h3><p className="mt-1 line-clamp-2 text-xs text-[#64748b]">{selectedBrand.description || "Choose the email contacts to add to this campaign."}</p></div>
          </div>
          <div className="mb-2 flex items-center justify-between gap-2"><h4 className="text-[10px] font-bold uppercase tracking-wide text-[#98a2b3]">Choose contact emails</h4><span className="text-[10px] text-[#98a2b3]">{(selectedBrand.emailList || []).length} available</span></div>
          <div className="flex flex-col gap-2">
            {(selectedBrand.emailList || []).map((entry) => {
              const item = typeof entry === "string" ? { email: entry } : entry
              if (!item.email) return null
              const key = `${selectedBrand._id}|${item.email.toLowerCase()}`
              const alreadyAdded = existing.has(key)
              const checked = alreadyAdded || (picked[selectedBrand._id] || []).some((email) => email.toLowerCase() === item.email.toLowerCase())
              return <label key={key} className={`flex min-w-0 items-center gap-3 rounded-xl border px-3 py-3 text-xs ${alreadyAdded ? "border-[#e6e8ec] bg-[#fafbfc] text-[#98a2b3]" : checked ? "cursor-pointer border-[#c9bdf5] bg-[#f7f3ff] text-[#2f2b54]" : "cursor-pointer border-[#e6e8ec] bg-white text-[#64748b] hover:border-[#5e51a8]/40"}`}>
                <input type="checkbox" checked={checked} disabled={alreadyAdded} onChange={() => toggle(selectedBrand._id, item.email)} className="h-4 w-4 accent-[#5e51a8]" />
                <Mail size={14} className="shrink-0 text-[#98a2b3]" />
                <span className="min-w-0 flex-1 break-all">{item.email}</span>
                {alreadyAdded && <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide">Added</span>}
              </label>
            })}
            {!(selectedBrand.emailList || []).length && <p className="rounded-xl border border-dashed border-[#e6e8ec] px-3 py-6 text-center text-xs text-[#98a2b3]">No email contacts available for this brand.</p>}
          </div>
        </div> : loading && brands.length === 0 ? <p className="py-8 text-center text-xs text-[#98a2b3]">Loading brands…</p> : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {brands.map((brand) => {
              const emails = (brand.emailList || []).map((item) => typeof item === "string" ? { email: item } : item).filter((item) => item.email)
              const imageUrl = brand.imageUrl ? toPublicUrl(brand.imageUrl) : null
              const selectedCount = picked[brand._id]?.length || 0
              const inCampaignCount = emails.filter((item) => existing.has(`${brand._id}|${item.email.toLowerCase()}`) || (picked[brand._id] || []).some((email) => email.toLowerCase() === item.email.toLowerCase())).length
              const other = otherUsage[brand._id]
              return (
                <section key={brand._id} className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white transition-colors hover:border-[#c9bdf5]">
                  <button
                    type="button"
                    onClick={() => setSelectedBrandId(brand._id)}
                    className="block w-full text-left"
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]">
                      {imageUrl ? (
                        <img src={imageUrl} alt={brand.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover object-center" />
                      ) : (
                        <span className="absolute inset-0 flex items-center justify-center text-4xl font-bold tracking-tight text-white/45">{initialOf(brand.name)}</span>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
                      {selectedCount > 0 && (
                        <span className="absolute right-2.5 top-2.5 rounded-full border border-white/30 bg-white/90 px-2 py-1 text-[9px] font-bold text-[#5e51a8] shadow-sm">
                          {selectedCount} selected
                        </span>
                      )}
                    </div>
                    <div className="flex items-start gap-2.5 p-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-[#2f2b54]">{brand.name}</span>
                        <span className="mt-1 block text-[10px] leading-snug text-[#64748b]" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                          {brand.description || "Choose the email contacts to add to this campaign."}
                        </span>
                        <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-semibold text-[#64748b]">
                          <span className="inline-flex items-center gap-1"><Mail size={11} className="text-[#5e51a8]" /> {emails.length} available</span>
                          <span className="text-[#cbd5e1]">·</span>
                          <span>{inCampaignCount} in this campaign</span>
                          <span className="text-[#cbd5e1]">·</span>
                          <span className="text-[#98a2b3]">{!usageLoaded ? "Checking other campaigns…" : usageFailed ? "Other campaign usage unavailable" : other?.contacts ? `${other.contacts} contacts · ${other.campaigns} other campaign${other.campaigns === 1 ? "" : "s"}` : "No other campaigns"}</span>
                        </span>
                      </span>
                      <ChevronDown size={15} className="mt-0.5 shrink-0 -rotate-90 text-[#64748b]" />
                    </div>
                  </button>
                </section>
              )
            })}
            {!brands.length && !loading && <p className="py-8 text-center text-xs text-[#98a2b3]">No brands found.</p>}
          </div>
        )}
        {!selectedBrand && loading && brands.length > 0 && <p className="py-2 text-center text-[10px] text-[#98a2b3]">Updating…</p>}
      </div>
      {!selectedBrand && <div className="px-5 py-3 border-t border-[#e6e8ec] flex items-center justify-between text-[10px] text-[#98a2b3]">
        <span>Page {page} of {totalPages}</span>
        <div className="flex gap-2">
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className="h-8 px-3 rounded-lg border border-[#e6e8ec] disabled:opacity-40">Previous</button>
          <button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((p) => p + 1)} className="h-8 px-3 rounded-lg border border-[#e6e8ec] disabled:opacity-40">Next</button>
        </div>
      </div>}
    </ModalShell>
  )
}

// ============================================================
// ContactCard — linha compacta que abre o plano individual da sequência.
// ============================================================
const TONE: Record<ContactState["state"], { pill: string; dot: string; label: string }> = {
  replied: { pill: "bg-[#fdf2fa] text-[#bf2d99] border-[#fbd0e8]", dot: "bg-[#bf2d99]", label: "Replied" },
  sent:    { pill: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500", label: "In progress" },
  pending: { pill: "bg-[#f7f3ff] text-[#5e51a8] border-[#e9e3ff]", dot: "bg-[#a99fe0]", label: "Queued" },
}

function ContactCard({ entry, campaignId, busy, expanded, onRemove, onTogglePause, onToggleExpanded, plannedAssignments }: {
  entry: ContactEntry
  campaignId: string
  busy: boolean
  expanded: boolean
  onRemove: () => void
  onTogglePause: () => void
  onToggleExpanded: () => void
  plannedAssignments: ContactAssignment[]
}) {
  const { brand, brandId, email, state: s } = entry
  const brandName = brand?.name || `Brand ${brandId.slice(-6)}`
  const imgUrl = brand?.imageUrl ? toPublicUrl(brand.imageUrl) : null
  const tone = s.paused
    ? { pill: "bg-amber-50 text-amber-700 border-amber-200", dot: "bg-amber-500", label: "Paused" }
    : TONE[s.state]

  const blockActive = !!s.blockedUntil && new Date(s.blockedUntil).getTime() > Date.now()
  // Ciclo a exibir: replied/sent mostram o ciclo corrente; pending mostra o
  // PRÓXIMO, que é o que vai rodar.
  const cycleNumber = s.state === "pending" ? (s.cycle || 0) + 1 : (s.cycle || 1)

  const plannedInitial = plannedAssignments.find((assignment) => assignment.kind === "initial")
  const nextAction = s.paused
    ? {
        icon: <Pause size={12} className="text-amber-600" />,
        label: "Sequence paused",
        value: "Waiting to resume",
      }
    : s.nextFollowupAt
    ? {
        icon: <Clock size={12} className="text-[#5e51a8]" />,
        label: s.nextFollowupKind === "opened-no-reply" ? "Open follow-up" : "Next follow-up",
        value: relFuture(s.nextFollowupAt) || fmtDateTime(s.nextFollowupAt),
      }
    : blockActive
      ? {
          icon: <Ban size={12} className={s.blockReason === "replied" ? "text-[#bf2d99]" : "text-[#98a2b3]"} />,
          label: s.blockReason === "replied" ? "Reply hold until" : "Next cycle",
          value: fmtDate(s.blockedUntil),
        }
      : s.state === "replied"
        ? {
            icon: <Inbox size={12} className="text-[#bf2d99]" />,
            label: "Reply received",
            value: s.repliedAt ? fmtDate(s.repliedAt) : "Conversation replied",
          }
        : plannedInitial
          ? {
              icon: <Calendar size={12} className="text-[#5e51a8]" />,
              label: "Initial email",
              value: fmtDateTime(plannedInitial.datetime.toISOString()),
            }
        : {
            icon: <Clock size={12} className="text-[#98a2b3]" />,
            label: "Next send",
            value: "Waiting for its turn",
          }

  return (
    <div className="group grid grid-cols-[minmax(0,1fr)_32px] items-center gap-x-2 gap-y-2.5 px-3 py-3 transition-colors hover:bg-[#faf9ff] sm:px-4 lg:grid-cols-[minmax(240px,0.95fr)_minmax(0,1.55fr)_32px] lg:gap-x-4 lg:gap-y-0 xl:px-5">
      <button type="button" onClick={onToggleExpanded} aria-expanded={expanded} className="flex min-w-0 items-center gap-3 text-left">
        <div className={`h-10 w-10 rounded-full shrink-0 overflow-hidden flex items-center justify-center ${
          imgUrl ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(brandName)}`
        }`}>
          {imgUrl ? (
            <img src={imgUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <span className="text-white text-xs font-bold">{initialOf(brandName)}</span>
          )}
        </div>

        <div className="flex min-w-0 flex-1 items-start justify-between gap-2 sm:items-center">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-xs sm:text-sm font-bold text-[#2f2b54] group-hover:text-[#5e51a8]">{maskEmail(email)}</span>
              {s.unreadCount > 0 && (
                <span className="shrink-0 rounded-full bg-[#bf2d99] px-1.5 py-0.5 text-[9px] font-bold text-white">
                  {s.unreadCount} new
                </span>
              )}
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] text-[#98a2b3]">
              <Building2 size={10} className="shrink-0" />
              <span className="truncate">{brandName}</span>
              <span className="text-[#cbd5e1]">·</span>
              <span className="shrink-0 tabular-nums">Cycle {cycleNumber}</span>
            </div>
          </div>
        </div>
      </button>

      <div className="col-span-2 row-start-2 flex min-w-0 flex-col gap-2.5 lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:flex-row lg:items-center lg:justify-between lg:gap-3">
        <div className="flex w-fit max-w-full items-center gap-1.5 rounded-xl border border-[#eeeaf8] bg-white p-1.5 shadow-sm">
          {s.conversationId ? (
            <Link
              to={`/inbox?campaign=${campaignId}&conv=${s.conversationId}`}
              className="inline-flex h-8 w-[68px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-[10px] font-bold text-[#5e51a8] transition-colors hover:bg-[#f4f0ff] hover:text-[#bf2d99]"
            ><Inbox size={12} /><span>Thread</span></Link>
          ) : <span className="inline-flex h-8 w-[68px] shrink-0 items-center justify-center rounded-lg text-[10px] font-medium text-[#aeb6c2]">No thread</span>}
          <button
            type="button"
            onClick={onTogglePause}
            disabled={busy}
            className={`h-8 shrink-0 rounded-lg px-2 inline-flex items-center gap-1.5 text-[10px] font-bold transition-colors disabled:opacity-50 ${s.paused ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "bg-amber-50 text-amber-800 hover:bg-amber-100"}`}
            title={s.paused ? "Resume this contact" : "Pause this contact"}
            aria-label={s.paused ? `Resume ${maskEmail(email)}` : `Pause ${maskEmail(email)}`}
          >{s.paused ? <Play size={11} /> : <Pause size={11} />}<span>{s.paused ? "Resume" : "Pause"}</span></button>
          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            className="h-8 shrink-0 rounded-lg px-2 inline-flex items-center gap-1.5 text-[10px] font-bold text-[#98a2b3] transition-colors hover:bg-red-50 hover:text-red-600"
            title="Remove contact from this campaign"
          ><Trash2 size={12} /><span>Remove</span></button>
        </div>

        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 rounded-xl bg-[#f7f6fa] px-2.5 py-2 text-[10px]">
            {nextAction.icon}
            <span className="shrink-0 text-[#64748b]">{nextAction.label}</span>
            <span className="truncate font-semibold text-[#2f2b54]">{nextAction.value}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {s.state === "sent" && s.followupMax > 0 && (
              <span className="hidden items-center gap-1 text-[9px] text-[#64748b] 2xl:inline-flex">
                <Repeat size={10} className="text-[#98a2b3]" /> {s.followupIndex}/{s.followupMax}
              </span>
            )}
            <span className={`shrink-0 rounded-full border px-2 py-1 text-[9px] font-bold inline-flex items-center gap-1 ${tone.pill}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} /> {tone.label}
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onToggleExpanded}
        aria-expanded={expanded}
        aria-label={expanded ? "Collapse contact details" : "Expand contact details"}
        className="col-start-2 row-start-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8a84a7] transition hover:bg-[#f0eaff] hover:text-[#5e51a8] lg:col-start-3"
      >
        <ChevronDown size={16} className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>
    </div>
  )
}

function ContactPlanPanel({ campaign: c, entry, assignments }: {
  campaign: CampaignDetail
  entry: ContactEntry
  assignments: ContactAssignment[]
}) {
  const [templates, setTemplates] = useState<any[]>([])
  useEffect(() => {
    try {
      const user = JSON.parse(localStorage.getItem("user") || "null") || {}
      setTemplates(Array.isArray(user.templates) ? user.templates : [])
    } catch { setTemplates([]) }
  }, [])

  const template = (id?: string) => templates.find((item) => String(item._id || item.id || "") === String(id || ""))
  const summary = (item: any) => {
    const raw = String(item?.text || item?.body || item?.html || item?.content || "")
    return raw.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
      .replace(/\s+/g, " ").trim().slice(0, 220)
  }
  const days = (c.schedule?.sendDays || []).map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).filter(Boolean)
  const hourWindow = `${formatHour12(c.schedule?.sendHourStart ?? 9)}–${formatHour12(c.schedule?.sendHourEnd ?? 18)}`
  const ai = !!c.aiGeneration?.enabled
  const initialTemplate = template(c.initialTemplateId)
  const followupIds = c.followup?.enabled ? (c.followup.templateIds || []).filter(Boolean) : []
  const steps = ai ? Math.max(0, Number(c.followup?.steps) || 0) : followupIds.length
  const sequence = [
    { title: "Initial email", timing: "On the contact's assigned send date", id: c.initialTemplateId, ai: ai || !c.initialTemplateId, name: c.initialTemplateName || initialTemplate?.name || initialTemplate?.title },
    ...Array.from({ length: steps }, (_, index) => ({
      title: `Follow-up ${index + 1}`,
      timing: `If there is no reply · ${c.followup.delayDays} days after the previous email`,
      id: followupIds[index], ai, name: undefined,
    })),
  ]
  if (c.openedNoreply?.enabled) sequence.push({
    title: "Opened, no reply",
    timing: `Only after an open without a reply · ${c.openedNoreply.delayDays || 2} day delay`,
    id: c.openedNoreply.templateId, ai, name: undefined,
  })
  const assignmentsForThisContact = assignments.filter((item) => item.kind !== "re-initial")
  const state = entry.state

  return (
    <div className="border-t border-[#eeeaf8] bg-[#fbfaff] px-4 py-4 sm:px-6 lg:pl-[4.5rem]">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <section className="rounded-xl border border-[#eeeaf8] bg-white p-3.5">
          <h4 className="flex items-center gap-2 text-[11px] font-bold text-[#2f2b54]"><Calendar size={13} className="text-[#5e51a8]" /> Contact schedule</h4>
          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-[10px]">
            <div><div className="text-[#98a2b3]">Send days</div><div className="mt-0.5 font-semibold text-[#2f2b54]">{days.join(", ") || "Not configured"}</div></div>
            <div><div className="text-[#98a2b3]">Sending window</div><div className="mt-0.5 font-semibold text-[#2f2b54]">{hourWindow}</div></div>
            <div><div className="text-[#98a2b3]">Initial emails</div><div className="mt-0.5 font-semibold text-[#2f2b54]">Up to {c.schedule?.contactsPerWeek || 0} contacts / week</div></div>
            <div><div className="text-[#98a2b3]">Loop cooldown</div><div className="mt-0.5 font-semibold text-[#2f2b54]">{c.schedule?.loopCooldownDays ?? 30} days</div></div>
          </div>
          {state.paused ? (
            <p className="mt-3 rounded-lg bg-amber-50 px-2.5 py-2 text-[10px] leading-relaxed text-amber-800">This contact is paused. Its next sends will be scheduled again when you resume it.</p>
          ) : state.state === "replied" ? (
            <p className="mt-3 rounded-lg bg-[#fdf2fa] px-2.5 py-2 text-[10px] leading-relaxed text-[#9d246c]">This contact replied. The anti-spam hold prevents new campaign emails until {fmtDate(state.blockedUntil)}.</p>
          ) : assignmentsForThisContact.length ? (
            <div className="mt-3 border-t border-[#f0f2f6] pt-2.5">
              <div className="mb-1 text-[9px] font-bold uppercase tracking-wide text-[#98a2b3]">Projected sends</div>
              <ul className="space-y-1">
                {assignmentsForThisContact.slice(0, 6).map((assignment, index) => (
                  <li key={`${assignment.kind}-${assignment.step || index}-${index}`} className="flex items-center justify-between gap-3 text-[10px]">
                    <span className="text-[#64748b]">{assignment.kind === "initial" ? "Initial email" : `Follow-up ${assignment.step || index}`}</span>
                    <span className="font-semibold tabular-nums text-[#2f2b54]">{fmtDateTime(assignment.datetime.toISOString())}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[9px] text-[#98a2b3]">Estimated from the current schedule and available sending capacity.</p>
            </div>
          ) : state.nextFollowupAt ? (
            <p className="mt-3 rounded-lg bg-[#f7f3ff] px-2.5 py-2 text-[10px] leading-relaxed text-[#5e51a8]">Next follow-up: {fmtDateTime(state.nextFollowupAt)}{state.nextFollowupKind === "opened-no-reply" ? " · open detected, no reply" : ""}.</p>
          ) : state.blockedUntil ? (
            <p className="mt-3 rounded-lg bg-[#f7f3ff] px-2.5 py-2 text-[10px] leading-relaxed text-[#5e51a8]">Next cycle can start after {fmtDate(state.blockedUntil)} if no reply is received.</p>
          ) : null}
        </section>

        <section className="rounded-xl border border-[#eeeaf8] bg-white p-3.5">
          <h4 className="flex items-center gap-2 text-[11px] font-bold text-[#2f2b54]"><Mail size={13} className="text-[#5e51a8]" /> Message sequence</h4>
          <div className="mt-2.5 space-y-2">
            {sequence.map((step, index) => {
              const selected = template(step.id)
              const label = step.ai ? "Generated with AI" : step.name || selected?.name || selected?.title || "Saved template"
              const preview = step.ai ? c.aiGeneration?.prompt : summary(selected)
              return (
                <div key={`${step.title}-${index}`} className="rounded-lg bg-[#faf9ff] px-3 py-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold text-[#2f2b54]">{step.title}</div>
                      <div className="mt-0.5 text-[9px] text-[#98a2b3]">{step.timing}</div>
                    </div>
                    <span className="shrink-0 rounded-full border border-[#e9e3ff] bg-white px-2 py-0.5 text-[9px] font-semibold text-[#5e51a8]">{label}</span>
                  </div>
                  {preview && <p className="mt-1.5 line-clamp-2 text-[9px] leading-relaxed text-[#64748b]">{preview}</p>}
                </div>
              )
            })}
            {!c.followup?.enabled && !c.openedNoreply?.enabled && (
              <p className="text-[10px] text-[#98a2b3]">Only the initial email is configured for this campaign.</p>
            )}
          </div>
          <p className="mt-2 text-[9px] text-[#98a2b3]">If a reply arrives, the remaining follow-ups for this contact stop.</p>
        </section>
      </div>
    </div>
  )
}


// ============================================================
// ActivityLogs — sintetiza eventos da campanha a partir do que tá persistido
// (timestamps de status + queue items com sentAt). Mostra as últimas 15.
// Quando o scheduler de campanhas for ligado e começar a logar eventos reais,
// esses dados virão direto do backend num formato mais rico.
// ============================================================
type LogKind = "created" | "launched" | "paused" | "resumed" | "completed" | "sent" | "reply" | "skipped" | "swapped" | "contact_paused" | "contact_resumed" | "contact_removed" | "contact_added" | "contacts_paused" | "contacts_resumed"

type LogEntry = {
  kind: LogKind
  at: Date
  text: string
  detail?: string
}

// Só os eventos mais recentes no hub — o histórico completo (com filtros)
// já tem página própria em /campaigns/logs.
const RECENT_EVENTS = 3

function ActivityLogs({ campaign: c }: { campaign: CampaignDetail }) {
  const entries: LogEntry[] = useMemo(() => {
    // Prefer eventos persistidos (append-only no backend) — eles preservam
    // histórico de pause/resume/etc mesmo após mudanças subsequentes.
    if (Array.isArray(c.events) && c.events.length > 0) {
      return [...c.events]
        .map((e) => ({
          kind: e.kind as LogKind,
          at: new Date(e.at),
          text: e.text,
          detail: e.detail || undefined,
        }))
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, RECENT_EVENTS)
    }

    // FALLBACK: campanhas antigas (criadas antes do append-only events) —
    // sintetiza dos timestamps disponíveis. Não captura pause/resume múltiplo.
    const list: LogEntry[] = []
    if (c.createdAt) list.push({ kind: "created", at: new Date(c.createdAt), text: "Campaign created" })
    if (c.launchedAt) list.push({ kind: "launched", at: new Date(c.launchedAt), text: "Campaign launched" })
    if (c.pausedAt) list.push({ kind: "paused", at: new Date(c.pausedAt), text: "Campaign paused" })
    if (c.completedAt) list.push({ kind: "completed", at: new Date(c.completedAt), text: "Campaign completed" })
    for (const q of c.queue || []) {
      if (q.sentAt) {
        const brandShort = String(q.brandId).slice(-6)
        list.push({
          kind: q.status === "replied" ? "reply" : "sent",
          at: new Date(q.sentAt),
          text: q.status === "replied" ? "Reply received" : "Email sent",
          detail: `${q.status === "replied" ? "from" : "to"} brand ${brandShort}`,
        })
      }
    }
    list.sort((a, b) => b.at.getTime() - a.at.getTime())
    return list.slice(0, RECENT_EVENTS)
  }, [c])

  const cfg: Record<LogKind, { icon: React.ReactNode; color: string; bg: string }> = {
    created:   { icon: <Sparkles size={12} />,    color: "text-[#5e51a8]", bg: "bg-[#f0eaff]" },
    launched:  { icon: <Play size={12} />,        color: "text-emerald-700", bg: "bg-emerald-50" },
    paused:    { icon: <Pause size={12} />,       color: "text-amber-700", bg: "bg-amber-50" },
    resumed:   { icon: <Play size={12} />,        color: "text-emerald-700", bg: "bg-emerald-50" },
    completed: { icon: <CheckCircle2 size={12} />, color: "text-[#5e51a8]", bg: "bg-[#f0eaff]" },
    sent:      { icon: <Mail size={12} />,        color: "text-[#5e51a8]", bg: "bg-[#f0eaff]" },
    reply:     { icon: <Inbox size={12} />,       color: "text-[#bf2d99]", bg: "bg-[#fff1f8]" },
    skipped:   { icon: <AlertCircle size={12} />, color: "text-[#98a2b3]", bg: "bg-[#f0f2f6]" },
    swapped:   { icon: <Repeat size={12} />, color: "text-[#bf2d99]", bg: "bg-[#fdf2fa]" },
    contact_paused:  { icon: <Pause size={12} />, color: "text-amber-700", bg: "bg-amber-50" },
    contact_resumed: { icon: <Play size={12} />, color: "text-emerald-700", bg: "bg-emerald-50" },
    contacts_paused:  { icon: <Pause size={12} />, color: "text-amber-700", bg: "bg-amber-50" },
    contacts_resumed: { icon: <Play size={12} />, color: "text-emerald-700", bg: "bg-emerald-50" },
    contact_removed: { icon: <Trash2 size={12} />, color: "text-red-600", bg: "bg-red-50" },
    contact_added:   { icon: <Plus size={12} />, color: "text-[#5e51a8]", bg: "bg-[#f0eaff]" },
  }

  return (
    <section className="rounded-2xl border border-[#e6e8ec] bg-white p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider flex items-center gap-1.5">
          <Clock size={11} /> Activity log
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-bold text-[#cbd5e1] tabular-nums">
            last {entries.length} {entries.length === 1 ? "event" : "events"}
          </span>
          <Link
    to={`/campaigns/logs?campaign=${c._id}`}
            className="text-[11px] font-bold text-[#5e51a8] hover:underline"
          >
            View all →
          </Link>
        </div>
      </div>

      {entries.length === 0 ? (
        <p className="text-xs text-[#98a2b3] italic py-3 text-center">
          No activity yet — events will show up here once the scheduler starts firing.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {entries.map((e, i) => {
            // Fallback pra "created" se backend mandar kind desconhecido
            // (evita crash quando schema cresce sem o frontend ainda saber)
            const c = cfg[e.kind] || cfg.created
            return (
              <li key={i} className="flex items-center gap-3 py-1.5">
                <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${c.bg} ${c.color}`}>
                  {c.icon}
                </span>
                <div className="flex-1 min-w-0 flex items-baseline gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-[#2f2b54]">{maskEmailsInText(e.text)}</span>
                  {e.detail && (
                    <span className="text-[11px] text-[#64748b] truncate">{maskEmailsInText(e.detail)}</span>
                  )}
                </div>
                <time className="text-[10px] text-[#98a2b3] tabular-nums shrink-0" dateTime={e.at.toISOString()}>
                  {fmtDateTime(e.at.toISOString())}
                </time>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}


type CampaignOverviewPoint = { key: string; label: string; sent: number; opened: number; replied: number }

function CampaignOverview({
  campaign, totalBrands, sentCount, openCount, openRate,
  repliedCount, replyRate, monthlyEmails, pausedContacts,
}: {
  campaign: CampaignDetail
  totalBrands: number
  sentCount: number
  openCount: number
  openRate: number
  repliedCount: number
  replyRate: number
  monthlyEmails: number
  pausedContacts: number
}) {
  const activity = useMemo<CampaignOverviewPoint[]>(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const points: CampaignOverviewPoint[] = []
    const byDate = new Map<string, CampaignOverviewPoint>()
    for (let offset = 13; offset >= 0; offset--) {
      const day = new Date(today)
      day.setDate(today.getDate() - offset)
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`
      const point = { key, label: day.toLocaleDateString(undefined, { month: "short", day: "numeric" }), sent: 0, opened: 0, replied: 0 }
      points.push(point)
      byDate.set(key, point)
    }
    for (const event of campaign.events || []) {
      const date = new Date(event.at)
      if (!Number.isFinite(date.getTime())) continue
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
      const point = byDate.get(key)
      if (!point) continue
      if (event.kind === "reply") point.replied++
      else if (event.kind === "sent" && /open detected/i.test(event.text)) point.opened++
      else if (event.kind === "sent") point.sent++
    }
    return points
  }, [campaign.events])

  const queueContacts = campaign.queue.reduce((sum, item) => sum + (item.emails?.length || 0), 0)
  const followupSteps = campaign.followup?.enabled
    ? campaign.followup.steps || campaign.followup.templateIds?.length || 0
    : 0
  const activityMax = Math.max(1, ...activity.flatMap((point) => [point.sent, point.opened, point.replied]))
  const activeContacts = Math.max(0, queueContacts - pausedContacts)
  const sequenceSummary = [
    followupSteps ? `${followupSteps} follow-up${followupSteps === 1 ? "" : "s"}` : "No follow-ups",
    campaign.openedNoreply?.enabled ? "open follow-up on" : "open follow-up off",
    campaign.reEngagementRules?.length ? `${campaign.reEngagementRules.length} re-engagement rule${campaign.reEngagementRules.length === 1 ? "" : "s"}` : "no re-engagement",
  ].join(" · ")

  return (
        <div className="bg-gradient-to-br from-white via-white to-[#faf7ff] p-3 sm:p-4">
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <OverviewMetric icon={<Mail size={15} />} label="Emails sent" value={sentCount} detail="Total campaign sends" tone="lavender" />
            <OverviewMetric icon={<Eye size={15} />} label="Tracked opens" value={openCount} detail={`${openRate}% of sends`} tone="lavender" />
            <OverviewMetric icon={<Inbox size={15} />} label="Replies" value={repliedCount} detail={`${replyRate}% of sends`} tone="pink" />
          </div>

          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.85fr)]">
            <div className="min-w-0 rounded-2xl border border-[#e6e8ec] bg-white p-3 sm:p-4">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-[#2f2b54]">Campaign activity</h4>
                  <p className="mt-0.5 text-[10px] text-[#98a2b3]">A daily view of sends and engagement · last 14 days</p>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[9px] font-medium text-[#64748b]">
                  <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-[#6e5bc6]" />Sent</span>
                  <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-[#ec86c7]" />Opened</span>
                  <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-[#f4ad4e]" />Replies</span>
                </div>
              </div>
              <div className="relative">
                <div className="pointer-events-none absolute inset-x-0 top-0 flex h-28 flex-col justify-between">
                  <div className="border-t border-dashed border-[#edf0f4]" />
                  <div className="border-t border-dashed border-[#edf0f4]" />
                  <div className="border-t border-[#e6e8ec]" />
                </div>
                <div className="relative grid h-28 grid-cols-[repeat(14,minmax(0,1fr))] items-end gap-1 px-1">
                  {activity.map((point) => (
                    <div key={point.key} className="flex h-full min-w-0 items-end justify-center gap-0.5" title={`${point.label}: ${point.sent} sent, ${point.opened} opened, ${point.replied} replies`}>
                      {[{ value: point.sent, color: "bg-[#6e5bc6]" }, { value: point.opened, color: "bg-[#ec86c7]" }, { value: point.replied, color: "bg-[#f4ad4e]" }].map((bar, index) => (
                        <span key={index} className={`w-1/4 min-w-[2px] rounded-t-sm transition-all ${bar.color}`} style={{ height: `${bar.value ? Math.max(5, (bar.value / activityMax) * 100) : 0}%` }} />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-1 grid grid-cols-[repeat(14,minmax(0,1fr))] text-center text-[8px] text-[#98a2b3]">
                {activity.map((point, index) => <span key={point.key}>{index % 2 === 0 ? point.label.split(" ")[1] : ""}</span>)}
              </div>
              {sentCount === 0 && <p className="mt-2 text-center text-[10px] text-[#98a2b3]">Activity will appear here after the first campaign send.</p>}
            </div>

            <div className="flex min-w-0 flex-col gap-3">
              <div className="rounded-2xl border border-[#e6e8ec] bg-white p-3 sm:p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#2f2b54]">Engagement snapshot</h4>
                    <p className="mt-0.5 text-[10px] text-[#98a2b3]">How recipients are responding</p>
                  </div>
                  <span className="rounded-full bg-[#f0eaff] px-2 py-1 text-[9px] font-bold text-[#5e51a8]">{totalBrands} brands</span>
                </div>
                <div className="mt-4 space-y-3">
                  <OverviewRate label="Open rate" value={openRate} count={openCount} total={sentCount} color="bg-[#bf91f3]" />
                  <OverviewRate label="Reply rate" value={replyRate} count={repliedCount} total={sentCount} color="bg-[#e77abc]" />
                </div>
                <p className="mt-3 text-[9px] leading-relaxed text-[#98a2b3]">Rates use sends as the base. Open tracking may be affected by email privacy settings.</p>
              </div>

              <div className="rounded-2xl border border-[#e6e8ec] bg-white p-3 sm:p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#2f2b54]">Campaign pacing</h4>
                    <p className="mt-0.5 text-[10px] text-[#98a2b3]">Current workload and sequence</p>
                  </div>
                  <Calendar size={14} className="text-[#5e51a8]" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <OverviewDetail label="Active contacts" value={String(activeContacts)} />
                  <OverviewDetail label="Paused contacts" value={String(pausedContacts)} />
                  <OverviewDetail label="Projected this month" value={`${monthlyEmails} emails`} />
                  <OverviewDetail label="Initial pace" value={`${campaign.schedule.contactsPerWeek} / week`} />
                </div>
                <p className="mt-2 truncate text-[9px] text-[#98a2b3]" title={sequenceSummary}>{sequenceSummary}</p>
              </div>
            </div>
          </div>
          <p className="mt-2 text-[9px] text-[#a4adba]">Charts reflect recorded campaign events from the last 14 days.</p>
        </div>
  )
}

function OverviewMetric({ icon, label, value, detail, tone }: {
  icon: React.ReactNode
  label: string
  value: string | number
  detail: string
  tone: "lavender" | "pink"
}) {
  const tint = tone === "pink" ? "text-[#bf2d99] bg-[#fff1f8]" : "text-[#5e51a8] bg-[#f0eaff]"
  return (
    <div className="relative flex min-w-0 items-center gap-3 overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white px-3.5 py-3 shadow-[0_2px_8px_rgba(47,43,84,0.03)]">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[10px] font-semibold text-[#98a2b3]">{label}</div>
        <div className="mt-0.5 text-xl font-bold leading-none tabular-nums text-[#2f2b54]">{value}</div>
        <div className={`mt-1 text-[9px] font-semibold ${tone === "pink" ? "text-[#bf2d99]" : "text-[#5e51a8]"}`}>{detail}</div>
      </div>
    </div>
  )
}

function OverviewRate({ label, value, count, total, color }: {
  label: string
  value: number
  count: number
  total: number
  color: string
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold text-[#64748b]">{label}</span>
        <span className="text-[10px] font-bold tabular-nums text-[#2f2b54]">{value}% <span className="font-medium text-[#98a2b3]">· {count}/{total}</span></span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#f0f2f6]">
        <div className={`h-full rounded-full ${color} transition-all`} style={{ width: `${Math.min(100, value)}%` }} />
      </div>
    </div>
  )
}

function OverviewDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-[#e6e8ec] bg-white px-2.5 py-2">
      <div className="truncate text-[9px] text-[#98a2b3]">{label}</div>
      <div className="truncate text-[10px] font-semibold capitalize text-[#2f2b54]" title={value}>{value}</div>
    </div>
  )
}

function StatTile({
  icon, label, value, hint, accent, layout = "card",
}: {
  icon: React.ReactNode
  label: string
  value: string
  hint?: string
  accent: "lavender" | "pink"
  layout?: "card" | "row" | "mini"
}) {
  const valueColor = accent === "pink" ? "text-[#bf2d99]" : "text-[#5e51a8]"
  if (layout === "row") {
    return (
      <div className={`grid min-h-11 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-2.5 ${hint ? "gap-y-1" : ""}`}>
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={`shrink-0 ${valueColor}`}>{icon}</span>
          <span className="min-w-0 text-[10px] font-semibold leading-tight text-[#64748b]">{label}</span>
        </div>
        <div className={`max-w-[100px] text-right text-sm font-bold leading-tight tabular-nums ${valueColor}`}>{value}</div>
        {hint && <div className="col-span-2 text-[9px] leading-snug text-[#98a2b3]">{hint}</div>}
      </div>
    )
  }
  if (layout === "mini") {
    return (
      <div className="flex min-h-[82px] min-w-0 flex-col justify-between rounded-lg border border-[#f0f2f6] bg-[#fcfbff] px-2 py-2">
        <div className="flex min-w-0 items-start gap-1 text-[8px] font-bold uppercase leading-tight tracking-wide text-[#98a2b3]">
          <span className={`mt-px shrink-0 ${valueColor}`}>{icon}</span>
          <span className="line-clamp-2">{label}</span>
        </div>
        <div className="min-w-0">
          <div className={`text-lg font-bold tabular-nums leading-none ${valueColor}`}>{value}</div>
          {hint && <div className="mt-1 line-clamp-2 text-[7px] leading-tight text-[#98a2b3]">{hint}</div>}
        </div>
      </div>
    )
  }
  return (
    <div className="min-w-0 rounded-xl border border-[#e6e8ec] bg-white px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-1.5 text-[9px] uppercase tracking-wide font-bold text-[#98a2b3]">
        {icon} {label}
      </div>
      <div className={`text-xl font-bold tabular-nums mt-0.5 ${valueColor}`}>{value}</div>
      {hint && <div className="text-[9px] leading-snug text-[#98a2b3] mt-0.5">{hint}</div>}
    </div>
  )
}


// ============================================================
// CAMPAIGNS LOCKED PAGE — marketing page mostrada quando o user
// está em um plano sem campanhas (Free/Pro/Plus). O objetivo é
// explicar a feature em detalhe e converter pro Max.
// ============================================================
function CampaignsLockedPage({ currentPlan }: { currentPlan: PlanName }) {
  const [openUpgrade, setOpenUpgrade] = useState(false)

  const steps: Array<{ icon: typeof Megaphone; title: string; desc: string }> = [
    { icon: Building2, title: "Pick brands",    desc: "20–100 from the verified list." },
    { icon: FileText,  title: "Set templates",  desc: "Initial + follow-ups + ONR." },
    { icon: Calendar,  title: "Set schedule",   desc: "Days, hours, max per day." },
    { icon: Play,      title: "Launch",         desc: "Engine runs it. You step away." },
  ]

  const features: Array<{ icon: typeof Megaphone; title: string; desc: string }> = [
    { icon: Repeat,      title: "Auto follow-ups",     desc: "Up to 5 steps. Cancels on reply." },
    { icon: Eye,         title: "Open · no reply",     desc: "Different angle when opened, no reply." },
    { icon: Inbox,       title: "Reply detection",     desc: "Replies route to inbox; stats live." },
    { icon: ShieldCheck, title: "Anti-spam built-in",  desc: "Cooldowns, caps, bounce skip." },
  ]

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-16">
      {/* ============== HERO ============== */}
      <section className="mt-8 lg:mt-12">
        <div className="max-w-4xl mx-auto rounded-3xl bg-gradient-to-br from-[#1a1834] via-[#2f2b54] to-[#5e51a8] text-white p-8 sm:p-10 relative overflow-hidden shadow-xl shadow-violet-500/10">
          <div className="absolute -top-20 -right-20 w-64 h-64 rounded-full bg-gradient-to-br from-amber-400 to-pink-500 opacity-20 blur-3xl" />

          <div className="relative">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest rounded-full px-3 py-1 bg-white/10 text-white border border-white/20">
              <Crown size={11} /> Max plan
            </div>
            <h1 className="mt-4 text-2xl sm:text-3xl lg:text-4xl font-bold leading-tight">
              Outreach <span className="bg-gradient-to-br from-amber-200 to-pink-300 bg-clip-text text-transparent">on autopilot</span>.
            </h1>
            <p className="mt-3 text-sm text-white/80 max-w-xl">
              Set up once. The engine sends, follows up and listens — for weeks.
            </p>
            <button
              onClick={() => setOpenUpgrade(true)}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-6 h-11 text-sm font-bold text-white hover:opacity-90 transition shadow-lg shadow-pink-500/30"
            >
              <Crown size={14} /> Upgrade to Max <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </section>

      {/* ============== HOW IT WORKS ============== */}
      <section className="mt-12 max-w-4xl mx-auto w-full">
        <h2 className="text-base font-bold text-[#2f2b54] mb-4">How it works</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {steps.map((s, i) => (
            <div key={s.title} className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
              <div className="flex items-center gap-2 text-[10px] font-bold tabular-nums text-[#cbd5e1] mb-2">
                {String(i + 1).padStart(2, "0")}
              </div>
              <div className="w-9 h-9 rounded-xl bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center mb-2">
                <s.icon size={16} />
              </div>
              <h3 className="text-sm font-bold text-[#2f2b54]">{s.title}</h3>
              <p className="mt-1 text-xs text-[#64748b]">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ============== FEATURES ============== */}
      <section className="mt-10 max-w-4xl mx-auto w-full">
        <h2 className="text-base font-bold text-[#2f2b54] mb-4">What you get</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {features.map((f) => (
            <div key={f.title} className="rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 flex items-center gap-3">
              <div className="w-10 h-10 shrink-0 rounded-xl bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center">
                <f.icon size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-[#2f2b54] leading-tight">{f.title}</h3>
                <p className="mt-0.5 text-xs text-[#64748b] leading-snug">{f.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ============== PRICING CTA — fundo shimmer + sparkles, mesma vibe do PlanWelcomePopup Max ============== */}
      <section className="mt-12 max-w-4xl mx-auto w-full">
        <div className="rounded-3xl bg-[linear-gradient(135deg,#2f2b54_0%,#5e51a8_25%,#bf2d99_55%,#e87428_80%,#f3bf3f_100%)] bg-[length:200%_200%] animate-[plan-shimmer_5s_ease-in-out_infinite] text-white p-6 sm:p-8 relative overflow-hidden shadow-xl">
          <FloatingSparkles />
          <div className="relative grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-6 items-center">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold">Max</h2>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-3xl font-bold">$59.99</span>
                <span className="text-xs font-semibold text-white/70">/ month</span>
              </div>
              <p className="mt-1.5 text-xs text-white/70">
                You're on <strong>{planLabel(currentPlan)}</strong>. Cancel anytime.
              </p>
            </div>
            <button
              onClick={() => setOpenUpgrade(true)}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-6 h-11 text-sm font-bold text-white hover:opacity-90 shadow-lg shadow-pink-500/30 transition whitespace-nowrap"
            >
              <Crown size={14} /> Upgrade <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </section>

      <UpgradePlan
        open={openUpgrade}
        onClose={() => setOpenUpgrade(false)}
        user={{ plan: currentPlan }}
        defaultPlan="max"
        reason="Campaigns require Max — pick a plan to unlock automated outreach."
      />
    </main>
  )
}
