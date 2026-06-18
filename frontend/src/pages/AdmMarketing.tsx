import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Megaphone, Mail, Plus, Send, Clock, CheckCircle2, X, Trash2, Edit3,
  Play, Pause, RefreshCw, Users, AlertCircle, Calendar, ChevronDown,
  MousePointerClick, ExternalLink, BarChart3, Globe, RotateCcw,
} from "lucide-react"
import Portal from "../components/Portal"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import Toast from "../components/Toast"
import {
  isAdmin,
  listMarketingCampaigns, createMarketingCampaign, updateMarketingCampaign,
  sendMarketingCampaign, deleteMarketingCampaign, cancelMarketingCampaign, restoreMarketingCampaign, previewMarketingRecipients,
  getMarketingCampaign, getEmailTrigger,
  listEmailTriggers, createEmailTrigger, updateEmailTrigger,
  deleteEmailTrigger, runEmailTrigger,
  listMarketingTemplates, createMarketingTemplate, updateMarketingTemplate, deleteMarketingTemplate,
  aiGenerateMarketingTemplate,
  listMarketingSendsLog, getMarketingStats,
  listCampaignSends, listTriggerSends,
  type MarketingCampaign, type EmailTrigger, type MarketingRecipientFilter, type EmailTriggerCondition,
  type MarketingTemplate, type MarketingCampaignDetail, type EmailTriggerDetail, type MarketingSendRow,
  type MarketingSendLogRow, type MarketingSendsLogFilter,
  type MarketingDetailSendsResponse,
  type MarketingStatsResponse,
  type PlanName,
} from "../lib/api"
import { Eye, FileCode, Sparkles } from "lucide-react"

const PLAN_OPTIONS: PlanName[] = ["free", "pro", "plus", "max"]

type Tab = "overview" | "campaigns" | "triggers" | "templates"

