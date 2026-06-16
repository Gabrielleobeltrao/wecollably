import { useEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router-dom"
import {
  Megaphone, Play, Pause, CheckCircle2, Archive, FileText, Mail,
  Repeat, Calendar, AlertCircle, Settings, Building2, Inbox, Clock, Sparkles,
  ArrowRightLeft, X, Search, Check,
  Crown, Zap, Target, Eye, ShieldCheck, TrendingUp, ChevronDown, ArrowRight, Flame,
} from "lucide-react"
import Toast from "../components/Toast"
import Portal from "../components/Portal"
import UpgradePlan from "../components/UpgradePlan"
import {
  listCampaigns, getCampaign, launchCampaign, pauseCampaign, resumeCampaignAction,
  deleteCampaign, getBrand, toPublicUrl, listBrands, swapCampaignContact, fetchCurrentUser,
  hasCampaigns, planLabel,
  type CampaignSummary, type CampaignDetail, type Brand, type PlanName,
} from "../lib/api"
import { buildCampaignSchedule, effectiveStartDate } from "../lib/campaignSchedule"
import CampaignCalendar from "../components/CampaignCalendar"
import { gradientFromString, initialOf } from "../lib/brandAvatar"

// Status considerados "ativos" — não permitem criar nova campanha.
const RUNNING_STATUSES = ["active", "paused", "draft"] as const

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
  const [items, setItems] = useState<CampaignSummary[]>([])
  const [primary, setPrimary] = useState<CampaignDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [userPlan, setUserPlan] = useState<PlanName>("free")

  // Carrega plano do user (gate da feature). Vem do localStorage cache primeiro
  // pra UX rápida, depois confirma do /user/me.
  useEffect(() => {
    try {
      const cached = JSON.parse(localStorage.getItem("user") || "null")
      if (cached?.plan) setUserPlan(cached.plan as PlanName)
    } catch {}
    fetchCurrentUser().then((u) => {
      if (u?.plan) setUserPlan(u.plan as PlanName)
    }).catch(() => { /* mantém cache */ })
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    listCampaigns()
      .then(async (r) => {
        if (!alive) return
        setItems(r)
        // Prioridade: active > paused > draft > completed > archived
        const priority: Record<string, number> = {
          active: 0, paused: 1, draft: 2, completed: 3, archived: 4,
        }
        const sorted = [...r].sort((a, b) =>
          (priority[a.status] ?? 99) - (priority[b.status] ?? 99),
        )
        const top = sorted[0]
        if (top) {
          try {
            const detail = await getCampaign(top._id)
            if (alive) setPrimary(detail)
          } catch (e: any) {
            if (alive) setErr(e?.message || "Failed to load campaign")
          }
        } else {
          setPrimary(null)
        }
      })
      .catch((e) => alive && setErr(e?.message || "Failed to load"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])

  async function handleAction(action: "launch" | "pause" | "resume" | "delete") {
    if (!primary) return
    setBusy(true)
    try {
      if (action === "launch") {
        const u = await launchCampaign(primary._id); setPrimary(u)
        setToast({ type: "success", message: "Campaign launched" })
      } else if (action === "pause") {
        const u = await pauseCampaign(primary._id); setPrimary(u)
        setToast({ type: "success", message: "Campaign paused" })
      } else if (action === "resume") {
        const u = await resumeCampaignAction(primary._id); setPrimary(u)
        setToast({ type: "success", message: "Campaign resumed" })
      } else if (action === "delete") {
        if (!confirm("Delete this campaign? Drafts are removed; active/paused are archived.")) return
        await deleteCampaign(primary._id)
        setToast({ type: "success", message: "Done" })
        // Recarrega a lista
        const fresh = await listCampaigns()
        setItems(fresh)
        const priority: Record<string, number> = {
          active: 0, paused: 1, draft: 2, completed: 3, archived: 4,
        }
        const sorted = [...fresh].sort((a, b) =>
          (priority[a.status] ?? 99) - (priority[b.status] ?? 99),
        )
        const next = sorted[0]
        setPrimary(next ? await getCampaign(next._id) : null)
      }
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Action failed" })
    } finally {
      setBusy(false)
    }
  }

  // Past campaigns (completed/archived) — mostrado como histórico discreto abaixo
  const pastCampaigns = items.filter((c) =>
    !RUNNING_STATUSES.includes(c.status as any) &&
    (!primary || c._id !== primary._id),
  )

  // Gate da feature: plano free, pro e plus não têm campanhas — só Max.
  // Renderiza uma página de marketing completa pra explicar o que campanhas
  // fazem e converter pro Max.
  if (!hasCampaigns(userPlan)) {
    return <CampaignsLockedPage currentPlan={userPlan} />
  }

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      {/* Header — sempre visível. CTA "Start campaign" só quando vazio. */}
      {!loading && (
        <div className="mt-10 flex items-start justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-lg font-bold text-[#2f2b54] flex items-center gap-2">
              <Megaphone size={18} className="text-[#5e51a8]" /> Your campaign
            </h1>
            <p className="text-xs text-[#64748b] mt-1">
              {primary
                ? "One campaign at a time — stop or delete this one to start a new."
                : "Set up your single campaign once and let the engine run it."}
            </p>
          </div>
          {!primary && (
            <Link
              to="/campaigns/new"
              className="h-10 px-5 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-1.5 hover:opacity-90 shadow-sm shadow-fuchsia-500/20"
            >
              <Sparkles size={14} /> Start campaign
            </Link>
          )}
        </div>
      )}

      {err && (
        <div className="mt-6 rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">
          {err}
        </div>
      )}

      {loading ? (
        <p className="mt-8 text-sm text-[#64748b] text-center py-12">Loading…</p>
      ) : !primary ? (
        <EmptyState />
      ) : (
        <RunningCampaignDashboard
          campaign={primary}
          busy={busy}
          onAction={handleAction}
          onCampaignChange={setPrimary}
        />
      )}

      {/* Histórico de campanhas passadas */}
      {!loading && pastCampaigns.length > 0 && (
        <section className="mt-8">
          <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-3">
            Past campaigns
          </div>
          <ul className="flex flex-col gap-2">
            {pastCampaigns.map((c) => (
              <li key={c._id}>
                <Link
                  to={`/campaigns/${c._id}`}
                  className="group flex items-center gap-3 p-3 rounded-xl border border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 transition"
                >
                  <div className="w-8 h-8 rounded-full bg-[#f8f9fb] text-[#98a2b3] flex items-center justify-center shrink-0">
                    <Archive size={14} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#2f2b54] truncate">{c.name}</span>
                      <StatusBadge status={c.status} />
                    </div>
                    <div className="text-[11px] text-[#98a2b3] mt-0.5">
                      Launched {fmtDate(c.launchedAt)} · {c.stats.totalSent} sent
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

// ============================================================
// Empty state — organizado como página: pill de regra + seção
// "What you'll set up" com cards explicativos + nota de rodapé.
// ============================================================
function EmptyState() {
  const steps = [
    {
      icon: <Building2 size={16} />,
      title: "Pick brands",
      desc: "Choose the brands you want to reach. Up to ~120-360 contacts depending on your pace and cooldown.",
    },
    {
      icon: <FileText size={16} />,
      title: "Write templates",
      desc: "One initial template plus optional follow-ups. Personalize per contact with merge tags.",
    },
    {
      icon: <Calendar size={16} />,
      title: "Set a pace",
      desc: "Pick send days, sending hours, weekly cap and loop cooldown. We enforce anti-spam limits.",
    },
    {
      icon: <Play size={16} />,
      title: "Launch & relax",
      desc: "The engine fires initials, follow-ups, and re-attempts on a loop until each brand replies.",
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
          <div className="text-sm font-bold text-[#2f2b54]">One campaign per account</div>
          <p className="text-xs text-[#64748b] mt-0.5">
            Focus matters. Set up your single campaign, fine-tune the pace, and let the
            engine handle initials, follow-ups, and re-attempts. You can pause or replace
            it anytime.
          </p>
        </div>
      </div>

      {/* Seção: "What you'll set up" */}
      <section>
        <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-3">
          What you'll set up
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
        Takes ~2 minutes to configure. You can save as draft and finish later.
      </p>
    </div>
  )
}

// ============================================================
// Dashboard — campanha rodando (active/paused/draft)
// ============================================================
function RunningCampaignDashboard({
  campaign: c, busy, onAction, onCampaignChange,
}: {
  campaign: CampaignDetail
  busy: boolean
  onAction: (action: "launch" | "pause" | "resume" | "delete") => void
  onCampaignChange?: (next: CampaignDetail) => void
}) {
  // Lookup do template inicial no user.templates (localStorage) pra mostrar
  // nome legível + body inteiro (sem truncar — UI usa scroll/line-clamp
  // quando o template é muito longo).
  const { templateName, templateBody } = (() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      const tpls: any[] = Array.isArray(u.templates) ? u.templates : []
      const found = tpls.find(
        (t) => String(t._id || t.id || "") === String(c.initialTemplateId),
      )
      if (!found) return { templateName: null as string | null, templateBody: null as string | null }
      const name = found.name || found.title || null
      const raw: string = typeof found.body === "string" ? found.body : ""
      const plain = raw.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim()
      return { templateName: name, templateBody: plain || null }
    } catch { return { templateName: null, templateBody: null } }
  })()
  const totalBrands = c.brandIds.length
  // Total de CONTATOS = soma de emails escolhidos em todas as brands do queue.
  // Cada brand pode ter múltiplos emails (multi-contact), então totalContacts
  // pode ser maior que totalBrands.
  const totalContacts = (c.queue || []).reduce(
    (sum, q) => sum + (Array.isArray(q.emails) ? q.emails.length : 0),
    0,
  )
  const sentCount = c.queue.filter(
    (q) => q.status === "sent" || q.status === "replied" || q.status === "completed",
  ).length
  const repliedCount = c.stats.totalReplied
  const openedCount = c.stats.totalOpened
  const replyRate = sentCount > 0 ? Math.round((repliedCount / sentCount) * 100) : 0

  return (
    <div className="mt-6 flex flex-col gap-4">
      {/* Hero card — nome + status + ações */}
      <section className="rounded-3xl border border-[#e6e8ec] bg-gradient-to-br from-white to-[#faf7ff] p-5 lg:p-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold text-[#2f2b54] truncate">{c.name}</h2>
              <StatusBadge status={c.status} />
            </div>
            <div className="mt-2 text-xs text-[#64748b] flex items-center gap-3 flex-wrap">
              {c.launchedAt && (
                <span className="inline-flex items-center gap-1">
                  <Play size={11} /> Launched {fmtDate(c.launchedAt)}
                </span>
              )}
              {c.pausedAt && c.status === "paused" && (
                <span className="inline-flex items-center gap-1">
                  <Pause size={11} /> Paused {fmtDate(c.pausedAt)}
                </span>
              )}
              {c.stats.lastSentAt && (
                <span className="inline-flex items-center gap-1">
                  <Mail size={11} /> Last send {fmtDateTime(c.stats.lastSentAt)}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {c.status === "draft" && (
              <button
                onClick={() => onAction("launch")}
                disabled={busy}
                className="h-10 px-4 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
              >
                <Play size={14} /> Launch
              </button>
            )}
            {c.status === "active" && (
              <button
                onClick={() => onAction("pause")}
                disabled={busy}
                className="h-10 px-4 rounded-full border border-amber-200 bg-amber-50 text-sm font-bold text-amber-700 hover:bg-amber-100 inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Pause size={14} /> Pause
              </button>
            )}
            {c.status === "paused" && (
              <button
                onClick={() => onAction("resume")}
                disabled={busy}
                className="h-10 px-4 rounded-full gradient-brand text-white text-sm font-bold inline-flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
              >
                <Play size={14} /> Resume
              </button>
            )}
            {/* Gear → vai pra página de configuração (CampaignNew). Delete
                ficou movido pra lá, junto com as outras edições. */}
            <Link
              to="/campaigns/new"
              className="h-10 w-10 rounded-full border border-[#e6e8ec] text-[#64748b] hover:text-[#5e51a8] hover:border-[#5e51a8]/40 hover:bg-[#f0eaff] inline-flex items-center justify-center"
              aria-label="Configure campaign"
              title="Configure campaign"
            >
              <Settings size={14} />
            </Link>
          </div>
        </div>

      </section>

      {/* Aviso scheduler */}
      {c.status === "active" && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-900">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <div>
            <strong>Heads up:</strong> the automatic scheduler isn't wired yet — the campaign
            is saved as active, but actual sends will start once we ship the scheduler job.
            Until then, you can pause/resume/edit the config here.
          </div>
        </section>
      )}

      {/* Stats grid */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatTile
          icon={<Building2 size={14} />}
          label="Brands"
          value={String(totalBrands)}
          hint={totalContacts > 0 ? `${totalContacts} contact${totalContacts === 1 ? "" : "s"}` : undefined}
          accent="lavender"
        />
        <StatTile
          icon={<Mail size={14} />}
          label="Sent"
          value={String(c.stats.totalSent)}
          hint={sentCount > 0 ? `${sentCount} brand${sentCount === 1 ? "" : "s"} reached` : undefined}
          accent="lavender"
        />
        <StatTile
          icon={<Inbox size={14} />}
          label="Replies"
          value={String(repliedCount)}
          hint={sentCount > 0 ? `${replyRate}% rate` : undefined}
          accent="pink"
        />
        <StatTile
          icon={<CheckCircle2 size={14} />}
          label="Opens"
          value={String(openedCount)}
          accent="lavender"
        />
      </section>

      {/* Cards de config — ordem: Schedule, Follow-ups, Initial template, Account quota */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 flex items-stretch gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center gap-1.5 mb-2">
              <Calendar size={14} /> Schedule
            </div>
            <div className="text-xs text-[#64748b]">
              <strong className="text-[#2f2b54]">{c.schedule.contactsPerWeek}</strong>/week
            </div>
            <div className="text-[11px] text-[#98a2b3] mt-1 inline-flex items-center gap-1">
              <Clock size={10} />
              {formatHour12(c.schedule.sendHourStart)}–{formatHour12(c.schedule.sendHourEnd)}
            </div>
            <div className="text-[11px] text-[#98a2b3] mt-1">
              <span>Days: <strong className="text-[#2f2b54]">{c.schedule.sendDays.map((d) => ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][d]).join(", ")}</strong></span>
            </div>
          </div>
          <Link
            to="/campaigns/schedule"
            className="shrink-0 rounded-xl border border-[#e6e8ec] bg-gradient-to-br from-[#f7f5ff] to-[#fdf2fa] hover:from-[#efeaff] hover:to-[#fce7f3] hover:border-[#bf2d99] text-[#5e51a8] hover:text-[#bf2d99] transition-colors flex flex-col items-center justify-center px-4 gap-1.5 min-w-[80px]"
          >
            <Calendar size={18} />
            <span className="text-[10px] font-bold uppercase tracking-wider text-center leading-tight">Full<br/>schedule</span>
          </Link>
        </div>
        <InfoCard icon={<Repeat size={14} />} title="Follow-ups">
          {c.followup.enabled ? (
            <div className="text-xs text-[#64748b]">
              <strong className="text-[#2f2b54]">{c.followup.templateIds.length}</strong>{" "}
              step{c.followup.templateIds.length === 1 ? "" : "s"} ·{" "}
              <strong className="text-[#2f2b54]">{c.followup.delayDays}d</strong> delay between each
            </div>
          ) : (
            <span className="text-xs text-[#98a2b3]">Off</span>
          )}
          {/* Opened but no reply — sub-info no mesmo card já que é conceitualmente
              relacionado (também é um follow-up, mas condicional) */}
          <div className="mt-2 pt-2 border-t border-dashed border-[#f0f2f6]">
            <div className="text-[10px] font-bold text-[#bf2d99] uppercase tracking-wider mb-0.5 flex items-center gap-1">
              <Mail size={9} /> Opened but no reply
            </div>
            {c.openedNoreply?.enabled && c.openedNoreply.templateId ? (
              <div className="text-[11px] text-[#64748b]">
                Fires <strong className="text-[#2f2b54]">{c.openedNoreply.delayDays ?? 2}d</strong>{" "}
                after open (if no reply)
              </div>
            ) : (
              <span className="text-[11px] text-[#98a2b3]">Off</span>
            )}
          </div>
        </InfoCard>
        <InfoCard icon={<FileText size={14} />} title="Initial template">
          {templateName ? (
            <div className="flex flex-col h-full min-h-0">
              <div className="text-sm font-semibold text-[#2f2b54] truncate shrink-0">{templateName}</div>
              {templateBody && (
                <div className="text-[11px] text-[#64748b] mt-1 leading-relaxed flex-1 min-h-0 overflow-y-auto pr-1">
                  {templateBody}
                </div>
              )}
            </div>
          ) : (
            <span className="text-xs text-[#98a2b3] italic">Template not found in your library</span>
          )}
        </InfoCard>
        <AccountQuotaCard campaign={c} />
      </section>

      {/* Template rules + follow-up templates. Grid 2-col só quando AMBOS
          renderizam; quando só um, o grid vira 1-col pra ele ocupar 100%. */}
      {(() => {
        const hasRules = Array.isArray(c.templateRules) && c.templateRules.length > 0
        const hasFollowups = !!c.followup?.enabled
          && (c.followup.templateIds || []).filter(Boolean).length > 0
        if (!hasRules && !hasFollowups) return null
        const cols = hasRules && hasFollowups ? "lg:grid-cols-2" : "lg:grid-cols-1"
        return (
          <div className={`grid grid-cols-1 ${cols} gap-3 items-stretch`}>
            {hasRules && <TemplateRulesCard campaign={c} />}
            {hasFollowups && <FollowupTemplatesCard campaign={c} />}
          </div>
        )
      })()}

      {/* Row: lista de brands (esquerda, mais larga) + calendar preview (direita).
          Ratio 3:2. Calendar é o LEADER de altura — sua altura natural define a
          altura da row. Brands list usa absolute pra NÃO contribuir pra essa
          altura (em desktop). Assim brands list = calendar height, com scroll.
          Em mobile (<lg) volta a stacked, sem absolute. */}
      <section className="grid grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3 items-stretch">
        <div className="relative lg:min-h-0">
          <div className="lg:absolute lg:inset-0">
            <CampaignBrandsList campaign={c} onCampaignChange={onCampaignChange} />
          </div>
        </div>
        <CampaignScheduleVisualization campaign={c} />
      </section>

      {/* Activity logs — últimas 15 ações */}
      <ActivityLogs campaign={c} />

    </div>
  )
}

// ============================================================
// CampaignBrandsList — lista de brands da campanha + número de contatos
// (emails escolhidos). Faz batch fetch dos brands via getBrand em paralelo
// (pra mostrar nome + avatar). Lista scrollable se passar de N items.
// ============================================================
function CampaignBrandsList({ campaign: c, onCampaignChange }: { campaign: CampaignDetail; onCampaignChange?: (next: CampaignDetail) => void }) {
  const [brands, setBrands] = useState<Record<string, Brand | null>>({})
  const [loading, setLoading] = useState(true)
  const [swapOpen, setSwapOpen] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.allSettled(c.brandIds.map((id) => getBrand(id))).then((results) => {
      if (!alive) return
      const map: Record<string, Brand | null> = {}
      c.brandIds.forEach((id, i) => {
        const r = results[i]
        map[id] = r.status === "fulfilled" ? r.value : null
      })
      setBrands(map)
      setLoading(false)
    })
    return () => { alive = false }
  }, [c.brandIds])

  // Index dos emails escolhidos por brand (vem do queue persistido)
  const emailsByBrand = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const q of c.queue || []) {
      map.set(String(q.brandId), Array.isArray(q.emails) ? q.emails : [])
    }
    return map
  }, [c.queue])

  // Indexes live de estado por brand+email (vem do backend em getCampaign)
  const repliedSet = useMemo(() => {
    const s = new Set<string>()
    for (const [bid, list] of Object.entries(c.repliedEmails || {})) {
      for (const em of list) s.add(`${bid}|${String(em).toLowerCase()}`)
    }
    return s
  }, [c.repliedEmails])
  const sentSet = useMemo(() => {
    const s = new Set<string>()
    for (const [bid, list] of Object.entries(c.sentEmails || {})) {
      for (const em of list) s.add(`${bid}|${String(em).toLowerCase()}`)
    }
    return s
  }, [c.sentEmails])

  const totalContacts = c.brandIds.reduce(
    (sum, id) => sum + (emailsByBrand.get(id)?.length || 0),
    0,
  )

  return (
    // h-full + min-h-0 garantem que o card ocupa a altura do grid item
    // (alinhado com o calendar à direita). overflow-hidden no wrapper +
    // overflow-y-auto na ul fazem o scroll interno funcionar até o final.
    <div className="rounded-2xl border border-[#e6e8ec] bg-white flex flex-col h-full min-h-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3 border-b border-[#f0f2f6] shrink-0">
        <div className="flex items-center gap-1.5 text-[#5e51a8]">
          <Building2 size={14} />
          <span className="text-xs font-bold text-[#2f2b54]">Campaign brands</span>
        </div>
        <div className="flex items-center gap-2">
          {(c.repliedMeta?.length || 0) > 0 && (
            <button
              type="button"
              onClick={() => setSwapOpen(true)}
              className="inline-flex items-center gap-1 text-[10px] font-bold text-[#bf2d99] hover:text-[#5e51a8] bg-[#fdf2fa] hover:bg-[#f7f3ff] border border-[#fbd0e8] hover:border-[#e9e3ff] rounded-full px-2 py-0.5 transition-colors"
              title="Swap replied contacts out of the rotation"
            >
              <ArrowRightLeft size={10} />
              Swap replied ({c.repliedMeta?.length})
            </button>
          )}
          <span className="text-[10px] font-bold text-[#cbd5e1] tabular-nums">
            {c.brandIds.length} brand{c.brandIds.length === 1 ? "" : "s"} · {totalContacts} contact{totalContacts === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-[#98a2b3] text-center py-6">Loading brands…</p>
      ) : c.brandIds.length === 0 ? (
        <p className="text-xs text-[#98a2b3] italic text-center py-6">
          No brands selected.
        </p>
      ) : (
        <ul className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#f0f2f6]">
          {c.brandIds.map((id) => {
            const brand = brands[id]
            const emails = emailsByBrand.get(id) || []
            const name = brand?.name || `Brand ${id.slice(-6)}`
            const imgUrl = brand?.imageUrl ? toPublicUrl(brand.imageUrl) : null
            return (
              <li key={id} className="px-4 py-3 hover:bg-[#fafbfc] transition">
                <div className="flex items-center gap-2.5">
                  <div className={`w-8 h-8 rounded-full shrink-0 overflow-hidden flex items-center justify-center ${
                    imgUrl ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(name)}`
                  }`}>
                    {imgUrl ? (
                      <img src={imgUrl} alt={name} className="w-full h-full object-cover" loading="lazy" />
                    ) : (
                      <span className="text-white text-[11px] font-bold">{initialOf(name)}</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-[#2f2b54] truncate">{name}</div>
                  </div>
                  {/* Reply rate inline — útil pra ver saúde de cada brand
                     dentro da campanha. Só renderiza com ≥3 envios pra evitar
                     o caso 1/1 = 100%. */}
                  {(() => {
                    const convs = brand?.stats?.conversationCount || 0
                    const replies = brand?.stats?.replyCount || 0
                    if (convs < 3) return null
                    const rate = Math.round((replies / convs) * 100)
                    return (
                      <span className={`text-[10px] font-bold tabular-nums shrink-0 ${
                        rate >= 30 ? "text-emerald-600"
                          : rate >= 10 ? "text-amber-600"
                          : "text-[#64748b]"
                      }`}>
                        {rate}% reply
                      </span>
                    )
                  })()}
                  <div className="text-[10px] font-bold text-[#64748b] tabular-nums shrink-0 inline-flex items-center gap-1">
                    <Mail size={10} className="text-[#98a2b3]" />
                    {emails.length}
                  </div>
                </div>
                {/* Lista de emails mascarados dessa brand — coloridos por estado:
                    pink = replied (banido de novos sends)
                    emerald = sent (conv ativa no ciclo atual)
                    lavender = pending (sem conv OU expirou cooldown → próximo ciclo)
                    Indicador "C{n}" mostra qual ciclo o email está. */}
                {emails.length > 0 && (
                  <div className="mt-2 pl-10 flex flex-wrap gap-1">
                    {emails.map((em) => {
                      const key = `${id}|${em.toLowerCase()}`
                      const isReplied = repliedSet.has(key)
                      const isSent    = !isReplied && sentSet.has(key)
                      // # de ciclos já completados (= count de convs existentes)
                      const completedCycles = c.cycleByEmail?.[id]?.[em.toLowerCase()] || 0
                      // Ciclo a exibir:
                      //  - replied/sent: o ciclo da última conv (= completedCycles)
                      //  - pending: o PRÓXIMO ciclo a rodar (= completedCycles + 1)
                      const cycleNumber = isReplied || isSent ? completedCycles : completedCycles + 1
                      // Mostra cycle em todos exceto Replied. Pra Sent/Pending,
                      // sempre mostra (inclusive C1) — ajuda usuário a saber onde
                      // cada email está no ciclo de vida da campanha.
                      const showCycle = !isReplied && cycleNumber >= 1
                      const cls = isReplied
                        ? "text-[#bf2d99] bg-[#fdf2fa] border-[#fbd0e8]"
                        : isSent
                          ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                          : "text-[#5e51a8] bg-[#f7f3ff] border-[#e9e3ff]"
                      const stateLabel = isReplied ? "Replied · no further sends" : isSent ? "Sent" : "Pending"
                      const cycleLabel = showCycle ? ` · Cycle ${cycleNumber}` : ""
                      return (
                        <span
                          key={em}
                          className={`text-[10px] font-medium border rounded-md px-1.5 py-0.5 tabular-nums truncate max-w-full inline-flex items-center gap-1 ${cls}`}
                          title={`${maskEmail(em)} — ${stateLabel}${cycleLabel}`}
                        >
                          {isReplied && <span aria-hidden>↩</span>}
                          {isSent && <span aria-hidden>✓</span>}
                          {maskEmail(em)}
                          {showCycle && (
                            <span className="opacity-70 font-bold">·C{cycleNumber}</span>
                          )}
                        </span>
                      )
                    })}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {/* Legenda fixa — explica o significado das cores das pílulas de email.
          shrink-0 garante que não desaparece quando a lista de brands precisa
          rolar. Mesmas cores/borders que as pílulas pra leitura imediata. */}
      <div className="shrink-0 border-t border-[#f0f2f6] bg-[#fafbfc] px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] text-[#64748b]">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#f7f3ff] border border-[#e9e3ff]" />
          Pending
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-50 border border-emerald-200" />
          <span aria-hidden className="text-emerald-700 -ml-0.5">✓</span>
          Sent
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#fdf2fa] border border-[#fbd0e8]" />
          <span aria-hidden className="text-[#bf2d99] -ml-0.5">↩</span>
          Replied
          <span className="text-[#98a2b3]">· no further sends</span>
        </span>
        <span className="inline-flex items-center gap-1 text-[#98a2b3]">
          <span className="font-bold text-[#64748b]">·C1</span>
          cycle indicator (C1 = first attempt, C2 = re-cycle, …)
        </span>
      </div>

      {swapOpen && (
        <SwapRepliedModal
          campaign={c}
          onClose={() => setSwapOpen(false)}
          onSwapped={(next) => {
            onCampaignChange?.(next)
          }}
        />
      )}
    </div>
  )
}

// ============================================================
// SwapRepliedModal — popup pra substituir emails que responderam por
// outros emails/brands. Lista replied à esquerda, picker à direita.
// Cap preservado naturalmente (1-pra-1 swap).
// ============================================================
function SwapRepliedModal({
  campaign, onClose, onSwapped,
}: {
  campaign: CampaignDetail
  onClose: () => void
  onSwapped: (next: CampaignDetail) => void
}) {
  const [selectedRepliedIdx, setSelectedRepliedIdx] = useState(0)
  const [brandQuery, setBrandQuery] = useState("")
  const [brandOptions, setBrandOptions] = useState<Brand[]>([])
  const [pickedBrandId, setPickedBrandId] = useState<string | null>(null)
  const [pickedEmail, setPickedEmail] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [swapping, setSwapping] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [popularThreshold, setPopularThreshold] = useState<number | undefined>(undefined)

  const BRANDS_PER_PAGE = 20
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)

  const replied = campaign.repliedMeta || []
  const currentBrandIds = useMemo(() => new Set(campaign.brandIds.map(String)), [campaign.brandIds])
  // Emails já no queue de qualquer brand (pra excluir do picker)
  const emailsInQueue = useMemo(() => {
    const s = new Set<string>()
    for (const q of campaign.queue || []) {
      for (const em of (q.emails || [])) s.add(`${String(q.brandId)}|${String(em).toLowerCase()}`)
    }
    return s
  }, [campaign.queue])

  const selected = replied[selectedRepliedIdx]

  // Busca brands quando query muda (debounced via setTimeout simples) — page 1
  useEffect(() => {
    let alive = true
    const id = setTimeout(async () => {
      setLoading(true)
      try {
        const r = await listBrands({ q: brandQuery, page: 1, limit: BRANDS_PER_PAGE })
        if (!alive) return
        setBrandOptions(r.data)
        setPage(1)
        setHasMore(r.page < r.totalPages)
        setPopularThreshold(r.popularThreshold)
        // Reseta scroll pro topo quando muda query
        if (scrollRef.current) scrollRef.current.scrollTop = 0
      } catch {
        if (alive) { setBrandOptions([]); setHasMore(false) }
      } finally {
        if (alive) setLoading(false)
      }
    }, 200)
    return () => { alive = false; clearTimeout(id) }
  }, [brandQuery])

  async function loadMoreBrands() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const next = page + 1
      const r = await listBrands({ q: brandQuery, page: next, limit: BRANDS_PER_PAGE })
      setBrandOptions((prev) => [...prev, ...r.data])
      setPage(next)
      setHasMore(r.page < r.totalPages)
    } catch { /* silencioso — IO tenta de novo no próximo scroll */ }
    finally { setLoadingMore(false) }
  }

  // Infinite scroll via IntersectionObserver
  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = scrollRef.current
    if (!sentinel || !root || !hasMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingMore && !loading) loadMoreBrands()
      },
      { root, rootMargin: "200px" },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, loading, brandQuery, page])

  // Quando muda brand selecionada, reseta o email
  useEffect(() => { setPickedEmail(null) }, [pickedBrandId])

  async function doSwap() {
    if (!selected || !pickedBrandId || !pickedEmail) return
    setSwapping(true)
    setErr(null)
    try {
      const next = await swapCampaignContact(campaign._id, {
        fromBrandId: selected.brandId,
        fromEmail:   selected.email,
        toBrandId:   pickedBrandId,
        toEmail:     pickedEmail,
      })
      onSwapped(next)
      // Avança pro próximo replied se houver, senão fecha
      const nextRepliedCount = (next.repliedMeta?.length || 0)
      if (nextRepliedCount === 0) onClose()
      else {
        setSelectedRepliedIdx(Math.min(selectedRepliedIdx, nextRepliedCount - 1))
        setPickedBrandId(null)
        setPickedEmail(null)
      }
    } catch (e: any) {
      const msg = String(e?.message || "")
      if (msg === "to_already_in_queue") setErr("Este email já está na campanha")
      else if (msg === "to_in_reply_cooldown") setErr("Este email respondeu nos últimos 3 meses (cooldown anti-spam)")
      else if (msg === "to_email_not_in_brand") setErr("Email não pertence à brand selecionada")
      else if (msg === "to_brand_not_found") setErr("Brand não encontrada")
      else if (msg === "from_not_replied") setErr("O email original não está marcado como Replied")
      else setErr(msg || "Falha no swap")
    } finally {
      setSwapping(false)
    }
  }

  function fmtCooldown(end: string): string {
    const days = Math.ceil((+new Date(end) - Date.now()) / 86_400_000)
    if (days <= 0) return "cooldown expired"
    if (days < 30) return `${days}d left`
    return `${Math.round(days / 30)}mo left`
  }

  return (
    <Portal>
    <div
      // Renderiza via Portal pra escapar do stacking context da página
      // (wrapper do Layout tem z-10 que prendia o modal abaixo do sidebar
      // com z-30). z-[1000] alinha com os outros modais full-screen (Brands,
      // UpgradePlan, etc.).
      className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bg-white rounded-3xl shadow-2xl max-w-5xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#f0f2f6]">
          <div>
            <h2 className="text-base font-bold text-[#2f2b54] flex items-center gap-2">
              <ArrowRightLeft size={16} className="text-[#bf2d99]" />
              Swap replied contacts
            </h2>
            <p className="text-[11px] text-[#64748b] mt-1">
              Brands that replied are locked for 3 months (anti-spam). Pick a replacement to keep the rotation full.
            </p>
          </div>
          <button onClick={onClose} className="text-[#98a2b3] hover:text-[#2f2b54] shrink-0">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[260px,1fr] divide-y md:divide-y-0 md:divide-x divide-[#f0f2f6]">
          {/* LEFT: replied list (estreita) */}
          <div className="flex flex-col min-h-0 overflow-hidden">
            <div className="px-4 py-2 bg-[#fdf2fa] border-b border-[#fbd0e8] text-[10px] font-bold text-[#bf2d99] uppercase tracking-wider">
              Replied ({replied.length})
            </div>
            <ul className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#f0f2f6]">
              {replied.map((r, i) => {
                const isActive = i === selectedRepliedIdx
                return (
                  <li key={`${r.brandId}|${r.email}`}>
                    <button
                      type="button"
                      onClick={() => setSelectedRepliedIdx(i)}
                      className={`w-full text-left px-4 py-3 transition border-l-2 ${
                        isActive
                          ? "bg-[#fdf2fa] border-[#bf2d99]"
                          : "border-transparent hover:bg-[#fafbfc]"
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#2f2b54] truncate">{maskEmail(r.email)}</div>
                      <div className="text-[10px] text-[#98a2b3] mt-0.5 flex items-center gap-1.5">
                        <Clock size={10} />
                        replied {fmtDate(r.repliedAt)} · {fmtCooldown(r.cooldownEndsAt)}
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          {/* RIGHT: replacement picker — grid de cards estilo "Pick brands" */}
          <div className="flex flex-col min-h-0 overflow-hidden bg-[#fafbfc]">
            <div className="shrink-0 px-5 pt-4 pb-3 bg-white border-b border-[#f0f2f6]">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="text-[10px] font-bold text-[#5e51a8] uppercase tracking-wider">
                  Pick a replacement
                </div>
                {selected && (
                  <div className="text-[11px] text-[#64748b] inline-flex items-center gap-1.5">
                    <span>Replacing:</span>
                    <span className="font-bold text-[#bf2d99]">{maskEmail(selected.email)}</span>
                  </div>
                )}
              </div>
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
                <input
                  type="text"
                  value={brandQuery}
                  onChange={(e) => setBrandQuery(e.target.value)}
                  placeholder="Search brands…"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-[#e6e8ec] rounded-xl focus:outline-none focus:border-[#5e51a8] focus:ring-2 focus:ring-[#e9e3ff] bg-white transition"
                />
              </div>
            </div>

            <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-3">
              {loading ? (
                <p className="text-xs text-[#98a2b3] text-center py-8">Loading brands…</p>
              ) : brandOptions.length === 0 ? (
                <p className="text-xs text-[#98a2b3] italic text-center py-8">No brands match your search.</p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {brandOptions.map((b) => (
                      <SwapBrandCard
                        key={b._id}
                        brand={b}
                        isPicked={b._id === pickedBrandId}
                        inCampaign={currentBrandIds.has(b._id)}
                        emailsInQueue={emailsInQueue}
                        pickedEmail={b._id === pickedBrandId ? pickedEmail : null}
                        onPickBrand={() => setPickedBrandId(b._id === pickedBrandId ? null : b._id)}
                        onPickEmail={(em) => { setPickedBrandId(b._id); setPickedEmail(em) }}
                        popularThreshold={popularThreshold}
                      />
                    ))}
                  </div>
                  {hasMore && (
                    <div ref={sentinelRef} className="py-4 text-center text-[11px] text-[#98a2b3]">
                      {loadingMore ? "Loading more…" : "Scroll for more"}
                    </div>
                  )}
                  {!hasMore && brandOptions.length > BRANDS_PER_PAGE && (
                    <p className="py-3 text-center text-[10px] text-[#cbd5e1] italic">End of list</p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-[#f0f2f6] px-6 py-3 flex items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-[#64748b]">
            {selected && pickedEmail ? (
              <span>
                <strong className="text-[#bf2d99]">{maskEmail(selected.email)}</strong>
                <span className="mx-2 text-[#cbd5e1]">→</span>
                <strong className="text-[#5e51a8]">{maskEmail(pickedEmail)}</strong>
              </span>
            ) : (
              <span className="italic">Pick a replied contact + a replacement email</span>
            )}
          </div>
          {err && (
            <span className="text-[11px] font-medium text-red-600 ml-auto mr-3">{err}</span>
          )}
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="text-xs font-bold text-[#64748b] hover:text-[#2f2b54] px-3 py-1.5"
            >
              Cancel
            </button>
            <button
              disabled={!selected || !pickedEmail || swapping}
              onClick={doSwap}
              className="text-xs font-bold text-white bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] rounded-full px-4 py-1.5 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              {swapping ? "Swapping…" : "Swap"}
            </button>
          </div>
        </div>
      </div>
    </div>
    </Portal>
  )
}

// ============================================================
// CampaignScheduleVisualization — roda o engine de scheduling com os params
// da campanha rodando e renderiza o CampaignCalendar compartilhado.
// ============================================================
function CampaignScheduleVisualization({ campaign: c }: { campaign: CampaignDetail }) {
  // Limite mensal da conta (vem do localStorage user)
  const accountMonthlyEmailLimit = useMemo<number | null>(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      return typeof u.emailsPerMonthLimit === "number" && u.emailsPerMonthLimit > 0
        ? u.emailsPerMonthLimit
        : null
    } catch { return null }
  }, [])
  // Quota da campanha — pra simplicidade usa o teto (80%); o user pode
  // ajustar isso no Configure page e re-salvar.
  const campaignMonthlyEmailBudget = accountMonthlyEmailLimit !== null
    ? Math.floor(accountMonthlyEmailLimit * 0.8)
    : null

  // Total de initials = soma de emails escolhidos
  const totalInitials = (c.queue || []).reduce(
    (sum, q) => sum + (Array.isArray(q.emails) ? q.emails.length : 0),
    0,
  )
  const followupSteps = c.followup?.enabled
    ? (c.followup.templateIds || []).filter(Boolean).length
    : 0
  const maxPerDay = 15  // mesmo HARD_DAILY_CAP do CampaignNew
  // Lê do campaign schedule persistido (default 30 se schema antigo)
  const loopCooldownDays = c.schedule?.loopCooldownDays ?? 30

  const today = useMemo(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), d.getDate())
  }, [])

  // Start date do simulador = quando a campanha começou (launchedAt) ou foi
  // criada (createdAt). Assim os meses ANTES de hoje também mostram a
  // organização agendada — user pode navegar pra trás no calendar e ver
  // como ficou o histórico, mesmo formato dos meses futuros.
  const simStartDate = useMemo(() => {
    const iso = c.launchedAt || c.createdAt
    if (!iso) return today
    const d = new Date(iso)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate())
  }, [c.launchedAt, c.createdAt, today])

  const schedulePreview = useMemo(() => buildCampaignSchedule({
    totalInitials,
    followupEnabled: !!c.followup?.enabled,
    followupSteps,
    followupDelayDays: c.followup?.delayDays ?? 7,
    loopCooldownDays,
    sendDays: c.schedule?.sendDays || [1, 2, 3, 4, 5],
    maxPerDay,
    contactsPerWeek: c.schedule?.contactsPerWeek ?? 5,
    monthlyEmailBudget: campaignMonthlyEmailBudget,
    // Pula hoje pra próximo dia possível (não tenta fire today se já tarde)
    startDate: effectiveStartDate(simStartDate, today),
  }), [c, totalInitials, followupSteps, campaignMonthlyEmailBudget, simStartDate, today])

  return (
    <CampaignCalendar
      sendDays={c.schedule?.sendDays || [1, 2, 3, 4, 5]}
      sendHourStart={c.schedule?.sendHourStart ?? 9}
      sendHourEnd={c.schedule?.sendHourEnd ?? 18}
      totalBrands={c.brandIds.length}
      maxPerDay={maxPerDay}
      schedulePreview={schedulePreview}
      today={today}
      showExtras={false}
    />
  )
}

// ============================================================
// ActivityLogs — sintetiza eventos da campanha a partir do que tá persistido
// (timestamps de status + queue items com sentAt). Mostra as últimas 15.
// Quando o scheduler de campanhas for ligado e começar a logar eventos reais,
// esses dados virão direto do backend num formato mais rico.
// ============================================================
type LogKind = "created" | "launched" | "paused" | "resumed" | "completed" | "sent" | "reply" | "skipped" | "swapped"

type LogEntry = {
  kind: LogKind
  at: Date
  text: string
  detail?: string
}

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
        .slice(0, 15)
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
    return list.slice(0, 15)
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
    swapped:   { icon: <ArrowRightLeft size={12} />, color: "text-[#bf2d99]", bg: "bg-[#fdf2fa]" },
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
            to="/campaigns/logs"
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

// ============================================================
// CardCarousel — slider lateral pra cards com múltiplos items. Quando há
// 1 só, renderiza sem chrome de navegação. Quando 2+, mostra ‹ › + counter
// + dots. Usa translateX com transition pra slide suave.
// ============================================================
function CardCarousel({ children }: { children: React.ReactNode[] }) {
  const items = children.filter(Boolean)
  const [idx, setIdx] = useState(0)
  const safeIdx = Math.min(idx, items.length - 1)
  if (items.length === 0) return null
  if (items.length === 1) return <div>{items[0]}</div>

  return (
    <div className="flex flex-col gap-2 min-h-0 flex-1">
      <div className="relative overflow-hidden flex-1 min-h-0">
        <div
          className="flex transition-transform duration-300 ease-out h-full"
          style={{ transform: `translateX(-${safeIdx * 100}%)` }}
        >
          {items.map((it, i) => (
            <div key={i} className="w-full shrink-0 min-w-0">
              {it}
            </div>
          ))}
        </div>
      </div>
      {/* Nav: prev + dots + next */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setIdx((p) => Math.max(0, p - 1))}
          disabled={safeIdx === 0}
          aria-label="Previous"
          className="w-7 h-7 rounded-full border border-[#e6e8ec] bg-white text-[#64748b] hover:border-[#5e51a8]/40 hover:text-[#5e51a8] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed transition"
        >
          ‹
        </button>
        <div className="flex items-center gap-1.5">
          {items.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIdx(i)}
              aria-label={`Go to ${i + 1}`}
              className={`h-1.5 rounded-full transition-all ${
                i === safeIdx ? "w-6 bg-[#5e51a8]" : "w-1.5 bg-[#e6e8ec] hover:bg-[#cbd5e1]"
              }`}
            />
          ))}
          <span className="ml-2 text-[10px] font-bold text-[#98a2b3] tabular-nums">
            {safeIdx + 1} / {items.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIdx((p) => Math.min(items.length - 1, p + 1))}
          disabled={safeIdx === items.length - 1}
          aria-label="Next"
          className="w-7 h-7 rounded-full border border-[#e6e8ec] bg-white text-[#64748b] hover:border-[#5e51a8]/40 hover:text-[#5e51a8] flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed transition"
        >
          ›
        </button>
      </div>
    </div>
  )
}

// ============================================================
// Helpers — lookup completo de templates do localStorage (nome, title, body)
// ============================================================
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

type LookupTemplate = { name: string; title: string; body: string }

function useTemplateLookup(): Record<string, LookupTemplate> {
  return useMemo<Record<string, LookupTemplate>>(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      const tpls: any[] = Array.isArray(u.templates) ? u.templates : []
      const map: Record<string, LookupTemplate> = {}
      for (const t of tpls) {
        const id = String(t._id || t.id || "")
        if (id) map[id] = {
          name: t.name || t.title || "(untitled)",
          title: t.title || "",
          body: t.body || "",
        }
      }
      return map
    } catch { return {} }
  }, [])
}

// Strip HTML + colapsa whitespace pra preview limpo de body
function templatePreview(body: string, maxLen = 140): string {
  const plain = (body || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim()
  return plain.length > maxLen ? plain.slice(0, maxLen).trim() + "…" : plain
}

// ============================================================
// TemplateRulesCard — regras de "Template by month" enriquecidas com
// title + preview do body de cada template. Esconde quando não tem regras.
// ============================================================
function TemplateRulesCard({ campaign: c }: { campaign: CampaignDetail }) {
  const rules = Array.isArray(c.templateRules) ? c.templateRules : []
  const templates = useTemplateLookup()
  if (rules.length === 0) return null

  const ruleItems = rules.map((r, i) => {
    const tpl = templates[r.templateId]
    const tplName = tpl?.name || `Template ${String(r.templateId).slice(-6)}`
    const activeMonths = Array.isArray(r.months) ? r.months : []
    return (
      <div key={i} className="rounded-xl border border-[#e6e8ec] bg-[#fafbfc] p-3 flex flex-col gap-2 h-full">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="text-sm font-semibold text-[#2f2b54] flex items-center gap-2">
            <span className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">
              Rule {i + 1}
            </span>
            {r.label && <span className="truncate">{r.label}</span>}
          </div>
          <div className="flex flex-wrap gap-1">
            {MONTHS_SHORT.map((m, mIdx) => {
              const monthNum = mIdx + 1
              const active = activeMonths.length === 0 || activeMonths.includes(monthNum)
              return (
                <span
                  key={monthNum}
                  className={`text-[9px] font-bold rounded px-1 py-0.5 uppercase tracking-wider ${
                    active
                      ? "bg-[#5e51a8] text-white"
                      : "bg-white border border-[#e6e8ec] text-[#cbd5e1]"
                  }`}
                >
                  {m}
                </span>
              )
            })}
          </div>
        </div>

        <div className="rounded-lg bg-white border border-[#e9e3ff] p-3 flex flex-col gap-1 flex-1">
          <div className="text-[10px] font-bold text-[#5e51a8] uppercase tracking-wider flex items-center gap-1">
            <FileText size={10} /> {tplName}
          </div>
          {tpl?.title && (
            <div className="text-xs font-semibold text-[#2f2b54] truncate">
              {tpl.title}
            </div>
          )}
          {tpl?.body && (
            <div className="text-[11px] text-[#64748b] leading-relaxed">
              {templatePreview(tpl.body, 140)}
            </div>
          )}
          {!tpl && (
            <div className="text-[11px] text-[#98a2b3] italic">
              Template not found in your library
            </div>
          )}
        </div>

        {activeMonths.length === 0 && (
          <div className="text-[10px] text-[#98a2b3] italic">
            No months selected — applies every month (default).
          </div>
        )}
      </div>
    )
  })

  return (
    <section className="rounded-2xl border border-[#e6e8ec] bg-white p-4 h-full flex flex-col">
      <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center gap-1.5 mb-3 shrink-0">
        <Calendar size={14} /> Template overrides by month
        <span className="text-[#cbd5e1] font-normal normal-case ml-1">
          · {rules.length} rule{rules.length === 1 ? "" : "s"}
        </span>
      </div>
      <CardCarousel>{ruleItems}</CardCarousel>
      <p className="text-[10px] text-[#98a2b3] mt-3 shrink-0 leading-relaxed">
        When the current month matches a rule, that template replaces the default initial.<br />
        First matching rule wins.
      </p>
    </section>
  )
}

// ============================================================
// FollowupTemplatesCard — mostra os templates de follow-up configurados
// (com title + preview do body de cada). Só renderiza se follow-up enabled
// e tem templates selecionados.
// ============================================================
function FollowupTemplatesCard({ campaign: c }: { campaign: CampaignDetail }) {
  const templates = useTemplateLookup()
  if (!c.followup?.enabled) return null
  const ids = (c.followup.templateIds || []).filter(Boolean)
  if (ids.length === 0) return null

  const fuItems = ids.map((id, i) => {
    const tpl = templates[id]
    const tplName = tpl?.name || `Template ${String(id).slice(-6)}`
    return (
      <div key={i} className="rounded-xl border border-[#e6e8ec] bg-[#fafbfc] p-3 flex flex-col gap-2 h-full">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="text-sm font-semibold text-[#2f2b54] flex items-center gap-2">
            <span className="text-[10px] font-bold text-pink-700 bg-pink-100 border border-pink-200 rounded px-1.5 py-0.5 uppercase tracking-wider">
              FU #{i + 1}
            </span>
            <span className="truncate">{tplName}</span>
          </div>
          <div className="text-[10px] text-[#98a2b3] tabular-nums">
            +{c.followup.delayDays * (i + 1)}d from initial
          </div>
        </div>
        {tpl?.body ? (
          <div className="rounded-lg bg-white border border-pink-100 p-2.5 flex-1">
            <div className="text-[11px] text-[#64748b] leading-relaxed">
              {templatePreview(tpl.body, 140)}
            </div>
          </div>
        ) : !tpl ? (
          <div className="text-[11px] text-[#98a2b3] italic">
            Template not found in your library
          </div>
        ) : null}
      </div>
    )
  })

  return (
    <section className="rounded-2xl border border-[#e6e8ec] bg-white p-4 h-full flex flex-col">
      <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center gap-1.5 mb-3 shrink-0">
        <Repeat size={14} /> Follow-up templates
        <span className="text-[#cbd5e1] font-normal normal-case ml-1">
          · {ids.length} step{ids.length === 1 ? "" : "s"} · {c.followup.delayDays}d apart
        </span>
      </div>
      <CardCarousel>{fuItems}</CardCarousel>
      <p className="text-[10px] text-[#98a2b3] mt-3 shrink-0 leading-relaxed">
        Sent on the same thread as the initial email (no new subject).<br />
        Stops automatically when the brand replies.
      </p>
    </section>
  )
}

// ============================================================
// AccountQuotaCard — mostra quanto da quota mensal de emails da conta
// essa campanha está reservando, com barra visual.
// ============================================================
function AccountQuotaCard({ campaign: c }: { campaign: CampaignDetail }) {
  // Limite mensal da conta + uso REAL (vem do localStorage user, populado
  // no /user/me). null = plano unlimited.
  const { limit: accountMonthlyEmailLimit, actualUsed } = useMemo<{ limit: number | null; actualUsed: number }>(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      const lim = typeof u.emailsPerMonthLimit === "number" && u.emailsPerMonthLimit > 0
        ? u.emailsPerMonthLimit : null
      const used = typeof u.monthEmailsSent === "number" ? u.monthEmailsSent : 0
      return { limit: lim, actualUsed: used }
    } catch { return { limit: null, actualUsed: 0 } }
  }, [])

  // Projeção: quanto a campanha vai consumir/mês em steady state.
  //   sends/mês = totalContatos × sendsPerCycle × (30 / cycleDays)
  // sendsPerCycle = 1 + followupSteps. cycleDays = loopCooldownDays do schedule.
  const totalContacts = (c.queue || []).reduce(
    (sum, q) => sum + (Array.isArray(q.emails) ? q.emails.length : 0),
    0,
  )
  const followupSteps = c.followup?.enabled
    ? (c.followup.templateIds || []).filter(Boolean).length
    : 0
  const sendsPerCycle = 1 + followupSteps
  const cooldownDays = c.schedule?.loopCooldownDays ?? 30
  const projectedMonthly = Math.round(totalContacts * sendsPerCycle * (30 / cooldownDays))

  // Percentuais separados pra cada linha (atual vs projetado)
  const actualPct = accountMonthlyEmailLimit
    ? Math.min(100, Math.round((actualUsed / accountMonthlyEmailLimit) * 100))
    : null
  const projPct = accountMonthlyEmailLimit
    ? Math.min(100, Math.round((projectedMonthly / accountMonthlyEmailLimit) * 100))
    : null

  // Cor escala com uso: roxo (brand) < 60%, âmbar < 90%, vermelho >= 90%.
  function barColor(pct: number | null) {
    if (pct === null) return "bg-[#5e51a8]"
    if (pct >= 90) return "bg-red-500"
    if (pct >= 60) return "bg-amber-500"
    return "bg-[#5e51a8]"
  }
  function textColor(pct: number | null) {
    if (pct === null) return "text-[#5e51a8]"
    if (pct >= 90) return "text-red-600"
    if (pct >= 60) return "text-amber-700"
    return "text-[#5e51a8]"
  }

  return (
    <InfoCard icon={<Sparkles size={14} />} title="Account quota">
      {accountMonthlyEmailLimit === null ? (
        <span className="text-xs text-[#98a2b3] italic">Your plan has no monthly limit.</span>
      ) : (
        <div className="flex flex-col gap-3">
          {/* ===== Linha 1: USO REAL este mês ===== */}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
                Actual this month
              </div>
              <span className={`text-[11px] font-bold tabular-nums ${textColor(actualPct)}`}>
                {actualPct}%
              </span>
            </div>
            <div className="mt-1 text-xs text-[#64748b]">
              <strong className="text-[#2f2b54] tabular-nums">{actualUsed}</strong> of{" "}
              <strong className="text-[#2f2b54] tabular-nums">{accountMonthlyEmailLimit}</strong> sent
            </div>
            <div className="mt-1.5 h-2 rounded-full bg-[#f0f2f6] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${barColor(actualPct)}`}
                style={{ width: `${actualPct}%` }}
              />
            </div>
          </div>

          {/* ===== Linha 2: PROJEÇÃO desta campanha ===== */}
          <div className="pt-2 border-t border-dashed border-[#f0f2f6]">
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
                This campaign projection
              </div>
              <span className={`text-[11px] font-bold tabular-nums ${textColor(projPct)}`}>
                {projPct}%
              </span>
            </div>
            <div className="mt-1 text-xs text-[#64748b]">
              ~<strong className="text-[#2f2b54] tabular-nums">{projectedMonthly}</strong>/month at steady state
            </div>
            <div className="mt-1.5 h-2 rounded-full bg-[#f0f2f6] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${barColor(projPct)}`}
                style={{ width: `${projPct}%` }}
              />
            </div>
            <div className="mt-1 text-[10px] text-[#98a2b3]">
              Estimated budget once the cycle stabilizes.
            </div>
          </div>
        </div>
      )}
    </InfoCard>
  )
}

function StatTile({
  icon, label, value, hint, accent,
}: {
  icon: React.ReactNode
  label: string
  value: string
  hint?: string
  accent: "lavender" | "pink"
}) {
  const valueColor = accent === "pink" ? "text-[#bf2d99]" : "text-[#5e51a8]"
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
        {icon} {label}
      </div>
      <div className={`text-2xl font-bold tabular-nums mt-1 ${valueColor}`}>{value}</div>
      {hint && <div className="text-[10px] text-[#98a2b3] mt-0.5">{hint}</div>}
    </div>
  )
}

function InfoCard({
  icon, title, children, action,
}: {
  icon: React.ReactNode
  title: string
  children: React.ReactNode
  // Slot opcional pro canto superior direito (botão, link, etc)
  action?: React.ReactNode
}) {
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 h-full flex flex-col">
      <div className="flex items-start justify-between gap-2 mb-2 shrink-0">
        <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center gap-1.5">
          {icon} {title}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="flex-1 min-h-0 flex flex-col">
        {children}
      </div>
    </div>
  )
}

// ============================================================
// SwapBrandCard — card visual rico (estilo "Pick brands" do CampaignNew)
// usado dentro do SwapRepliedModal. Mostra avatar + nome + tags + email
// count + grid de emails pickable inline quando a brand está selecionada.
// ============================================================
function SwapBrandCard({
  brand: b, isPicked, inCampaign, emailsInQueue,
  pickedEmail, onPickBrand, onPickEmail, popularThreshold,
}: {
  brand: Brand
  isPicked: boolean
  inCampaign: boolean
  emailsInQueue: Set<string>
  pickedEmail: string | null
  onPickBrand: () => void
  onPickEmail: (email: string) => void
  popularThreshold?: number
}) {
  const allEmails = useMemo(() => {
    if (!Array.isArray(b.emailList)) return [] as Array<{ email: string; pro: boolean }>
    return b.emailList
      .map((e: any) => typeof e === "string"
        ? { email: e.toLowerCase().trim(), pro: false }
        : { email: String(e?.email || "").toLowerCase().trim(), pro: !!e?.pro })
      .filter((e) => e.email)
  }, [b.emailList])
  const totalEmails = allEmails.length
  const hasProEmail = allEmails.some((e) => e.pro)
  const tags = (b.tags || []).filter(Boolean).slice(0, 2)
  const imgUrl = b.imageUrl ? toPublicUrl(b.imageUrl) : null

  // Engagement signals — mesma lógica das outras telas (BrandPreview / picker
  // do CampaignNew). Reply rate só quando há ≥3 envios pra evitar ruído.
  const convs = b.stats?.conversationCount || 0
  const replies = b.stats?.replyCount || 0
  const replyRate = convs >= 3 ? Math.round((replies / convs) * 100) : null
  const isPopular = !!(
    popularThreshold !== undefined
    && Number.isFinite(popularThreshold)
    && (b.stats?.score || 0) >= popularThreshold
  )

  return (
    <div className={`rounded-2xl border-2 transition overflow-hidden ${
      isPicked
        ? "border-[#5e51a8] bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] shadow-sm"
        : "border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 hover:shadow-sm"
    }`}>
      <button
        type="button"
        onClick={onPickBrand}
        className="w-full text-left flex items-start gap-3 p-3 relative"
      >
        {isPicked && (
          <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#5e51a8] text-white flex items-center justify-center shadow-sm">
            <Check size={11} strokeWidth={3} />
          </div>
        )}

        <div className={`w-11 h-11 rounded-full shrink-0 overflow-hidden flex items-center justify-center ${
          imgUrl ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(b.name)}`
        }`}>
          {imgUrl ? (
            <img src={imgUrl} alt={b.name} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <span className="text-white text-sm font-bold">{initialOf(b.name)}</span>
          )}
        </div>

        <div className="flex-1 min-w-0 pr-4">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-bold text-[#2f2b54] truncate">{b.name}</span>
            {/* Flame inline ao lado do nome — top 10% por engagement score. */}
            {isPopular && (
              <Flame size={11} className="text-pink-500 shrink-0" />
            )}
          </div>
          {tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {tags.map((t) => (
                <span
                  key={t}
                  className={`text-[9px] font-bold rounded-full px-1.5 py-0.5 uppercase tracking-wider ${
                    isPicked ? "bg-white/70 text-[#5e51a8] border border-[#e9e3ff]" : "bg-[#f0f2f6] text-[#64748b]"
                  }`}
                >
                  {t}
                </span>
              ))}
            </div>
          )}
          <div className="mt-1.5 flex items-center gap-2 text-[11px] flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <Mail size={10} className="text-[#98a2b3] shrink-0" />
              <span className={`tabular-nums font-semibold ${isPicked ? "text-[#5e51a8]" : "text-[#64748b]"}`}>
                {totalEmails} email{totalEmails === 1 ? "" : "s"}
              </span>
            </span>
            {hasProEmail && (
              <span className="text-[8px] font-bold rounded px-1 py-0.5 uppercase tracking-wider bg-gradient-to-r from-amber-400 to-pink-500 text-white shrink-0">
                PRO
              </span>
            )}
            {/* Reply rate inline — sinal mais útil pra decidir quem substituir. */}
            {replyRate !== null && (
              <>
                <span className="text-[#cbd5e1]">·</span>
                <span className={`inline-flex items-center gap-0.5 font-bold ${
                  replyRate >= 30
                    ? "text-emerald-600"
                    : replyRate >= 10
                      ? "text-amber-600"
                      : "text-[#64748b]"
                }`}>
                  {replyRate}% reply
                </span>
              </>
            )}
            {inCampaign && (
              <span className="text-[9px] font-bold text-[#5e51a8] bg-[#f7f3ff] border border-[#e9e3ff] rounded px-1 py-0.5">
                In campaign
              </span>
            )}
          </div>
        </div>
      </button>

      {/* Email picker inline — só quando a brand está selecionada */}
      {isPicked && (
        <div className="px-3 pb-3 pt-1 border-t border-[#e9e3ff] bg-white/60">
          <div className="text-[9px] font-bold text-[#5e51a8] uppercase tracking-wider mb-1.5">
            Pick email
          </div>
          {allEmails.length === 0 ? (
            <span className="text-[10px] text-[#98a2b3] italic">No emails available on this brand</span>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {allEmails.map(({ email: em, pro }) => {
                const alreadyInQueue = emailsInQueue.has(`${b._id}|${em}`)
                const isThis = em === pickedEmail
                return (
                  <button
                    key={em}
                    type="button"
                    disabled={alreadyInQueue}
                    onClick={(e) => { e.stopPropagation(); onPickEmail(em) }}
                    className={`text-[10px] font-medium border rounded-md px-2 py-1 transition inline-flex items-center gap-1 ${
                      alreadyInQueue
                        ? "text-[#cbd5e1] bg-[#f0f2f6] border-[#e6e8ec] cursor-not-allowed line-through"
                        : isThis
                          ? "text-white bg-[#5e51a8] border-[#5e51a8] shadow-sm"
                          : "text-[#5e51a8] bg-white border-[#e9e3ff] hover:bg-[#f7f3ff] hover:border-[#5e51a8]"
                    }`}
                    title={alreadyInQueue ? "Already in queue" : "Pick this email"}
                  >
                    {isThis && <Check size={9} strokeWidth={3} />}
                    {maskEmail(em)}
                    {pro && (
                      <span className={`text-[7px] font-bold rounded px-0.5 uppercase tracking-wider ${
                        isThis
                          ? "bg-white/30 text-white"
                          : "bg-gradient-to-r from-amber-400 to-pink-500 text-white"
                      }`}>
                        PRO
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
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
  const [openFaq, setOpenFaq] = useState<number | null>(0)

  const steps: Array<{ icon: typeof Megaphone; title: string; desc: string }> = [
    { icon: Building2, title: "Pick your brands",      desc: "Choose 20–100 brands from the verified directory. Filter by niche, country, follower fit — whatever matches your content." },
    { icon: FileText, title: "Set your templates",     desc: "Drop in your initial pitch + up to 5 follow-up steps + a separate angle for openers who didn't reply (ONR). Variables auto-fill per brand." },
    { icon: Calendar, title: "Define the schedule",    desc: "Days of the week, hours of the day, max sends per day. The engine paces everything inside that window so you never look spammy." },
    { icon: Play,     title: "Launch — and step away", desc: "We dispatch the batch every day at the right time, listen for replies, cancel follow-ups when brands respond, and recycle contacts after a cooldown." },
  ]

  const features: Array<{ icon: typeof Megaphone; title: string; desc: string; accent: string }> = [
    { icon: Calendar,    title: "Deterministic scheduling", desc: "Same brand set + same seed = same exact schedule, day by day. Reproducible, auditable, no surprises.",                             accent: "from-violet-100 to-fuchsia-100 text-violet-600" },
    { icon: Repeat,      title: "Auto follow-up sequences", desc: "Up to 5 follow-ups per brand, each with its own template + delay. Brand replies? Every queued follow-up cancels instantly.",       accent: "from-pink-100 to-rose-100 text-pink-600" },
    { icon: Eye,         title: "Open-but-no-reply branch", desc: "When a brand opens your pitch but doesn't reply, the engine fires a different angle automatically — different hook, same thread.", accent: "from-cyan-100 to-sky-100 text-cyan-600" },
    { icon: Inbox,       title: "Reply detection",          desc: "Brand replies route into your inbox and the campaign stats update in real time. The engine knows who answered and who didn't.",  accent: "from-emerald-100 to-teal-100 text-emerald-600" },
    { icon: ArrowRightLeft, title: "Smart contact swap",    desc: "Brands that reply lock for 3 months (anti-spam). The swap tool lets you replace them with a substitute so your rotation stays full.", accent: "from-amber-100 to-orange-100 text-amber-600" },
    { icon: ShieldCheck, title: "Anti-spam guardrails",     desc: "Cooldowns per email, max-per-day caps, weekday windows, bounce auto-skip. The engine refuses to send if it would look spammy.",   accent: "from-blue-100 to-indigo-100 text-blue-600" },
    { icon: TrendingUp,  title: "Live engagement stats",    desc: "Open rate, reply rate, brand-by-brand status, full append-only event log. See exactly what's converting and what's not.",         accent: "from-fuchsia-100 to-pink-100 text-fuchsia-600" },
    { icon: Clock,       title: "Cycle re-runs",            desc: "After 30 days, contacts that didn't reply become eligible again — automatically rotated into the next batch with fresh templates.", accent: "from-purple-100 to-violet-100 text-purple-600" },
  ]

  const faqs: Array<{ q: string; a: string }> = [
    {
      q: "How many brands can I include in one campaign?",
      a: "Up to your plan's monthly email allowance. Max gives you 700 emails/month — enough to run a 100-brand campaign with full follow-up sequences, or 200-brand campaigns with shorter ones.",
    },
    {
      q: "What happens when a brand replies?",
      a: "The campaign engine listens to inbound webhooks. The moment a brand replies, every pending follow-up for that contact is cancelled, the conversation moves to your inbox, and the stats panel updates the reply rate. The brand is also locked for 3 months so you don't accidentally re-pitch them.",
    },
    {
      q: "Can I pause or stop a campaign mid-run?",
      a: "Yes — pause is reversible, all pending follow-ups freeze and resume when you unpause. Stop cancels everything cleanly. The activity log keeps every action with a timestamp so you can audit.",
    },
    {
      q: "Will my account look spammy or get flagged?",
      a: "Not if you keep things sensible. The engine spaces sends across the day, respects per-recipient cooldowns, skips bounced addresses automatically, and stops the moment a contact replies. You can also cap max-per-day to whatever feels comfortable for your domain reputation.",
    },
    {
      q: "Do I need to pick templates in advance?",
      a: "Yes — one initial template (subject required), up to 5 follow-up steps, and optionally one opened-but-no-reply template. You can also override the templates for specific months if you want a different pitch in November vs February.",
    },
    {
      q: "What does Max give me beyond campaigns?",
      a: "Max is the top tier: campaigns, 700 emails/month, 300 AI credits, 25 templates, full auto follow-ups + ONR, PRO contacts unlocked, and multi-send. It's built for creators who treat outreach like a real channel.",
    },
  ]

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-16">
      {/* ============== HERO ============== */}
      <section className="mt-8 lg:mt-12">
        <div className="max-w-5xl mx-auto rounded-3xl bg-gradient-to-br from-[#1a1834] via-[#2f2b54] to-[#5e51a8] text-white p-8 sm:p-12 relative overflow-hidden shadow-xl shadow-violet-500/10">
          {/* Floating decoration */}
          <div className="absolute -top-20 -right-20 w-72 h-72 rounded-full bg-gradient-to-br from-amber-400 to-pink-500 opacity-20 blur-3xl" />
          <div className="absolute -bottom-32 -left-20 w-72 h-72 rounded-full bg-gradient-to-br from-fuchsia-400 to-violet-500 opacity-20 blur-3xl" />

          <div className="relative">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest rounded-full px-3 py-1 bg-gradient-to-r from-[#1a1834] to-[#5e51a8] text-white border border-white/20">
              <Crown size={11} /> Max plan exclusive
            </div>
            <h1 className="mt-4 text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight">
              Run outreach <span className="bg-gradient-to-br from-amber-200 to-pink-300 bg-clip-text text-transparent">on autopilot</span>.<br />
              Land more brand deals while you sleep.
            </h1>
            <p className="mt-5 text-sm sm:text-base text-white/80 max-w-2xl leading-relaxed">
              Set up your campaign once — pick the brands, pick the templates, pick the schedule.
              The engine paces sends across weeks, handles replies, fires follow-ups when nothing
              comes back, and recycles contacts after a cooldown. Zero clicks per day.
            </p>
            <div className="mt-7 flex flex-col sm:flex-row gap-3">
              <button
                onClick={() => setOpenUpgrade(true)}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-6 h-12 text-sm font-bold text-white hover:opacity-90 transition shadow-lg shadow-pink-500/30"
              >
                <Crown size={14} /> Upgrade to Max <ArrowRight size={14} />
              </button>
              <a
                href="#how-it-works"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-white/10 border border-white/20 backdrop-blur px-6 h-12 text-sm font-bold text-white hover:bg-white/20 transition"
              >
                See how it works ↓
              </a>
            </div>

            {/* Mini-stats strip */}
            <div className="mt-10 grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 pt-6 border-t border-white/10">
              {[
                { v: "700",   l: "emails / month" },
                { v: "100+",  l: "brands per campaign" },
                { v: "5×",    l: "follow-up steps" },
                { v: "0",     l: "clicks per day" },
              ].map((s) => (
                <div key={s.l}>
                  <div className="text-2xl sm:text-3xl font-bold tabular-nums bg-gradient-to-br from-amber-200 to-pink-300 bg-clip-text text-transparent">
                    {s.v}
                  </div>
                  <div className="text-[10px] sm:text-xs font-semibold text-white/60 mt-0.5">{s.l}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ============== WHAT IS IT ============== */}
      <section className="mt-16 max-w-4xl mx-auto w-full">
        <div className="text-center">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#5e51a8] bg-[#f0eaff] rounded-full px-3 py-1">
            <Target size={11} /> What is a campaign?
          </div>
          <h2 className="mt-3 text-2xl sm:text-3xl font-bold text-[#2f2b54] leading-tight">
            One setup. Weeks of automated outreach.
          </h2>
          <p className="mt-3 text-sm sm:text-base text-[#64748b] max-w-2xl mx-auto leading-relaxed">
            A campaign is a configured outreach program: a list of brands, a set of templates,
            and a schedule. Once you launch, the dispatcher runs it day after day — sending
            initial pitches, firing follow-ups, listening for replies, and skipping anyone
            who responded or whose email bounced.
          </p>
        </div>

        {/* Comparison strip */}
        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border-2 border-[#e6e8ec] p-6 bg-[#fafbfc]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">Without Campaigns</div>
            <ul className="mt-4 space-y-2.5 text-sm text-[#64748b]">
              {[
                "Pick a brand. Open the popup. Type the pitch. Send.",
                "Wait 5 days. Manually remember to follow up.",
                "Open the popup again. Type the follow-up. Send.",
                "Repeat — for 50 brands — for 3 weeks.",
              ].map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <X size={14} className="text-red-500 shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border-2 border-[#e9e3ff] p-6 bg-gradient-to-br from-[#faf7ff] to-white">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#5e51a8] flex items-center gap-1.5">
              <Crown size={10} /> With Campaigns
            </div>
            <ul className="mt-4 space-y-2.5 text-sm text-[#2f2b54]">
              {[
                "Pick 50 brands at once. Drop in your templates.",
                "Set Mon–Fri 10am–6pm, max 20 per day.",
                "Click Launch. Close the tab.",
                "The engine handles every send, every follow-up, every reply — for weeks.",
              ].map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check size={14} className="text-emerald-600 shrink-0 mt-0.5" strokeWidth={3} />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ============== HOW IT WORKS ============== */}
      <section id="how-it-works" className="mt-20 max-w-5xl mx-auto w-full">
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#5e51a8] bg-[#f0eaff] rounded-full px-3 py-1">
            <Zap size={11} /> How it works
          </div>
          <h2 className="mt-3 text-2xl sm:text-3xl font-bold text-[#2f2b54]">
            Four steps. Then never touch it again.
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {steps.map((s, i) => (
            <div
              key={s.title}
              className="relative rounded-2xl border border-[#e6e8ec] bg-white p-5 hover:shadow-md hover:-translate-y-1 transition-all"
            >
              <div className="absolute top-4 right-4 text-[10px] font-bold tabular-nums text-[#cbd5e1]">
                {String(i + 1).padStart(2, "0")}
              </div>
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#f0eaff] to-[#fff1f8] text-[#5e51a8] flex items-center justify-center mb-3">
                <s.icon size={20} />
              </div>
              <h3 className="text-sm font-bold text-[#2f2b54]">{s.title}</h3>
              <p className="mt-1.5 text-xs text-[#64748b] leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ============== FEATURES GRID ============== */}
      <section className="mt-20 max-w-5xl mx-auto w-full">
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#5e51a8] bg-[#f0eaff] rounded-full px-3 py-1">
            <Sparkles size={11} /> Built for serious outreach
          </div>
          <h2 className="mt-3 text-2xl sm:text-3xl font-bold text-[#2f2b54]">
            Everything you'd expect from an enterprise tool.<br />
            <span className="bg-gradient-to-br from-amber-400 via-pink-500 to-violet-600 bg-clip-text text-transparent">In one click.</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {features.map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border border-[#e6e8ec] bg-white p-5 hover:shadow-md transition"
            >
              <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${f.accent} flex items-center justify-center mb-3`}>
                <f.icon size={20} />
              </div>
              <h3 className="text-sm font-bold text-[#2f2b54]">{f.title}</h3>
              <p className="mt-1.5 text-xs text-[#64748b] leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ============== PRICING CTA ============== */}
      <section className="mt-20 max-w-4xl mx-auto w-full">
        <div className="rounded-3xl bg-gradient-to-br from-[#1a1834] via-[#2f2b54] to-[#5e51a8] text-white p-8 sm:p-10 relative overflow-hidden shadow-2xl shadow-indigo-500/20">
          <div className="absolute -top-20 -right-20 w-72 h-72 rounded-full bg-gradient-to-br from-amber-400 to-pink-500 opacity-20 blur-3xl" />

          <div className="relative grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-8 items-center">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-widest rounded-full px-2.5 py-0.5 bg-gradient-to-r from-amber-300 to-pink-400 text-[#2f2b54]">
                <Sparkles size={9} /> Best value
              </div>
              <h2 className="mt-3 text-2xl sm:text-3xl font-bold">Max plan</h2>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="text-4xl sm:text-5xl font-bold">$59.99</span>
                <span className="text-sm font-semibold text-white/70">/ month</span>
              </div>
              <p className="mt-2 text-xs text-white/80">
                You're currently on <strong>{planLabel(currentPlan)}</strong>. Upgrade unlocks Campaigns + everything else.
              </p>

              <ul className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs sm:text-sm">
                {[
                  "Campaigns (this feature)",
                  "700 emails / month",
                  "300 AI credits / month",
                  "25 templates",
                  "Auto follow-ups + ONR",
                  "PRO contacts unlocked",
                ].map((b) => (
                  <li key={b} className="flex items-start gap-2">
                    <span className="h-4 w-4 rounded-full bg-gradient-to-br from-amber-300 to-pink-300 text-[#2f2b54] flex items-center justify-center shrink-0 mt-0.5">
                      <Check size={9} strokeWidth={3} />
                    </span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-2 sm:items-end">
              <button
                onClick={() => setOpenUpgrade(true)}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-7 h-12 text-sm font-bold text-white hover:opacity-90 shadow-lg shadow-pink-500/30 transition whitespace-nowrap"
              >
                <Crown size={14} /> Upgrade now <ArrowRight size={14} />
              </button>
              <span className="text-[10px] text-white/60">Cancel anytime · prorated</span>
            </div>
          </div>
        </div>
      </section>

      {/* ============== FAQ ============== */}
      <section className="mt-20 max-w-3xl mx-auto w-full">
        <div className="text-center mb-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#2f2b54]">Questions, answered</h2>
        </div>

        <div className="flex flex-col gap-2">
          {faqs.map((f, i) => {
            const open = openFaq === i
            return (
              <div
                key={i}
                className={`rounded-2xl border bg-white transition ${
                  open ? "border-[#5e51a8] shadow-md" : "border-[#e6e8ec]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(open ? null : i)}
                  className="w-full flex items-start justify-between gap-3 text-left p-5"
                  aria-expanded={open}
                >
                  <span className="text-sm font-bold text-[#2f2b54] leading-snug">{f.q}</span>
                  <ChevronDown
                    size={16}
                    className={`text-[#64748b] shrink-0 mt-0.5 transition-transform ${open ? "rotate-180" : ""}`}
                  />
                </button>
                {open && (
                  <div className="px-5 pb-5 -mt-1 text-sm text-[#64748b] leading-relaxed">
                    {f.a}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* ============== FINAL CTA ============== */}
      <section className="mt-20 max-w-3xl mx-auto w-full text-center">
        <h2 className="text-2xl sm:text-3xl font-bold text-[#2f2b54]">
          Stop sending pitches one at a time.
        </h2>
        <p className="mt-3 text-sm sm:text-base text-[#64748b]">
          Upgrade to Max, set up your campaign in 10 minutes, and let the engine
          handle the next 30 days of outreach for you.
        </p>
        <button
          onClick={() => setOpenUpgrade(true)}
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-8 h-12 text-sm font-bold text-white hover:opacity-90 shadow-lg shadow-pink-500/20 transition"
        >
          <Crown size={14} /> Upgrade to Max <ArrowRight size={14} />
        </button>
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
