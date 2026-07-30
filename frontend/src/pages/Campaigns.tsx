import { useEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router-dom"
import {
  Megaphone, Play, Pause, CheckCircle2, Archive, FileText, Mail,
  Repeat, Calendar, AlertCircle, Settings, Building2, Inbox, Clock, Sparkles,
  ArrowRightLeft, X, Search, Check, ChevronDown, Ban,
  Crown, Eye, ShieldCheck, ArrowRight, Flame,
} from "lucide-react"
import Toast from "../components/Toast"
import { FloatingSparkles } from "../components/PlanAnimations"
import Portal from "../components/Portal"
import ConfirmDialog from "../components/ConfirmDialog"
import UpgradePlan from "../components/UpgradePlan"
import {
  listCampaigns, getCampaign, launchCampaign, pauseCampaign, resumeCampaignAction,
  deleteCampaign, getBrand, toPublicUrl, listBrands, swapCampaignContact, fetchCurrentUser,
  hasCampaigns, planLabel,
  type CampaignSummary, type CampaignDetail, type Brand, type PlanName,
  type ContactState,
} from "../lib/api"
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

// Status como título do hero — em vez do nome, que é gerado por data e não
// diz nada quando existe uma campanha só. Frase, não rótulo: o badge já
// cobre o rótulo curto nos outros lugares.
const STATUS_HEADING: Record<CampaignSummary["status"], string> = {
  draft:     "Ready to launch",
  active:    "Running",
  paused:    "Paused",
  completed: "Completed",
  archived:  "Archived",
}

const STATUS_DOT: Record<CampaignSummary["status"], string> = {
  draft:     "bg-[#cbd5e1]",
  active:    "bg-emerald-500",
  paused:    "bg-amber-500",
  completed: "bg-[#5e51a8]",
  archived:  "bg-[#cbd5e1]",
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
  const [confirmDelete, setConfirmDelete] = useState(false)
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
    // Delete passa pelo modal de confirmação (o disparo real vem do onConfirm)
    if (action === "delete" && !confirmDelete) { setConfirmDelete(true); return }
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
              to="/campaigns/config"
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
        <DashboardSkeleton />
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

      {primary && (
        <ConfirmDialog
          open={confirmDelete}
          title={primary.status === "draft" ? "Delete this draft?" : "Stop and archive this campaign?"}
          description={primary.status === "draft" ? (
            <>
              This draft was never launched, so it will be removed permanently.
            </>
          ) : (
            <>
              The campaign will stop sending and move to your archive. Threads already started
              stay in your inbox, and replies keep arriving normally.
            </>
          )}
          note="This frees the slot so you can start a new campaign."
          confirmLabel={primary.status === "draft" ? "Delete draft" : "Stop and archive"}
          cancelLabel="Keep it"
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await handleAction("delete")
            setConfirmDelete(false)
          }}
        />
      )}

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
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
      <div className="grid grid-cols-3 gap-3">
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
    // Estes passos espelham, na ordem, as seções numeradas do formulário de
    // configuração. Se mudar uma, mude a outra.
    {
      icon: <Building2 size={16} />,
      title: "Pick brands",
      desc: "Choose the brands you want to reach. We show the cap your pace supports.",
    },
    {
      icon: <Repeat size={16} />,
      title: "Set follow-ups",
      desc: "How many nudges a brand gets before the campaign moves on. Optional.",
    },
    {
      icon: <Sparkles size={16} />,
      title: "Choose how it's written",
      desc: "Let AI write a unique email per brand, or send your own template to everyone.",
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
        Then hit Launch. Takes ~2 minutes — you can save as draft and finish later.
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
  // Nome do template vem resolvido do backend. Fallback pro localStorage só
  // cobre payloads antigos (campanha carregada antes do deploy do campo).
  const templateName = c.initialTemplateName ?? (() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      const tpls: any[] = Array.isArray(u.templates) ? u.templates : []
      const found = tpls.find((t) => String(t._id || t.id || "") === String(c.initialTemplateId))
      return found?.name || found?.title || null
    } catch { return null }
  })()
  const totalBrands = c.brandIds.length
  const sentCount = c.queue.filter(
    (q) => q.status === "sent" || q.status === "replied" || q.status === "completed",
  ).length
  const repliedCount = c.stats.totalReplied
  const replyRate = sentCount > 0 ? Math.round((repliedCount / sentCount) * 100) : 0
  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const cachedUser = (() => {
    try { return JSON.parse(localStorage.getItem("user") || "null") || {} }
    catch { return {} }
  })()

  return (
    <div className="mt-6 flex flex-col gap-4">
      {/* Hero card — status + ações. Sem nome: só existe uma campanha por
          conta e o nome é gerado por data, então o estado é a informação
          que importa aqui. O nome segue identificando campanhas arquivadas
          na lista de "Past campaigns". */}
      <section className="rounded-3xl border border-[#e6e8ec] bg-gradient-to-br from-white to-[#faf7ff] p-5 lg:p-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold text-[#2f2b54] flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${STATUS_DOT[c.status]}`} />
              {STATUS_HEADING[c.status]}
            </h2>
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
              to="/campaigns/config"
              className="h-10 w-10 rounded-full border border-[#e6e8ec] text-[#64748b] hover:text-[#5e51a8] hover:border-[#5e51a8]/40 hover:bg-[#f0eaff] inline-flex items-center justify-center"
              aria-label="Configure campaign"
              title="Configure campaign"
            >
              <Settings size={14} />
            </Link>
          </div>
        </div>

      </section>

      {/* Aviso de créditos de IA — com geração automática ligada, ficar sem
          crédito PAUSA a campanha. Fica logo abaixo do hero por ser a única
          coisa que pode parar os envios sem o usuário ter pedido. */}
      <AiCreditsNotice campaign={c} onUpgrade={() => setUpgradeOpen(true)} />

      {/* Stats — só os 3 números que geram decisão. Detalhes por contato
          vivem nos cards de brand abaixo. */}
      <section className="grid grid-cols-3 gap-3">
        <StatTile
          icon={<Mail size={14} />}
          label="Sent"
          value={String(c.stats.totalSent)}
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
          icon={<Building2 size={14} />}
          label="Brands"
          value={String(totalBrands)}
          accent="lavender"
        />
      </section>

      {/* Resumo da config em uma linha. O detalhe completo mora no Configure
          (⚙) e no /campaigns/schedule — aqui é só orientação rápida. */}
      <ConfigSummaryBar campaign={c} templateName={templateName} />

      {/* Brands — o conteúdo principal do hub: o que está acontecendo com cada
          contato. Cards expansíveis com timings, bloqueios e estado do ciclo. */}
      <CampaignBrandsList campaign={c} onCampaignChange={onCampaignChange} />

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
function AiCreditsNotice({ campaign: c, onUpgrade }: {
  campaign: CampaignDetail
  onUpgrade: () => void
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
              <Link
                to="/campaigns/config"
                className="h-8 px-3 rounded-full bg-white border border-red-200 text-[11px] font-bold text-red-700 hover:bg-red-100 inline-flex items-center gap-1.5"
              >
                <Sparkles size={11} /> Turn off AI and resume with my template
              </Link>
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
// ConfigSummaryBar — toda a configuração da campanha resumida numa linha.
// Substituiu os 4 cards de config: o detalhe completo já vive no Configure
// (⚙) e em /campaigns/schedule, então repetir aqui era ruído.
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

function ConfigSummaryBar({ campaign: c, templateName }: {
  campaign: CampaignDetail
  templateName: string | null
}) {
  const fuCount = c.followup?.enabled
    ? (c.followup.templateIds || []).filter(Boolean).length
    : 0
  const aiOn = !!c.aiGeneration?.enabled
  const bits: string[] = [
    `${c.schedule.contactsPerWeek}/week`,
    formatSendDays(c.schedule.sendDays),
    `${formatHour12(c.schedule.sendHourStart)}–${formatHour12(c.schedule.sendHourEnd)}`,
    fuCount > 0 ? `${fuCount} follow-up${fuCount === 1 ? "" : "s"}` : "No follow-ups",
  ]
  // Com IA ligada o template não é o que sai — é só fallback dos follow-ups.
  if (!aiOn && templateName) bits.push(templateName)

  return (
    <section className="rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
      <div className="flex items-center gap-2 min-w-0 text-xs text-[#64748b]">
        <Settings size={13} className="text-[#98a2b3] shrink-0" />
        {aiOn && (
          <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]">
            <Sparkles size={9} /> AI writes each email
          </span>
        )}
        <span className="truncate">
          {bits.map((b, i) => (
            <span key={b + i}>
              {i > 0 && <span className="text-[#cbd5e1] mx-1.5">·</span>}
              <span className={i === 0 ? "font-bold text-[#2f2b54]" : ""}>{b}</span>
            </span>
          ))}
        </span>
      </div>
      <Link
        to="/campaigns/schedule"
        className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#5e51a8] hover:text-[#bf2d99] transition-colors"
      >
        <Calendar size={12} /> Full schedule
      </Link>
    </section>
  )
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

// "3 days ago" / "yesterday" / "2h ago"
function relPast(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null
  const diff = now - new Date(iso).getTime()
  if (Number.isNaN(diff) || diff < 0) return null
  const days = Math.floor(diff / MS_DAY)
  if (days >= 2) return `${days} days ago`
  if (days === 1) return "yesterday"
  const hours = Math.floor(diff / 3_600_000)
  if (hours >= 1) return `${hours}h ago`
  return "just now"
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

  const totalContacts = c.brandIds.reduce(
    (sum, id) => sum + (emailsByBrand.get(id)?.length || 0),
    0,
  )

  // Ordena brands por urgência: quem precisa de atenção primeiro.
  //  1. respondeu (a vitória — usuário deve agir no inbox)
  //  2. follow-up mais próximo de sair
  //  3. resto (pending, sem data)
  const orderedIds = useMemo(() => {
    const rank = (id: string) => {
      const states = Object.values(c.contactState?.[id] || {})
      if (states.some((s) => s.state === "replied")) return 0
      const nexts = states
        .map((s) => (s.nextFollowupAt ? new Date(s.nextFollowupAt).getTime() : Infinity))
        .filter((n) => Number.isFinite(n))
      return nexts.length > 0 ? 1 : 2
    }
    const nextAt = (id: string) => {
      const states = Object.values(c.contactState?.[id] || {})
      const nexts = states
        .map((s) => (s.nextFollowupAt ? new Date(s.nextFollowupAt).getTime() : Infinity))
      return Math.min(...nexts, Infinity)
    }
    return [...c.brandIds].sort((a, b) => {
      const ra = rank(a), rb = rank(b)
      if (ra !== rb) return ra - rb
      return nextAt(a) - nextAt(b)
    })
  }, [c.brandIds, c.contactState])

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <Building2 size={14} className="text-[#5e51a8]" />
          <span className="text-xs font-bold text-[#2f2b54]">Campaign brands</span>
          <span className="text-[10px] font-bold text-[#cbd5e1] tabular-nums">
            {c.brandIds.length} · {totalContacts} contact{totalContacts === 1 ? "" : "s"}
          </span>
        </div>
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
      </div>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-2xl border border-[#e6e8ec] bg-white p-4 animate-pulse">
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
      ) : c.brandIds.length === 0 ? (
        <p className="text-xs text-[#98a2b3] italic text-center py-8 rounded-2xl border border-dashed border-[#e6e8ec]">
          No brands selected.
        </p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
          {orderedIds.map((id) => (
            <BrandCard
              key={id}
              brandId={id}
              brand={brands[id]}
              emails={emailsByBrand.get(id) || []}
              states={c.contactState?.[id] || {}}
              cycleByEmail={c.cycleByEmail?.[id] || {}}
            />
          ))}
        </div>
      )}

      {swapOpen && (
        <SwapRepliedModal
          campaign={c}
          onClose={() => setSwapOpen(false)}
          onSwapped={(next) => {
            onCampaignChange?.(next)
          }}
        />
      )}
    </section>
  )
}

// ============================================================
// BrandCard — card expansível com o estado completo de uma brand na campanha.
//
// Fechado: quem é, em que pé está, e o que acontece a seguir.
// Aberto:  cada contato com seus timings — próximo follow-up, bloqueio
//          anti-spam (3 meses pós-resposta), cooldown de ciclo e atalho
//          pra thread no inbox.
// ============================================================
type BrandRollup = {
  tone: "replied" | "sent" | "pending"
  label: string
  nextAt: string | null
  nextKind: "followup" | "opened-no-reply" | null
  blockedUntil: string | null
  unread: number
}

function rollupBrand(emails: string[], states: Record<string, ContactState>): BrandRollup {
  const list = emails.map((em) => states[em.toLowerCase()]).filter(Boolean) as ContactState[]
  const replied = list.filter((s) => s.state === "replied")
  const sent = list.filter((s) => s.state === "sent")
  const unread = list.reduce((sum, s) => sum + (s.unreadCount || 0), 0)

  // Próximo follow-up = o mais cedo entre os contatos ativos
  let nextAt: string | null = null
  let nextKind: BrandRollup["nextKind"] = null
  for (const s of sent) {
    if (!s.nextFollowupAt) continue
    if (!nextAt || new Date(s.nextFollowupAt) < new Date(nextAt)) {
      nextAt = s.nextFollowupAt
      nextKind = s.nextFollowupKind ?? "followup"
    }
  }

  // Bloqueio a exibir = o mais longo dos anti-spam ativos (só quando não há
  // nada agendado — senão a informação útil é o próximo envio, não o bloqueio)
  let blockedUntil: string | null = null
  if (!nextAt) {
    for (const s of [...replied, ...sent]) {
      if (!s.blockedUntil) continue
      if (new Date(s.blockedUntil).getTime() <= Date.now()) continue
      if (!blockedUntil || new Date(s.blockedUntil) > new Date(blockedUntil)) {
        blockedUntil = s.blockedUntil
      }
    }
  }

  if (replied.length > 0) {
    return {
      tone: "replied",
      label: replied.length === list.length && list.length > 1
        ? "All replied"
        : `${replied.length} replied`,
      nextAt, nextKind, blockedUntil, unread,
    }
  }
  if (sent.length > 0) {
    return { tone: "sent", label: "In progress", nextAt, nextKind, blockedUntil, unread }
  }
  return { tone: "pending", label: "Queued", nextAt: null, nextKind: null, blockedUntil: null, unread }
}

const TONE: Record<BrandRollup["tone"], { pill: string; dot: string }> = {
  replied: { pill: "bg-[#fdf2fa] text-[#bf2d99] border-[#fbd0e8]", dot: "bg-[#bf2d99]" },
  sent:    { pill: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500" },
  pending: { pill: "bg-[#f7f3ff] text-[#5e51a8] border-[#e9e3ff]", dot: "bg-[#a99fe0]" },
}

function BrandCard({ brandId, brand, emails, states, cycleByEmail }: {
  brandId: string
  brand: Brand | null | undefined
  emails: string[]
  states: Record<string, ContactState>
  cycleByEmail: Record<string, number>
}) {
  const [open, setOpen] = useState(false)
  const name = brand?.name || `Brand ${brandId.slice(-6)}`
  const imgUrl = brand?.imageUrl ? toPublicUrl(brand.imageUrl) : null
  const roll = rollupBrand(emails, states)
  const tone = TONE[roll.tone]

  return (
    <div className={`rounded-2xl border bg-white transition-colors ${
      open ? "border-[#5e51a8]/40" : "border-[#e6e8ec] hover:border-[#5e51a8]/25"
    }`}>
      {/* ===== Cabeçalho (sempre visível) ===== */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full text-left px-4 py-3.5 flex items-start gap-3"
      >
        <div className={`w-9 h-9 rounded-full shrink-0 overflow-hidden flex items-center justify-center ${
          imgUrl ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(name)}`
        }`}>
          {imgUrl ? (
            <img src={imgUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <span className="text-white text-xs font-bold">{initialOf(name)}</span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[#2f2b54] truncate">{name}</span>
            {roll.unread > 0 && (
              <span className="shrink-0 text-[9px] font-bold text-white bg-[#bf2d99] rounded-full px-1.5 py-0.5">
                {roll.unread} new
              </span>
            )}
          </div>

          {/* Linha de estado — o "o que está acontecendo" em uma frase */}
          <div className="mt-1 flex items-center gap-2 flex-wrap">
            <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 border inline-flex items-center gap-1 ${tone.pill}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${tone.dot}`} />
              {roll.label}
            </span>
            <span className="text-[10px] text-[#98a2b3] tabular-nums inline-flex items-center gap-1">
              <Mail size={9} /> {emails.length}
            </span>
          </div>

          {/* Próxima ação — a informação mais acionável do card */}
          {roll.nextAt ? (
            <div className="mt-1.5 text-[11px] text-[#64748b] inline-flex items-center gap-1.5">
              <Clock size={11} className="text-[#5e51a8]" />
              {roll.nextKind === "opened-no-reply" ? "Opened · no reply ping" : "Next follow-up"}
              <strong className="text-[#2f2b54]">{relFuture(roll.nextAt)}</strong>
            </div>
          ) : roll.blockedUntil ? (
            <div className="mt-1.5 text-[11px] text-[#98a2b3] inline-flex items-center gap-1.5">
              <Ban size={11} />
              Paused until <strong className="text-[#64748b]">{fmtDate(roll.blockedUntil)}</strong>
            </div>
          ) : (
            <div className="mt-1.5 text-[11px] text-[#98a2b3] inline-flex items-center gap-1.5">
              <Clock size={11} />
              Waiting for its turn in the queue
            </div>
          )}
        </div>

        <ChevronDown
          size={16}
          className={`shrink-0 mt-0.5 text-[#98a2b3] transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {/* ===== Detalhe por contato (expandido) ===== */}
      {open && (
        <div className="border-t border-[#f0f2f6] px-4 py-3 flex flex-col gap-2.5">
          {emails.length === 0 && (
            <p className="text-[11px] text-[#98a2b3] italic">No contacts selected for this brand.</p>
          )}
          {emails.map((em) => (
            <ContactRow
              key={em}
              email={em}
              state={states[em.toLowerCase()]}
              cycle={cycleByEmail[em.toLowerCase()] || 0}
            />
          ))}

          {brand?.stats && (brand.stats.conversationCount || 0) >= 3 && (
            <div className="pt-2 mt-0.5 border-t border-dashed border-[#f0f2f6] text-[10px] text-[#98a2b3]">
              Lifetime with this brand:{" "}
              <strong className="text-[#64748b] tabular-nums">
                {brand.stats.replyCount || 0}/{brand.stats.conversationCount} replies
              </strong>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ============================================================
// ContactRow — um email da brand com seu estado e timings completos.
// ============================================================
function ContactRow({ email, state, cycle }: {
  email: string
  state: ContactState | undefined
  cycle: number
}) {
  // Sem entrada no contactState = nunca recebeu envio → pending do ciclo 1
  const s: ContactState = state || {
    state: "pending", cycle, conversationId: null, lastMessageAt: null,
    unreadCount: 0, repliedAt: null, nextFollowupAt: null,
    followupIndex: 0, followupMax: 0, blockedUntil: null, blockReason: null,
  }
  const isReplied = s.state === "replied"
  const isSent = s.state === "sent"
  const cycleNumber = isReplied || isSent ? (s.cycle || cycle) : (s.cycle || cycle) + 1

  const pillCls = isReplied
    ? "text-[#bf2d99] bg-[#fdf2fa] border-[#fbd0e8]"
    : isSent
      ? "text-emerald-700 bg-emerald-50 border-emerald-200"
      : "text-[#5e51a8] bg-[#f7f3ff] border-[#e9e3ff]"

  const blockActive = !!s.blockedUntil && new Date(s.blockedUntil).getTime() > Date.now()

  return (
    <div className="rounded-xl bg-[#fafbfc] border border-[#f0f2f6] px-3 py-2.5">
      <div className="flex items-center gap-2 flex-wrap">
        <span className={`text-[10px] font-medium border rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 ${pillCls}`}>
          {isReplied && <span aria-hidden>↩</span>}
          {isSent && <span aria-hidden>✓</span>}
          {maskEmail(email)}
        </span>
        <span className="text-[9px] font-bold text-[#98a2b3] uppercase tracking-wider">
          Cycle {cycleNumber}
        </span>
        {s.conversationId && (
          <Link
            to={`/inbox?conv=${s.conversationId}`}
            className="ml-auto text-[10px] font-bold text-[#5e51a8] hover:text-[#bf2d99] inline-flex items-center gap-1 transition-colors"
          >
            <Inbox size={10} /> Open thread
          </Link>
        )}
      </div>

      {/* Fatos do contato — só renderiza as linhas que têm dado real */}
      <div className="mt-2 flex flex-col gap-1 text-[11px]">
        {isReplied && s.repliedAt && (
          <Fact
            icon={<CheckCircle2 size={10} className="text-[#bf2d99]" />}
            label="Replied"
            value={relPast(s.repliedAt) || fmtDate(s.repliedAt)}
            strong
          />
        )}

        {isSent && s.followupMax > 0 && (
          <Fact
            icon={<Repeat size={10} className="text-[#5e51a8]" />}
            label="Follow-ups"
            value={`${s.followupIndex} of ${s.followupMax} sent`}
          />
        )}

        {s.nextFollowupAt && (
          <Fact
            icon={<Clock size={10} className="text-[#5e51a8]" />}
            label={s.nextFollowupKind === "opened-no-reply" ? "Opened · no reply ping" : "Next follow-up"}
            value={`${relFuture(s.nextFollowupAt)} · ${fmtDate(s.nextFollowupAt)}`}
            strong
          />
        )}

        {s.lastMessageAt && (
          <Fact
            icon={<Mail size={10} className="text-[#98a2b3]" />}
            label="Last activity"
            value={relPast(s.lastMessageAt) || fmtDate(s.lastMessageAt)}
          />
        )}

        {/* Bloqueio — a regra anti-spam explicada, não só a data */}
        {blockActive && (
          <div className={`mt-0.5 rounded-lg px-2 py-1.5 flex items-start gap-1.5 ${
            s.blockReason === "replied"
              ? "bg-[#fdf2fa] border border-[#fbd0e8]"
              : "bg-[#f8f9fb] border border-[#eef0f4]"
          }`}>
            <Ban size={10} className={`shrink-0 mt-0.5 ${
              s.blockReason === "replied" ? "text-[#bf2d99]" : "text-[#98a2b3]"
            }`} />
            <span className="text-[10px] text-[#64748b] leading-relaxed">
              {s.blockReason === "replied" ? (
                <>
                  <strong className="text-[#bf2d99]">Anti-spam hold</strong> — this contact
                  replied, so no new sends for 3 months. Frees up{" "}
                  <strong className="text-[#2f2b54]">{fmtDate(s.blockedUntil)}</strong>.
                </>
              ) : (
                <>
                  <strong className="text-[#64748b]">Cycle cooldown</strong> — next attempt
                  opens <strong className="text-[#2f2b54]">{fmtDate(s.blockedUntil)}</strong>.
                </>
              )}
            </span>
          </div>
        )}

        {s.state === "pending" && (
          <Fact
            icon={<Clock size={10} className="text-[#98a2b3]" />}
            label="Status"
            value="Not contacted yet"
          />
        )}
      </div>
    </div>
  )
}

function Fact({ icon, label, value, strong }: {
  icon: React.ReactNode
  label: string
  value: string
  strong?: boolean
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="shrink-0">{icon}</span>
      <span className="text-[#98a2b3]">{label}</span>
      <span className={strong ? "font-bold text-[#2f2b54] ml-auto" : "text-[#64748b] ml-auto"}>
        {value}
      </span>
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