export default function AdmMarketing() {
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>("overview")
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([])
  const [triggers, setTriggers] = useState<EmailTrigger[]>([])
  const [templates, setTemplates] = useState<MarketingTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [editingCampaign, setEditingCampaign] = useState<MarketingCampaign | null>(null)
  const [campaignModalOpen, setCampaignModalOpen] = useState(false)
  const [editingTrigger, setEditingTrigger] = useState<EmailTrigger | null>(null)
  const [triggerModalOpen, setTriggerModalOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<MarketingTemplate | null>(null)
  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [detailCampaignId, setDetailCampaignId] = useState<string | null>(null)
  const [detailTriggerId, setDetailTriggerId] = useState<string | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  // Confirm dialog — centralizado pra Toast estilo, em vez de window.confirm().
  // null = fechado; objeto = aberto com config. onConfirm é async.
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogProps | null>(null)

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
      const [c, t, tmpl] = await Promise.all([
        listMarketingCampaigns(),
        listEmailTriggers(),
        listMarketingTemplates(),
      ])
      setCampaigns(c)
      setTriggers(t)
      setTemplates(tmpl)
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
  function openNewTemplate() {
    setEditingTemplate(null)
    setTemplateModalOpen(true)
  }
  function openEditTemplate(t: MarketingTemplate) {
    setEditingTemplate(t)
    setTemplateModalOpen(true)
  }
  // Wrapper que serve como Promise pra try/catch dos handlers. Resolve uma vez
  // só quando o user clica Confirm ou fecha. Centraliza a abertura do diálogo.
  function askConfirm(opts: Omit<ConfirmDialogProps, "onConfirm" | "onClose">): Promise<boolean> {
    return new Promise((resolve) => {
      setConfirmDlg({
        ...opts,
        onConfirm: async () => { setConfirmDlg(null); resolve(true) },
        onClose:   ()      => { setConfirmDlg(null); resolve(false) },
      })
    })
  }

  async function handleDeleteTemplate(id: string, name?: string) {
    const ok = await askConfirm({
      tone: "danger",
      icon: "trash",
      title: "Delete template?",
      message: name
        ? <>The template <strong className="text-[#2f2b54]">{name}</strong> will be permanently removed. Broadcasts and triggers that already used it keep their copy of the HTML.</>
        : "This template will be permanently removed.",
      confirmLabel: "Delete",
    })
    if (!ok) return
    try {
      await deleteMarketingTemplate(id)
      setToast({ type: "success", message: "Deleted" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  async function handleDeleteCampaign(c: MarketingCampaign) {
    const isSent = c.status === "sent"
    const ok = await askConfirm({
      tone: "danger",
      icon: "trash",
      title: isSent ? "Delete sent campaign?" : "Delete campaign?",
      message: isSent ? (
        <>
          <strong className="text-[#2f2b54]">{c.name}</strong> will be permanently removed.{" "}
          <span className="text-red-600 font-semibold">All send, open and click history for this campaign will also be deleted.</span> This can't be undone.
        </>
      ) : c.status === "canceled" ? (
        <><strong className="text-[#2f2b54]">{c.name}</strong> is already canceled — this removes it from the list entirely.</>
      ) : (
        <><strong className="text-[#2f2b54]">{c.name}</strong> will be permanently removed.</>
      ),
      confirmLabel: "Delete permanently",
    })
    if (!ok) return
    try {
      await deleteMarketingCampaign(c.id)
      setToast({ type: "success", message: "Deleted" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  async function handleRestoreCampaign(c: MarketingCampaign) {
    const ok = await askConfirm({
      tone: "primary",
      icon: "alert",
      title: "Restore campaign?",
      message: <><strong className="text-[#2f2b54]">{c.name}</strong> will go back to <em>draft</em> — or <em>scheduled</em> if it had a future date. You can edit it before sending.</>,
      confirmLabel: "Restore",
    })
    if (!ok) return
    try {
      await restoreMarketingCampaign(c.id)
      setToast({ type: "success", message: "Restored" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }
  async function handleCancelCampaign(c: MarketingCampaign) {
    const ok = await askConfirm({
      tone: "warning",
      icon: "pause",
      title: "Cancel campaign?",
      message: <><strong className="text-[#2f2b54]">{c.name}</strong> won't be sent — but stays in the list as <em>canceled</em> for history. You can delete it for good anytime.</>,
      confirmLabel: "Cancel campaign",
      cancelLabel: "Keep it",
    })
    if (!ok) return
    try {
      await cancelMarketingCampaign(c.id)
      setToast({ type: "success", message: "Canceled" })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  async function handleSendNow(id: string) {
    const c = campaigns.find(x => x.id === id)
    const ok = await askConfirm({
      tone: "primary",
      icon: "send",
      title: "Send now?",
      message: c
        ? <>Dispatch <strong className="text-[#2f2b54]">{c.name}</strong> right now to all matching recipients. Opt-outs and previously-sent users are automatically skipped.</>
        : "Dispatch this broadcast immediately to all matching recipients.",
      confirmLabel: "Send now",
    })
    if (!ok) return
    try {
      await sendMarketingCampaign(id)
      setToast({ type: "info", message: "Dispatching — will reflect in stats in a moment" })
      setTimeout(refresh, 2500)
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  async function handleDeleteTrigger(id: string, name?: string) {
    const ok = await askConfirm({
      tone: "danger",
      icon: "trash",
      title: "Delete trigger?",
      message: name
        ? <><strong className="text-[#2f2b54]">{name}</strong> and all its send history will be permanently removed. This can't be undone.</>
        : "This trigger and all its send history will be permanently removed.",
      confirmLabel: "Delete",
    })
    if (!ok) return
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
  async function handleRunTrigger(id: string, name?: string) {
    const ok = await askConfirm({
      tone: "primary",
      icon: "send",
      title: "Run trigger now?",
      message: name
        ? <>Fire <strong className="text-[#2f2b54]">{name}</strong> against all matching users right now. Users who already received it are automatically skipped.</>
        : "Fire this trigger against all matching users right now. Users who already received it are automatically skipped.",
      confirmLabel: "Run now",
    })
    if (!ok) return
    try {
      const r = await runEmailTrigger(id)
      setToast({ type: "success", message: `Sent ${r.sent}, skipped ${r.skipped}, failed ${r.failed}` })
      refresh()
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed" })
    }
  }

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />

      <div className="w-full py-8">
        <header className="flex items-start justify-between gap-3 mb-6">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-bold text-[#2f2b54] flex items-center gap-2.5">
              <Megaphone size={20} className="text-[#5e51a8] shrink-0 sm:hidden" />
              <Megaphone size={22} className="text-[#5e51a8] shrink-0 hidden sm:inline" />
              Email Marketing
            </h1>
            <p className="text-xs text-[#64748b] mt-1">
              Broadcasts to users + auto-triggers. All emails respect opt-out & include an unsubscribe link.
            </p>
          </div>
          {/* Refresh: ícone-only em mobile (compacto), com label em desktop.
              Mantém posição visível no topo direito em todos os tamanhos. */}
          <button
            onClick={refresh}
            disabled={loading}
            title="Refresh"
            className="shrink-0 inline-flex items-center justify-center gap-1.5 h-10 w-10 sm:w-auto sm:px-4 rounded-full border border-[#e6e8ec] bg-white text-xs font-bold text-[#64748b] hover:border-[#5e51a8]/40 hover:text-[#5e51a8] transition disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </header>

        {/* Back link aparece só quando admin sai do overview — único caminho
            de volta agora que removemos o pill selector. */}
        {tab !== "overview" && (
          <button
            type="button"
            onClick={() => setTab("overview")}
            className="inline-flex items-center gap-1.5 mb-4 text-xs font-bold text-[#5e51a8] hover:text-[#bf2d99] transition"
          >
            <ChevronDown size={12} className="rotate-90" /> Back to overview
          </button>
        )}

        {tab === "overview" && (
          <OverviewTab
            campaigns={campaigns}
            triggers={triggers}
            templates={templates}
            loading={loading}
            onGoTo={(t) => setTab(t)}
            onViewCampaignDetail={(id) => setDetailCampaignId(id)}
            onViewTriggerDetail={(id) => setDetailTriggerId(id)}
            onOpenLog={() => setLogOpen(true)}
          />
        )}

        {tab === "campaigns" && (
          <CampaignsTab
            campaigns={campaigns}
            loading={loading}
            onNew={openNewCampaign}
            onEdit={openEditCampaign}
            onDelete={handleDeleteCampaign}
            onCancel={handleCancelCampaign}
            onRestore={handleRestoreCampaign}
            onSendNow={handleSendNow}
            onViewDetail={(id) => setDetailCampaignId(id)}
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
            onViewDetail={(id) => setDetailTriggerId(id)}
          />
        )}

        {tab === "templates" && (
          <TemplatesTab
            templates={templates}
            loading={loading}
            onNew={openNewTemplate}
            onEdit={openEditTemplate}
            onDelete={handleDeleteTemplate}
          />
        )}
      </div>

      {campaignModalOpen && (
        <CampaignModal
          campaign={editingCampaign}
          templates={templates}
          onClose={() => setCampaignModalOpen(false)}
          onSaved={() => { setCampaignModalOpen(false); refresh() }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {triggerModalOpen && (
        <TriggerModal
          trigger={editingTrigger}
          templates={templates}
          onClose={() => setTriggerModalOpen(false)}
          onSaved={() => { setTriggerModalOpen(false); refresh() }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {templateModalOpen && (
        <TemplateModal
          template={editingTemplate}
          onClose={() => setTemplateModalOpen(false)}
          onSaved={() => { setTemplateModalOpen(false); refresh() }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {detailCampaignId && (
        <CampaignDetailModal
          campaignId={detailCampaignId}
          onClose={() => setDetailCampaignId(null)}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {detailTriggerId && (
        <TriggerDetailModal
          triggerId={detailTriggerId}
          onClose={() => setDetailTriggerId(null)}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {logOpen && (
        <MarketingLogModal
          onClose={() => setLogOpen(false)}
          onViewCampaign={(id) => { setLogOpen(false); setDetailCampaignId(id) }}
          onViewTrigger={(id) => { setLogOpen(false); setDetailTriggerId(id) }}
          onError={(msg) => setToast({ type: "error", message: msg })}
        />
      )}

      {confirmDlg && <ConfirmDialog {...confirmDlg} />}
    </main>
  )
}

// ============================================================
// CAMPAIGNS TAB
// ============================================================
// ============================================================
// OVERVIEW TAB — dashboard agregado de todo email marketing.
// Computa stats a partir das listas já carregadas (sem novo endpoint).
// ============================================================
function OverviewTab({ campaigns, triggers, templates, loading, onGoTo, onViewCampaignDetail, onViewTriggerDetail, onOpenLog }: {
  campaigns: MarketingCampaign[]
  triggers: EmailTrigger[]
  templates: MarketingTemplate[]
  loading: boolean
  onGoTo: (t: Tab) => void
  onViewCampaignDetail: (id: string) => void
  onViewTriggerDetail: (id: string) => void
  onOpenLog: () => void
}) {
  // ===== Filtros do nível da página (afetam KPIs, Insights e Latest activity).
  // Lifting state cá no topo permite ter UMA request agregada (`stats`) que
  // alimenta vários blocos sem refetch redundante.
  // Date range: ISO "YYYY-MM-DD" strings (sem tempo, comparado em UTC). Default
  // = últimos 30 dias. Year quick-buttons setam YYYY-01-01 → YYYY-12-31. =====
  const [since, setSince]   = useState<string>(dateNDaysAgoISO(30))
  const [until, setUntil]   = useState<string>(todayISO())
  const [source, setSource] = useState<"all" | "campaign" | "trigger">("all")
  const [stats, setStats]         = useState<MarketingStatsResponse | null>(null)
  const [statsInitial, setStatsInitial] = useState(true)
  const [statsRefreshing, setStatsRefreshing] = useState(false)
  const [statsErr, setStatsErr]   = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setStatsErr(null)
    if (stats) setStatsRefreshing(true)
    getMarketingStats({ since, until, source: source === "all" ? undefined : source })
      .then((d) => { if (alive) setStats(d) })
      .catch((e) => alive && setStatsErr(e?.message || "Failed to load stats"))
      .finally(() => {
        if (!alive) return
        setStatsInitial(false)
        setStatsRefreshing(false)
      })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [since, until, source])

  // Anos pra quick filter — atual + 2 anteriores (suficiente pra maioria;
  // user pode usar custom date pra ir mais longe). NÃO mostra ano sem dados
  // porque é só atalho UX, não restrição de data.
  const yearNow   = new Date().getUTCFullYear()
  const yearItems = [yearNow, yearNow - 1, yearNow - 2]

  // Stats agregadas pelos dados das listas — usadas só nos NavCards (Jump-to),
  // que mostram CONTAGENS ABSOLUTAS (não filtradas por tempo).
  const broadcasts = {
    total:    campaigns.length,
    active:   campaigns.filter(c => c.status === "scheduled" || c.status === "sending").length,
    drafts:   campaigns.filter(c => c.status === "draft").length,
  }
  const trigStats = {
    total:    triggers.length,
    active:   triggers.filter(t => t.isActive).length,
  }

  // KPI values vêm de `stats.totals` (já agregado e filtrado pelo backend).
  // Quando stats ainda não chegou na primeira render, mostra 0 (não pisca).
  const kpiTotals = stats?.totals || { sent: 0, opened: 0, clicked: 0, bounced: 0, unsub: 0, openRate: 0, clickRate: 0 }

  // Próximas 3 scheduled (asc por scheduledAt; user_local: usa scheduledLocalDate como proxy)
  const upcoming = campaigns
    .filter(c => c.status === "scheduled")
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : (a.scheduledLocalDate ? new Date(a.scheduledLocalDate).getTime() : Infinity)
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : (b.scheduledLocalDate ? new Date(b.scheduledLocalDate).getTime() : Infinity)
      return ta - tb
    })
    .slice(0, 3)

  // 3 broadcasts mais recentes (sent first, then sending) — pro feed de atividade
  const recentSent = campaigns
    .filter(c => c.status === "sent" || c.status === "sending")
    .sort((a, b) => new Date(b.sentAt || b.updatedAt).getTime() - new Date(a.sentAt || a.updatedAt).getTime())
    .slice(0, 3)

  // 3 triggers que mais dispararam (sorted por lastRunAt desc, filtrando os q nunca rodaram)
  const recentTriggers = triggers
    .filter(t => t.stats?.lastRunAt)
    .sort((a, b) => new Date(b.stats!.lastRunAt!).getTime() - new Date(a.stats!.lastRunAt!).getTime())
    .slice(0, 3)

  if (loading && campaigns.length === 0 && triggers.length === 0) {
    return <p className="text-sm text-[#64748b] py-10 text-center">Loading…</p>
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ===== Filtros do nível da página =====
            Combina 3 quick-presets (dias, anos, all-time) + custom range + source.
            Active state é derivado comparando since/until com o que cada quick gera. */}
      {/* ===== Filtros do nível da página =====
            Mobile: 2 linhas — (1) scroll horizontal de chips de quick presets,
            (2) datas + source na mesma linha. Sem labels nem separadores.
            Desktop (lg+): tudo numa linha à direita com separadores. */}
      <section className="flex flex-col lg:flex-row lg:items-center lg:justify-end gap-2">
        {/* Linha 1 (mobile) / parte central da linha (desktop): chips de presets
            em scroll horizontal. `-mx-4 px-4` desktop reverte pra não ter margem
            negativa. Em mobile a margem negativa "fura" o padding do container
            pra os chips poderem encostar nas bordas durante o scroll. */}
        <div className="flex items-center gap-1.5 overflow-x-auto -mx-4 px-4 lg:m-0 lg:p-0 lg:overflow-visible">
          {statsRefreshing && (
            <RefreshCw size={11} className="animate-spin text-[#5e51a8] shrink-0 mr-1" />
          )}
          {[7, 30, 90].map((n) => {
            const presetSince = dateNDaysAgoISO(n)
            const presetUntil = todayISO()
            const active = since === presetSince && until === presetUntil
            return (
              <button
                key={n}
                onClick={() => { setSince(presetSince); setUntil(presetUntil) }}
                className={`shrink-0 px-3 h-7 rounded-full text-[10px] font-bold transition ${
                  active
                    ? "bg-[#2f2b54] text-white"
                    : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"
                }`}
              >
                {n}d
              </button>
            )
          })}
          <span className="shrink-0 w-px h-5 bg-[#e6e8ec] mx-1" />
          {yearItems.map((y) => {
            const yStart = `${y}-01-01`
            const yEnd   = y === yearNow ? todayISO() : `${y}-12-31`
            const active = since === yStart && until === yEnd
            return (
              <button
                key={y}
                onClick={() => { setSince(yStart); setUntil(yEnd) }}
                className={`shrink-0 px-3 h-7 rounded-full text-[10px] font-bold transition ${
                  active
                    ? "bg-[#2f2b54] text-white"
                    : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"
                }`}
              >
                {y}
              </button>
            )
          })}
        </div>

        <span className="hidden lg:inline-block w-px h-5 bg-[#e6e8ec] mx-1" />

        {/* Linha 2 (mobile): inputs de data + source. Em desktop entra na mesma linha. */}
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={since}
            max={until}
            onChange={(e) => setSince(e.target.value)}
            className="flex-1 lg:flex-initial lg:w-[148px] min-w-0 h-8 px-2.5 rounded-full border border-[#e6e8ec] bg-white text-[11px] font-semibold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] transition"
            title="From date"
          />
          <span className="text-[10px] text-[#98a2b3] shrink-0">→</span>
          <input
            type="date"
            value={until}
            min={since}
            max={todayISO()}
            onChange={(e) => setUntil(e.target.value)}
            className="flex-1 lg:flex-initial lg:w-[148px] min-w-0 h-8 px-2.5 rounded-full border border-[#e6e8ec] bg-white text-[11px] font-semibold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] transition"
            title="To date"
          />
          <span className="hidden lg:inline-block w-px h-5 bg-[#e6e8ec] mx-1" />
          {/* Source filter compacto: dropdown em mobile (eats menos espaço),
              pill em desktop. */}
          <select
            value={source}
            onChange={(e) => setSource(e.target.value as any)}
            className="lg:hidden shrink-0 h-8 px-2.5 pr-7 rounded-full border border-[#e6e8ec] bg-white text-[11px] font-bold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] transition appearance-none bg-no-repeat bg-[right_0.5rem_center]"
            style={{ backgroundImage: `url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")` }}
          >
            <option value="all">All</option>
            <option value="campaign">Broadcasts</option>
            <option value="trigger">Triggers</option>
          </select>
          <div className="hidden lg:flex">
            <FilterPill options={[
              { v: "all",      l: "all" },
              { v: "campaign", l: "broadcasts" },
              { v: "trigger",  l: "triggers" },
            ]} value={source} onChange={(v) => setSource(v as any)} />
          </div>
        </div>
      </section>

      {/* ===== KPIs filtrados pelo range/source — dados de stats.totals ===== */}
      <section>
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">
          Performance — {formatRangeLabel(since, until)} {source !== "all" && `· ${source === "campaign" ? "broadcasts" : "triggers"} only`}
        </h2>
        <div className={`grid grid-cols-2 sm:grid-cols-4 gap-3 transition-opacity duration-200 ${statsRefreshing ? "opacity-60" : "opacity-100"}`}>
          <KpiCard label="Emails sent"   value={kpiTotals.sent}    icon={<Send size={14} />}              tone="emerald" />
          <KpiCard label="Opened"        value={kpiTotals.opened}  sub={kpiTotals.sent ? `${kpiTotals.openRate}% rate` : undefined} icon={<Eye size={14} />}      tone="purple" />
          <KpiCard label="Clicked"       value={kpiTotals.clicked} sub={kpiTotals.sent ? `${kpiTotals.clickRate}% rate` : undefined} icon={<MousePointerClick size={14} />} tone="pink" />
          <KpiCard label="Bounced"       value={kpiTotals.bounced} icon={<AlertCircle size={14} />} tone="red" />
        </div>
      </section>

      {/* ===== Cards de navegação ===== */}
      <section>
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">Jump to</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <NavCard
            title="Broadcasts"
            description="Manual newsletters, announcements, one-off blasts."
            icon={<Megaphone size={20} className="text-[#5e51a8]" />}
            primary={broadcasts.total}
            primaryLabel="total"
            secondary={broadcasts.active}
            secondaryLabel="active"
            secondaryTone={broadcasts.active > 0 ? "emerald" : "muted"}
            onClick={() => onGoTo("campaigns")}
          />
          <NavCard
            title="Triggers"
            description="Automated emails based on user behavior."
            icon={<AlertCircle size={20} className="text-[#5e51a8]" />}
            primary={trigStats.total}
            primaryLabel="total"
            secondary={trigStats.active}
            secondaryLabel="active"
            secondaryTone={trigStats.active > 0 ? "emerald" : "muted"}
            onClick={() => onGoTo("triggers")}
          />
          <NavCard
            title="Templates"
            description="Reusable subject + body for broadcasts and triggers."
            icon={<FileCode size={20} className="text-[#5e51a8]" />}
            primary={templates.length}
            primaryLabel="total"
            onClick={() => onGoTo("templates")}
          />
        </div>
      </section>

      {/* ===== Insights — charts. Compartilha o `stats` carregado no topo
                (uma única request) e respeita o filtro de página. =====            */}
      <StatsBlock
        rangeLabel={formatRangeLabel(since, until)}
        stats={stats}
        initialLoading={statsInitial}
        refreshing={statsRefreshing}
        err={statsErr}
      />

      {/* ===== Latest activity (bloco grande) — últimos disparos com source +
                recipient + eventos. Aceita filtro de source pra refletir o
                escopo da página. Range não se aplica (é "latest"). */}
      <LatestActivityBlock
        source={source}
        onOpenLog={onOpenLog}
        onViewCampaign={onViewCampaignDetail}
        onViewTrigger={onViewTriggerDetail}
      />

      {/* ===== Top performers — rank por open rate, computado client-side =====
                Mostra os 5 melhores broadcasts + 5 melhores triggers em side-by-side. */}
      <TopPerformersBlock
        campaigns={campaigns}
        triggers={triggers}
        onViewCampaign={onViewCampaignDetail}
        onViewTrigger={onViewTriggerDetail}
      />

      {/* ===== Upcoming + Recent fired triggers (mantido por contexto rápido) ===== */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
            <Calendar size={11} /> Upcoming broadcasts
          </div>
          {upcoming.length === 0 ? (
            <p className="text-xs text-[#98a2b3] italic px-4 py-4 text-center">No broadcasts scheduled.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f6]">
              {upcoming.map(c => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onViewCampaignDetail(c.id)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#fafbfc] transition"
                  >
                    <div className="text-xs font-bold text-[#2f2b54] truncate">{c.name}</div>
                    <div className="text-[10px] text-amber-600 mt-0.5">{formatSchedule(c)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
            <AlertCircle size={11} /> Recently fired triggers
          </div>
          {recentTriggers.length === 0 ? (
            <p className="text-xs text-[#98a2b3] italic px-4 py-4 text-center">No triggers have fired yet.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f6]">
              {recentTriggers.map(t => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onViewTriggerDetail(t.id)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#fafbfc] transition"
                  >
                    <div className="text-xs font-bold text-[#2f2b54] truncate">{t.name}</div>
                    <div className="text-[10px] text-[#98a2b3] mt-0.5">
                      {t.stats?.totalSent || 0} sent · last run {t.stats?.lastRunAt ? new Date(t.stats.lastRunAt).toLocaleString() : "—"}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}

// ============================================================
// LATEST ACTIVITY BLOCK — 10 sends mais recentes (broadcasts + triggers).
// "View full log" abre modal com paginação. Carrega sob demanda.
// ============================================================
function LatestActivityBlock({ source, onOpenLog, onViewCampaign, onViewTrigger }: {
  source: "all" | "campaign" | "trigger"
  onOpenLog: () => void
  onViewCampaign: (id: string) => void
  onViewTrigger: (id: string) => void
}) {
  const [items, setItems] = useState<MarketingSendLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Refetch quando o filtro de source mudar. Mantém items anteriores visíveis
  // pra não dar flash — mesmo padrão stale-while-revalidate dos outros blocos.
  useEffect(() => {
    let alive = true
    if (items.length > 0) setRefreshing(true)
    listMarketingSendsLog({ limit: 10, source: source === "all" ? undefined : source })
      .then((r) => { if (alive) setItems(r.data) })
      .catch((e) => alive && setErr(e?.message || "Failed to load activity"))
      .finally(() => {
        if (!alive) return
        setLoading(false)
        setRefreshing(false)
      })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])

  return (
    <section>
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] inline-flex items-center gap-1.5">
          Latest activity
          {refreshing && <RefreshCw size={10} className="animate-spin text-[#5e51a8]" />}
        </h2>
        <button
          type="button"
          onClick={onOpenLog}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99] transition"
        >
          <FileCode size={11} /> View full log
        </button>
      </div>
      <div className={`rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden transition-opacity duration-200 ${refreshing ? "opacity-60" : "opacity-100"}`}>
        {loading ? (
          <p className="text-xs text-[#64748b] px-4 py-6 text-center">Loading…</p>
        ) : err ? (
          <p className="text-xs text-red-600 px-4 py-6 text-center">{err}</p>
        ) : items.length === 0 ? (
          <p className="text-xs text-[#98a2b3] italic px-4 py-6 text-center">No emails dispatched yet.</p>
        ) : (
          <ul className="divide-y divide-[#f0f2f6]">
            {items.map((it) => (
              <SendLogRow
                key={it.id}
                row={it}
                onViewSource={() => {
                  if (!it.source) return
                  if (it.source.type === "campaign") onViewCampaign(it.source.id)
                  else onViewTrigger(it.source.id)
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/** Linha de send com source + recipient + status events. Compartilhado entre
 *  o block "Latest activity" e o LogModal pra consistência visual. */
// ============================================================
// STATS BLOCK — bloco "Insights" do dashboard:
//   filtros (range de dias + source) → 4 charts SVG puros
//   (sem dependência externa, mantém bundle leve e visual on-brand).
// ============================================================
function StatsBlock({ rangeLabel, stats, initialLoading, refreshing, err }: {
  rangeLabel: string
  stats: MarketingStatsResponse | null
  initialLoading: boolean
  refreshing: boolean
  err: string | null
}) {
  const data = stats
  return (
    <section>
      <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">Insights</h2>

      {initialLoading ? (
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-10 text-center text-sm text-[#64748b]">Loading…</div>
      ) : err ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">{err}</div>
      ) : !data ? null : data.totals.sent === 0 ? (
        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-10 text-center text-sm text-[#98a2b3] italic">
          No emails dispatched in this range.
        </div>
      ) : (
        // Grid mantém o mesmo conteúdo durante refetch — só fica levemente dimmed
        // pra dar feedback visual sem unmount/remount dos charts (anti-piscada).
        <div className={`grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 transition-opacity duration-200 ${refreshing ? "opacity-60" : "opacity-100"}`}>
          {/* Time series — bar chart de sent/opened/clicked por dia */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 lg:col-span-2 xl:col-span-3">
            <ChartHeader title={`Emails per day — ${rangeLabel}`} hint={`${data.totals.sent} sent · ${data.totals.opened} opened · ${data.totals.clicked} clicked`} />
            <TimeseriesChart data={data.timeseries} />
            <ChartLegend items={[
              { color: "#cbd5e1", label: "Sent" },
              { color: "#5e51a8", label: "Opened" },
              { color: "#bf2d99", label: "Clicked" },
            ]} />
          </div>

          {/* By source — donut showing campaign vs trigger volume */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <ChartHeader title="Broadcasts vs Triggers" hint="Share of dispatched volume" />
            <DonutChart
              segments={[
                { label: "Broadcasts", value: data.bySource.campaign.sent, color: "#5e51a8" },
                { label: "Triggers",   value: data.bySource.trigger.sent,  color: "#e87428" },
              ]}
            />
          </div>

          {/* By hour — hour-of-day distribution */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <ChartHeader title="Sends by hour of day" hint="UTC — when emails leave the server" />
            <HourBarChart data={data.byHour} />
          </div>

          {/* By plan — small horizontal bars per plan */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <ChartHeader title="Sends by plan" hint="Audience breakdown" />
            <HorizontalBarChart
              data={data.byPlan.map(p => ({ label: p.plan || "unknown", value: p.sent }))}
              accent="#5e51a8"
            />
          </div>

          {/* Engagement by plan — 2 barras por plano (open rate / click rate)
              dá perspectiva de QUALIDADE complementar ao volume da esquerda. */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
            <ChartHeader title="Engagement by plan" hint="Open rate vs click rate per audience" />
            {data.byPlan.length === 0 ? (
              <p className="text-xs text-[#98a2b3] italic py-4 text-center">No data.</p>
            ) : (
              <PlanEngagementChart data={data.byPlan} />
            )}
          </div>

          {/* Top URLs — most clicked links (full row) */}
          <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 lg:col-span-2 xl:col-span-3">
            <ChartHeader title="Top clicked URLs" hint="Top 10 in the selected window" />
            {data.topUrls.length === 0 ? (
              <p className="text-xs text-[#98a2b3] italic py-4 text-center">No clicks recorded yet in this window.</p>
            ) : (
              <HorizontalBarChart
                data={data.topUrls.map(u => ({ label: u.url, value: u.clicks }))}
                accent="#bf2d99"
                showAsUrl
              />
            )}
          </div>
        </div>
      )}
    </section>
  )
}

function FilterPill<T>({ label, options, value, onChange }: {
  label?: string
  options: Array<{ v: T; l: string }>
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex items-center gap-1 bg-[#f0f2f6] p-0.5 rounded-full">
      {label && (
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] pl-2 pr-1">{label}</span>
      )}
      {options.map((o) => (
        <button
          key={String(o.v)}
          onClick={() => onChange(o.v)}
          className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
            value === o.v ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"
          }`}
        >
          {o.l}
        </button>
      ))}
    </div>
  )
}

function ChartHeader({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3">
      <div className="text-[11px] font-bold text-[#2f2b54]">{title}</div>
      {hint && <div className="text-[10px] text-[#98a2b3]">{hint}</div>}
    </div>
  )
}

function ChartLegend({ items }: { items: Array<{ color: string; label: string }> }) {
  return (
    <div className="mt-2 flex items-center gap-3 text-[10px] text-[#64748b]">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: it.color }} /> {it.label}
        </span>
      ))}
    </div>
  )
}

// ===== SVG charts =====

/** Bar chart agrupado por dia — 3 bars/dia (sent/opened/clicked). */
function TimeseriesChart({ data }: { data: MarketingStatsResponse["timeseries"] }) {
  const W = 760, H = 180, P = { top: 10, right: 8, bottom: 24, left: 32 }
  const max = Math.max(1, ...data.map(d => d.sent))
  const innerW = W - P.left - P.right
  const innerH = H - P.top - P.bottom
  const slot = innerW / Math.max(1, data.length)
  const barW = Math.max(2, slot / 4)

  // 4 ticks no eixo Y
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => Math.round(max * t))

  // Labels do eixo X: mostra a cada N dias pra não poluir
  const labelEvery = data.length > 60 ? 14 : data.length > 30 ? 7 : 3

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44 min-w-[480px]">
        {/* Grid lines + Y ticks */}
        {ticks.map((t, i) => {
          const y = P.top + innerH - (innerH * (t / max))
          return (
            <g key={i}>
              <line x1={P.left} x2={W - P.right} y1={y} y2={y} stroke="#f0f2f6" strokeWidth="1" />
              <text x={P.left - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#98a2b3">{t}</text>
            </g>
          )
        })}
        {/* Bars */}
        {data.map((d, i) => {
          const x0 = P.left + slot * i + (slot - barW * 3 - 4) / 2
          const sentH    = innerH * (d.sent    / max)
          const openedH  = innerH * (d.opened  / max)
          const clickedH = innerH * (d.clicked / max)
          return (
            <g key={d.date}>
              <rect x={x0}              y={P.top + innerH - sentH}    width={barW} height={sentH}    fill="#cbd5e1" rx="1.5" />
              <rect x={x0 + barW + 2}   y={P.top + innerH - openedH}  width={barW} height={openedH}  fill="#5e51a8" rx="1.5" />
              <rect x={x0 + barW * 2 + 4} y={P.top + innerH - clickedH} width={barW} height={clickedH} fill="#bf2d99" rx="1.5" />
              {(i % labelEvery === 0 || i === data.length - 1) && (
                <text x={x0 + (barW * 3 + 4) / 2} y={H - 8} textAnchor="middle" fontSize="9" fill="#98a2b3">
                  {d.date.slice(5)}
                </text>
              )}
              {/* Hover-friendly invisible target */}
              <rect x={P.left + slot * i} y={P.top} width={slot} height={innerH} fill="transparent">
                <title>{`${d.date}\nSent: ${d.sent} · Opened: ${d.opened} · Clicked: ${d.clicked}`}</title>
              </rect>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** Donut chart simples — proporcional aos values. Stack em mobile. */
function DonutChart({ segments }: { segments: Array<{ label: string; value: number; color: string }> }) {
  const total = segments.reduce((a, s) => a + s.value, 0)
  if (total === 0) return <p className="text-xs text-[#98a2b3] italic py-6 text-center">No data.</p>

  const size = 140
  const center = size / 2
  const r = 56
  const ringW = 22
  let cumAngle = -Math.PI / 2

  return (
    // Stack vertical em mobile (chart em cima, legenda embaixo) pra não espremer.
    <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-4">
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="shrink-0">
        {segments.filter(s => s.value > 0).map((s, i) => {
          const frac = s.value / total
          const angle = frac * Math.PI * 2
          const a0 = cumAngle
          const a1 = cumAngle + angle
          cumAngle = a1
          const large = angle > Math.PI ? 1 : 0
          const x0 = center + r * Math.cos(a0)
          const y0 = center + r * Math.sin(a0)
          const x1 = center + r * Math.cos(a1)
          const y1 = center + r * Math.sin(a1)
          return (
            <path
              key={i}
              d={`M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`}
              fill="none"
              stroke={s.color}
              strokeWidth={ringW}
              strokeLinecap="butt"
            />
          )
        })}
        <text x={center} y={center - 4} textAnchor="middle" fontSize="22" fontWeight="700" fill="#2f2b54">{total}</text>
        <text x={center} y={center + 14} textAnchor="middle" fontSize="9" fill="#98a2b3">total sent</text>
      </svg>
      <ul className="flex flex-col gap-2 text-xs w-full sm:flex-1 sm:min-w-0">
        {segments.map((s) => {
          const pct = total ? Math.round((s.value / total) * 100) : 0
          return (
            <li key={s.label} className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
              <span className="text-[#64748b] truncate">{s.label}</span>
              <span className="ml-auto text-[#2f2b54] font-semibold tabular-nums">{s.value}</span>
              <span className="text-[10px] text-[#98a2b3] tabular-nums w-9 text-right">{pct}%</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Bar chart de 24 horas — sent (cinza) overlaid com opened (lavanda). */
function HourBarChart({ data }: { data: MarketingStatsResponse["byHour"] }) {
  const W = 360, H = 160, P = { top: 8, right: 4, bottom: 18, left: 22 }
  const max = Math.max(1, ...data.map(d => d.sent))
  const innerW = W - P.left - P.right
  const innerH = H - P.top - P.bottom
  const slot = innerW / 24
  const barW = Math.max(3, slot - 2)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-40">
      {[0, 0.5, 1].map((t, i) => {
        const y = P.top + innerH - (innerH * t)
        return <line key={i} x1={P.left} x2={W - P.right} y1={y} y2={y} stroke="#f0f2f6" strokeWidth="1" />
      })}
      {data.map((d) => {
        const x = P.left + slot * d.hour + (slot - barW) / 2
        const sentH   = innerH * (d.sent   / max)
        const openedH = innerH * (d.opened / max)
        return (
          <g key={d.hour}>
            <rect x={x} y={P.top + innerH - sentH}   width={barW} height={sentH}   fill="#cbd5e1" rx="1" />
            <rect x={x} y={P.top + innerH - openedH} width={barW} height={openedH} fill="#5e51a8" rx="1" />
            {(d.hour % 4 === 0) && (
              <text x={x + barW / 2} y={H - 4} textAnchor="middle" fontSize="9" fill="#98a2b3">
                {String(d.hour).padStart(2, "0")}h
              </text>
            )}
            <rect x={P.left + slot * d.hour} y={P.top} width={slot} height={innerH} fill="transparent">
              <title>{`${String(d.hour).padStart(2, "0")}:00\nSent: ${d.sent} · Opened: ${d.opened}`}</title>
            </rect>
          </g>
        )
      })}
    </svg>
  )
}

/** Engagement chart — pra cada plano, 2 barras lado a lado:
 *  open rate (lavanda) e click rate (rosa). Os pcts são relativos ao TOTAL
 *  enviado pra aquele plano (não cross-plan), assim você compara qualidade
 *  de engajamento entre audiências independente do volume bruto. */
function PlanEngagementChart({ data }: { data: MarketingStatsResponse["byPlan"] }) {
  // Filtra planos sem sends (rate seria N/A, sem informação útil)
  const rows = data.filter(p => p.sent > 0)
  if (rows.length === 0) {
    return <p className="text-xs text-[#98a2b3] italic py-4 text-center">No engagement data.</p>
  }
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((p) => {
        const openRate  = Math.round((p.opened  / p.sent) * 100)
        const clickRate = Math.round((p.clicked / p.sent) * 100)
        return (
          <li key={p.plan} className="text-xs">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[#2f2b54] font-semibold uppercase tracking-wider text-[10px]">{p.plan || "unknown"}</span>
              <span className="text-[10px] text-[#98a2b3]">{p.sent} sent</span>
            </div>
            <div className="flex flex-col gap-1">
              {/* Open rate */}
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-sm bg-[#5e51a8] shrink-0" />
                <div className="flex-1 h-3 bg-[#f0f2f6] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#5e51a8] transition-all"
                    style={{ width: `${Math.max(2, openRate)}%` }}
                  />
                </div>
                <span className="text-[10px] font-bold text-[#5e51a8] tabular-nums w-10 text-right">{openRate}%</span>
              </div>
              {/* Click rate */}
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-sm bg-[#bf2d99] shrink-0" />
                <div className="flex-1 h-3 bg-[#f0f2f6] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#bf2d99] transition-all"
                    style={{ width: `${Math.max(2, clickRate)}%` }}
                  />
                </div>
                <span className="text-[10px] font-bold text-[#bf2d99] tabular-nums w-10 text-right">{clickRate}%</span>
              </div>
            </div>
          </li>
        )
      })}
      <li className="flex items-center gap-3 text-[10px] text-[#64748b] pt-2 border-t border-[#f0f2f6]">
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-[#5e51a8]" /> Open rate</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-[#bf2d99]" /> Click rate</span>
      </li>
    </ul>
  )
}

/** Horizontal bars — usado pra byPlan e topUrls.
 *  Mobile: label em cima, bar+count embaixo (espaço maior pra textos longos).
 *  Desktop: tudo numa linha com label fixed-width. */
function HorizontalBarChart({ data, accent, showAsUrl }: {
  data: Array<{ label: string; value: number }>
  accent: string
  showAsUrl?: boolean
}) {
  const max = Math.max(1, ...data.map(d => d.value))
  return (
    <ul className="flex flex-col gap-2.5 sm:gap-2">
      {data.map((d, i) => {
        const pct = (d.value / max) * 100
        const labelEl = showAsUrl ? (
          <a
            href={d.label}
            target="_blank"
            rel="noopener noreferrer"
            title={d.label}
            className="text-[#5e51a8] hover:text-[#bf2d99] font-mono text-[10px] truncate block sm:w-[180px] lg:w-[220px] sm:shrink-0"
          >
            {d.label.replace(/^https?:\/\//, "")}
          </a>
        ) : (
          <span className="text-[#2f2b54] font-semibold truncate block sm:w-[100px] sm:shrink-0">{d.label}</span>
        )
        return (
          <li key={`${d.label}-${i}`} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-xs">
            {labelEl}
            <div className="flex items-center gap-2 sm:flex-1">
              <div className="flex-1 h-5 bg-[#f0f2f6] rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: accent }} />
              </div>
              <span className="text-[#2f2b54] font-semibold tabular-nums w-10 text-right shrink-0">{d.value}</span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function SendLogRow({ row, onViewSource }: { row: MarketingSendLogRow; onViewSource: () => void }) {
  return (
    <li className="px-4 py-2.5 hover:bg-[#fafbfc] transition">
      {/* Layout em 2 linhas:
          Linha 1 (sempre): source pill + recipient. Badges aparecem nessa linha
          em desktop (sm+); em mobile vão pra linha 2 pra evitar overflow.
          Linha 2: badges (em mobile) + timestamp (sempre). */}
      <div className="flex items-center gap-2 text-xs">
        {row.source ? (
          <button
            type="button"
            onClick={onViewSource}
            title={`Open ${row.source.type} detail`}
            className={`inline-flex items-center gap-1 shrink-0 px-2 h-6 rounded-full text-[10px] font-bold transition ${
              row.source.type === "campaign"
                ? "bg-[#f7f3ff] text-[#5e51a8] hover:bg-[#e9e3ff]"
                : "bg-amber-50 text-amber-700 hover:bg-amber-100"
            }`}
          >
            {row.source.type === "campaign" ? <Megaphone size={10} /> : <AlertCircle size={10} />}
            <span className="truncate max-w-[120px] sm:max-w-[160px]">{row.source.name}</span>
          </button>
        ) : (
          <span className="text-[10px] text-[#98a2b3] shrink-0">unknown</span>
        )}

        <div className="flex-1 min-w-0">
          <div className="font-semibold text-[#2f2b54] truncate">
            {row.userName ? <>{row.userName} <span className="text-[#98a2b3] font-normal">· {row.email}</span></> : row.email}
          </div>
        </div>

        {/* Badges visíveis na linha 1 só em desktop (≥ sm) */}
        <div className="hidden sm:flex items-center gap-1 shrink-0">
          <SendStatusBadges row={row} />
        </div>

        <span className="text-[10px] text-[#98a2b3] tabular-nums shrink-0">
          {formatSendDate(row.sentAt)}
        </span>
      </div>
      {/* Linha 2 (só mobile): badges quando existem */}
      {hasAnyBadge(row) && (
        <div className="sm:hidden flex items-center gap-1 flex-wrap mt-1.5">
          <SendStatusBadges row={row} />
        </div>
      )}
    </li>
  )
}

/** Componente de badges compartilhado pra reuso entre desktop/mobile layouts. */
function SendStatusBadges({ row }: { row: MarketingSendLogRow | MarketingSendRow }) {
  return (
    <>
      {row.firstOpenAt && <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 uppercase">opened</span>}
      {(row.clickCount ?? 0) > 0 && (
        <span className="text-[9px] font-bold text-[#bf2d99] bg-pink-50 border border-pink-200 rounded px-1.5 py-0.5 uppercase inline-flex items-center gap-0.5">
          <MousePointerClick size={9} /> {row.clickCount}
        </span>
      )}
      {row.bouncedAt && <span className="text-[9px] font-bold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 uppercase">bounced</span>}
      {row.unsubscribedAt && <span className="text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 uppercase">unsub</span>}
      {row.error && <span className="text-[9px] font-bold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 uppercase">err</span>}
    </>
  )
}

function hasAnyBadge(row: MarketingSendLogRow | MarketingSendRow): boolean {
  return !!(row.firstOpenAt || (row.clickCount ?? 0) > 0 || row.bouncedAt || row.unsubscribedAt || row.error)
}

/** Mobile-friendly date: só hora se for hoje, "MMM dd" se for ano corrente,
 *  "MMM dd yyyy" se for outro ano. Reduz quebra de linha em rows estreitos. */
function formatSendDate(iso: string): string {
  const d = new Date(iso)
  const n = new Date()
  if (d.toDateString() === n.toDateString()) {
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
  }
  const sameYear = d.getFullYear() === n.getFullYear()
  return d.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "2-digit" })
}

// ============================================================
// TOP PERFORMERS — broadcasts + triggers ranqueados por open rate.
// Computado client-side a partir das listas já carregadas (sem novo endpoint).
// ============================================================
function TopPerformersBlock({ campaigns, triggers, onViewCampaign, onViewTrigger }: {
  campaigns: MarketingCampaign[]
  triggers: EmailTrigger[]
  onViewCampaign: (id: string) => void
  onViewTrigger: (id: string) => void
}) {
  const topCampaigns = [...campaigns]
    .filter(c => (c.stats?.sent || 0) > 0)
    .map(c => {
      const sent   = c.stats?.sent || 0
      const opened = c.stats?.opened || 0
      const clicked = c.stats?.clicked || 0
      return { c, sent, opened, clicked, openRate: sent ? (opened / sent) * 100 : 0 }
    })
    .sort((a, b) => b.openRate - a.openRate)
    .slice(0, 5)

  const topTriggers = [...triggers]
    .filter(t => (t.stats?.totalSent || 0) > 0)
    .map(t => {
      const sent   = t.stats?.totalSent    || 0
      const opened = t.stats?.totalOpened  || 0
      const clicked = t.stats?.totalClicked || 0
      return { t, sent, opened, clicked, openRate: sent ? (opened / sent) * 100 : 0 }
    })
    .sort((a, b) => b.openRate - a.openRate)
    .slice(0, 5)

  if (topCampaigns.length === 0 && topTriggers.length === 0) return null

  return (
    <section>
      <h2 className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">Top performers</h2>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
            <Megaphone size={11} /> Broadcasts by open rate
          </div>
          {topCampaigns.length === 0 ? (
            <p className="text-xs text-[#98a2b3] italic px-4 py-4 text-center">No data yet.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f6]">
              {topCampaigns.map(({ c, sent, opened, clicked, openRate }) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onViewCampaign(c.id)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#fafbfc] transition flex items-center gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-[#2f2b54] truncate">{c.name}</div>
                      <div className="text-[10px] text-[#98a2b3]">
                        {sent} sent · {opened} opened · {clicked} clicked
                      </div>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-[#5e51a8] tabular-nums">
                      {Math.round(openRate)}<span className="text-[10px] text-[#98a2b3] ml-0.5">%</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
            <AlertCircle size={11} /> Triggers by open rate
          </div>
          {topTriggers.length === 0 ? (
            <p className="text-xs text-[#98a2b3] italic px-4 py-4 text-center">No data yet.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f6]">
              {topTriggers.map(({ t, sent, opened, clicked, openRate }) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onViewTrigger(t.id)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#fafbfc] transition flex items-center gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-[#2f2b54] truncate">{t.name}</div>
                      <div className="text-[10px] text-[#98a2b3]">
                        {sent} sent · {opened} opened · {clicked} clicked
                      </div>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-[#5e51a8] tabular-nums">
                      {Math.round(openRate)}<span className="text-[10px] text-[#98a2b3] ml-0.5">%</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  )
}

// ============================================================
// MARKETING LOG MODAL — log paginado e filtrável de TODOS os sends.
// Acessível pelo "View full log" no overview. Filtros: source + status.
// ============================================================
function MarketingLogModal({ onClose, onViewCampaign, onViewTrigger, onError }: {
  onClose: () => void
  onViewCampaign: (id: string) => void
  onViewTrigger: (id: string) => void
  onError: (msg: string) => void
}) {
  const [filter, setFilter] = useState<MarketingSendsLogFilter>({ limit: 50 })
  const [items, setItems] = useState<MarketingSendLogRow[]>([])
  const [total, setTotal] = useState<number | undefined>(undefined)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)

  // Carrega da página 0 sempre que filtro mudar
  useEffect(() => {
    let alive = true
    setLoading(true)
    listMarketingSendsLog({ ...filter, skip: 0 })
      .then((r) => {
        if (!alive) return
        setItems(r.data); setTotal(r.total); setHasMore(r.hasMore)
      })
      .catch((e) => onError(e?.message || "Failed to load log"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter.status, filter.source])

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const r = await listMarketingSendsLog({ ...filter, skip: items.length })
      setItems((prev) => [...prev, ...r.data])
      setHasMore(r.hasMore)
    } catch (e: any) {
      onError(e?.message || "Failed to load more")
    } finally {
      setLoadingMore(false)
    }
  }

  function handleViewSource(it: MarketingSendLogRow) {
    if (!it.source) return
    onClose()
    if (it.source.type === "campaign") onViewCampaign(it.source.id)
    else onViewTrigger(it.source.id)
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
        <div className="w-full max-w-5xl max-h-[95dvh] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#2f2b54] inline-flex items-center gap-2">
                <FileCode size={16} className="text-[#5e51a8]" /> Marketing log
              </h2>
              <p className="text-[11px] text-[#64748b] mt-0.5">
                Every dispatched email — broadcasts and triggers. {total != null ? `${total} total.` : ""}
              </p>
            </div>
            <button onClick={onClose} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
              <X size={18} />
            </button>
          </div>

          {/* Filtros — stack vertical em mobile (Source numa linha, Status na
              outra) pra evitar quebra random no meio das opções. */}
          <div className="shrink-0 px-5 py-3 border-b border-[#f0f2f6] flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 sm:flex-wrap bg-[#fafbfc]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mr-1">Source:</span>
              {(["all", "campaign", "trigger"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setFilter((f) => ({ ...f, source: k === "all" ? undefined : k }))}
                  className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
                    (filter.source ?? "all") === k
                      ? "bg-[#2f2b54] text-white"
                      : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
            <span className="hidden sm:inline-block w-px h-4 bg-[#e6e8ec]" />
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mr-1">Status:</span>
              {(["all", "opened", "clicked", "bounced", "unsub", "error"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setFilter((f) => ({ ...f, status: k === "all" ? undefined : k as any }))}
                  className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
                    (filter.status ?? "all") === k
                      ? "bg-[#2f2b54] text-white"
                      : "bg-white border border-[#e6e8ec] text-[#64748b] hover:text-[#2f2b54]"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {loading ? (
              <p className="text-sm text-[#64748b] px-5 py-10 text-center">Loading…</p>
            ) : items.length === 0 ? (
              <p className="text-sm text-[#98a2b3] italic px-5 py-10 text-center">No sends match these filters.</p>
            ) : (
              <ul className="divide-y divide-[#f0f2f6]">
                {items.map((it) => (
                  <SendLogRow key={it.id} row={it} onViewSource={() => handleViewSource(it)} />
                ))}
              </ul>
            )}
          </div>

          {hasMore && (
            <div className="shrink-0 px-5 py-3 border-t border-[#e6e8ec] flex items-center justify-center bg-[#fafbfc]">
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="inline-flex items-center gap-2 px-4 h-9 rounded-full bg-white border border-[#e6e8ec] text-xs font-bold text-[#5e51a8] hover:border-[#5e51a8]/40 disabled:opacity-50 transition"
              >
                {loadingMore ? <><RefreshCw size={12} className="animate-spin" /> Loading…</> : "Load more"}
              </button>
            </div>
          )}
        </div>
      </div>
    </Portal>
  )
}

function KpiCard({ label, value, sub, icon, tone }: {
  label: string
  value: number
  sub?: string
  icon?: React.ReactNode
  tone: "emerald" | "purple" | "pink" | "red" | "amber"
}) {
  const t = tone === "emerald" ? "text-emerald-700 bg-emerald-50 border-emerald-200"
        : tone === "purple"  ? "text-[#5e51a8] bg-[#f7f3ff] border-[#e9e3ff]"
        : tone === "pink"    ? "text-[#bf2d99] bg-pink-50 border-pink-200"
        : tone === "red"     ? "text-red-700 bg-red-50 border-red-200"
        : "text-amber-700 bg-amber-50 border-amber-200"
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 flex items-start gap-3">
      {icon && (
        <div className={`w-9 h-9 rounded-xl border ${t} flex items-center justify-center shrink-0`}>
          {icon}
        </div>
      )}
      <div className="min-w-0">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div>
        <div className="text-2xl font-bold tabular-nums text-[#2f2b54] leading-tight">{value}</div>
        {sub && <div className="text-[10px] text-[#98a2b3] mt-0.5">{sub}</div>}
      </div>
    </div>
  )
}

function NavCard({ title, description, icon, primary, primaryLabel, secondary, secondaryLabel, secondaryTone, onClick }: {
  title: string
  description: string
  icon: React.ReactNode
  primary: number
  primaryLabel: string
  secondary?: number
  secondaryLabel?: string
  secondaryTone?: "emerald" | "muted"
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group text-left rounded-2xl border border-[#e6e8ec] bg-white px-5 py-4 hover:border-[#5e51a8]/40 hover:shadow-md transition flex flex-col gap-3 overflow-hidden"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="w-10 h-10 rounded-2xl bg-[#f7f3ff] flex items-center justify-center shrink-0">
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-bold text-[#2f2b54] truncate">{title}</div>
          {/* line-clamp-2 deixa wrap em 2 linhas em vez de ellipsis cortando mid-word */}
          <div className="text-[11px] text-[#64748b] leading-snug line-clamp-2">{description}</div>
        </div>
        <ChevronDown size={14} className="shrink-0 mt-1 text-[#98a2b3] -rotate-90 group-hover:text-[#5e51a8] transition" />
      </div>
      <div className="flex items-baseline gap-3 text-xs flex-wrap">
        <span>
          <span className="text-2xl font-bold text-[#2f2b54] tabular-nums">{primary}</span>{" "}
          <span className="text-[10px] text-[#98a2b3] uppercase tracking-wider">{primaryLabel}</span>
        </span>
        {secondary !== undefined && (
          <span className={secondaryTone === "emerald" ? "text-emerald-700" : "text-[#98a2b3]"}>
            <span className="text-base font-bold tabular-nums">{secondary}</span>{" "}
            <span className="text-[10px] uppercase tracking-wider">{secondaryLabel}</span>
          </span>
        )}
      </div>
    </button>
  )
}

function CampaignsTab({ campaigns, loading, onNew, onEdit, onDelete, onCancel, onRestore, onSendNow, onViewDetail }: {
  campaigns: MarketingCampaign[]
  loading: boolean
  onNew: () => void
  onEdit: (c: MarketingCampaign) => void
  onDelete: (c: MarketingCampaign) => void
  onCancel: (c: MarketingCampaign) => void
  onRestore: (c: MarketingCampaign) => void
  onSendNow: (id: string) => void
  onViewDetail: (id: string) => void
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
          {campaigns.map(c => {
            const editable    = c.status === "draft" || c.status === "scheduled"
            const cancelable  = c.status === "draft" || c.status === "scheduled"
            const deletable   = c.status !== "sending"
            return (
              <li key={c.id} className="px-4 py-3">
                {/* ===== Mobile: card vertical com tudo visível =====
                    Stack: badge → name+subject → meta (date/stats) → actions row.
                    `lg:hidden` switcha pra layout horizontal em desktop. */}
                <div className="lg:hidden flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={c.status} />
                    {c.status === "scheduled" && (
                      <span className="text-[10px] text-amber-600 inline-flex items-center gap-1 truncate">
                        <Calendar size={10} className="shrink-0" />
                        <span className="truncate">{formatSchedule(c)}</span>
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#2f2b54] truncate">{c.name}</div>
                    <div className="text-[11px] text-[#64748b] truncate">{c.subject}</div>
                  </div>
                  {(c.status === "sent" || c.status === "sending") && (
                    <div className="text-[11px] text-[#98a2b3]">
                      <span className="text-[#2f2b54] font-semibold">{c.stats?.sent || 0}</span> sent
                      <span className="mx-1 text-[#cbd5e1]">·</span>
                      <span className="text-[#2f2b54] font-semibold">{c.stats?.opened || 0}</span> opened
                      <span className="mx-1 text-[#cbd5e1]">·</span>
                      <span className="text-[#2f2b54] font-semibold">{c.stats?.clicked || 0}</span> clicked
                    </div>
                  )}
                  {/* Action row — full-width buttons com label visível em mobile */}
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <CardActionBtn onClick={() => onViewDetail(c.id)} icon={<BarChart3 size={12} />} label="Detail" tone="purple" />
                    {c.status === "canceled" && (
                      <CardActionBtn onClick={() => onRestore(c)} icon={<RotateCcw size={12} />} label="Restore" tone="emerald" />
                    )}
                    {cancelable && (
                      <CardActionBtn onClick={() => onCancel(c)} icon={<Pause size={12} />} label="Cancel" tone="muted" />
                    )}
                    {editable && (
                      <>
                        <CardActionBtn onClick={() => onSendNow(c.id)} icon={<Send size={12} />} label="Send" tone="emerald" />
                        <CardActionBtn onClick={() => onEdit(c)} icon={<Edit3 size={12} />} label="Edit" tone="muted" />
                      </>
                    )}
                    {deletable && (
                      <CardActionBtn onClick={() => onDelete(c)} icon={<Trash2 size={12} />} label="Delete" tone="red" />
                    )}
                  </div>
                </div>

                {/* ===== Desktop (lg+): layout horizontal original ===== */}
                <div className="hidden lg:flex items-center gap-3 flex-nowrap">
                  <div className="w-[112px] shrink-0">
                    <StatusBadge status={c.status} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-[#2f2b54] truncate">{c.name}</div>
                    <div className="text-[11px] text-[#64748b] truncate">{c.subject}</div>
                  </div>
                  <CampaignMetaCol c={c} />
                  <div className="grid grid-cols-[78px_82px_90px_60px_36px] gap-1 items-center shrink-0">
                    <RowActionBtn onClick={() => onViewDetail(c.id)} icon={<BarChart3 size={11} />} label="Detail" tone="purple" />
                    {c.status === "canceled"
                      ? <RowActionBtn onClick={() => onRestore(c)} icon={<RotateCcw size={11} />} label="Restore" tone="emerald" />
                      : cancelable
                        ? <RowActionBtn onClick={() => onCancel(c)} icon={<Pause size={11} />} label="Cancel" tone="muted" />
                        : <Slot />}
                    {editable
                      ? <RowActionBtn onClick={() => onSendNow(c.id)} icon={<Send size={11} />} label="Send now" tone="emerald" />
                      : <Slot />}
                    {editable
                      ? <RowActionBtn onClick={() => onEdit(c)} icon={<Edit3 size={11} />} label="Edit" tone="muted" />
                      : <Slot />}
                    {deletable
                      ? <RowActionBtn onClick={() => onDelete(c)} icon={<Trash2 size={11} />} tone="red" />
                      : <Slot />}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Placeholder transparente pra slot vazio no grid de ações. Mantém o
 *  alinhamento por coluna sem renderizar nada visível. h-8 igual ao botão. */
function Slot() {
  return <div className="h-8" aria-hidden />
}

/** Coluna meta à direita do conteúdo, antes dos botões. Renderiza info
 *  relevante por status — schedule date pra "scheduled", stats summary pra
 *  "sent"/"sending", nada pros outros. Largura fixa = alinhamento entre rows. */
function CampaignMetaCol({ c }: { c: MarketingCampaign }) {
  let content: React.ReactNode = null
  if (c.status === "scheduled") {
    content = (
      <div className="inline-flex items-center gap-1 text-amber-600">
        <Calendar size={11} className="shrink-0" />
        <span className="truncate" title={formatSchedule(c)}>{formatSchedule(c)}</span>
      </div>
    )
  } else if (c.status === "sent" || c.status === "sending") {
    content = (
      <div className="text-[#98a2b3]">
        <span className="text-[#2f2b54] font-semibold">{c.stats?.sent || 0}</span> sent
        <span className="mx-1 text-[#cbd5e1]">·</span>
        <span className="text-[#2f2b54] font-semibold">{c.stats?.opened || 0}</span> op
        <span className="mx-1 text-[#cbd5e1]">·</span>
        <span className="text-[#2f2b54] font-semibold">{c.stats?.clicked || 0}</span> cl
      </div>
    )
  }
  // Sempre renderiza o container pra manter coluna estável (mesmo vazia)
  return (
    <div className="hidden lg:block shrink-0 w-[220px] text-[11px] text-right">
      {content}
    </div>
  )
}

/** Botão de ação compacto usado em rows de campaigns/triggers. Visual unificado
 *  (mesmo tamanho, mesmo padding, mesma altura) — só varia a cor. */
/** Botão de ação pra layout de CARD (mobile). Sempre com label visível,
 *  borda, padding maior pra ser tap-friendly em telas pequenas. */
function CardActionBtn({ onClick, icon, label, tone }: {
  onClick: () => void
  icon: React.ReactNode
  label: string
  tone: "purple" | "emerald" | "muted" | "red"
}) {
  const cls = tone === "purple"   ? "border-[#e9e3ff] text-[#5e51a8] hover:bg-[#f7f3ff]"
            : tone === "emerald"  ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
            : tone === "red"      ? "border-red-200 text-red-600 hover:bg-red-50"
            : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1 h-8 px-3 rounded-full border bg-white text-[11px] font-bold transition ${cls}`}
    >
      {icon}<span>{label}</span>
    </button>
  )
}

function RowActionBtn({ onClick, icon, label, tone }: {
  onClick: () => void
  icon: React.ReactNode
  label?: string
  tone: "purple" | "emerald" | "muted" | "red"
}) {
  const cls = tone === "purple"   ? "text-[#5e51a8] hover:text-[#bf2d99]"
            : tone === "emerald"  ? "text-emerald-700 hover:opacity-80"
            : tone === "red"      ? "text-red-600 hover:opacity-80"
            : "text-[#64748b] hover:text-[#2f2b54]"
  return (
    <button
      onClick={onClick}
      title={label}
      // Mobile: padding apertado + label escondida (só ícone). Desktop: padding
      // normal + label visível. Reduz drasticamente a largura na hora estreita.
      className={`inline-flex items-center justify-center gap-1 h-8 px-1.5 sm:px-2.5 rounded-full text-[11px] font-bold transition ${cls}`}
    >
      {icon}{label ? <span className="hidden sm:inline">{label}</span> : null}
    </button>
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
function TriggersTab({ triggers, loading, onNew, onEdit, onDelete, onToggle, onRun, onViewDetail }: {
  triggers: EmailTrigger[]
  loading: boolean
  onNew: () => void
  onEdit: (t: EmailTrigger) => void
  onDelete: (id: string, name?: string) => void
  onToggle: (t: EmailTrigger) => void
  onRun: (id: string, name?: string) => void
  onViewDetail: (id: string) => void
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
            <li key={t.id} className="px-4 py-3">
              {/* ===== Mobile: card vertical ===== */}
              <div className="lg:hidden flex flex-col gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    t.isActive ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-[#f0f2f6] text-[#64748b]"
                  }`}>
                    {t.isActive ? <Play size={9} /> : <Pause size={9} />}
                    {t.isActive ? "Active" : "Paused"}
                  </span>
                  {t.isSystem && (
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#f7f3ff] text-[#5e51a8] border border-[#e9e3ff]">
                      System
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#2f2b54] truncate">{t.name}</div>
                  <div className="text-[11px] text-[#64748b] truncate">{t.subject}</div>
                  <div className="text-[10px] text-[#98a2b3] mt-0.5">
                    {conditionLabel(t.condition)}
                    {t.sendAtHour !== null && ` · ${String(t.sendAtHour).padStart(2, "0")}:00 ${t.sendAtMode === "user_local" ? "user local" : "server time"}`}
                  </div>
                </div>
                <div className="text-[11px] text-[#98a2b3]">
                  <span className="text-[#2f2b54] font-semibold">{t.stats.totalSent || 0}</span> sent total
                  {t.stats.lastRunAt && <span className="block text-[10px] mt-0.5">last run {new Date(t.stats.lastRunAt).toLocaleString()}</span>}
                </div>
                {/* Action row mobile */}
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  <CardActionBtn onClick={() => onViewDetail(t.id)} icon={<BarChart3 size={12} />} label="Detail" tone="purple" />
                  {!t.isSystem && (
                    <CardActionBtn
                      onClick={() => onToggle(t)}
                      icon={t.isActive ? <Pause size={12} /> : <Play size={12} />}
                      label={t.isActive ? "Pause" : "Activate"}
                      tone="purple"
                    />
                  )}
                  {!t.isSystem && (
                    <CardActionBtn onClick={() => onRun(t.id, t.name)} icon={<Send size={12} />} label="Run" tone="emerald" />
                  )}
                  <CardActionBtn onClick={() => onEdit(t)} icon={<Edit3 size={12} />} label="Edit" tone="muted" />
                  {!t.isSystem && (
                    <CardActionBtn onClick={() => onDelete(t.id, t.name)} icon={<Trash2 size={12} />} label="Delete" tone="red" />
                  )}
                </div>
              </div>

              {/* ===== Desktop (lg+) ===== */}
              <div className="hidden lg:flex items-center gap-3 flex-nowrap">
                <div className="w-[112px] shrink-0 flex flex-col gap-1">
                  <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    t.isActive ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-[#f0f2f6] text-[#64748b]"
                  }`}>
                    {t.isActive ? <Play size={9} /> : <Pause size={9} />}
                    {t.isActive ? "Active" : "Paused"}
                  </span>
                  {t.isSystem && (
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#f7f3ff] text-[#5e51a8] border border-[#e9e3ff]">
                      System
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-[#2f2b54] truncate">{t.name}</div>
                  <div className="text-[11px] text-[#64748b] truncate">{t.subject}</div>
                  <div className="text-[10px] text-[#98a2b3] mt-0.5 truncate">
                    {conditionLabel(t.condition)}
                    {t.sendAtHour !== null && ` · ${String(t.sendAtHour).padStart(2, "0")}:00 ${t.sendAtMode === "user_local" ? "user local" : "server time"}`}
                  </div>
                </div>
                <div className="shrink-0 w-[220px] text-[11px] text-right text-[#98a2b3]">
                  <div>
                    <span className="text-[#2f2b54] font-semibold">{t.stats.totalSent || 0}</span> sent total
                  </div>
                  {t.stats.lastRunAt && (
                    <div className="text-[10px]">last run {new Date(t.stats.lastRunAt).toLocaleString()}</div>
                  )}
                </div>
                <div className="grid grid-cols-[78px_82px_90px_60px_36px] gap-1 items-center shrink-0">
                  <RowActionBtn onClick={() => onViewDetail(t.id)} icon={<BarChart3 size={11} />} label="Detail" tone="purple" />
                  {t.isSystem
                    ? <Slot />
                    : <RowActionBtn
                        onClick={() => onToggle(t)}
                        icon={t.isActive ? <Pause size={11} /> : <Play size={11} />}
                        label={t.isActive ? "Pause" : "Activate"}
                        tone="purple"
                      />}
                  {t.isSystem
                    ? <Slot />
                    : <RowActionBtn onClick={() => onRun(t.id, t.name)} icon={<Send size={11} />} label="Run" tone="emerald" />}
                  <RowActionBtn onClick={() => onEdit(t)} icon={<Edit3 size={11} />} label="Edit" tone="muted" />
                  {t.isSystem
                    ? <Slot />
                    : <RowActionBtn onClick={() => onDelete(t.id, t.name)} icon={<Trash2 size={11} />} tone="red" />}
                </div>
              </div>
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
    case "signup_no_send":         return `${days}d after signup, no email sent`
    case "signup_no_verify":       return `${days}d after signup, email not verified`
    case "verify_no_send":         return `${days}d after verify, no email sent`
    case "signup_no_template":     return `${days}d after signup, no template created`
    case "first_reply_received":   return days === 0 ? "first reply received" : `${days}d after first reply`
    case "quota_near_limit":       return `quota reached ${c.quotaPercent || 80}% of plan limit`
    case "system_email_verify":    return "Sent on signup — verify email link"
    case "system_password_reset":  return "Sent on password reset request"
    default:                       return c.type
  }
}

// ============================================================
// CAMPAIGN MODAL
// ============================================================
function CampaignModal({ campaign, templates, onClose, onSaved, onError }: {
  campaign: MarketingCampaign | null
  templates: MarketingTemplate[]
  onClose: () => void
  onSaved: () => void
  onError: (msg: string) => void
}) {
  const readOnly = !!campaign && (campaign.status === "sent" || campaign.status === "sending" || campaign.status === "canceled")
  const [name, setName] = useState(campaign?.name || "")
  const [subject, setSubject] = useState(campaign?.subject || "")
  const [html, setHtml] = useState(campaign?.html || "")
  const [filter, setFilter] = useState<MarketingRecipientFilter>(campaign?.filter || {})
  // Delivery mode: "absolute" (scheduledAt UTC) ou "user_local" (date+hour
  // interpretados no TZ de cada user). Default herda da campanha existente,
  // ou "absolute" pra nova.
  const [deliveryMode, setDeliveryMode] = useState<"absolute" | "user_local">(campaign?.deliveryMode || "absolute")
  // Schedule é guardado em 2 partes pra dar pra estilizar cada uma (date input
  // estilizado + MktSelect de hora). Significado depende do deliveryMode:
  //   absolute   → hora local do BROWSER do admin (vira UTC no save)
  //   user_local → hora local de cada USUÁRIO (sem conversão TZ)
  const initialDate = campaign?.scheduledLocalDate
    || (campaign?.scheduledAt ? splitScheduled(campaign.scheduledAt).date : "")
  const initialHour = campaign?.scheduledLocalHour
    ?? (campaign?.scheduledAt ? splitScheduled(campaign.scheduledAt).hour : 9)
  const [scheduledDate, setScheduledDate] = useState<string>(initialDate)
  const [scheduledHour, setScheduledHour] = useState<number>(initialHour)
  // Boolean derivado pra UI: tem schedule ativo?
  const scheduledAt = scheduledDate ? combineScheduled(scheduledDate, scheduledHour) : ""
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
      // Payload depende do mode:
      //   absolute   → scheduledAt (ISO UTC)
      //   user_local → scheduledLocalDate + scheduledLocalHour (sem conversão TZ)
      const payload: any = {
        name: name.trim(),
        subject: subject.trim(),
        html,
        filter,
        deliveryMode,
        sendNow: opts.sendNow,
      }
      if (deliveryMode === "absolute") {
        payload.scheduledAt = scheduledAt ? new Date(scheduledAt).toISOString() : null
        payload.scheduledLocalDate = null
        payload.scheduledLocalHour = null
      } else {
        payload.scheduledAt = null
        payload.scheduledLocalDate = scheduledDate || null
        payload.scheduledLocalHour = scheduledDate ? scheduledHour : null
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
        <div className="w-full max-w-3xl max-h-[95dvh] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{campaign ? (readOnly ? "View broadcast" : "Edit broadcast") : "New broadcast"}</h2>
            <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            {!readOnly && templates.length > 0 && (
              <UseTemplatePicker
                templates={templates}
                onPick={(t) => { setSubject(t.subject); setHtml(t.html) }}
              />
            )}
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
              <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-3">
                <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide flex items-center gap-1.5">
                  <Calendar size={12} /> Schedule (optional)
                </span>
                <MktSelect
                  label="Delivery mode"
                  value={deliveryMode}
                  onChange={(v) => setDeliveryMode(v as "absolute" | "user_local")}
                  options={[
                    { value: "absolute",   label: "Same moment for everyone",     hint: "Fires at the picked time (scheduler TZ)" },
                    { value: "user_local", label: "User local time",              hint: "Each user receives it at their own local hour (best for nice arrival times)" },
                  ]}
                />
                <div className="flex flex-col sm:flex-row gap-3 items-end">
                  <div className="flex-1 min-w-0 w-full">
                    <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1.5">Date</div>
                    <input
                      type="date"
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      className="w-full h-10 px-3 rounded-2xl border bg-white text-sm font-semibold text-[#2f2b54] border-[#e6e8ec] hover:border-[#2f2b54]/40 focus:outline-none focus:border-[#2f2b54] focus:ring-2 focus:ring-[#2f2b54]/10 transition"
                    />
                  </div>
                  <div className="flex-1 min-w-0 w-full">
                    <MktSelect
                      label="Hour"
                      value={String(scheduledHour)}
                      onChange={(v) => setScheduledHour(Number(v))}
                      options={Array.from({ length: 24 }, (_, h) => ({
                        value: String(h),
                        label: `${String(h).padStart(2, "0")}:00`,
                        hint:  h === 0 ? "Midnight" : h === 12 ? "Noon" : undefined,
                      }))}
                    />
                  </div>
                  {scheduledDate && (
                    <button
                      type="button"
                      onClick={() => { setScheduledDate(""); setScheduledHour(9) }}
                      className="h-10 px-3 rounded-2xl border border-[#e6e8ec] bg-white text-xs font-bold text-[#64748b] hover:text-[#bf2d99] hover:border-[#bf2d99]/40 transition shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[#98a2b3]">
                  {!scheduledDate
                    ? "Leave empty to save as draft. Pick a date + hour to schedule for auto-dispatch."
                    : deliveryMode === "absolute"
                      ? <>Fires at <strong className="text-[#2f2b54]">{new Date(scheduledAt).toLocaleString()}</strong> (your local time, ~15 min margin from the scheduler).</>
                      : <>Each user receives this email at <strong className="text-[#2f2b54]">{String(scheduledHour).padStart(2, "0")}:00 local time</strong> on <strong className="text-[#2f2b54]">{scheduledDate}</strong> in their own timezone. Users without a saved timezone fall back to the server's scheduler TZ.</>}
                </p>
              </div>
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
function TriggerModal({ trigger, templates, onClose, onSaved, onError }: {
  trigger: EmailTrigger | null
  templates: MarketingTemplate[]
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
  const [sendAtHour, setSendAtHour] = useState<number | null>(trigger?.sendAtHour ?? null)
  const [sendAtMode, setSendAtMode] = useState<"scheduler" | "user_local">(trigger?.sendAtMode || "scheduler")
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!name.trim() || !subject.trim() || !html.trim()) {
      onError("Name, subject and body are required.")
      return
    }
    setSaving(true)
    try {
      if (trigger) {
        await updateEmailTrigger(trigger.id, { name, subject, html, condition, filter, isActive, sendAtHour, sendAtMode })
      } else {
        await createEmailTrigger({ name, subject, html, condition, filter, isActive, sendAtHour, sendAtMode })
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
        <div className="w-full max-w-3xl max-h-[95dvh] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{trigger ? "Edit trigger" : "New trigger"}</h2>
            <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            {templates.length > 0 && (
              <UseTemplatePicker
                templates={templates}
                onPick={(t) => { setSubject(t.subject); setHtml(t.html) }}
              />
            )}
            <Field label="Internal name">
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls(false)} placeholder="e.g. Reactivate inactive signups" />
            </Field>
            <Field label="Email subject">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls(false)} placeholder="What recipients see" />
            </Field>
            <Field label="Body">
              <SimpleEmailEditor value={html} onChange={setHtml} />
            </Field>

            {trigger?.isSystem && (
              <div className="rounded-2xl border border-[#e9e3ff] bg-[#f7f3ff] px-4 py-3 text-[11px] text-[#5e51a8] leading-relaxed">
                <strong className="font-bold">System trigger.</strong> Fired automatically by the auth flow — you can edit subject + body but condition, schedule and delete are locked.
                {condition.type === "system_email_verify" && (
                  <> Use the placeholder <code className="bg-white border border-[#e9e3ff] rounded px-1 py-0.5 mx-0.5">{"{{verifyUrl}}"}</code> for the verification link.</>
                )}
                {condition.type === "system_password_reset" && (
                  <> Use the placeholder <code className="bg-white border border-[#e9e3ff] rounded px-1 py-0.5 mx-0.5">{"{{resetUrl}}"}</code> for the reset link.</>
                )}
              </div>
            )}
            <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 flex flex-col gap-3">
              <span className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">When to fire</span>
              <div className="flex flex-col sm:flex-row gap-3 items-end">
                <div className="flex-1 min-w-0 w-full">
                  {trigger?.isSystem ? (
                    // System trigger: condição é fixa (referência do auth.ts).
                    <div>
                      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1.5">Condition (locked)</div>
                      <div className="w-full h-10 px-3 rounded-2xl border border-[#e6e8ec] bg-[#f0f2f6] text-sm font-semibold text-[#64748b] flex items-center">
                        {conditionLabel(condition)}
                      </div>
                    </div>
                  ) : (
                    <MktSelect
                      label="Condition"
                      value={condition.type}
                      onChange={(v) => setCondition({ ...condition, type: v as any })}
                      options={[
                        { value: "signup_no_send",       label: "After signup, no email sent",      hint: "Onboard creators who never sent" },
                        { value: "signup_no_verify",     label: "After signup, email not verified", hint: "Nudge unverified accounts" },
                        { value: "verify_no_send",       label: "After verify, no email sent",      hint: "Reactivate verified-but-quiet creators" },
                        { value: "signup_no_template",   label: "After signup, no template",        hint: "Push them to create their first template" },
                        { value: "first_reply_received", label: "After first reply received",       hint: "Celebrate their first brand reply" },
                        { value: "quota_near_limit",     label: "Quota near monthly limit",         hint: "Upsell when they hit X% of the plan limit" },
                      ]}
                    />
                  )}
                </div>
                {trigger?.isSystem ? null : condition.type === "quota_near_limit" ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <input type="number" min={10} max={100} value={condition.quotaPercent ?? 80} onChange={(e) => setCondition({ ...condition, quotaPercent: Number(e.target.value) || 80 })} className="w-20 h-10 px-3 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40" />
                    <span className="text-xs text-[#64748b]">% of limit</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 shrink-0">
                    <input type="number" min={0} max={365} value={condition.daysAfter || 0} onChange={(e) => setCondition({ ...condition, daysAfter: Math.max(0, Number(e.target.value) || 0) })} className="w-20 h-10 px-3 rounded-2xl border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40" />
                    <span className="text-xs text-[#64748b]">days</span>
                  </div>
                )}
              </div>
              {condition.type === "first_reply_received" && (
                <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5">
                  Set days to <strong>0</strong> for an immediate "congrats" email.
                </p>
              )}

              {/* Delivery time — escondido pra system triggers (event-driven). */}
              {!trigger?.isSystem && <div className="border-t border-[#e6e8ec] pt-3 mt-1 flex flex-col gap-3">
                <MktSelect
                  label="Delivery time mode"
                  value={sendAtMode}
                  onChange={(v) => setSendAtMode(v as "scheduler" | "user_local")}
                  options={[
                    { value: "scheduler",  label: "Server time",      hint: "Hour in the scheduler timezone (same for everyone)" },
                    { value: "user_local", label: "User local time",  hint: "Each user gets it at their own local hour" },
                  ]}
                />
                <MktSelect
                  label="Hour"
                  value={sendAtHour === null ? "any" : String(sendAtHour)}
                  onChange={(v) => setSendAtHour(v === "any" ? null : Number(v))}
                  options={[
                    { value: "any", label: "Any time", hint: "Fires on the next scheduler tick after the user matches" },
                    ...Array.from({ length: 24 }, (_, h) => ({
                      value: String(h),
                      label: `${String(h).padStart(2, "0")}:00`,
                      hint:  h === 0 ? "Midnight" : h === 12 ? "Noon" : undefined,
                    })),
                  ]}
                />
                {sendAtHour !== null && (
                  <p className="text-[11px] text-[#98a2b3]">
                    {sendAtMode === "user_local"
                      ? <>Each user receives this email at <strong className="text-[#2f2b54]">{String(sendAtHour).padStart(2, "0")}:00</strong> in their own timezone. Users without a saved timezone fall back to the server's scheduler TZ.</>
                      : <>Fires once a day at <strong className="text-[#2f2b54]">{String(sendAtHour).padStart(2, "0")}:00</strong> in the scheduler timezone.</>}
                  </p>
                )}
              </div>}

              {!trigger?.isSystem && (
                <p className="text-[11px] text-[#64748b] border-t border-[#e6e8ec] pt-3 mt-1">
                  <strong className="text-[#2f2b54]">How it runs:</strong> the scheduler checks every 15 min for users who match
                  this condition. Each user receives this trigger <strong>at most once ever</strong> (dedup is per user × trigger).
                </p>
              )}
            </div>

            {/* Filter + Active escondidos pra system triggers — não fazem sentido
                (são event-driven e a "elegibilidade" é do próprio fluxo de auth). */}
            {!trigger?.isSystem && <FilterEditor filter={filter} onChange={setFilter} />}

            {!trigger?.isSystem && (
              <label className="inline-flex items-center gap-2 text-sm text-[#2f2b54] cursor-pointer">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="w-4 h-4 accent-[#5e51a8]" />
                <span className="font-semibold">Active</span>
                <span className="text-[11px] text-[#98a2b3]">(scheduler will pick it up)</span>
              </label>
            )}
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

// Quebra uma ISO date em { date: "YYYY-MM-DD", hour: 0..23 } pra preencher
// os 2 inputs separados. Hora local do browser — admin escolhe na zona dele.
// ===== Date helpers pros filtros do overview =====
function todayISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
function dateNDaysAgoISO(n: number): string {
  const d = new Date(Date.now() - n * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
/** "Jan 5 → Mar 12, 2026" / "2026" / "last 30 days" — label humano pra UI */
function formatRangeLabel(since: string, until: string): string {
  if (!since || !until) return ""
  const s = new Date(since), u = new Date(until)
  const sameYear = s.getFullYear() === u.getFullYear()
  const yEnd = u.getFullYear()
  // Ano cheio (Jan 1 → Dec 31 ou today) — mostra só o ano
  if (sameYear && s.getMonth() === 0 && s.getDate() === 1) {
    const isFullYear = u.getMonth() === 11 && u.getDate() === 31
    const isYearToToday = until === todayISO()
    if (isFullYear || isYearToToday) return String(yEnd)
  }
  const fmt = (d: Date, showY: boolean) => d.toLocaleDateString(undefined, {
    month: "short",
    day:   "numeric",
    ...(showY ? { year: "numeric" } : {}),
  })
  return sameYear
    ? `${fmt(s, false)} → ${fmt(u, true)}`
    : `${fmt(s, true)} → ${fmt(u, true)}`
}

function splitScheduled(iso: string): { date: string; hour: number } {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    hour: d.getHours(),
  }
}

// Combina date "YYYY-MM-DD" + hour 0..23 numa string ISO-compatible que
// new Date() entende como hora local. Salvo como UTC quando vai pro backend.
function combineScheduled(date: string, hour: number): string {
  if (!date) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date}T${pad(hour)}:00:00`
}

// Renderiza o schedule de uma campanha em formato humano. Trata os 2 modos:
//   absolute   → instante UTC convertido pra local do browser do admin
//   user_local → date + hour interpretados no TZ DE CADA destinatário,
//                então NÃO converte — mostra como "10:00 user-local time"
function formatSchedule(c: MarketingCampaign): string {
  if (c.deliveryMode === "user_local") {
    if (!c.scheduledLocalDate || c.scheduledLocalHour == null) return "no schedule set"
    const hour = String(c.scheduledLocalHour).padStart(2, "0")
    return `${c.scheduledLocalDate} at ${hour}:00 user-local time`
  }
  if (!c.scheduledAt) return "no schedule set"
  return new Date(c.scheduledAt).toLocaleString()
}

// ============================================================
// MktSelect — dropdown custom no padrão do AiSelect do user template
// (pages/InfluencerTemplate.tsx). Idêntico visualmente: chip clicável
// com chevron rotativo, popover com hint por opção, "active" em lavanda.
// ============================================================
function MktSelect({
  label, value, options, onChange, disabled,
}: {
  label: string
  value: string
  options: Array<{ value: string; label: string; hint?: string }>
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [open])

  const selected = options.find((o) => o.value === value) || options[0]

  return (
    <div className="min-w-0">
      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1.5">
        {label}
      </div>
      <div ref={wrapRef} className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`w-full h-10 flex items-center justify-between gap-2 px-3 rounded-2xl border bg-white text-sm transition disabled:opacity-50 disabled:cursor-not-allowed ${
            open
              ? "border-[#2f2b54] ring-2 ring-[#2f2b54]/10"
              : "border-[#e6e8ec] hover:border-[#2f2b54]/40"
          }`}
        >
          <span className="font-semibold text-[#2f2b54] truncate">{selected.label}</span>
          <ChevronDown size={14} className={`text-[#64748b] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden max-h-[260px] overflow-y-auto"
          >
            {options.map((opt) => {
              const active = opt.value === value
              return (
                <button
                  key={opt.value || "__auto"}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => { onChange(opt.value); setOpen(false) }}
                  className={`w-full px-3 py-2 text-left transition hover:bg-[#f8f9fb] ${active ? "bg-[#f7f3ff]" : ""}`}
                >
                  <div className={`text-sm font-semibold truncate ${active ? "text-[#5e51a8]" : "text-[#2f2b54]"}`}>
                    {opt.label}
                  </div>
                  {opt.hint && (
                    <div className="text-[11px] text-[#64748b] truncate">{opt.hint}</div>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// ============================================================
// USE TEMPLATE PICKER — bloco compacto que injeta subject+html
// no formulário (campaign ou trigger) quando o admin clica num template.
// ============================================================
function UseTemplatePicker({ templates, onPick }: {
  templates: MarketingTemplate[]
  onPick: (t: MarketingTemplate) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-2xl border border-[#e9e3ff] bg-[#f7f3ff] p-3">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between gap-2 text-xs font-bold text-[#5e51a8]"
      >
        <span className="inline-flex items-center gap-1.5"><FileCode size={12} /> Use a template ({templates.length})</span>
        <span className="text-[#98a2b3]">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {templates.map(t => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onPick(t)}
                className="w-full text-left bg-white border border-[#e6e8ec] rounded-xl p-2.5 hover:border-[#5e51a8]/40 transition"
              >
                <div className="text-xs font-bold text-[#2f2b54] truncate">{t.name}</div>
                <div className="text-[10px] text-[#64748b] truncate">{t.subject}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ============================================================
// TEMPLATES TAB
// ============================================================
function TemplatesTab({ templates, loading, onNew, onEdit, onDelete }: {
  templates: MarketingTemplate[]
  loading: boolean
  onNew: () => void
  onEdit: (t: MarketingTemplate) => void
  onDelete: (id: string, name?: string) => void
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm text-[#64748b]">{templates.length} template{templates.length === 1 ? "" : "s"} — reuse across broadcasts and triggers.</p>
        <button
          onClick={onNew}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-xs font-bold hover:opacity-90 transition"
        >
          <Plus size={13} /> New template
        </button>
      </div>
      {loading && templates.length === 0 ? (
        <p className="text-sm text-[#64748b] py-10 text-center">Loading…</p>
      ) : templates.length === 0 ? (
        <div className="border-2 border-dashed border-[#e6e8ec] rounded-3xl p-10 text-center">
          <FileCode size={28} className="text-[#98a2b3] mx-auto mb-2" />
          <p className="text-sm text-[#64748b]">No templates yet. Create one to reuse in broadcasts or triggers.</p>
        </div>
      ) : (
        <ul className="rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#f0f2f6]">
          {templates.map(t => (
            <li key={t.id} className="px-4 py-3 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-[#2f2b54] truncate">{t.name}</div>
                <div className="text-[11px] text-[#64748b] truncate">{t.subject}</div>
              </div>
              <button onClick={() => onEdit(t)} className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5e51a8] hover:text-[#bf2d99]">
                <Edit3 size={11} /> Edit
              </button>
              <button onClick={() => onDelete(t.id, t.name)} className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:opacity-80">
                <Trash2 size={11} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ============================================================
// TEMPLATE MODAL
// ============================================================
function TemplateModal({ template, onClose, onSaved, onError }: {
  template: MarketingTemplate | null
  onClose: () => void
  onSaved: () => void
  onError: (msg: string) => void
}) {
  const [name, setName] = useState(template?.name || "")
  const [subject, setSubject] = useState(template?.subject || "")
  const [html, setHtml] = useState(template?.html || "")
  const [saving, setSaving] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const canPreview = !!(subject.trim() || html.trim())

  async function save() {
    if (!name.trim() || !subject.trim() || !html.trim()) {
      onError("Name, subject and body are required.")
      return
    }
    setSaving(true)
    try {
      if (template) await updateMarketingTemplate(template.id, { name, subject, html })
      else await createMarketingTemplate({ name, subject, html })
      onSaved()
    } catch (e: any) {
      onError(e?.message || "Save failed")
      setSaving(false)
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose() }}>
        <div className="w-full max-w-3xl max-h-[95dvh] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-base font-bold text-[#2f2b54]">{template ? "Edit template" : "New template"}</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPreview((v) => !v)}
                disabled={saving || !canPreview}
                title={canPreview ? "Toggle final email preview" : "Type a subject or body to preview"}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed ${
                  showPreview
                    ? "bg-[#f7f3ff] text-[#5e51a8] border border-[#5e51a8]/40"
                    : "bg-white text-[#5e51a8] border border-[#e6e8ec] hover:border-[#5e51a8]/40"
                }`}
              >
                <Eye size={12} /> {showPreview ? "Hide preview" : "Preview"}
              </button>
              <button
                type="button"
                onClick={() => setAiOpen(true)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-gradient-to-r from-[#bf2d99] to-[#5e51a8] text-white text-xs font-bold hover:opacity-90 transition disabled:opacity-50"
                title="Generate with AI"
              >
                <Sparkles size={12} /> AI
              </button>
              <button onClick={onClose} disabled={saving} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            <Field label="Internal name">
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls(false)} placeholder="e.g. Welcome onboarding v2" />
            </Field>
            <Field label="Email subject">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls(false)} placeholder="Default subject line" />
            </Field>
            <Field label="Body">
              <SimpleEmailEditor value={html} onChange={setHtml} />
            </Field>
            <p className="text-[11px] text-[#98a2b3]">
              Placeholders supported per recipient: <code>{"{{firstName}}"}</code>, <code>{"{{plan}}"}</code>, <code>{"{{platformName}}"}</code>. Empty ones are stripped (no "Hi ,").
            </p>
            {/* Preview do email final (com footer de unsub + placeholders preenchidos
                com valores sample) — controlado pelo toggle "Preview" no header. */}
            {showPreview && canPreview && (
              <EmailPreview
                subject={previewFill(subject)}
                html={withSampleFooter(previewFill(html))}
                title="Final email preview (sample recipient)"
              />
            )}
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

      {aiOpen && (
        <AiPromptModal
          onClose={() => setAiOpen(false)}
          onGenerated={(t) => {
            setName(t.name)
            setSubject(t.subject)
            setHtml(t.html)
            setAiOpen(false)
          }}
          onError={onError}
        />
      )}
    </Portal>
  )
}

// ============================================================
// AI PROMPT MODAL — gera via OpenAI, preenche o editor.
// Independente do template modal pra deixar a UX simples.
// ============================================================
function AiPromptModal({ onClose, onGenerated, onError }: {
  onClose: () => void
  onGenerated: (t: { name: string; subject: string; html: string }) => void
  onError: (msg: string) => void
}) {
  const [prompt, setPrompt] = useState("")
  const [tone, setTone] = useState<"friendly" | "professional" | "playful" | "warm" | "urgent" | "casual" | "">("")
  const [length, setLength] = useState<"tiny" | "short" | "medium" | "long" | "">("")
  const [language, setLanguage] = useState<"en" | "pt" | "es" | "">("")
  const [busy, setBusy] = useState(false)

  async function generate() {
    if (prompt.trim().length < 5) {
      onError("Describe what the email should be about (min 5 chars).")
      return
    }
    setBusy(true)
    try {
      const r = await aiGenerateMarketingTemplate({
        prompt: prompt.trim(),
        tone:     (tone || undefined) as any,
        length:   (length || undefined) as any,
        language: (language || undefined) as any,
      })
      onGenerated(r)
    } catch (e: any) {
      onError(e?.message || "AI failed")
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1010] bg-black/40 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}
    >
      <div className="w-full max-w-xl rounded-3xl bg-white shadow-2xl overflow-hidden flex flex-col max-h-[95dvh]">
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
          <h2 className="text-base font-bold text-[#2f2b54] inline-flex items-center gap-2"><Sparkles size={16} className="text-[#bf2d99]" /> Generate with AI</h2>
          <button onClick={onClose} disabled={busy} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
          <Field label="What's this email about?">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value.slice(0, 800))}
              placeholder="e.g. Announce we just launched a new AI brand-fit recommendation feature. Aimed at Free users to nudge them to Pro."
              rows={4}
              disabled={busy}
              className="w-full rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40 focus:ring-2 focus:ring-[#2f2b54]/10 transition disabled:opacity-60"
            />
            <div className="text-[10px] text-[#98a2b3] mt-1 text-right">{prompt.length}/800</div>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <MktSelect
              label="Tone"
              value={tone}
              disabled={busy}
              onChange={(v) => setTone(v as any)}
              options={[
                { value: "",             label: "Auto",         hint: "Let the AI choose" },
                { value: "friendly",     label: "Friendly",     hint: "Warm peer voice" },
                { value: "professional", label: "Professional", hint: "Polished SaaS" },
                { value: "playful",      label: "Playful",      hint: "Light and fun" },
                { value: "warm",         label: "Warm",         hint: "Personal & caring" },
                { value: "urgent",       label: "Urgent",       hint: "Direct, time-sensitive" },
                { value: "casual",       label: "Casual",       hint: "Almost-DM short" },
              ]}
            />
            <MktSelect
              label="Length"
              value={length}
              disabled={busy}
              onChange={(v) => setLength(v as any)}
              options={[
                { value: "",       label: "Auto",   hint: "Let the AI choose" },
                { value: "tiny",   label: "Tiny",   hint: "30–60 words" },
                { value: "short",  label: "Short",  hint: "60–120 words" },
                { value: "medium", label: "Medium", hint: "130–220 words" },
                { value: "long",   label: "Long",   hint: "230–320 words" },
              ]}
            />
            <MktSelect
              label="Language"
              value={language}
              disabled={busy}
              onChange={(v) => setLanguage(v as any)}
              options={[
                { value: "",   label: "Auto",      hint: "Match the prompt" },
                { value: "en", label: "English",   hint: "Whole email in English" },
                { value: "pt", label: "Português", hint: "Em português (BR)" },
                { value: "es", label: "Español",   hint: "En español neutro" },
              ]}
            />
          </div>
        </div>
        <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center gap-2 bg-[#fafbfc]">
          <button onClick={onClose} disabled={busy} className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50">Cancel</button>
          <div className="flex-1" />
          <button
            onClick={generate}
            disabled={busy || prompt.trim().length < 5}
            className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-gradient-to-r from-[#bf2d99] to-[#5e51a8] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-50"
          >
            {busy ? <><RefreshCw size={14} className="animate-spin" /> Generating…</> : <><Sparkles size={14} /> Generate</>}
          </button>
        </div>
      </div>
    </div>
  )
}

// ============================================================
// CAMPAIGN DETAIL MODAL — métricas + TODAS as sends + clicks
// ============================================================
function CampaignDetailModal({ campaignId, onClose, onError }: {
  campaignId: string
  onClose: () => void
  onError: (msg: string) => void
}) {
  const [data, setData] = useState<MarketingCampaignDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    getMarketingCampaign(campaignId)
      .then((d) => { if (alive) setData(d) })
      .catch((e) => onError(e?.message || "Failed to load"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [campaignId])

  const sent = data?.stats?.sent || 0
  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
        <div className="w-full max-w-4xl max-h-[95dvh] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#2f2b54] truncate inline-flex items-center gap-2">
                <Megaphone size={16} className="text-[#5e51a8]" /> {data?.name || "Campaign"}
              </h2>
              <p className="text-[11px] text-[#64748b] truncate">{data?.subject}</p>
              {data && (
                <p className="text-[10px] text-[#98a2b3] mt-0.5">
                  {data.deliveryMode === "user_local" ? "User-local" : "Absolute"} delivery
                  {data.sentAt ? ` · sent ${new Date(data.sentAt).toLocaleString()}` : data.scheduledAt ? ` · scheduled ${new Date(data.scheduledAt).toLocaleString()}` : ""}
                </p>
              )}
            </div>
            <button onClick={onClose} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            {loading ? (
              <p className="text-sm text-[#64748b]">Loading…</p>
            ) : data ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <Metric label="Recipients"      value={data.stats?.recipients || 0} />
                  <Metric label="Sent"            value={sent} accent="emerald" />
                  <Metric label="Opened"          value={data.stats?.opened || 0} accent="purple" sub={pct(data.stats?.opened, sent)} />
                  <Metric label="Clicked"         value={data.stats?.clicked || 0} accent="pink" sub={pct(data.stats?.clicked, sent)} />
                  <Metric label="Bounced"         value={data.stats?.bounced || 0} accent="red" />
                  <Metric label="Failed"          value={data.stats?.failed || 0} />
                  <Metric label="Skipped opt-out" value={data.stats?.skippedOptOut || 0} />
                  <Metric label="Unsubscribed"    value={data.stats?.unsubscribed || 0} accent="amber" />
                </div>

                <EmailPreview subject={data.subject} html={data.html} />

                <DetailMetaGrid items={[
                  { label: "Delivery mode", value: data.deliveryMode === "user_local" ? "User local time" : "Absolute (server time)" },
                  data.scheduledAt
                    ? { label: "Scheduled at", value: new Date(data.scheduledAt).toLocaleString() }
                    : data.scheduledLocalDate
                      ? { label: "Scheduled at", value: `${data.scheduledLocalDate} · ${String(data.scheduledLocalHour ?? 0).padStart(2, "0")}:00 user-local` }
                      : { label: "Scheduled at", value: "—" },
                  { label: "Sent at",     value: data.sentAt ? new Date(data.sentAt).toLocaleString() : "—" },
                  { label: "Created at",  value: new Date(data.createdAt).toLocaleString() },
                  { label: "Plans",       value: (data.filter?.plans?.length ? data.filter.plans.join(", ") : "all") },
                  { label: "Verified only", value: data.filter?.verifiedOnly ? "yes" : "no" },
                  { label: "Min days signup", value: data.filter?.minDaysSinceSignup != null ? String(data.filter.minDaysSinceSignup) : "any" },
                  { label: "Max days signup", value: data.filter?.maxDaysSinceSignup != null ? String(data.filter.maxDaysSinceSignup) : "any" },
                ]} />

                <SendsList load={(opts) => listCampaignSends(campaignId, opts)} />
              </>
            ) : (
              <p className="text-sm text-red-600">Couldn't load campaign details.</p>
            )}
          </div>
        </div>
      </div>
    </Portal>
  )
}

// ============================================================
// TRIGGER DETAIL MODAL — métricas + TODAS as sends + clicks
// ============================================================
function TriggerDetailModal({ triggerId, onClose, onError }: {
  triggerId: string
  onClose: () => void
  onError: (msg: string) => void
}) {
  const [data, setData] = useState<EmailTriggerDetail | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    getEmailTrigger(triggerId)
      .then((d) => { if (alive) setData(d) })
      .catch((e) => onError(e?.message || "Failed to load"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [triggerId])

  const sent = data?.stats?.totalSent || 0
  return (
    <Portal>
      <div className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
        <div className="w-full max-w-4xl max-h-[95dvh] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden">
          <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#2f2b54] truncate inline-flex items-center gap-2">
                <AlertCircle size={16} className="text-[#5e51a8]" /> {data?.name || "Trigger"}
              </h2>
              <p className="text-[11px] text-[#64748b] truncate">{data?.subject}</p>
              {data && (
                <p className="text-[10px] text-[#98a2b3] mt-0.5">
                  {conditionLabel(data.condition)}
                  {data.sendAtHour !== null && ` · ${String(data.sendAtHour).padStart(2, "0")}:00 ${data.sendAtMode === "user_local" ? "user local" : "server time"}`}
                  {data.stats?.lastRunAt && ` · last run ${new Date(data.stats.lastRunAt).toLocaleString()}`}
                  {` · ${data.isActive ? "active" : "paused"}`}
                </p>
              )}
            </div>
            <button onClick={onClose} className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 flex flex-col gap-4 [&>*]:shrink-0">
            {loading ? (
              <p className="text-sm text-[#64748b]">Loading…</p>
            ) : data ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <Metric label="Sent total"   value={sent} accent="emerald" />
                  <Metric label="Opened"       value={data.stats?.totalOpened || 0} accent="purple" sub={pct(data.stats?.totalOpened, sent)} />
                  <Metric label="Clicked"      value={data.stats?.totalClicked || 0} accent="pink" sub={pct(data.stats?.totalClicked, sent)} />
                  <Metric label="Bounced"      value={data.stats?.totalBounced || 0} accent="red" />
                </div>

                <EmailPreview subject={data.subject} html={data.html} />

                <DetailMetaGrid items={[
                  { label: "Condition",   value: conditionLabel(data.condition) },
                  { label: "Active",      value: data.isActive ? "yes" : "no (paused)" },
                  { label: "Delivery time mode", value: data.sendAtMode === "user_local" ? "User local time" : "Server time" },
                  { label: "Send at hour", value: data.sendAtHour !== null ? `${String(data.sendAtHour).padStart(2, "0")}:00` : "any time" },
                  { label: "Plans",       value: (data.filter?.plans?.length ? data.filter.plans.join(", ") : "all") },
                  { label: "Verified only", value: data.filter?.verifiedOnly ? "yes" : "no" },
                  { label: "Min days signup", value: data.filter?.minDaysSinceSignup != null ? String(data.filter.minDaysSinceSignup) : "any" },
                  { label: "Max days signup", value: data.filter?.maxDaysSinceSignup != null ? String(data.filter.maxDaysSinceSignup) : "any" },
                  { label: "Last run",    value: data.stats?.lastRunAt ? new Date(data.stats.lastRunAt).toLocaleString() : "—" },
                  { label: "Created at",  value: new Date(data.createdAt).toLocaleString() },
                ]} />

                <SendsList load={(opts) => listTriggerSends(triggerId, opts)} />
              </>
            ) : (
              <p className="text-sm text-red-600">Couldn't load trigger details.</p>
            )}
          </div>
        </div>
      </div>
    </Portal>
  )
}

// ============================================================
// EMAIL PREVIEW — mostra subject + render do HTML body com toggle
// pra ver o source. Compartilhado entre campaign/trigger detail e template modal.
// shrink-0 garante que o bloco mantém altura natural dentro de um flex-col
// scroll body (senão o flex compress reduz e some content sem scroll).
// ============================================================
function EmailPreview({ subject, html, title }: { subject: string; html: string; title?: string }) {
  const [view, setView] = useState<"rendered" | "source">("rendered")
  return (
    <div className="shrink-0 rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#f0f2f6] flex items-center gap-2 flex-wrap">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
          <Mail size={11} /> {title || "Email preview"}
        </div>
        <div className="flex-1" />
        <div className="flex items-center gap-1 bg-[#f0f2f6] p-0.5 rounded-full">
          {(["rendered", "source"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
                view === v ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"
              }`}
            >
              {v === "rendered" ? "Rendered" : "HTML source"}
            </button>
          ))}
        </div>
      </div>
      <div className="px-4 py-2 border-b border-[#f0f2f6] bg-[#fafbfc] text-xs break-words">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mr-2">Subject</span>
        <span className="font-semibold text-[#2f2b54]">{subject}</span>
      </div>
      {view === "rendered" ? (
        // overflow-x-auto pra wide HTML (CTAs com padding fixo, tabelas) não
        // ficarem clipped — scroll horizontal natural se passar do width.
        <div className="px-4 py-4 text-[#2f2b54] overflow-x-auto">
          <div
            className="prose prose-sm max-w-none [&_h2]:mt-0 [&_p]:my-2 [&_ul]:my-2 [&_ol]:my-2"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </div>
      ) : (
        <pre className="px-4 py-3 text-[11px] text-[#64748b] whitespace-pre-wrap break-words font-mono">{html}</pre>
      )}
    </div>
  )
}

// ============================================================
// CONFIRM DIALOG — substitui window.confirm() em ações destrutivas.
// Tone controla cor do header + botão (danger=red, warning=amber, primary=purple).
// Mensagem aceita ReactNode pra permitir <strong>/spans no texto.
// ============================================================
type ConfirmDialogProps = {
  title: string
  message: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone: "danger" | "warning" | "primary"
  icon?: "trash" | "pause" | "send" | "alert"
  onConfirm: () => void | Promise<void>
  onClose:   () => void
}

function ConfirmDialog({
  title, message, confirmLabel = "Confirm", cancelLabel = "Cancel",
  tone, icon = "alert", onConfirm, onClose,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false)

  // Esc fecha; Enter confirma. ALW pra não bloquear leitores de tela.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (busy) return
      if (e.key === "Escape") onClose()
      if (e.key === "Enter")  handleConfirm()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy])

  async function handleConfirm() {
    if (busy) return
    try {
      setBusy(true)
      await onConfirm()
    } finally {
      // onConfirm normalmente fecha o diálogo via setConfirmDlg(null) externamente;
      // mas se algo der errado e não fechar, restauramos o estado pra clique novo.
      setBusy(false)
    }
  }

  const accent =
    tone === "danger"
      ? { iconBg: "bg-red-100",    iconFg: "text-red-600",    btn: "bg-red-600 hover:bg-red-700" }
    : tone === "warning"
      ? { iconBg: "bg-amber-100",  iconFg: "text-amber-700",  btn: "bg-gradient-to-br from-[#e87428] to-[#bf2d99] hover:opacity-90" }
      : { iconBg: "bg-[#f7f3ff]",  iconFg: "text-[#5e51a8]",  btn: "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] hover:opacity-90" }

  const Icon = icon === "trash" ? Trash2 : icon === "pause" ? Pause : icon === "send" ? Send : AlertCircle

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
        onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}
      >
        <div className="w-full max-w-md rounded-3xl bg-white shadow-2xl overflow-hidden flex flex-col">
          <div className="px-6 pt-6 pb-4 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <div className={`shrink-0 w-11 h-11 rounded-2xl ${accent.iconBg} flex items-center justify-center ${accent.iconFg}`}>
                <Icon size={20} />
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-base font-bold text-[#2f2b54] leading-tight">{title}</h2>
                <p className="text-[13px] text-[#64748b] mt-1.5 leading-relaxed">{message}</p>
              </div>
            </div>
          </div>
          <div className="px-6 pb-5 pt-3 flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={busy}
              autoFocus
              className={`inline-flex items-center gap-2 px-5 h-10 rounded-full text-sm font-bold text-white transition disabled:opacity-50 ${accent.btn}`}
            >
              {busy ? <><RefreshCw size={14} className="animate-spin" /> Working…</> : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

// Helpers do preview: substitui {{placeholders}} por valores sample e
// adiciona o mesmo footer (com link de unsub fake) que o mailer injeta
// em runtime — pra o admin ver EXATAMENTE como o destinatário recebe.
const PREVIEW_SAMPLE: Record<string, string> = {
  firstName:    "Alex",
  plan:         "Pro",
  platformName: "WeCollably",
  companyName:  "Brand Name",
}
function previewFill(s: string): string {
  return (s || "").replace(
    /([ \t])?\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g,
    (_m, leadingWs, rawKey) => {
      const key = String(rawKey)
      const val = PREVIEW_SAMPLE[key] ?? PREVIEW_SAMPLE[key.toLowerCase()] ?? PREVIEW_SAMPLE[key[0].toLowerCase() + key.slice(1)]
      if (val && String(val).trim()) return (leadingWs || "") + String(val).trim()
      return ""
    },
  )
}
function withSampleFooter(html: string): string {
  const footer = `
    <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e6e8ec;font-family:Inter,Arial,sans-serif;font-size:11px;color:#98a2b3;text-align:center;">
      You're getting this because you have a WeCollably account.<br/>
      <a href="#" style="color:#5e51a8;text-decoration:underline;">Unsubscribe from marketing emails</a>
    </div>`
  return html.includes("</body>")
    ? html.replace(/<\/body>/i, `${footer}</body>`)
    : html + footer
}

// ============================================================
// DETAIL META GRID — key/value grid pra metadata de filter/schedule/etc.
// ============================================================
function DetailMetaGrid({ items }: { items: Array<{ label: string; value: string }> }) {
  return (
    <div className="shrink-0 rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      <div className="px-4 py-2 border-b border-[#f0f2f6] text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">
        Metadata
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#f0f2f6]">
        {items.map((it, i) => (
          <div key={i} className="bg-white px-3 py-2 min-w-0">
            <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{it.label}</div>
            {/* break-words em vez de truncate — não corta info, só quebra linha */}
            <div className="text-[11px] text-[#2f2b54] break-words">{it.value}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ============================================================
// SENDS LIST — compartilhado entre campaign e trigger detail.
// Cada linha expande pra mostrar histórico de cliques (URL + IP + UA + timestamp).
// ============================================================
function SendsList({ load }: {
  /** Loader paginado — recebe (status, skip) e retorna a página de sends.
   *  Decoupled da source (campaign vs trigger) pra reuso entre detail modals. */
  load: (opts: { status?: "opened" | "clicked" | "bounced" | "unsub" | "error"; skip: number; limit: number }) => Promise<MarketingDetailSendsResponse>
}) {
  const PAGE_SIZE = 50
  const [filter, setFilter] = useState<"all" | "opened" | "clicked" | "bounced" | "unsub" | "error">("all")
  const [expanded, setExpanded] = useState<string | null>(null)
  const [items, setItems] = useState<MarketingSendRow[]>([])
  const [total, setTotal] = useState<number | undefined>(undefined)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Reset + reload sempre que o filtro mudar
  useEffect(() => {
    let alive = true
    setLoading(true)
    setErr(null)
    setExpanded(null)
    load({ status: filter === "all" ? undefined : filter, skip: 0, limit: PAGE_SIZE })
      .then((r) => {
        if (!alive) return
        setItems(r.data); setTotal(r.total); setHasMore(r.hasMore)
      })
      .catch((e) => alive && setErr(e?.message || "Failed to load sends"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter])

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const r = await load({ status: filter === "all" ? undefined : filter, skip: items.length, limit: PAGE_SIZE })
      setItems((prev) => [...prev, ...r.data])
      setHasMore(r.hasMore)
    } catch (e: any) {
      setErr(e?.message || "Failed to load more")
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      {/* Header: título + filter pill. Em mobile o pill quebra pra próxima linha
          se não couber; em desktop fica à direita junto. */}
      <div className="px-4 py-2.5 border-b border-[#f0f2f6] flex items-center gap-2 flex-wrap">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5 shrink-0">
          <Eye size={11} /> Sends ({total ?? items.length}{filter !== "all" && total != null ? ` filtered` : ""})
        </div>
        <div className="flex-1" />
        <div className="flex items-center gap-1 bg-[#f0f2f6] p-0.5 rounded-full flex-wrap">
          {([
            ["all", "All"], ["opened", "Opened"], ["clicked", "Clicked"],
            ["bounced", "Bounced"], ["unsub", "Unsub"], ["error", "Errors"],
          ] as const).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`px-2.5 h-6 rounded-full text-[10px] font-bold transition ${
                filter === k ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      {loading ? (
        <p className="text-xs text-[#64748b] px-4 py-6 text-center">Loading…</p>
      ) : err ? (
        <p className="text-xs text-red-600 px-4 py-6 text-center">{err}</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-[#98a2b3] italic px-4 py-6 text-center">
          {filter === "all" ? "No sends recorded yet." : "No sends match this filter."}
        </p>
      ) : (
        <ul className="divide-y divide-[#f0f2f6]">
          {items.map((s) => {
            const isOpen = expanded === s.id
            const hasClicks = s.clicks && s.clicks.length > 0
            return (
              <li key={s.id} className="text-xs">
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : s.id)}
                  className="w-full px-4 py-2.5 text-left hover:bg-[#fafbfc] transition"
                >
                  {/* Linha 1: recipient (flex-1) + badges em desktop + chevron */}
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-[#2f2b54] truncate">
                        {s.userName ? <>{s.userName} <span className="text-[#98a2b3] font-normal">· {s.email}</span></> : s.email}
                      </div>
                      <div className="text-[10px] text-[#98a2b3] flex items-center gap-1.5 flex-wrap mt-0.5">
                        {s.userPlan && <span className="uppercase font-bold text-[#5e51a8]">{s.userPlan}</span>}
                        {s.userTimezone && <span className="inline-flex items-center gap-0.5"><Globe size={9} /> {s.userTimezone}</span>}
                        {s.userEmailVerified === false && <span className="text-amber-700">unverified</span>}
                        <span>{formatSendDate(s.sentAt)}</span>
                      </div>
                    </div>
                    {/* Badges em desktop (sm+) */}
                    <div className="hidden sm:flex items-center gap-1 shrink-0">
                      <SendStatusBadges row={s} />
                    </div>
                    <ChevronDown size={12} className={`text-[#98a2b3] transition-transform shrink-0 ${isOpen ? "rotate-180" : ""}`} />
                  </div>
                  {/* Linha 2 (mobile só): badges */}
                  {hasAnyBadge(s) && (
                    <div className="sm:hidden flex items-center gap-1 flex-wrap mt-1.5">
                      <SendStatusBadges row={s} />
                    </div>
                  )}
                </button>
                {isOpen && (
                  <div className="px-4 pb-3 pt-1 bg-[#fafbfc] border-t border-[#f0f2f6] flex flex-col gap-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                      <DetailKV label="First open" value={s.firstOpenAt ? new Date(s.firstOpenAt).toLocaleString() : "—"} />
                      <DetailKV label="First click" value={s.firstClickAt ? new Date(s.firstClickAt).toLocaleString() : "—"} />
                      <DetailKV label="Bounced at" value={s.bouncedAt ? new Date(s.bouncedAt).toLocaleString() : "—"} />
                      <DetailKV label="Unsub at" value={s.unsubscribedAt ? new Date(s.unsubscribedAt).toLocaleString() : "—"} />
                    </div>
                    {s.providerMsgId && (
                      <div className="text-[10px] text-[#98a2b3] truncate"><span className="font-bold uppercase tracking-wider mr-1">Provider id</span>{s.providerMsgId}</div>
                    )}
                    {s.error && (
                      <div className="text-[10px] text-red-700 bg-red-50 border border-red-200 rounded-xl px-2 py-1.5">
                        <span className="font-bold uppercase tracking-wider mr-1">Error</span>{s.error}
                      </div>
                    )}
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1 mt-1">
                      <MousePointerClick size={10} /> Click history ({s.clicks.length})
                    </div>
                    {!hasClicks ? (
                      <p className="text-[10px] text-[#98a2b3] italic">No clicks tracked.</p>
                    ) : (
                      <ul className="flex flex-col gap-1">
                        {s.clicks.map((c, i) => (
                          <li key={i} className="rounded-xl bg-white border border-[#e6e8ec] px-2.5 py-1.5 flex items-center gap-2 flex-wrap text-[10px]">
                            <span className="text-[#98a2b3] tabular-nums shrink-0">{new Date(c.at).toLocaleString()}</span>
                            <a
                              href={c.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#5e51a8] hover:text-[#bf2d99] truncate flex-1 min-w-0 inline-flex items-center gap-1 font-mono"
                              title={c.url}
                            >
                              <ExternalLink size={9} className="shrink-0" />
                              <span className="truncate">{c.url}</span>
                            </a>
                            {c.ip && <span className="text-[#98a2b3] shrink-0">{c.ip}</span>}
                            {c.ua && (
                              <span className="text-[#98a2b3] shrink-0 truncate max-w-[160px]" title={c.ua}>{shortUA(c.ua)}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {hasMore && !loading && (
        <div className="px-4 py-3 border-t border-[#f0f2f6] flex items-center justify-center bg-[#fafbfc]">
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="inline-flex items-center gap-2 px-4 h-9 rounded-full bg-white border border-[#e6e8ec] text-xs font-bold text-[#5e51a8] hover:border-[#5e51a8]/40 disabled:opacity-50 transition"
          >
            {loadingMore ? <><RefreshCw size={12} className="animate-spin" /> Loading…</> : `Load more (${total != null ? `${items.length} of ${total}` : `${items.length} loaded`})`}
          </button>
        </div>
      )}
    </div>
  )
}

function DetailKV({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div>
      <div className="text-[11px] text-[#2f2b54] truncate" title={value}>{value}</div>
    </div>
  )
}

function shortUA(ua: string): string {
  // Heurística simples — só pra dar pista no popup. Não vale como detection real.
  if (/iPhone|iPad/.test(ua))    return "iOS Safari"
  if (/Android/.test(ua))         return "Android"
  if (/Edg\//.test(ua))           return "Edge"
  if (/Chrome\//.test(ua))        return "Chrome"
  if (/Firefox\//.test(ua))       return "Firefox"
  if (/Safari\//.test(ua))        return "Safari"
  if (/Gmail/i.test(ua))          return "Gmail"
  if (/Outlook/i.test(ua))        return "Outlook"
  return ua.slice(0, 30)
}

function pct(value: number | undefined, total: number): string | undefined {
  if (!total) return undefined
  const v = value || 0
  return `${Math.round((v / total) * 100)}%`
}

function Metric({ label, value, suffix, accent, sub }: {
  label: string
  value: number
  suffix?: string
  accent?: "emerald" | "purple" | "red" | "amber" | "pink"
  sub?: string
}) {
  const colorCls = accent === "emerald" ? "text-emerald-700"
    : accent === "purple" ? "text-[#5e51a8]"
    : accent === "red"    ? "text-red-700"
    : accent === "amber"  ? "text-amber-700"
    : accent === "pink"   ? "text-[#bf2d99]"
    : "text-[#2f2b54]"
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white px-3 py-2.5">
      <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div>
      <div className={`text-2xl font-bold tabular-nums ${colorCls}`}>
        {value}{suffix || ""}
      </div>
      {sub && <div className="text-[10px] text-[#98a2b3]">{sub}</div>}
    </div>
  )
}
