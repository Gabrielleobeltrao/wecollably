import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  X, Search as SearchIcon, ChevronLeft, ChevronRight, ChevronDown, CheckCircle2, AlertCircle,
  Mail, MapPin, Phone, MessageCircle, Send, Inbox as InboxIcon, FileText, RefreshCw,
  User as UserIcon, Plus, Trash2, Clock, Gift, Settings, Copy, Link2, Ban, RotateCcw,
  Megaphone, AlertTriangle, Instagram, Youtube, DollarSign, Wallet, UsersRound,
  Calendar, Repeat, Eye, Sparkles, Loader2,
  Play, Pause, Smartphone,
} from "lucide-react"
import Portal from "../components/Portal"
import ProfilePhotoZoom from "../components/ProfilePhotoZoom"
import Toast from "../components/Toast"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import AiSelect from "../components/AiSelect"
import {
  AI_TONE_OPTIONS, AI_LENGTH_OPTIONS, AI_GOAL_OPTIONS,
  AI_LANGUAGE_OPTIONS, AI_FORMAT_OPTIONS, AI_EMOJI_OPTIONS,
} from "../lib/aiGeneratorOptions"
import {
  isAdmin,
  listAdminUsers, getAdminUser, updateAdminUser, adminUpdateUserPushPreferences, getAdminConversation, adminUpdateAffiliateReferral,
  getAdminUserNotificationHistory,
  adminUpdateAffiliateAccess, adminUpdateAffiliateCommissionRate, adminSetAffiliateWithdrawalAccess, adminCreateAffiliateSupportCode, adminUpdateAffiliateSupportCode,
  toPublicUrl, planLabel, aiGenerateTemplate,
  checkUsernameAvailable, getAdminCampaignSchedule, adminCampaignAction, adminUpdateCampaign,
  listBrands, getBrand, getAdminUserActivity,
  type AdminUserRow, type AdminUserDetail, type AdminTemplate, type AdminConversationView,
  type AdminNotificationAuditEvent, type AdminNotificationAuditResponse,
  type AdminUserActivity, type AdminUserActivityWindow,
  type AdminCampaignSchedule, type AdminAddressEntry, type AdminCampaignActionKind,
  type AdminCampaignSettingsPatch, type Brand,
  type AiTone, type AiLength, type AiGoal, type AiLanguage, type AiFormat, type AiEmoji,
  type UserPushPreferences,
} from "../lib/api"
import { buildContactSchedule } from "../lib/contactSchedule"
import { effectiveStartDate } from "../lib/campaignSchedule"

type Tab = "account" | "settings" | "affiliate" | "templates" | "inbox" | "campaigns"

function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

function fmt(iso?: string) {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

function quotaResetLabel(user: AdminUserDetail["user"]) {
  if (user.plan === "free") return "Quotas reset (1st of month)"

  const hasActiveGrant = !!user.planGrantedAt
    && !!user.planExpiresAt
    && new Date(user.planExpiresAt).getTime() > Date.now()
  if (hasActiveGrant) return "Quotas reset (grant cycle)"

  if (["active", "trialing"].includes(user.stripe?.status || "")) {
    return "Quotas reset (billing date)"
  }
  return "Quotas reset (1st of month)"
}

export default function AdmUsers() {
  const navigate = useNavigate()

  // List state
  const [q, setQ] = useState("")
  const debouncedQ = useDebounced(q, 300)
  const [role, setRole] = useState<"" | "Creator" | "Adm" | "Business">("")
  // "gifted" é filtro sintético: planGrantedAt != null AND plan != free
  const [plan, setPlan] = useState<"" | "free" | "pro" | "plus" | "max" | "gifted">("")
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(() => {
    const saved = Number(localStorage.getItem("admUsers.perPage"))
    return [10, 20, 50, 100].includes(saved) ? saved : 20
  })

  const [rows, setRows] = useState<AdminUserRow[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  // Detail modal
  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<AdminUserDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [editing, setEditing] = useState<Partial<AdminUserDetail["user"]>>({})
  // Edits pendentes nos social accounts (não estão dentro de `editing` porque o
  // backend retorna em campo top-level). Só envia no PATCH platforms com diff.
  type SocialPatch = { handle?: string | null; followers?: number; mediaCount?: number; engagementRate?: number }
  const [editingSocials, setEditingSocials] = useState<Partial<Record<"instagram" | "tiktok" | "youtube", SocialPatch>>>({})
  // Resultado da checagem do email handle (username available / taken)
  const [usernameCheck, setUsernameCheck] = useState<{ checking: boolean; result: { available: boolean; reason?: string } | null }>({ checking: false, result: null })
  // Sub-modal de schedule completo da campanha (botão "View full schedule"
  // dentro do CampaignsPanel). Carrega queue + config e roda buildContactSchedule.
  const [scheduleCampaignId, setScheduleCampaignId] = useState<string | null>(null)
  // Sub-modal de editar settings da campanha (botão "Edit settings")
  const [editCampaign, setEditCampaign] = useState<Campaign | null>(null)
  const [planModalOpen, setPlanModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savingPushPreference, setSavingPushPreference] = useState<keyof UserPushPreferences | null>(null)
  const [tab, setTab] = useState<Tab>("account")
  const [activityWindow, setActivityWindow] = useState<AdminUserActivityWindow>("all")
  const [activityStats, setActivityStats] = useState<AdminUserActivity | null>(null)
  const [activityLoading, setActivityLoading] = useState(false)
  // Campanha selecionada no painel de campanhas (topo do popup). Default: a 1ª
  // do array (mais relevante via ordem do backend: active > paused > ...).
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>("")
  const [editingTemplate, setEditingTemplate] = useState<AdminTemplate | null>(null)
  // Sub-modal de AI generate dentro do popup do user (acionado do "+ New AI" card
  // ou do botão "AI" no header do editor). Resultado preenche o editingTemplate.
  const [aiCreate, setAiCreate] = useState<{ type: "initial" | "followup" | "opened_noreply" } | null>(null)
  const [aiPrompt, setAiPrompt] = useState("")
  const [aiGenerating, setAiGenerating] = useState(false)
  const [aiTone, setAiTone] = useState<AiTone | "">("")
  const [aiLength, setAiLength] = useState<AiLength | "">("")
  const [aiGoal, setAiGoal] = useState<AiGoal | "">("")
  const [aiLanguage, setAiLanguage] = useState<AiLanguage | "">("")
  const [aiFormat, setAiFormat] = useState<AiFormat | "">("")
  const [aiEmoji, setAiEmoji] = useState<AiEmoji | "">("")
  const [viewConv, setViewConv] = useState<AdminConversationView | null>(null)
  const [viewConvLoading, setViewConvLoading] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  async function openConversation(convId: string) {
    try {
      setViewConvLoading(true)
      const d = await getAdminConversation(convId)
      setViewConv(d)
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to load conversation" })
    } finally {
      setViewConvLoading(false)
    }
  }

  const listRef = useRef<HTMLDivElement>(null)

  // Gate admin
  useEffect(() => {
    let alive = true
    ;(async () => {
      const ok = await isAdmin().catch(() => false)
      if (!ok && alive) navigate("/HomeCreator", { replace: true })
    })()
    return () => { alive = false }
  }, [navigate])

  useEffect(() => { setPage(1) }, [debouncedQ, role, plan, perPage])
  useEffect(() => { localStorage.setItem("admUsers.perPage", String(perPage)) }, [perPage])

  // Load list
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setLoading(true)
        const resp = await listAdminUsers({ q: debouncedQ, role, plan, page, limit: perPage })
        if (!alive) return
        setRows(resp.data)
        setTotal(resp.total)
        setTotalPages(resp.totalPages)
      } catch (e: any) {
        if (alive) setErr(e?.message || "Failed to load")
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [debouncedQ, role, plan, page, perPage])

  // Load detail when openId changes
  useEffect(() => {
    if (!openId) { setDetail(null); setEditing({}); setEditingSocials({}); setUsernameCheck({ checking: false, result: null }); setTab("account"); setSelectedCampaignId(""); return }
    let alive = true
    ;(async () => {
      try {
        setDetailLoading(true)
        const d = await getAdminUser(openId)
        if (!alive) return
        setDetail(d)
        // Seleciona a 1ª campanha por default (vem ordenada do backend)
        setSelectedCampaignId(d.campaigns?.[0]?.id || "")
        // Nota: `role` propositadamente fora do editing — campo é informativo,
        // não editável pela UI pra evitar promoção acidental pra Adm. Pra mudar
        // role precisa direto no DB ou via endpoint dedicado com confirmação.
        setEditing({
          firstName: d.user.firstName,
          lastName:  d.user.lastName,
          username:  d.user.username || "",
          plan:      d.user.plan,
          planExpiresAt: d.user.planExpiresAt || null,
          emailVerified: d.user.emailVerified,
          phone:     d.user.phone,
          country:   d.user.country,
          city:      d.user.city,
          timezone:  d.user.timezone || "",
          address:   {
            street:       d.user.address?.street       || "",
            number:       d.user.address?.number       || "",
            complement:   d.user.address?.complement   || "",
            neighborhood: d.user.address?.neighborhood || "",
            state:        d.user.address?.state        || "",
            zipCode:      d.user.address?.zipCode      || "",
          },
          addresses:        d.user.addresses        || [],
          followupSettings: d.user.followupSettings || {},
          templates:        d.user.templates        || [],
        })
      } catch (e: any) {
        if (alive) setToast({ type: "error", message: e?.message || "Failed to load user" })
      } finally {
        if (alive) setDetailLoading(false)
      }
    })()
    return () => { alive = false }
  }, [openId])

  useEffect(() => {
    if (!openId) {
      setActivityStats(null)
      return
    }
    let alive = true
    setActivityLoading(true)
    setActivityStats(null)
    getAdminUserActivity(openId, activityWindow)
      .then(stats => { if (alive) setActivityStats(stats) })
      .catch((error: any) => {
        if (alive) setToast({ type: "error", message: error?.message || "Could not load activity summary." })
      })
      .finally(() => { if (alive) setActivityLoading(false) })
    return () => { alive = false }
  }, [openId, activityWindow])

  async function handlePushPreferenceChange(key: keyof UserPushPreferences) {
    if (!detail || !openId || savingPushPreference) return
    const current = detail.appExperience?.pushPreferences || { inbox: true, usage: true, billing: true, affiliate: true, productUpdates: true }
    const next = { ...current, [key]: !current[key] }
    setSavingPushPreference(key)
    try {
      const saved = await adminUpdateUserPushPreferences(openId, next)
      setDetail(previous => {
        if (previous?.user.id !== openId || !previous.appExperience) return previous
        return {
          ...previous,
          appExperience: {
            ...previous.appExperience,
            pushPreferences: saved,
          },
        }
      })
      setToast({ type: "success", message: "Notification preference updated." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Could not update notification preference." })
    } finally {
      setSavingPushPreference(null)
    }
  }

  async function handleSave() {
    if (!openId || !detail) return
    try {
      setSaving(true)
      const body: any = { ...editing }
      if (Object.keys(editingSocials).length > 0) body.socialAccounts = editingSocials
      await updateAdminUser(openId, body)
      setToast({ type: "success", message: "User updated." })
      // refresh detail + list row
      const d = await getAdminUser(openId)
      setDetail(d)
      setEditingSocials({})
      setRows(prev => prev.map(r =>
        r.id === openId
          ? { ...r, ...d.user, name: d.user.name }
          : r,
      ))
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to update" })
    } finally {
      setSaving(false)
    }
  }

  // Ações rápidas de campanha (start/pause/resume/complete/archive).
  // Após sucesso, refetch do detail pra atualizar status + events na UI.
  const [campaignActionBusy, setCampaignActionBusy] = useState(false)
  async function handleCampaignAction(campaignId: string, action: AdminCampaignActionKind) {
    if (!openId) return
    // Confirm pra ações destrutivas/irreversíveis
    if (action === "complete" && !confirm("Mark campaign as completed? Pending follow-ups will stop.")) return
    if (action === "archive"  && !confirm("Archive this campaign? It will no longer be active.")) return
    setCampaignActionBusy(true)
    try {
      await adminCampaignAction(campaignId, action)
      const d = await getAdminUser(openId)
      setDetail(d)
      setToast({ type: "success", message: `Campaign ${action}d.` })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || `Failed to ${action}` })
    } finally {
      setCampaignActionBusy(false)
    }
  }

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      {/* Header */}
      <div className="mt-10 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-[#2f2b54]">Users</h1>
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#f0f2f6] text-[#2f2b54]">
            {total} total
          </span>
        </div>
      </div>

      {/* Toolbar: search + filters */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 min-w-0">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or email…"
            className="w-full h-[40px] pl-10 pr-4 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40"
          />
          <SearchIcon size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as any)}
            className="appearance-none flex-1 sm:flex-none h-[40px] pl-4 pr-9 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold cursor-pointer focus:outline-none"
          >
            <option value="">All roles</option>
            <option value="Creator">Creator</option>
            <option value="Adm">Admin</option>
            <option value="Business">Business</option>
          </select>
          <select
            value={plan}
            onChange={(e) => setPlan(e.target.value as any)}
            className="appearance-none flex-1 sm:flex-none h-[40px] pl-4 pr-9 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold cursor-pointer focus:outline-none"
          >
            <option value="">All plans</option>
            <option value="free">Free</option>
            <option value="pro">Pro</option>
            <option value="plus">Plus</option>
            <option value="max">Max</option>
            {/* "Gifted" não é um plano — é filtro sintético pra ver só users
                com grant manual do admin. */}
            <option value="gifted">🎁 Gifted (admin grants)</option>
          </select>
        </div>
      </div>

      {/* Table-list */}
      <div ref={listRef} className="mt-6 rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="p-8 text-sm text-[#64748b] text-center">Loading…</div>
        ) : err ? (
          <div className="p-8 text-sm text-red-500 text-center">{err}</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-sm text-[#64748b] text-center">No users found.</div>
        ) : (
          <ul className="divide-y divide-[#e6e8ec]">
            {rows.map((u) => (
              <li key={u.id}>
                <button
                  onClick={() => setOpenId(u.id)}
                  className="w-full flex items-center gap-3 px-5 py-3 text-left hover:bg-[#f8f9fb] transition"
                >
                  <div className="relative w-9 h-9 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-xs font-bold shrink-0 overflow-hidden">
                    <span className="absolute inset-0 flex items-center justify-center">{(u.name || u.email).charAt(0).toUpperCase()}</span>
                    {u.profilePhotoUrl && <img src={toPublicUrl(u.profilePhotoUrl)} alt="" onError={(event) => { event.currentTarget.style.display = "none" }} className="absolute inset-0 h-full w-full object-cover" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#2f2b54] truncate">{u.name}</span>
                      {u.role === "Adm" && <Badge text="ADMIN" tone="purple" />}
                      {u.role === "Business" && <Badge text="BUSINESS" tone="gold" />}
                      {u.plan !== "free" && <PlanBadge plan={u.plan} />}
                      {/* Ícone de presente quando o plano veio de grant do admin
                          (não Stripe). Mostra ao lado do PlanBadge pra dar
                          contexto rápido — não conta como receita real. */}
                      {u.isGifted && (
                        <span
                          title="Granted by admin — not a paid Stripe subscription"
                          className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#f7f3ff] border border-[#e9e3ff] text-[#5e51a8]"
                        >
                          <Gift size={10} />
                        </span>
                      )}
                      {u.planExpiresAt && (
                        <span
                          title={`Expires ${new Date(u.planExpiresAt).toLocaleDateString()} — then reverts to free`}
                          className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-amber-100 text-amber-700 border border-amber-200 inline-flex items-center gap-1"
                        >
                          <Clock size={9} />
                          {Math.max(0, Math.ceil((new Date(u.planExpiresAt).getTime() - Date.now()) / 86400000))}d
                        </span>
                      )}
                      {!u.emailVerified && <Badge text="UNVERIFIED" tone="amber" />}
                    </div>
                    <div className="text-xs text-[#64748b] truncate">{u.email}</div>
                  </div>
                  <div className="hidden sm:flex flex-col items-end gap-0.5 shrink-0 text-xs">
                    <span className="text-[#64748b]">{fmt(u.createdAt)}</span>
                    <span className="text-[#98a2b3]">{u.totalEmailsSent} sent</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Pagination */}
      {rows.length > 0 && (
        <div className="mt-4 mb-10 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#64748b]">
            <span>
              Showing <span className="font-bold text-[#2f2b54]">{(page - 1) * perPage + 1}</span>
              {" – "}
              <span className="font-bold text-[#2f2b54]">{Math.min(page * perPage, total)}</span>
              {" of "}
              <span className="font-bold text-[#2f2b54]">{total}</span>
            </span>
            <span className="text-[#e6e8ec]">|</span>
            <label className="flex items-center gap-1.5">
              <span>Per page</span>
              <select
                value={perPage}
                onChange={(e) => setPerPage(Number(e.target.value))}
                className="appearance-none h-8 pl-3 pr-7 rounded-full border border-[#e6e8ec] bg-white text-xs font-bold text-[#2f2b54] cursor-pointer focus:outline-none"
              >
                {[10, 20, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                disabled={page <= 1 || loading}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="w-8 h-8 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft size={14} />
              </button>
              {getPageWindow(page, totalPages).map((p, i) =>
                p === "…" ? (
                  <span key={`dots-${i}`} className="px-1 text-xs text-[#98a2b3]">…</span>
                ) : (
                  <button
                    key={p}
                    onClick={() => setPage(p as number)}
                    disabled={loading}
                    className={`min-w-8 h-8 px-2.5 rounded-full text-xs font-bold transition ${
                      p === page
                        ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
                        : "border border-[#e6e8ec] text-[#2f2b54] hover:bg-[#f0f2f6]"
                    }`}
                  >
                    {p}
                  </button>
                ),
              )}
              <button
                disabled={page >= totalPages || loading}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="w-8 h-8 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===== Detail modal ===== */}
      {openId && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => setOpenId(null)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:w-[calc(100vw-2rem)] sm:h-[92vh] sm:max-w-[1600px] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative w-10 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-sm font-bold shrink-0 overflow-hidden">
                    <span className="absolute inset-0 flex items-center justify-center">{((detail?.user.name || detail?.user.email) ?? "?").charAt(0).toUpperCase()}</span>
                    {detail?.user.profilePhotoUrl && <ProfilePhotoZoom src={toPublicUrl(detail.user.profilePhotoUrl)} alt={detail.user.name || detail.user.email} onError={(event) => { event.currentTarget.style.display = "none" }} className="absolute inset-0 h-full w-full object-cover" />}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[#2f2b54] truncate">{detail?.user.name || "…"}</h2>
                    <p className="text-xs text-[#64748b] truncate">{detail?.user.email}</p>
                  </div>
                </div>
                <button
                  onClick={() => setOpenId(null)}
                  aria-label="Close"
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Activity and quota summary — fixed in the desktop header */}
              {detail && (
                <div className="hidden sm:block px-5 pt-3 pb-3 border-b border-[#e6e8ec] shrink-0">
                  <ActivitySummary
                    activity={activityStats}
                    loading={activityLoading}
                    window={activityWindow}
                    onWindowChange={setActivityWindow}
                    templates={detail.stats.templates}
                    compact
                  />
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <QuotaCard
                      icon={<Mail size={13} />}
                      label="Email plan usage"
                      used={detail.user.emailQuota?.used ?? 0}
                      limit={detail.user.emailQuota?.limit ?? 0}
                      resetAt={detail.user.emailQuota?.resetAt}
                      plan={detail.user.plan}
                    />
                    <QuotaCard
                      icon={<Sparkles size={13} />}
                      label="AI credits"
                      used={detail.user.aiCredits?.used ?? 0}
                      limit={detail.user.aiCredits?.limit ?? 0}
                      resetAt={detail.user.aiCredits?.resetAt}
                      plan={detail.user.plan}
                    />
                  </div>
                </div>
              )}

              {/* Tabs */}
              <div className="flex border-b border-[#e6e8ec] px-2 shrink-0 overflow-x-auto">
                <TabButton active={tab === "account"} onClick={() => setTab("account")} icon={<UserIcon size={14} />}>Accounts</TabButton>
                <TabButton active={tab === "affiliate"} onClick={() => setTab("affiliate")} icon={<Gift size={14} />}>
                  Affiliates{detail?.affiliate?.referrals ? ` (${detail.affiliate.referrals.length})` : ""}
                </TabButton>
                <TabButton active={tab === "templates"} onClick={() => setTab("templates")} icon={<FileText size={14} />}>
                  Templates{detail ? ` (${detail.user.templates?.length || 0})` : ""}
                </TabButton>
                <TabButton active={tab === "inbox"} onClick={() => setTab("inbox")} icon={<InboxIcon size={14} />}>
                  Inbox{detail ? ` (${detail.stats.conversations})` : ""}
                </TabButton>
                <TabButton active={tab === "campaigns"} onClick={() => setTab("campaigns")} icon={<Megaphone size={14} />}>
                  Campaigns{detail?.campaigns ? ` (${detail.campaigns.length})` : ""}
                </TabButton>
                <TabButton active={tab === "settings"} onClick={() => setTab("settings")} icon={<Smartphone size={14} />}>App & Notifications</TabButton>
              </div>

              {/* Body */}
              <div className="flex-1 min-h-0 overflow-y-auto">
                {detailLoading || !detail ? (
                  <p className="p-8 text-sm text-[#64748b] text-center">Loading…</p>
                ) : (
                  <div className="flex flex-col gap-5 p-5">
                    {tab === "account" && (
                      <>
                        {/* Stats strip — só no mobile + só na tab Account.
                            Em sm+ a versão fixa do header é exibida. */}
                        <div className="sm:hidden -mt-1">
                          <ActivitySummary
                            activity={activityStats}
                            loading={activityLoading}
                            window={activityWindow}
                            onWindowChange={setActivityWindow}
                            templates={detail.stats.templates}
                          />
                          <div className="grid grid-cols-1 gap-2 mt-2">
                            <QuotaCard
                              icon={<Mail size={13} />}
                              label="Email plan usage"
                              used={detail.user.emailQuota?.used ?? 0}
                              limit={detail.user.emailQuota?.limit ?? 0}
                              resetAt={detail.user.emailQuota?.resetAt}
                              plan={detail.user.plan}
                            />
                            <QuotaCard
                              icon={<Sparkles size={13} />}
                              label="AI credits"
                              used={detail.user.aiCredits?.used ?? 0}
                              limit={detail.user.aiCredits?.limit ?? 0}
                              resetAt={detail.user.aiCredits?.resetAt}
                              plan={detail.user.plan}
                            />
                          </div>
                        </div>

                        {/* ===== Identity — todos os campos pessoais juntos ===== */}
                        <section>
                          <Label>Identity</Label>
                          <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <Field label="First name">
                                <TextInput value={editing.firstName ?? ""} onChange={(v) => setEditing(p => ({ ...p, firstName: v }))} />
                              </Field>
                              <Field label="Last name">
                                <TextInput value={editing.lastName ?? ""} onChange={(v) => setEditing(p => ({ ...p, lastName: v }))} />
                              </Field>
                              <Field label="Phone" icon={<Phone size={12} />}>
                                <TextInput value={editing.phone ?? ""} onChange={(v) => setEditing(p => ({ ...p, phone: v }))} />
                              </Field>
                              <Field label="Role (read-only)">
                                <div className="h-9 px-3 rounded-full border border-[#e6e8ec] bg-[#f8f9fb] flex items-center">
                                  {detail.user.role === "Adm" ? (
                                    <span className="text-[10px] font-bold rounded px-2 py-0.5 bg-[#2f2b54] text-white">ADMIN</span>
                                  ) : detail.user.role === "Business" ? (
                                    <span className="text-[10px] font-bold rounded px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-100">BUSINESS</span>
                                  ) : (
                                    <span className="text-[10px] font-bold rounded px-2 py-0.5 bg-[#f0f2f6] text-[#64748b]">CREATOR</span>
                                  )}
                                </div>
                              </Field>
                              <div className="sm:col-span-2">
                                <Field label="Email handle" icon={<Mail size={12} />}>
                                  <div className="flex items-stretch gap-2">
                                    <div className="flex-1 min-w-0 flex items-center h-9 rounded-full border border-[#e6e8ec] bg-white overflow-hidden focus-within:border-[#2f2b54]/40 focus-within:ring-2 focus-within:ring-[#2f2b54]/10">
                                      <span className="pl-3 pr-1 text-[#98a2b3] text-sm select-none">@</span>
                                      <input
                                        type="text"
                                        value={editing.username ?? ""}
                                        onChange={(e) => {
                                          const cleaned = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")
                                          setEditing(p => ({ ...p, username: cleaned }))
                                          if (usernameCheck.result) setUsernameCheck({ checking: false, result: null })
                                        }}
                                        placeholder="handle"
                                        className="flex-1 min-w-0 h-9 px-1 text-sm text-[#2f2b54] bg-transparent focus:outline-none"
                                      />
                                      <span className="pr-3 pl-1 text-[#98a2b3] text-xs select-none">@wecollably.com</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const handle = (editing.username || "").trim()
                                        if (!handle) return
                                        // Mesmo handle atual do user? Não bate o endpoint, é o próprio dele.
                                        if (handle === (detail?.user.username || "")) {
                                          setUsernameCheck({ checking: false, result: { available: true, reason: "current" } })
                                          return
                                        }
                                        setUsernameCheck({ checking: true, result: null })
                                        try {
                                          const r = await checkUsernameAvailable(handle, openId || undefined)
                                          setUsernameCheck({ checking: false, result: r })
                                        } catch {
                                          setUsernameCheck({ checking: false, result: { available: false, reason: "request_failed" } })
                                        }
                                      }}
                                      disabled={usernameCheck.checking || !(editing.username || "").trim()}
                                      className="shrink-0 h-9 px-3 rounded-full bg-[#f0eaff] text-[#5e51a8] text-xs font-bold hover:bg-[#e6dcff] inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed transition"
                                    >
                                      {usernameCheck.checking ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                                      {usernameCheck.checking ? "Checking…" : "Verify"}
                                    </button>
                                  </div>
                                </Field>
                                {usernameCheck.result ? (
                                  <p className={`text-[10px] mt-1 font-semibold inline-flex items-center gap-1 ${
                                    usernameCheck.result.available ? "text-emerald-700" : "text-red-700"
                                  }`}>
                                    {usernameCheck.result.available ? <CheckCircle2 size={11} /> : <AlertCircle size={11} />}
                                    {usernameCheck.result.reason === "current"
                                      ? "Current handle (no change)"
                                      : usernameCheck.result.available
                                        ? "Available"
                                        : usernameCheck.result.reason === "taken"
                                          ? "Already taken"
                                          : usernameCheck.result.reason === "invalid"
                                            ? "Invalid handle"
                                            : usernameCheck.result.reason || "Not available"}
                                  </p>
                                ) : (
                                  <p className="text-[10px] text-[#98a2b3] mt-1">
                                    Letters, digits, and hyphens only. Admin changes are not subject to the creator’s two-change limit.
                                  </p>
                                )}
                                {detail.user.platformEmailAliases?.length ? <div className="mt-2 rounded-xl border border-[#e8e4f5] bg-[#faf8ff] px-3 py-2"><p className="text-[9px] font-bold uppercase tracking-wide text-[#655393]">Previous addresses stay attached to this account</p><p className="mt-1 break-all text-[10px] leading-5 text-[#706985]">{detail.user.platformEmailAliases.map((handle) => `${handle}@wecollably.com`).join(" · ")}</p></div> : null}
                              </div>
                            </div>
                            <div className="flex items-center justify-between rounded-xl border border-[#e6e8ec] bg-[#fafbfc] p-3">
                              <div className="flex items-center gap-2 text-sm text-[#2f2b54]">
                                {editing.emailVerified ? <CheckCircle2 size={16} className="text-emerald-500" /> : <AlertCircle size={16} className="text-amber-500" />}
                                <span className="font-semibold">Email verified</span>
                              </div>
                              <Toggle checked={!!editing.emailVerified} onChange={(v) => setEditing(p => ({ ...p, emailVerified: v }))} />
                            </div>
                          </div>
                        </section>

                        {/* ===== Location & timezone — info geográfica geral do user ===== */}
                        <section>
                          <Label>Location & timezone</Label>
                          <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <Field label="City">
                                <TextInput value={editing.city ?? ""} onChange={(v) => setEditing(p => ({ ...p, city: v }))} />
                              </Field>
                              <Field label="Country" icon={<MapPin size={12} />}>
                                <TextInput value={editing.country ?? ""} onChange={(v) => setEditing(p => ({ ...p, country: v }))} />
                              </Field>
                              <Field label="Timezone (IANA)" icon={<Clock size={12} />}>
                                <TextInput
                                  value={editing.timezone ?? ""}
                                  onChange={(v) => setEditing(p => ({ ...p, timezone: v }))}
                                />
                              </Field>
                            </div>
                            <p className="text-[10px] text-[#98a2b3]">
                              Timezone auto-detected on login. Used by marketing emails in "user local time" mode.
                            </p>
                          </div>
                        </section>

                        {/* ===== Shipping addresses — multi-país, com primary toggle ===== */}
                        <section>
                          <Label>Shipping addresses</Label>
                          <AddressesEditor
                            addresses={editing.addresses ?? detail.user.addresses ?? []}
                            onChange={(next) => setEditing(p => ({ ...p, addresses: next }))}
                          />
                        </section>

                        <section>
                          <Label>Usage</Label>
                          <div className="rounded-2xl border border-[#e6e8ec] p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                            <UsageRow label="Emails sent (lifetime, excludes manual replies)" value={detail.user.totalEmailsSent} />
                            <UsageRow label="Follow-ups sent (lifetime)" value={detail.user.totalFollowupEmailsSent} />
                            <UsageRow label="Email quota used (current plan period)" value={`${detail.user.emailQuota?.used ?? 0} / ${detail.user.emailQuota?.limit ?? 0}`} />
                            {detail.user.aiCredits && (
                              <UsageRow
                                label="AI credits used / limit"
                                value={`${detail.user.aiCredits.used} / ${detail.user.aiCredits.limit}`}
                              />
                            )}
                            {detail.user.aiCredits && (
                              <UsageRow
                                label="AI credits remaining"
                                value={detail.user.aiCredits.remaining}
                              />
                            )}
                            {detail.user.aiCredits?.resetAt && (
                              <UsageRow
                                label={quotaResetLabel(detail.user)}
                                value={fmt(detail.user.aiCredits.resetAt)}
                              />
                            )}
                            <UsageRow label="Account created" value={fmt(detail.user.createdAt)} />
                            <UsageRow label="Last updated" value={fmt(detail.user.updatedAt)} />
                          </div>
                        </section>

                        {/* ===== Billing & Payments ===== */}
                        <section>
                          <Label>Billing & Payments</Label>
                          {detail.user.plan === "free" || !detail.user.stripe ? (
                            <div className="rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-4 text-xs text-[#64748b]">
                              <div className="flex items-center justify-between">
                                <div>
                                  <div className="text-sm font-bold text-[#2f2b54]">{planLabel(detail.user.plan)}</div>
                                  <div className="text-[11px] text-[#98a2b3] mt-0.5">No active subscription.</div>
                                </div>
                                <button
                                  onClick={() => setPlanModalOpen(true)}
                                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f0eaff] text-[#5e51a8] text-xs font-bold hover:bg-[#e6dcff] transition"
                                >
                                  <Gift size={12} /> Change plan
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-pink-50 p-4 flex flex-col gap-3">
                              <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="text-sm font-bold text-[#2f2b54]">{planLabel(detail.user.plan)}</div>
                                  <div className="text-[11px] text-[#98a2b3] mt-0.5">
                                    Status:{" "}
                                    <span className={`font-bold ${
                                      detail.user.stripe.status === "active" || detail.user.stripe.status === "trialing"
                                        ? "text-emerald-700"
                                        : detail.user.stripe.status === "past_due" || detail.user.stripe.status === "unpaid"
                                          ? "text-red-700"
                                          : "text-[#64748b]"
                                    }`}>{detail.user.stripe.status || "—"}</span>
                                  </div>
                                </div>
                                <button
                                  onClick={() => setPlanModalOpen(true)}
                                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white text-[#5e51a8] border border-[#e9e3ff] text-xs font-bold hover:bg-[#f0eaff] transition shrink-0"
                                >
                                  <Gift size={12} /> Change
                                </button>
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs border-t border-amber-200/60 pt-3">
                                <UsageRow label="Period start"        value={fmt(detail.user.stripe.currentPeriodStart || "")} />
                                <UsageRow label="Next renewal"        value={fmt(detail.user.stripe.currentPeriodEnd || "")} />
                                <UsageRow label="First active at"     value={fmt(detail.user.stripe.firstActiveAt || "")} />
                                <UsageRow label="Cancel at period end" value={detail.user.stripe.cancelAtPeriodEnd ? "Yes" : "No"} />
                              </div>
                            </div>
                          )}
                        </section>

                        {/* ===== Email validity stats ===== */}
                        {detail.emailStats && (
                          <section>
                            <Label>Email validity</Label>
                            <EmailStatsCard stats={detail.emailStats} />
                          </section>
                        )}

                        {/* ===== Access log (Better Auth sessions) ===== */}
                        {detail.accessLog && (
                          <section>
                            <Label>Access log</Label>
                            <AccessLogCard log={detail.accessLog} />
                          </section>
                        )}

                        {/* ===== Social accounts ===== */}
                        {detail.socialAccounts && (
                          <section>
                            <Label>Social accounts</Label>
                            <SocialAccountsCard
                              accounts={detail.socialAccounts}
                              edits={editingSocials}
                              onChange={(platform, patch) => setEditingSocials(prev => ({
                                ...prev,
                                [platform]: { ...(prev[platform] || {}), ...patch },
                              }))}
                            />
                          </section>
                        )}

                        {/* ===== Follow-ups (movido do Settings — mesma config
                             que o user vê no popup de contato) ===== */}
                        <section>
                          <Label>Follow-ups (default per-send)</Label>
                          <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-3">
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="text-sm text-[#2f2b54] font-semibold">Enabled by default</div>
                                <div className="text-[11px] text-[#64748b]">These values pre-fill the follow-up panel inside the user's contact popup.</div>
                              </div>
                              <Toggle
                                checked={!!editing.followupSettings?.enabled}
                                onChange={(v) => setEditing(p => ({ ...p, followupSettings: { ...p.followupSettings, enabled: v } }))}
                              />
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                              <Field label="Delay (days)">
                                <input
                                  type="number" min={1}
                                  value={editing.followupSettings?.delayDays ?? 7}
                                  onChange={(e) => setEditing(p => ({ ...p, followupSettings: { ...p.followupSettings, delayDays: Number(e.target.value) || 7 } }))}
                                  className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none"
                                />
                              </Field>
                              <Field label="Max count">
                                <input
                                  type="number" min={0}
                                  value={editing.followupSettings?.maxCount ?? 0}
                                  onChange={(e) => setEditing(p => ({ ...p, followupSettings: { ...p.followupSettings, maxCount: Number(e.target.value) || 0 } }))}
                                  className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none"
                                />
                              </Field>
                              <Field label="Monthly limit">
                                <input
                                  type="number" min={0}
                                  value={editing.followupSettings?.monthlyLimit ?? ""}
                                  onChange={(e) => setEditing(p => ({
                                    ...p,
                                    followupSettings: {
                                      ...p.followupSettings,
                                      monthlyLimit: e.target.value === "" ? null : Number(e.target.value),
                                    },
                                  }))}
                                  placeholder="—"
                                  className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none"
                                />
                              </Field>
                            </div>
                          </div>
                        </section>

                        <section>
                          <Label>Recent outbound (last 10)</Label>
                          {detail.recentMessages.length === 0 ? (
                            <p className="text-xs text-[#64748b]">Nothing yet.</p>
                          ) : (
                            <ul className="rounded-2xl border border-[#e6e8ec] divide-y divide-[#e6e8ec]">
                              {detail.recentMessages.map(m => (
                                <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-xs">
                                  <Mail size={12} className="text-[#98a2b3] shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <div className="font-semibold text-[#2f2b54] truncate">{m.subject || "(no subject)"}</div>
                                    <div className="text-[#64748b] truncate">
                                      {m.brandName ? `${m.brandName} · ` : ""}{m.to}
                                    </div>
                                  </div>
                                  <StatusBadge status={m.status} />
                                  <span className="text-[#98a2b3] shrink-0">{fmt(m.createdAt)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </section>
                      </>
                    )}

                    {tab === "templates" && (() => {
                      const allTpls = editing.templates || []
                      const sections: Array<{
                        type: "initial" | "followup" | "opened_noreply"
                        title: string
                        pillCls: string
                      }> = [
                        { type: "initial",        title: "Initial outreach",  pillCls: "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]" },
                        { type: "followup",       title: "Follow-ups",        pillCls: "bg-pink-100 text-pink-700 border border-pink-200" },
                        { type: "opened_noreply", title: "Opened · No reply", pillCls: "bg-cyan-100 text-cyan-700 border border-cyan-200" },
                      ]
                      const removeAt = (idx: number) =>
                        setEditing(p => ({ ...p, templates: (p.templates || []).filter((_, i) => i !== idx) }))
                      const openBlank = (type: "initial" | "followup" | "opened_noreply") =>
                        setEditingTemplate({ id: "", name: "", title: "", body: "<p></p>", type })
                      const openAi = (type: "initial" | "followup" | "opened_noreply") => {
                        setAiCreate({ type })
                        setAiPrompt("")
                      }
                      return (
                        <section className="flex flex-col gap-6">
                          {sections.map((sec) => {
                            const items = allTpls
                              .map((t, idx) => ({ t, idx }))
                              .filter(({ t }) => (t.type || "initial") === sec.type)
                            return (
                              <div key={sec.type} className="flex flex-col gap-3">
                                <div className="flex items-center gap-2">
                                  <h3 className="text-sm font-bold text-[#2f2b54]">{sec.title}</h3>
                                  <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 tabular-nums ${sec.pillCls}`}>
                                    {items.length}
                                  </span>
                                </div>
                                <div className="grid gap-3 grid-cols-1 sm:grid-cols-2">
                                  {items.map(({ t, idx }) => (
                                    <AdminTemplateCard
                                      key={t.id || `idx-${idx}`}
                                      t={t}
                                      onEdit={() => setEditingTemplate(t)}
                                      onDelete={() => removeAt(idx)}
                                    />
                                  ))}
                                  {/* Card "+ New" — split Blank / AI, mesma vibe da página real */}
                                  <div className="rounded-2xl border-2 border-dashed border-[#cbd5e1] min-h-[160px] grid grid-cols-2 overflow-hidden hover:border-[#2f2b54]/60 transition">
                                    <button
                                      type="button"
                                      onClick={() => openBlank(sec.type)}
                                      className="flex flex-col items-center justify-center gap-1 text-[#98a2b3] font-bold hover:text-[#2f2b54] hover:bg-[#f8f9fb] transition border-r-2 border-dashed border-[#cbd5e1]"
                                    >
                                      <span className="text-2xl leading-none">+</span>
                                      <span className="text-xs">Blank</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openAi(sec.type)}
                                      className="flex flex-col items-center justify-center gap-1 text-[#5e51a8] font-bold hover:text-[#bf2d99] hover:bg-gradient-to-br hover:from-[#f7f3ff] hover:to-[#fff1f8] transition"
                                    >
                                      <Sparkles size={16} />
                                      <span className="text-xs">AI</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                          <p className="text-[11px] text-[#98a2b3]">
                            Changes are applied when you click <b>Save changes</b>.
                          </p>
                        </section>
                      )
                    })()}

                    {tab === "settings" && (() => {
                      const app = detail.appExperience
                      const installations = app?.installations || []
                      const pushDevices = app?.pushDevices || []
                      const platformNames = { ios: "iOS", android: "Android", desktop: "Desktop", other: "Other" }
                      const preferenceLabels: Array<[keyof NonNullable<AdminUserDetail["appExperience"]>["pushPreferences"], string]> = [
                        ["inbox", "Brand inbox messages"],
                        ["usage", "Usage limits"],
                        ["billing", "Plan and billing"],
                        ["affiliate", "Creator code activity"],
                        ["productUpdates", "WeCollably updates"],
                      ]
                      const visiblePreferenceLabels = preferenceLabels.filter(([key]) => key !== "affiliate" || detail.affiliate.enabled)
                      return <><section className="rounded-2xl border border-[#e6e8ec] bg-white p-4 sm:p-5">
                        <div className="flex items-center justify-between gap-3 border-b border-[#f0f2f6] pb-3">
                          <div className="flex items-center gap-2 text-xs font-bold text-[#2f2b54]"><Smartphone size={14} className="text-[#6f6aa1]" /> App & notifications</div>
                          <span className="text-[10px] text-[#98a2b3]">Install and push status</span>
                        </div>

                        <div className="divide-y divide-[#f0f2f6]">
                          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold text-[#475569]">App installation</div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {installations.length ? installations.map((installation, index) => <span key={`${installation.platform}-${installation.firstInstalledAt}-${index}`} className="inline-flex items-center gap-1 rounded-full bg-[#f7f3ff] px-2 py-1 text-[9px] font-semibold text-[#5e51a8]">
                                  {platformNames[installation.platform]} · {installation.source === "appinstalled" ? "installed" : "opened as app"} · {fmt(installation.lastSeenAt)}
                                </span>) : <span className="text-[10px] text-[#98a2b3]">No install signal recorded</span>}
                              </div>
                            </div>
                            <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-bold ${installations.length ? "bg-emerald-50 text-emerald-700" : "bg-[#f0f2f6] text-[#64748b]"}`}>{installations.length ? "Detected" : "Unknown"}</span>
                          </div>

                          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3">
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold text-[#475569]">Push notifications</div>
                              {pushDevices.length ? <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                {pushDevices.map((device, index) => <span key={`${device.createdAt}-${index}`} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-semibold text-emerald-700">
                                  {device.platform} · registered {fmt(device.createdAt)}{device.lastUsedAt ? ` · last push ${fmt(device.lastUsedAt)}` : ""}
                                </span>)}
                              </div> : <div className="mt-1 text-[10px] text-[#98a2b3]">No push subscription registered</div>}
                            </div>
                            <span className="shrink-0 rounded-full bg-[#f0f2f6] px-2 py-1 text-[9px] font-bold text-[#64748b]">{app?.activePushDevices ?? 0} devices</span>
                          </div>

                          <div className="py-3">
                            <div className="mb-2 text-[11px] font-semibold text-[#475569]">Notification categories</div>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {visiblePreferenceLabels.map(([key, label]) => {
                                const enabled = app?.pushPreferences[key] ?? true
                                const savingPreference = savingPushPreference === key
                                return <div key={key} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#e6e8ec] bg-[#fafbfc] px-3 py-2">
                                  <span className="min-w-0 truncate text-[10px] font-semibold text-[#475569]">{label}</span>
                                  <div className="flex shrink-0 items-center gap-2">
                                    <span className={`text-[9px] font-bold ${enabled ? "text-[#5e51a8]" : "text-[#98a2b3]"}`}>{savingPreference ? "Saving" : enabled ? "On" : "Off"}</span>
                                    <button type="button" role="switch" aria-checked={enabled} aria-label={`${enabled ? "Disable" : "Enable"} ${label}`} disabled={!!savingPushPreference} onClick={() => void handlePushPreferenceChange(key)} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-wait disabled:opacity-60 ${enabled ? "bg-[#6f5bc4]" : "bg-[#cbd5e1]"}`}>
                                      <span className={`absolute top-0.5 grid h-4 w-4 place-items-center rounded-full bg-white shadow-sm transition-transform ${enabled ? "translate-x-[18px]" : "translate-x-0.5"}`}>{savingPreference && <Loader2 size={9} className="animate-spin text-[#6f5bc1]" />}</span>
                                    </button>
                                  </div>
                                </div>
                              })}
                            </div>
                          </div>
                        </div>
                        <p className="mt-1 text-[9px] leading-relaxed text-[#98a2b3]">You can change account-wide notification categories here. Browser permission and app installation still require action on the user’s device. Install status is best-effort; push subscriptions can become stale if browser permission changes.</p>
                      </section>
                      <NotificationAuditHistory userId={String(detail.user.id)} />
                      </>
                    })()}

                    {tab === "inbox" && (
                      <section>
                        <Label>Recent conversations (last 10)</Label>
                        {(detail.recentConversations || []).length === 0 ? (
                          <p className="text-xs text-[#64748b]">No conversations yet.</p>
                        ) : (
                          <ul className="rounded-2xl border border-[#e6e8ec] divide-y divide-[#e6e8ec]">
                            {(detail.recentConversations || []).map(c => (
                              <li key={c.id}>
                                <button
                                  onClick={() => openConversation(c.id)}
                                  className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-[#f8f9fb] transition"
                                >
                                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
                                    {c.brandName.charAt(0).toUpperCase()}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <div className="text-sm font-semibold text-[#2f2b54] truncate">{c.brandName}</div>
                                      {c.campaign && (
                                        <span
                                          title={`Campaign: ${c.campaign.name}`}
                                          className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff] inline-flex items-center gap-1 uppercase tracking-wider shrink-0"
                                        >
                                          <Megaphone size={9} /> Camp
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-[#64748b] truncate">{c.subject || "(no subject)"}</div>
                                  </div>
                                  {c.unreadCount > 0 && (
                                    <span className="text-[10px] font-bold rounded px-1.5 py-0.5 bg-[#2f2b54] text-white">{c.unreadCount}</span>
                                  )}
                                  <StatusBadge status={c.status} />
                                  <span className="text-[11px] text-[#98a2b3] shrink-0">{fmt(c.lastMessageAt)}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    )}

                    {tab === "campaigns" && (
                      <>
                        {detail.campaigns && detail.campaigns.length > 0 ? (
                          <CampaignsPanel
                            campaigns={detail.campaigns}
                            selectedId={selectedCampaignId}
                            onSelect={setSelectedCampaignId}
                            onViewSchedule={(id) => setScheduleCampaignId(id)}
                            onAction={handleCampaignAction}
                            actionBusy={campaignActionBusy}
                            onEdit={(c) => setEditCampaign(c)}
                          />
                        ) : (
                          <p className="text-xs text-[#64748b] rounded-2xl border border-dashed border-[#e6e8ec] bg-[#fafbfc] p-6 text-center italic">
                            No campaign created yet.
                          </p>
                        )}
                      </>
                    )}

                    {tab === "affiliate" && (
                      <AdminAffiliatePanel
                        userId={detail.user.id}
                        affiliate={getAffiliatePreview(detail.user.id, detail.affiliate, rows)}
                        preview={import.meta.env.DEV && !detail.affiliate.referrals.length && !detail.affiliate.referredBy}
                        onUpdated={setDetail}
                      />
                    )}

                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-4 flex items-center justify-between gap-3">
                <button
                  onClick={() => openId && getAdminUser(openId).then(setDetail)}
                  className="flex items-center gap-1 h-9 px-3 text-xs font-semibold text-[#64748b] hover:text-[#2f2b54]"
                >
                  <RefreshCw size={14} /> Refresh
                </button>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setOpenId(null)}
                    className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6]"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving || !detail}
                    className="flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ===== Plan change popup (custom modal) ===== */}
      <PlanChangeModal
        open={planModalOpen}
        initialPlan={(editing.plan as any) ?? "free"}
        initialExpiresAt={editing.planExpiresAt ?? null}
        onCancel={() => setPlanModalOpen(false)}
        onSave={({ plan, expiresAt }) => {
          setEditing(p => ({ ...p, plan: plan as any, planExpiresAt: expiresAt }))
          setPlanModalOpen(false)
        }}
      />

      {/* ===== Nested: edit template ===== */}
      {editingTemplate && (
        <Portal>
          <div
            className="fixed inset-0 z-[1100] bg-black/60 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => setEditingTemplate(null)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:h-auto max-w-xl sm:max-h-[90vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <h3 className="text-base font-bold text-[#2f2b54] truncate">
                  {editingTemplate.id ? `Edit "${editingTemplate.name || "untitled"}"` : "New template"}
                </h3>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => {
                      const type = (editingTemplate.type || "initial") as "initial" | "followup" | "opened_noreply"
                      setAiCreate({ type })
                      setAiPrompt("")
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full gradient-brand text-white text-xs font-bold hover:opacity-90 transition"
                  >
                    <Sparkles size={12} /> AI
                  </button>
                  <button
                    onClick={() => setEditingTemplate(null)}
                    className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]"
                    aria-label="Close"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Template name">
                    <TextInput value={editingTemplate.name} onChange={(v) => setEditingTemplate(t => t && ({ ...t, name: v }))} />
                  </Field>
                  <AiSelect
                    label="Type"
                    value={editingTemplate.type || "initial"}
                    options={[
                      { value: "initial",        label: "Initial outreach",  hint: "First contact pitch to the brand" },
                      { value: "followup",       label: "Follow-up",         hint: "Auto-sent N days later with no reply" },
                      { value: "opened_noreply", label: "Opened · No reply", hint: "Fires when brand opened but didn't reply" },
                    ]}
                    onChange={(v) => setEditingTemplate(t => t && ({ ...t, type: v as AdminTemplate["type"] }))}
                  />
                </div>
                <Field label="Email subject">
                  <TextInput value={editingTemplate.title} onChange={(v) => setEditingTemplate(t => t && ({ ...t, title: v }))} />
                </Field>
                <div>
                  <Label>Message</Label>
                  <SimpleEmailEditor
                    value={editingTemplate.body}
                    subject={editingTemplate.title}
                    onChange={(newBody) => setEditingTemplate(t => t && ({ ...t, body: newBody }))}
                  />
                </div>
                <p className="text-[11px] text-[#98a2b3]">
                  Variables: <code className="font-mono">{"{{firstName}}"}</code>{" "}
                  <code className="font-mono">{"{{companyName}}"}</code>
                </p>
              </div>
              <div className="border-t border-[#e6e8ec] px-5 py-3 flex justify-end gap-2">
                <button
                  onClick={() => setEditingTemplate(null)}
                  className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6]"
                >Cancel</button>
                <button
                  onClick={() => {
                    if (!editingTemplate.name.trim()) {
                      setToast({ type: "info", message: "Give the template a name." })
                      return
                    }
                    const isNew = !editingTemplate.id
                    const tpl: AdminTemplate = {
                      id:    editingTemplate.id || `t_${Math.random().toString(36).slice(2, 10)}`,
                      name:  editingTemplate.name.trim(),
                      title: editingTemplate.title.trim(),
                      body:  editingTemplate.body,
                      type:  editingTemplate.type || "initial",
                    }
                    setEditing(p => {
                      const list = [...(p.templates || [])]
                      if (isNew) list.push(tpl)
                      else {
                        const idx = list.findIndex(x => x.id === tpl.id)
                        if (idx >= 0) list[idx] = tpl
                        else list.push(tpl)
                      }
                      return { ...p, templates: list }
                    })
                    setEditingTemplate(null)
                  }}
                  className="flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90"
                >
                  {editingTemplate.id ? "Update template" : "Add template"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ===== Sub-modal: AI generate (Templates tab) =====
         Reusa aiGenerateTemplate (cobra do admin logado). Resultado preenche o
         editingTemplate — se o user clicou no card "+ New AI", abre o editor;
         se já tava editando, sobrescreve subject + body in-place. */}
      {aiCreate && (
        <Portal>
          <div
            className="fixed inset-0 z-[1110] bg-black/60 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => { if (!aiGenerating) setAiCreate(null) }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:h-auto max-w-2xl sm:max-h-[90vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full gradient-brand text-white flex items-center justify-center"><Sparkles size={14} /></div>
                  <div>
                    <h3 className="text-base font-bold text-[#2f2b54]">AI generate template</h3>
                    <p className="text-[11px] text-[#64748b]">
                      Type: <strong className="text-[#5e51a8]">
                        {aiCreate.type === "initial" ? "Initial outreach" : aiCreate.type === "followup" ? "Follow-up" : "Opened · No reply"}
                      </strong>
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setAiCreate(null)}
                  disabled={aiGenerating}
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] disabled:opacity-50"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <AiSelect label="Tone"     value={aiTone}     disabled={aiGenerating} options={AI_TONE_OPTIONS}     onChange={(v) => setAiTone(v as AiTone | "")} />
                  <AiSelect label="Length"   value={aiLength}   disabled={aiGenerating} options={AI_LENGTH_OPTIONS}   onChange={(v) => setAiLength(v as AiLength | "")} />
                  <AiSelect label="Goal"     value={aiGoal}     disabled={aiGenerating} options={AI_GOAL_OPTIONS}     onChange={(v) => setAiGoal(v as AiGoal | "")} />
                  <AiSelect label="Language" value={aiLanguage} disabled={aiGenerating} options={AI_LANGUAGE_OPTIONS} onChange={(v) => setAiLanguage(v as AiLanguage | "")} />
                  <AiSelect label="Format"   value={aiFormat}   disabled={aiGenerating} options={AI_FORMAT_OPTIONS}   onChange={(v) => setAiFormat(v as AiFormat | "")} />
                  <AiSelect label="Emoji"    value={aiEmoji}    disabled={aiGenerating} options={AI_EMOJI_OPTIONS}    onChange={(v) => setAiEmoji(v as AiEmoji | "")} />
                </div>
                <Field label="Describe the template">
                  <textarea
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value.slice(0, 800))}
                    disabled={aiGenerating}
                    placeholder={
                      aiCreate.type === "followup"
                        ? "e.g. Polite bump 7 days later asking if they had a chance to review"
                        : aiCreate.type === "opened_noreply"
                          ? "e.g. Brand opened but didn't reply — try a softer angle with new value prop"
                          : "e.g. First outreach to beauty brands — friendly tone, mention my IG audience"
                    }
                    rows={4}
                    className="w-full rounded-2xl border border-[#e6e8ec] bg-white px-4 py-3 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#5e51a8] focus:ring-2 focus:ring-[#5e51a8]/10 transition disabled:opacity-60"
                  />
                </Field>
                <p className="text-[10px] text-[#98a2b3]">
                  Generation is billed to the admin account currently logged in.
                </p>
              </div>
              <div className="border-t border-[#e6e8ec] px-5 py-3 flex justify-end gap-2 shrink-0">
                <button
                  onClick={() => setAiCreate(null)}
                  disabled={aiGenerating}
                  className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50"
                >Cancel</button>
                <button
                  onClick={async () => {
                    if (aiPrompt.trim().length < 5) {
                      setToast({ type: "info", message: "Describe what you want in a few words." })
                      return
                    }
                    setAiGenerating(true)
                    try {
                      const { template: out } = await aiGenerateTemplate(aiPrompt.trim(), aiCreate.type, {
                        ...(aiTone     ? { tone:     aiTone     } : {}),
                        ...(aiLength   ? { length:   aiLength   } : {}),
                        ...(aiGoal     ? { goal:     aiGoal     } : {}),
                        ...(aiLanguage ? { language: aiLanguage } : {}),
                        ...(aiFormat   ? { format:   aiFormat   } : {}),
                        ...(aiEmoji    ? { emoji:    aiEmoji    } : {}),
                      })
                      // Se já tinha um template em edição (clicou AI no header do editor),
                      // mantém id/name e só sobrescreve subject/body. Senão, abre novo.
                      setEditingTemplate(prev => prev && prev.id ? {
                        ...prev,
                        title: out.subject || prev.title,
                        body:  out.body || prev.body,
                      } : {
                        id:    "",
                        name:  out.name || "",
                        title: out.subject || "",
                        body:  out.body || "<p></p>",
                        type:  aiCreate.type,
                      })
                      setAiCreate(null)
                      setAiPrompt("")
                      setToast({ type: "success", message: "Template generated — review and click Add." })
                    } catch (err: any) {
                      setToast({ type: "error", message: err?.message || "Failed to generate." })
                    } finally {
                      setAiGenerating(false)
                    }
                  }}
                  disabled={aiGenerating || aiPrompt.trim().length < 5}
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-full gradient-brand text-white text-sm font-bold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition"
                >
                  {aiGenerating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  {aiGenerating ? "Generating…" : "Generate"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ===== Sub-modal: full schedule de uma campanha ===== */}
      {scheduleCampaignId && (
        <CampaignSchedulePopup
          campaignId={scheduleCampaignId}
          onClose={() => setScheduleCampaignId(null)}
        />
      )}

      {/* ===== Sub-modal: editar settings da campanha ===== */}
      {editCampaign && (
        <CampaignEditModal
          campaignId={editCampaign.id}
          userTemplates={detail?.user.templates || []}
          onClose={() => setEditCampaign(null)}
          onSaved={async () => {
            // Refetch detail pra refletir as mudanças
            if (openId) {
              const d = await getAdminUser(openId)
              setDetail(d)
            }
            setEditCampaign(null)
            setToast({ type: "success", message: "Campaign updated." })
          }}
        />
      )}

      {/* ===== Nested: read conversation thread ===== */}
      {(viewConvLoading || viewConv) && (
        <Portal>
          <div
            className="fixed inset-0 z-[1100] bg-black/60 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => setViewConv(null)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:h-auto max-w-2xl sm:max-h-[92vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
            >
              {viewConvLoading || !viewConv ? (
                <p className="p-8 text-sm text-[#64748b] text-center">Loading…</p>
              ) : (
                <>
                  {/* Header */}
                  <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] overflow-hidden flex items-center justify-center shrink-0">
                        {viewConv.conversation.brandImageUrl ? (
                          <img src={toPublicUrl(viewConv.conversation.brandImageUrl)} alt={viewConv.conversation.brandName} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-white text-sm font-bold">{viewConv.conversation.brandName.charAt(0)}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-[#2f2b54] truncate">{viewConv.conversation.brandName}</h3>
                        <p className="text-xs text-[#64748b] truncate">
                          {viewConv.conversation.subject || "(no subject)"}
                          {viewConv.owner ? ` · owned by ${viewConv.owner.name || viewConv.owner.email}` : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setViewConv(null)}
                      aria-label="Close"
                      className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                    >
                      <X size={18} />
                    </button>
                  </div>

                  {/* Read-only banner */}
                  <div className="px-5 py-2 bg-amber-50 border-b border-amber-100 text-[11px] text-amber-700 font-semibold flex items-center gap-2 shrink-0">
                    <AlertCircle size={12} /> Read-only — admin view
                  </div>

                  {/* Thread */}
                  <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 bg-[#f8f9fb]">
                    {viewConv.messages.length === 0 ? (
                      <p className="text-sm text-[#64748b] text-center py-10">No messages.</p>
                    ) : viewConv.messages.map(m => {
                      const isOut = m.direction === "outbound"
                      return (
                        <div key={m.id} className={`flex flex-col ${isOut ? "items-end" : "items-start"}`}>
                          <div className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                            isOut
                              ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
                              : "bg-white border border-[#e6e8ec] text-[#2f2b54]"
                          }`}>
                            <div className={`text-xs mb-1 ${isOut ? "opacity-80" : "text-[#64748b]"} flex items-center flex-wrap gap-2`}>
                              <span>
                                {isOut ? (viewConv.owner?.name || "Creator") : (m.fromName || "Brand")} · {fmt(m.createdAt)}
                              </span>
                              {m.isFollowup && (
                                <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 ${isOut ? "bg-white/20" : "bg-[#2f2b54]/10 text-[#2f2b54]"}`}>
                                  FU #{m.followupIndex}
                                </span>
                              )}
                            </div>
                            {m.html ? (
                              <iframe
                                title={`Email message from ${isOut ? "creator" : "brand"}`}
                                sandbox=""
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                srcDoc={m.html}
                                className="block min-h-[220px] w-full rounded-xl border-0 bg-white"
                              />
                            ) : (
                              <div className="text-sm whitespace-pre-wrap">{m.text}</div>
                            )}
                          </div>
                          {isOut && (
                            <div className="text-xs text-[#98a2b3] mt-1 mr-1 flex items-center gap-2">
                              <StatusBadge status={m.status} />
                              {m.openCount > 0 && <span>· opened {m.openCount}x</span>}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </Portal>
      )}

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

function getAffiliatePreview(
  userId: string,
  affiliate: AdminUserDetail["affiliate"],
  accounts: AdminUserRow[],
): AdminUserDetail["affiliate"] {
  if (!import.meta.env.DEV || affiliate.referrals.length || affiliate.referredBy) return affiliate

  const code = affiliate.referralCode || "d3a91f6c82b74e0a59c1f8b2"
  const now = Date.now()
  const event = (action: "linked" | "admin_assigned", daysAgo: number) => ({
    action,
    fromReferrerUserId: null,
    fromReferralCode: null,
    toReferrerUserId: userId,
    toReferralCode: code,
    performedByUserId: action === "linked" ? "system" : "dev-preview",
    at: new Date(now - daysAgo * 86400000).toISOString(),
  })
  const samplePeople = [
    { name: "Tiago Nascimento", email: "tiago.nascimento@example.test", status: "active" as const, daysAgo: 3 },
    { name: "Bruno Ribeiro", email: "bruno.ribeiro@example.test", status: "active" as const, daysAgo: 9 },
    { name: "Marília Santos", email: "marilia.santos@example.test", status: "cancelled" as const, daysAgo: 18 },
  ].map((person, index) => ({
    id: `dev-sample-${index}`,
    userId: `dev-sample-${index}`,
    name: person.name,
    email: person.email,
    referralCode: null,
    codeUsed: code,
    status: person.status,
    source: "link" as const,
    claimedAt: new Date(now - person.daysAgo * 86400000).toISOString(),
    cancelledAt: person.status === "cancelled" ? new Date(now - (person.daysAgo - 2) * 86400000).toISOString() : null,
    history: [event("linked", person.daysAgo)],
  }))

  const existingPeople = accounts
    .filter(account => account.id !== userId && !samplePeople.some(person => person.email.toLowerCase() === account.email.toLowerCase()))
    .slice(0, 3)
    .map((account, index) => ({
      id: `dev-existing-${account.id}`,
      userId: account.id,
      name: account.name || `${account.firstName} ${account.lastName}`.trim() || account.email,
      email: account.email,
      referralCode: null,
      codeUsed: code,
      status: "active" as const,
      source: "admin" as const,
      claimedAt: new Date(now - (5 + index * 7) * 86400000).toISOString(),
      cancelledAt: null,
      history: [event("admin_assigned", 5 + index * 7)],
    }))

  const url = new URL(window.location.href)
  url.pathname = "/"
  url.search = ""
  url.searchParams.set("ref", code)
  return {
    enabled: affiliate.enabled,
    commissionRateBps: affiliate.commissionRateBps,
    payouts: affiliate.payouts,
    referralCode: code,
    referralLink: url.toString(),
    supportCodes: affiliate.supportCodes,
    pendingVisits: affiliate.referralCode ? affiliate.pendingVisits : 2,
    totalReferrals: samplePeople.length + existingPeople.length,
    activeReferrals: samplePeople.filter(person => person.status === "active").length + existingPeople.length,
    cancelledReferrals: samplePeople.filter(person => person.status === "cancelled").length,
    confirmedPayments: affiliate.confirmedPayments,
    pendingCommissionPayments: affiliate.pendingCommissionPayments,
    paymentVolumeByCurrency: affiliate.paymentVolumeByCurrency,
    commissionByCurrency: affiliate.commissionByCurrency,
    referredBy: null,
    referrals: [...samplePeople, ...existingPeople],
  }
}

function AdminAffiliatePanel({ userId, affiliate, preview = false, onUpdated }: {
  userId: string
  affiliate: AdminUserDetail["affiliate"]
  preview?: boolean
  onUpdated: (detail: AdminUserDetail) => void
}) {
  const [editingReferredId, setEditingReferredId] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const debouncedQuery = useDebounced(query, 250)
  const [matches, setMatches] = useState<AdminUserRow[]>([])
  const [searching, setSearching] = useState(false)
  const [saving, setSaving] = useState(false)
  const [commissionRateInput, setCommissionRateInput] = useState(String((affiliate.commissionRateBps ?? 2_000) / 100))
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [newSupportCode, setNewSupportCode] = useState("")
  const [newSupportCodeLabel, setNewSupportCodeLabel] = useState("")

  useEffect(() => {
    setCommissionRateInput(String((affiliate.commissionRateBps ?? 2_000) / 100))
  }, [userId, affiliate.commissionRateBps])

  useEffect(() => {
    let alive = true
    if (debouncedQuery.trim().length < 2 || !editingReferredId) {
      setMatches([])
      return () => { alive = false }
    }
    setSearching(true)
    listAdminUsers({ q: debouncedQuery.trim(), page: 1, limit: 8 })
      .then((response) => { if (alive) setMatches(response.data.filter(account => account.id !== editingReferredId)) })
      .catch(() => { if (alive) setMatches([]) })
      .finally(() => { if (alive) setSearching(false) })
    return () => { alive = false }
  }, [debouncedQuery, editingReferredId])

  async function refreshAfterChange(text: string) {
    setMessage(null)
    setSaving(true)
    try {
      const updated = await getAdminUser(userId)
      onUpdated(updated)
      setEditingReferredId(null)
      setQuery("")
      setMessage({ text })
    } catch (error: any) {
      setMessage({ text: error?.message || "Could not refresh affiliate data.", error: true })
    } finally {
      setSaving(false)
    }
  }

  async function assign(referredId: string, referrer: AdminUserRow) {
    setSaving(true)
    setMessage(null)
    try {
      await adminUpdateAffiliateReferral(referredId, { action: "assign", referrerUserId: referrer.id })
      await refreshAfterChange(`Referral assigned to ${referrer.name || referrer.email}.`)
    } catch (error: any) {
      setSaving(false)
      setMessage({ text: error?.message || "Could not assign referral.", error: true })
    }
  }

  async function cancel(referredId: string, label: string) {
    if (!window.confirm(`Cancel the affiliate attribution for ${label}? The signup record will remain in the audit history.`)) return
    setSaving(true)
    setMessage(null)
    try {
      await adminUpdateAffiliateReferral(referredId, { action: "cancel" })
      await refreshAfterChange("Referral attribution cancelled.")
    } catch (error: any) {
      setSaving(false)
      setMessage({ text: error?.message || "Could not cancel referral.", error: true })
    }
  }

  async function updateAffiliateAccess(enabled: boolean) {
    setSaving(true)
    setMessage(null)
    try {
      await adminUpdateAffiliateAccess(userId, enabled)
      await refreshAfterChange(enabled ? "Affiliate access enabled; a supporter code was generated if needed." : "Affiliate access disabled. Existing referrals remain recorded.")
    } catch (error: any) {
      setSaving(false)
      setMessage({ text: error?.message || "Could not update affiliate access.", error: true })
    }
  }

  async function updateWithdrawalAccess(enabled: boolean) {
    setSaving(true)
    setMessage(null)
    try {
      await adminSetAffiliateWithdrawalAccess(userId, enabled)
      await refreshAfterChange(enabled ? "Affiliate withdrawals enabled for this creator." : "Affiliate withdrawals disabled. Existing earnings and requests remain recorded.")
    } catch (error: any) {
      setSaving(false)
      setMessage({ text: error?.message || "Could not update withdrawal access.", error: true })
    }
  }

  async function saveCommissionRate() {
    const percent = Number(commissionRateInput)
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
      setMessage({ text: "Enter a whole percentage from 0 to 100.", error: true })
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      await adminUpdateAffiliateCommissionRate(userId, percent * 100)
      await refreshAfterChange(`Commission rate saved at ${percent}%. It applies to future confirmed payments.`)
    } catch (error: any) {
      setSaving(false)
      setMessage({ text: error?.message || "Could not save creator commission rate.", error: true })
    }
  }

  async function addSupportCode(code?: string) {
    setSaving(true)
    setMessage(null)
    try {
      await adminCreateAffiliateSupportCode(userId, { code, label: newSupportCodeLabel })
      setNewSupportCode("")
      setNewSupportCodeLabel("")
      await refreshAfterChange(code ? "Supporter code added." : "A unique supporter code was generated.")
    } catch (error: any) {
      setSaving(false)
      setMessage({ text: error?.message === "affiliate_code_taken" ? "That code is already assigned to another creator." : error?.message || "Could not add supporter code.", error: true })
    }
  }

  async function toggleSupportCode(codeId: string, active: boolean) {
    setSaving(true)
    setMessage(null)
    try {
      await adminUpdateAffiliateSupportCode(userId, codeId, { active })
      await refreshAfterChange(active ? "Supporter code reactivated." : "Supporter code deactivated. Existing referrals stay linked.")
    } catch (error: any) {
      setSaving(false)
      setMessage({ text: error?.message || "Could not update supporter code.", error: true })
    }
  }

  function startAssign(referredId: string) {
    setEditingReferredId(referredId)
    setQuery("")
    setMatches([])
    setMessage(null)
  }

  const referredBy = affiliate.referredBy
  const referredByIsSelf = referredBy?.userId === userId

  return (
    <div className="flex flex-col gap-5">
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <AdminAffiliateMetric icon={<UsersRound size={13} />} label="Referrals" value={affiliate.referrals.length} note={`${affiliate.referrals.filter(referral => referral.status === "active").length} active`} />
        <AdminAffiliateMetric icon={<Link2 size={13} />} label="Pending visits" value={affiliate.pendingVisits} note="Referral links clicked" />
        <AdminAffiliateMetric icon={<CheckCircle2 size={13} />} label="Paid invoices" value={affiliate.confirmedPayments} note="Stripe confirmed" />
        <AdminAffiliateMetric icon={<DollarSign size={13} />} label="Referred spend" value={formatAdminCurrencyGroups(affiliate.paymentVolumeByCurrency)} note="Confirmed subscription payments" />
        <AdminAffiliateMetric
          icon={<Wallet size={13} />}
          label="Commission"
          value={affiliate.commissionByCurrency.length ? formatAdminCurrencyGroups(affiliate.commissionByCurrency) : formatAdminCurrencyGroups([{ currency: "USD", amountCents: 0 }])}
          note={affiliate.pendingCommissionPayments ? `${affiliate.pendingCommissionPayments} paid invoices await calculation` : `Current rate: ${(affiliate.commissionRateBps ?? 2_000) / 100}%`}
        />
        <AdminAffiliateMetric icon={<Wallet size={13} />} label="Paid out" value={affiliate.payouts ? formatAdminCurrencyGroups([{ currency: "USD", amountCents: affiliate.payouts.paidOutCents }]) : "$0.00"} note={affiliate.payouts ? `${affiliate.payouts.paidCount} confirmed withdrawals` : "No payouts recorded"} />
      </section>

      {preview && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Development preview: Tiago, Bruno, Marília and the extra referral rows are sample data. Referral actions are disabled; affiliate access and supporter-code settings are real.
        </div>
      )}
      {message && (
        <div className={`rounded-xl border px-3 py-2 text-xs ${message.error ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
          {message.text}
        </div>
      )}

      <section className="rounded-2xl border border-[#e6e8ec] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Label>Affiliate access</Label>
            <p className="mt-1 text-xs text-[#64748b]">Controls whether this creator can use the Affiliate page and share links or supporter codes.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={affiliate.enabled}
            disabled={saving}
            onClick={() => updateAffiliateAccess(!affiliate.enabled)}
            className={`relative h-7 w-12 rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 ${affiliate.enabled ? "bg-emerald-500" : "bg-[#cbd0d8]"}`}
          >
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${affiliate.enabled ? "left-6" : "left-1"}`} />
          </button>
        </div>
        <div className="mt-2 text-[10px] font-semibold text-[#64748b]">{affiliate.enabled ? "Enabled" : "Disabled"}</div>
      </section>

      <section className="rounded-2xl border border-[#e6e8ec] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Label>Enable Affiliate Withdrawals</Label>
            <p className="mt-1 max-w-2xl text-xs text-[#64748b]">Allows this creator to set up a Stripe payout recipient and request withdrawals when the global switch is also enabled. Earnings continue accumulating while locked.</p>
          </div>
          <button type="button" role="switch" aria-checked={affiliate.payouts?.enabled === true} disabled={saving} onClick={() => updateWithdrawalAccess(affiliate.payouts?.enabled !== true)} className={`relative h-7 w-12 rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 ${affiliate.payouts?.enabled === true ? "bg-emerald-500" : "bg-[#cbd0d8]"}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${affiliate.payouts?.enabled === true ? "left-6" : "left-1"}`} />
          </button>
        </div>
        <div className="mt-2 text-[10px] font-semibold text-[#64748b]">{affiliate.payouts?.enabled === true ? "Enabled for this user" : "Disabled · default for existing and new users"}</div>
        {affiliate.payouts && (
          <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <div className="rounded-xl border border-[#edf0f3] bg-[#fafbfc] p-3 text-[10px]">
              <div className="font-bold uppercase tracking-wider text-[#98a2b3]">Stripe payout recipient</div>
              <div className="mt-2 flex justify-between gap-2"><span className="text-[#64748b]">Onboarding</span><strong className="capitalize text-[#2f2b54]">{affiliate.payouts.onboardingStatus.replaceAll("_", " ")}</strong></div>
              <div className="mt-1 flex justify-between gap-2"><span className="text-[#64748b]">Country / type</span><strong className="text-[#2f2b54]">{affiliate.payouts.country || "—"} · {affiliate.payouts.entityType || "—"}</strong></div>
              <div className="mt-1 flex justify-between gap-2"><span className="text-[#64748b]">Recipient ID</span><code className="max-w-[60%] truncate text-[#475569]" title={affiliate.payouts.accountId || undefined}>{affiliate.payouts.accountId || "Not set up"}</code></div>
              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#e6e8ec] pt-3 text-center">
                <div><div className="font-bold text-[#2f2b54]">{formatAdminCurrencyGroups([{ currency: "USD", amountCents: affiliate.payouts.availableCents }])}</div><div className="mt-0.5 text-[8px] text-[#98a2b3]">Available</div></div>
                <div><div className="font-bold text-amber-700">{formatAdminCurrencyGroups([{ currency: "USD", amountCents: affiliate.payouts.reservedCents }])}</div><div className="mt-0.5 text-[8px] text-[#98a2b3]">Reserved</div></div>
                <div><div className="font-bold text-emerald-700">{formatAdminCurrencyGroups([{ currency: "USD", amountCents: affiliate.payouts.paidOutCents }])}</div><div className="mt-0.5 text-[8px] text-[#98a2b3]">Paid</div></div>
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border border-[#edf0f3]">
              <div className="border-b border-[#edf0f3] bg-[#fafbfc] px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Withdrawal history</div>
              {affiliate.payouts.history.length ? affiliate.payouts.history.slice(0, 8).map(item => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f3f4f7] px-3 py-2 last:border-0">
                  <div><div className="text-[10px] font-bold text-[#2f2b54]">{item.referenceCode} · {formatAdminCurrencyGroups([{ currency: item.currency, amountCents: item.amountCents }])}</div><div className="text-[9px] text-[#98a2b3]">Net {formatAdminCurrencyGroups([{ currency: item.currency, amountCents: item.netCents }])} · {fmt(item.requestedAt)}</div></div>
                  <span className="rounded-full bg-[#f4f1ff] px-2 py-1 text-[9px] font-bold capitalize text-[#6f4b9d]">{item.status.replaceAll("_", " ")}</span>
                </div>
              )) : <p className="px-3 py-3 text-[10px] text-[#98a2b3]">No withdrawal requests for this user.</p>}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[#e6e8ec] p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            <Label>Commission rate</Label>
            <p className="mt-1 text-xs text-[#64748b]">Default is 20%. This creator-specific rate applies to future Stripe-confirmed payments; recorded invoices keep their original rate.</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                value={commissionRateInput}
                onChange={event => setCommissionRateInput(event.target.value)}
                aria-label="Creator commission percentage"
                className="h-9 w-24 rounded-xl border border-[#e6e8ec] bg-white pl-3 pr-7 text-sm font-bold text-[#2f2b54] outline-none focus:border-[#8175c6]"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#98a2b3]">%</span>
            </div>
            <button type="button" disabled={saving} onClick={saveCommissionRate} className="h-9 rounded-xl bg-[#2f2b54] px-4 text-xs font-bold text-white hover:bg-[#403a70] disabled:opacity-50">Save rate</button>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[#e6e8ec] p-4">
        <div>
          <Label>Supporter codes</Label>
          <p className="mt-1 text-xs text-[#64748b]">Each code is globally unique. Add another code for a campaign; existing codes and past referrals stay attached to this creator.</p>
        </div>
        {affiliate.enabled && (
          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(150px,1fr)_minmax(130px,0.8fr)_auto_auto]">
            <input value={newSupportCode} onChange={event => setNewSupportCode(event.target.value.toUpperCase())} placeholder="Custom code (e.g. TIAGO-BLACK)" className="h-9 min-w-0 rounded-xl border border-[#e6e8ec] px-3 text-xs uppercase outline-none focus:border-[#8175c6]" />
            <input value={newSupportCodeLabel} onChange={event => setNewSupportCodeLabel(event.target.value)} placeholder="Campaign label (optional)" maxLength={50} className="h-9 min-w-0 rounded-xl border border-[#e6e8ec] px-3 text-xs outline-none focus:border-[#8175c6]" />
            <button disabled={saving} onClick={() => addSupportCode(newSupportCode || undefined)} className="h-9 rounded-xl bg-[#2f2b54] px-3 text-xs font-semibold text-white hover:bg-[#403a70] disabled:opacity-50">{newSupportCode ? "Add custom" : "Generate"}</button>
          </div>
        )}
        {affiliate.supportCodes.length ? (
          <div className="mt-3 divide-y divide-[#edf0f3] rounded-xl border border-[#edf0f3]">
            {affiliate.supportCodes.map(code => (
              <div key={code.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="text-sm font-bold tracking-wide text-[#2f2b54]">{code.code}</code>
                    <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${code.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{code.active ? "Active" : "Inactive"}</span>
                    {code.label && <span className="text-[10px] text-[#64748b]">{code.label}</span>}
                  </div>
                  <div className="mt-0.5 text-[9px] text-[#98a2b3]">Created {fmt(code.createdAt)}</div>
                </div>
                <button disabled={saving} onClick={() => toggleSupportCode(code.id, !code.active)} className="h-8 rounded-full border border-[#d9dce3] px-3 text-[10px] font-semibold text-[#475569] hover:bg-[#f8f9fb] disabled:opacity-50">{code.active ? "Deactivate" : "Reactivate"}</button>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-[#e6e8ec] p-3 text-center text-xs text-[#98a2b3]">{affiliate.enabled ? "No supporter code yet." : "Enable affiliate access to generate and manage supporter codes."}</p>
        )}
        <p className="mt-2 text-[10px] text-[#98a2b3]">Codes only identify the creator being supported; they do not apply a discount.</p>
      </section>

      <section className="rounded-2xl border border-[#e6e8ec] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Label>Referral link</Label>
            <p className="mt-1 text-xs text-[#64748b]">Code and link belonging to this account.</p>
          </div>
          <span className="rounded-full bg-[#f4f1ff] px-2.5 py-1 text-[10px] font-bold text-[#5e51a8]">
            {affiliate.pendingVisits} pending {affiliate.pendingVisits === 1 ? "visit" : "visits"}
          </span>
        </div>
        {affiliate.referralCode ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-[150px_1fr_auto]">
            <div className="rounded-xl bg-[#f8f9fb] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#98a2b3]">Referral code</div>
              <div className="mt-0.5 break-all text-sm font-bold text-[#2f2b54]">{affiliate.referralCode}</div>
            </div>
            <div className="min-w-0 rounded-xl bg-[#f8f9fb] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#98a2b3]">Share link</div>
              <div className="mt-0.5 truncate text-xs text-[#475569]">{affiliate.referralLink || "Link not configured"}</div>
            </div>
            {affiliate.referralLink && (
              <button
                onClick={() => navigator.clipboard?.writeText(affiliate.referralLink!).then(() => setMessage({ text: "Referral link copied." })).catch(() => setMessage({ text: "Could not copy referral link.", error: true }))}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#e6e8ec] px-3 text-xs font-semibold text-[#475569] hover:bg-[#f8f9fb]"
              ><Copy size={13} /> Copy</button>
            )}
          </div>
        ) : (
          <p className="mt-3 rounded-xl bg-[#f8f9fb] p-3 text-xs text-[#64748b]">This account has not generated a referral code yet.</p>
        )}
      </section>

      <section className="rounded-2xl border border-[#e6e8ec] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Label>Referred by</Label>
            <p className="mt-1 text-xs text-[#64748b]">The account that referred this user, including admin corrections.</p>
          </div>
          {!referredBy && <button disabled={preview} title={preview ? "Disabled in development preview" : undefined} onClick={() => startAssign(userId)} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#2f2b54] px-3 text-xs font-semibold text-white hover:bg-[#403a70] disabled:cursor-not-allowed disabled:opacity-40"><Plus size={13} /> Assign referrer</button>}
        </div>
        {referredBy ? (
          <div className="mt-3 rounded-xl bg-[#f8f9fb] p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#2f2b54]">{referredBy.name}</div>
                <div className="truncate text-xs text-[#64748b]">{referredBy.email}</div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                  <span className={`rounded-full px-2 py-0.5 font-bold ${referredBy.status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{referredBy.status}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[#64748b]">{referredBy.source === "admin" ? "Admin assigned" : referredBy.source === "code" ? "Supporter code" : "Link signup"}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[#64748b]">Code used: {referredBy.codeUsed}</span>
                  {referredBy.claimedAt && <span className="rounded-full bg-white px-2 py-0.5 text-[#64748b]">Joined {fmt(referredBy.claimedAt)}</span>}
                </div>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button disabled={saving || preview || referredByIsSelf} title={preview ? "Disabled in development preview" : undefined} onClick={() => startAssign(userId)} className="h-8 rounded-full border border-[#d9dce3] px-3 text-xs font-semibold text-[#475569] hover:bg-white disabled:cursor-not-allowed disabled:opacity-40">Change</button>
                {referredBy.status === "active" ? (
                  <button disabled={saving || preview} title={preview ? "Disabled in development preview" : undefined} onClick={() => cancel(userId, "this account")} className="inline-flex h-8 items-center gap-1 rounded-full border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"><Ban size={12} /> Cancel</button>
                ) : (
                  <button disabled={saving || preview} title={preview ? "Disabled in development preview" : undefined} onClick={() => startAssign(userId)} className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-200 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"><RotateCcw size={12} /> Restore</button>
                )}
              </div>
            </div>
            <AffiliateHistory history={referredBy.history} />
          </div>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-[#e6e8ec] p-4 text-center text-xs text-[#98a2b3]">No referral attribution recorded.</p>
        )}
        {editingReferredId === userId && <AffiliateAssigneeSearch query={query} setQuery={setQuery} matches={matches} searching={searching} saving={saving} onSelect={(account) => assign(userId, account)} onClose={() => setEditingReferredId(null)} />}
      </section>

      <section className="rounded-2xl border border-[#e6e8ec] p-4">
        <div className="flex items-end justify-between gap-3">
          <div><Label>Accounts referred by this user</Label><p className="mt-1 text-xs text-[#64748b]">{affiliate.referrals.length} referred {affiliate.referrals.length === 1 ? "account" : "accounts"}; cancelled records remain in the audit trail.</p></div>
        </div>
        {affiliate.referrals.length ? (
          <div className="mt-3 flex flex-col gap-2">
            {affiliate.referrals.map((referral) => (
              <div key={referral.id} className="rounded-xl border border-[#edf0f3] p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[#2f2b54]">{referral.name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${referral.status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{referral.status}</span>
                      <span className="rounded-full bg-[#f5f6f8] px-2 py-0.5 text-[10px] text-[#64748b]">{referral.source === "admin" ? "Admin assigned" : referral.source === "code" ? "Supporter code" : "Link signup"}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-[#64748b]">{referral.email}</div>
                    <div className="mt-1 text-[10px] text-[#98a2b3]">Used code {referral.codeUsed}{referral.claimedAt ? ` · Joined ${fmt(referral.claimedAt)}` : ""}</div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button disabled={saving || preview} title={preview ? "Disabled in development preview" : undefined} onClick={() => startAssign(referral.userId)} className="h-8 rounded-full border border-[#d9dce3] px-3 text-xs font-semibold text-[#475569] hover:bg-[#f8f9fb] disabled:cursor-not-allowed disabled:opacity-40">Change</button>
                    {referral.status === "active" ? (
                      <button disabled={saving || preview} title={preview ? "Disabled in development preview" : undefined} onClick={() => cancel(referral.userId, referral.email)} className="inline-flex h-8 items-center gap-1 rounded-full border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"><Ban size={12} /> Cancel</button>
                    ) : (
                      <button disabled={saving || preview} title={preview ? "Disabled in development preview" : undefined} onClick={() => startAssign(referral.userId)} className="inline-flex h-8 items-center gap-1 rounded-full border border-emerald-200 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"><RotateCcw size={12} /> Restore</button>
                    )}
                  </div>
                </div>
                <AffiliateHistory history={referral.history} />
                {!preview && editingReferredId === referral.userId && <AffiliateAssigneeSearch query={query} setQuery={setQuery} matches={matches} searching={searching} saving={saving} onSelect={(account) => assign(referral.userId, account)} onClose={() => setEditingReferredId(null)} />}
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-[#e6e8ec] p-4 text-center text-xs text-[#98a2b3]">No users have signed up with this referral code.</p>
        )}
      </section>
    </div>
  )
}

function formatAdminCurrencyGroups(groups: Array<{ currency: string; amountCents: number }>): string {
  if (!groups.length) return "—"
  return groups.map(({ currency, amountCents }) => {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: 2 }).format(amountCents / 100)
    } catch {
      return `${(amountCents / 100).toFixed(2)} ${currency.toUpperCase()}`
    }
  }).join(" · ")
}

function AdminAffiliateMetric({ icon, label, value, note }: {
  icon: React.ReactNode
  label: string
  value: number | string
  note: string
}) {
  return (
    <div className="min-w-0 rounded-xl border border-[#e6e8ec] bg-white p-3 shadow-sm">
      <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wide text-[#98a2b3]">{icon}{label}</div>
      <div className="mt-2 truncate text-sm font-bold tabular-nums text-[#2f2b54]" title={String(value)}>{value}</div>
      <div className="mt-1 truncate text-[9px] text-[#98a2b3]" title={note}>{note}</div>
    </div>
  )
}

function AffiliateAssigneeSearch({ query, setQuery, matches, searching, saving, onSelect, onClose }: {
  query: string
  setQuery: (query: string) => void
  matches: AdminUserRow[]
  searching: boolean
  saving: boolean
  onSelect: (account: AdminUserRow) => void
  onClose: () => void
}) {
  return (
    <div className="mt-3 rounded-xl border border-[#ddd8f4] bg-white p-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-bold text-[#2f2b54]">Assign referral to another account</div>
        <button onClick={onClose} aria-label="Close referrer search" className="rounded-full p-1 text-[#98a2b3] hover:bg-[#f4f5f7]"><X size={14} /></button>
      </div>
      <div className="relative mt-2">
        <SearchIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
        <input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by name or email" className="h-10 w-full rounded-xl border border-[#e6e8ec] bg-[#fafbfc] pl-9 pr-3 text-sm outline-none focus:border-[#8175c6]" />
      </div>
      <div className="mt-2 max-h-52 overflow-y-auto">
        {searching ? <div className="py-4 text-center text-xs text-[#98a2b3]">Searching accounts…</div> : query.trim().length < 2 ? <div className="py-3 text-xs text-[#98a2b3]">Type at least 2 characters.</div> : matches.length === 0 ? <div className="py-3 text-xs text-[#98a2b3]">No matching accounts.</div> : matches.map(account => (
          <button key={account.id} disabled={saving} onClick={() => onSelect(account)} className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-[#f8f7fd] disabled:opacity-50">
            <span className="min-w-0"><span className="block truncate text-xs font-semibold text-[#2f2b54]">{account.name || `${account.firstName} ${account.lastName}`.trim() || account.email}</span><span className="block truncate text-[10px] text-[#64748b]">{account.email}</span></span>
            <Link2 size={14} className="shrink-0 text-[#8175c6]" />
          </button>
        ))}
      </div>
    </div>
  )
}

function AffiliateHistory({ history }: { history: AdminUserDetail["affiliate"]["referrals"][number]["history"] }) {
  if (!history?.length) return null
  return (
    <details className="mt-2">
      <summary className="cursor-pointer select-none text-[10px] font-semibold text-[#8175c6]">Audit history ({history.length})</summary>
      <div className="mt-2 flex flex-col gap-1.5 border-l-2 border-[#e6e2f7] pl-3">
        {[...history].reverse().map((event, index) => (
          <div key={`${event.at}-${index}`} className="text-[10px] leading-relaxed text-[#64748b]">
            <span className="font-semibold text-[#475569]">{event.action.replaceAll("_", " ")}</span>
            {event.fromReferralCode && <> · from <code>{event.fromReferralCode}</code></>}
            {event.toReferralCode && <> · to <code>{event.toReferralCode}</code></>}
            {event.performedByUserId && <> · by <code>{event.performedByUserId}</code></>}
            {event.at && <> · {fmt(event.at)}</>}
          </div>
        ))}
      </div>
    </details>
  )
}

function TabButton({ active, onClick, icon, children }: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 -mb-px transition ${
        active
          ? "text-[#2f2b54] border-[#2f2b54]"
          : "text-[#64748b] border-transparent hover:text-[#2f2b54]"
      }`}
    >
      {icon}
      {children}
    </button>
  )
}

// ====== Helpers ======

function getPageWindow(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const out: (number | "…")[] = [1]
  const start = Math.max(2, current - 1)
  const end   = Math.min(total - 1, current + 1)
  if (start > 2) out.push("…")
  for (let i = start; i <= end; i++) out.push(i)
  if (end < total - 1) out.push("…")
  out.push(total)
  return out
}

// ====== Sub-components ======

function Badge({ text, tone }: { text: string; tone: "purple" | "gold" | "amber" }) {
  const cls = tone === "gold"
    ? "bg-gradient-to-r from-amber-400 to-pink-500 text-white"
    : tone === "amber"
      ? "bg-amber-100 text-amber-700"
      : "bg-[#2f2b54] text-white"
  return <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 ${cls}`}>{text}</span>
}

function Label({ children }: { children: React.ReactNode }) {
  return <h3 className="text-xs font-bold text-[#2f2b54] mb-2 uppercase tracking-wide">{children}</h3>
}

function Field({ label, icon, children }: { label: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-[#64748b] mb-1 flex items-center gap-1">{icon}{label}</div>
      {children}
    </div>
  )
}

function TextInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
    />
  )
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
        checked ? "bg-[#2f2b54]" : "bg-gray-300"
      }`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
    </button>
  )
}

// ===== Plan change modal — popup customizado =====
// Plan radio + duration radio + reset preview ("Resets monthly on the Xth").
// Save aplica em editing state local; Cancel descarta.
type PlanModalState = {
  plan: "free" | "pro" | "plus" | "max"
  expiresAt: string | null
}
type PlanDurationMode = "permanent" | "7d" | "30d" | "90d" | "custom"

function planDurationMode(expiresAt: string | null): PlanDurationMode {
  if (!expiresAt) return "permanent"
  const days = Math.round((new Date(expiresAt).getTime() - Date.now()) / 86400000)
  if (days === 7) return "7d"
  if (days === 30) return "30d"
  if (days === 90) return "90d"
  return "custom"
}

function localDateInputValue(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function PlanChangeModal({
  open, initialPlan, initialExpiresAt, onCancel, onSave,
}: {
  open: boolean
  initialPlan: "free" | "pro" | "plus" | "max"
  initialExpiresAt: string | null
  onCancel: () => void
  onSave: (state: PlanModalState) => void
}) {
  const [plan, setPlan] = useState<PlanModalState["plan"]>(initialPlan)
  const [expiresAt, setExpiresAt] = useState<string | null>(initialExpiresAt)
  const [durationMode, setDurationMode] = useState<PlanDurationMode>(() => planDurationMode(initialExpiresAt))

  useEffect(() => {
    if (open) {
      setPlan(initialPlan)
      setExpiresAt(initialExpiresAt)
      setDurationMode(planDurationMode(initialExpiresAt))
    }
  }, [open, initialPlan, initialExpiresAt])

  if (!open) return null

  function setMode(m: PlanDurationMode) {
    setDurationMode(m)
    if (m === "permanent") return setExpiresAt(null)
    const presets = { "7d": 7, "30d": 30, "90d": 90 } as const
    if (m in presets) {
      const d = new Date(Date.now() + presets[m as keyof typeof presets] * 86400000)
      return setExpiresAt(d.toISOString())
    }
    // Mantém a validade atual como ponto de partida, mas o modo continua
    // explicitamente custom mesmo se a data cair exatamente em 30 dias.
    if (m === "custom" && !expiresAt) {
      const d = new Date()
      d.setDate(d.getDate() + 30)
      d.setHours(23, 59, 59, 999)
      setExpiresAt(d.toISOString())
    }
  }

  const customDate = expiresAt ? localDateInputValue(expiresAt) : ""
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const minCustomDate = localDateInputValue(tomorrow)
  function onCustomChange(yyyymmdd: string) {
    setDurationMode("custom")
    if (!yyyymmdd) return setExpiresAt(null)
    const [year, month, day] = yyyymmdd.split("-").map(Number)
    const expires = new Date(year, month - 1, day, 23, 59, 59, 999)
    setExpiresAt(expires.toISOString())
  }

  // Preview do próximo reset — mostra como subscription real
  const isPaid = plan !== "free"
  const hasGrant = isPaid && durationMode !== "permanent" && !!expiresAt
  const grantedAt = new Date() // assume agora pra preview
  const grantDay = grantedAt.getDate()
  const nextResetPreview = hasGrant
    ? new Date(grantedAt.getFullYear(), grantedAt.getMonth() + 1, grantDay)
    : null
  const daysLeft = expiresAt
    ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000))
    : null

  const PLAN_OPTS: Array<{ k: PlanModalState["plan"]; label: string; color: string }> = [
    { k: "free", label: "Free", color: "bg-[#f0f2f6] text-[#64748b]" },
    { k: "pro",  label: "Pro",  color: "bg-[#e9e3ff] text-[#5e51a8]" },
    { k: "plus", label: "Plus", color: "bg-gradient-to-r from-amber-300 to-pink-400 text-white" },
    { k: "max",  label: "Max",  color: "bg-gradient-to-r from-[#1a1834] to-[#5e51a8] text-white" },
  ]

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1100] bg-black/50 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
        onClick={onCancel}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full h-full sm:h-auto max-w-md rounded-none sm:rounded-3xl bg-white shadow-2xl overflow-hidden flex flex-col"
          role="dialog"
          aria-modal="true"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-[#e6e8ec] flex items-center justify-between">
            <h2 className="text-base font-bold text-[#2f2b54]">Change plan</h2>
            <button onClick={onCancel} aria-label="Close" className="text-[#98a2b3] hover:text-[#2f2b54]">
              <X size={18} />
            </button>
          </div>

          <div className="px-6 py-5 flex flex-col gap-5">
            {/* Plan selector */}
            <section>
              <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2">Plan</div>
              <div className="grid grid-cols-2 gap-2">
                {PLAN_OPTS.map((opt) => {
                  const active = plan === opt.k
                  return (
                    <button
                      key={opt.k}
                      type="button"
                      onClick={() => {
                        setPlan(opt.k)
                        if (opt.k === "free") setExpiresAt(null)
                      }}
                      className={`relative rounded-2xl border-2 p-3 transition flex items-center justify-between ${
                        active ? "border-[#2f2b54] bg-[#f8f9fb]" : "border-[#e6e8ec] hover:border-[#2f2b54]/40"
                      }`}
                    >
                      <span className={`text-[10px] font-bold rounded px-2 py-0.5 ${opt.color}`}>
                        {opt.label.toUpperCase()}
                      </span>
                      {active && <CheckCircle2 size={16} className="text-[#2f2b54]" />}
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Duration — só se plano pago */}
            {isPaid && (
              <section>
                <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2">Duration</div>
                <div className="flex flex-wrap gap-1.5">
                  {([
                    { k: "permanent", label: "Permanent" },
                    { k: "7d",  label: "7 days" },
                    { k: "30d", label: "30 days" },
                    { k: "90d", label: "90 days" },
                    { k: "custom", label: "Custom" },
                  ] as Array<{ k: PlanDurationMode; label: string }>).map(({ k, label }) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setMode(k)}
                      className={`text-xs font-bold px-3 h-9 rounded-full transition ${
                        durationMode === k
                          ? "bg-[#2f2b54] text-white"
                          : "bg-white border border-[#e6e8ec] text-[#64748b] hover:border-[#2f2b54]/40"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {durationMode === "custom" && (
                  <div className="mt-3 flex items-center gap-2">
                    <input
                      type="date"
                      value={customDate}
                      min={minCustomDate}
                      onChange={(e) => onCustomChange(e.target.value)}
                      className="h-9 px-3 rounded-full border border-[#e6e8ec] text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                    />
                    <span className="text-[11px] text-[#64748b]">expires at 23:59</span>
                  </div>
                )}
              </section>
            )}

            {/* Preview do que vai acontecer */}
            <section className="rounded-2xl bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] border border-[#e9e3ff] p-4 flex flex-col gap-1.5">
              <div className="text-[10px] uppercase tracking-wider font-bold text-[#5e51a8]">Subscription preview</div>
              {plan === "free" ? (
                <p className="text-sm text-[#2f2b54] leading-snug">
                  User goes back to <strong>Free</strong>. Quotas reset on the 1st of each month.
                </p>
              ) : hasGrant ? (
                <>
                  <p className="text-sm text-[#2f2b54] leading-snug">
                    Granted <strong className="capitalize">{plan}</strong> today.
                    Monthly quotas reset on the <strong>{ordinal(grantDay)}</strong> of each month.
                  </p>
                  <p className="text-[11px] text-[#64748b]">
                    First reset on {nextResetPreview?.toLocaleDateString(undefined, { day: "numeric", month: "short" })}.
                    Reverts to Free in <strong>{daysLeft} day{daysLeft === 1 ? "" : "s"}</strong>{" "}
                    ({new Date(expiresAt!).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}).
                  </p>
                </>
              ) : durationMode === "custom" ? (
                <p className="text-sm text-[#2f2b54] leading-snug">
                  Choose an expiry date to apply this temporary plan.
                </p>
              ) : (
                <p className="text-sm text-[#2f2b54] leading-snug">
                  Granted <strong className="capitalize">{plan}</strong> permanently (no expiry).
                  Quotas reset on the 1st of each month (no Stripe billing anchor).
                </p>
              )}
            </section>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 bg-[#fafbfc] border-t border-[#f0f2f6] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="h-10 px-4 rounded-full text-sm font-bold text-[#64748b] hover:bg-[#f0f2f6]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSave({ plan, expiresAt })}
              disabled={durationMode === "custom" && !expiresAt}
              className="h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Apply changes
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"]
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

function ActivitySummary({
  activity, loading, window, onWindowChange, templates, compact = false,
}: {
  activity: AdminUserActivity | null
  loading: boolean
  window: AdminUserActivityWindow
  onWindowChange: (value: AdminUserActivityWindow) => void
  templates: number
  compact?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const value = (key: keyof Pick<AdminUserActivity, "conversations" | "outbound" | "replies" | "followups" | "inbound" | "wecollab">) =>
    loading && !activity ? "…" : activity?.[key] ?? 0
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="text-[10px] uppercase tracking-wider font-bold text-[#64748b]">Inbox activity</div>
        <div className="flex items-center gap-1.5">
          <select
            value={window}
            onChange={event => onWindowChange(event.target.value as AdminUserActivityWindow)}
            aria-label="Activity date range"
            className="h-8 rounded-lg border border-[#e6e8ec] bg-white px-2 text-[11px] font-semibold text-[#475569] outline-none focus:border-[#8b5cf6]"
          >
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="60d">Last 60 days</option>
            <option value="90d">Last 90 days</option>
            <option value="all">All time</option>
          </select>
          <button type="button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded} aria-label={`${expanded ? "Collapse" : "Expand"} inbox activity`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#e6e8ec] bg-white text-[#64748b] hover:bg-[#f8f9fb]">
            <ChevronDown size={14} className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>
      {expanded && <>
        <div className={`grid ${compact ? "grid-cols-3 xl:grid-cols-7" : "grid-cols-2"} gap-2`}>
          <StatPill icon={<MessageCircle size={12} />} label="Conversations" value={value("conversations")} />
          <StatPill icon={<Send size={12} />} label="Sent" value={value("outbound")} />
          <StatPill icon={<ReplyIcon />} label="Replies" value={value("replies")} />
          <StatPill icon={<Repeat size={12} />} label="Follow-ups" value={value("followups")} />
          <StatPill icon={<InboxIcon size={12} />} label="Received" value={value("inbound")} />
          <StatPill icon={<Mail size={12} />} label="WeCollab internal" value={value("wecollab")} />
          <StatPill icon={<FileText size={12} />} label="Templates · all time" value={templates} />
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-[#98a2b3]">Sent and received include internal WeCollab messages. Those are shown separately and do not use the creator’s email quota.</p>
      </>}
    </div>
  )
}

function notificationAuditTitle(event: AdminNotificationAuditEvent) {
  if (event.eventType === "push_delivery") return event.title || "App push notification"
  if (event.eventType === "pwa_install") return event.details?.source === "appinstalled" ? "App installation detected" : "Opened WeCollably in app mode"
  if (event.eventType === "push_enabled") return "Push notifications enabled"
  if (event.eventType === "push_disabled") return "Push notifications disabled"
  if (event.eventType === "push_endpoint_expired") return "Push device became inactive"
  if (event.eventType === "push_preferences_changed") return "Notification preferences changed"
  if (event.eventType === "in_app_popup") return `${event.popupKey || "In-app pop-up"} · ${event.popupAction || "activity"}`
  return "Notification activity"
}

function notificationAuditSourceLabel(event: AdminNotificationAuditEvent) {
  if (event.eventType === "push_delivery") {
    if (event.source === "admin_broadcast") return "Admin push"
    if (event.source === "scheduled") return "Scheduled alert"
    return event.category ? `${event.category} trigger` : "Automatic trigger"
  }
  if (event.eventType === "in_app_popup") return "In-app pop-up"
  if (event.actor === "admin") return "Admin setting"
  if (event.eventType === "pwa_install") return "App status"
  return "Device settings"
}

function NotificationAuditHistory({ userId }: { userId: string }) {
  const [expanded, setExpanded] = useState(false)
  const [history, setHistory] = useState<AdminNotificationAuditResponse | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!expanded) return
    let active = true
    setLoading(true)
    setError("")
    getAdminUserNotificationHistory(userId, page, 20)
      .then(data => {
        if (!active) return
        setHistory(previous => page === 1 || !previous
          ? data
          : { ...data, events: [...previous.events, ...data.events] })
      })
      .catch((loadError: any) => { if (active) setError(loadError?.message || "Could not load notification history.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [expanded, page, userId])

  const metrics = history?.metrics
  return <section className="overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white">
    <button type="button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#fafbfc] sm:px-5">
      <span className="min-w-0"><span className="block text-xs font-bold text-[#2f2b54]">Notification activity</span><span className="mt-0.5 block text-[10px] leading-relaxed text-[#98a2b3]">Install signals, notification opt-in changes, pop-ups, and push delivery receipts for this account.</span></span>
      <span className="flex shrink-0 items-center gap-2 text-[10px] font-bold text-[#64748b]">{history ? `${history.total} events` : "View log"}<ChevronDown size={14} className={`transition-transform ${expanded ? "rotate-180" : ""}`} /></span>
    </button>
    {expanded && <div className="border-t border-[#f0f2f6]">
      {metrics && <div className="grid grid-cols-2 gap-px bg-[#f0f2f6] sm:grid-cols-4">
        {[
          ["Push sent", metrics.pushNotifications],
          ["Device receipts", metrics.deviceReceipts],
          ["Notification clicks", metrics.clicks],
          ["App installs", metrics.installs],
        ].map(([label, value]) => <div key={String(label)} className="bg-white px-3 py-2.5"><div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div><div className="mt-0.5 text-base font-bold tabular-nums text-[#2f2b54]">{Number(value).toLocaleString()}</div></div>)}
      </div>}
      <p className="border-b border-[#f0f2f6] bg-[#fafbfc] px-4 py-2 text-[9px] leading-relaxed text-[#98a2b3]">A device receipt means the service worker processed the push and called the system notification API. The operating system may still suppress its visual display.</p>
      {error ? <p className="px-4 py-5 text-xs text-red-600">{error}</p>
        : history?.events.length ? <div className="divide-y divide-[#f0f2f6]">
          {history.events.map(event => {
            const statusClass = event.deliveryStatus === "accepted" ? "bg-emerald-50 text-emerald-700"
              : event.deliveryStatus === "partial" ? "bg-amber-50 text-amber-700"
                : event.deliveryStatus === "failed" ? "bg-red-50 text-red-700" : "bg-[#f0f2f6] text-[#64748b]"
            const changes = Array.isArray(event.details?.changes) ? event.details.changes.map((change: any) => `${change.category}: ${change.from ? "On" : "Off"} → ${change.to ? "On" : "Off"}`).join(" · ") : ""
            return <article key={event.id} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="text-[11px] font-bold text-[#2f2b54]">{notificationAuditTitle(event)}</span>{event.eventType === "push_delivery" && <span className={`rounded-full px-2 py-0.5 text-[8px] font-bold capitalize ${statusClass}`}>{event.deliveryStatus || "recorded"}</span>}</div>
                {event.eventType === "push_delivery" && event.body && <p className="mt-0.5 line-clamp-2 text-[10px] leading-relaxed text-[#64748b]">{event.body}</p>}
                {changes && <p className="mt-0.5 text-[9px] leading-relaxed text-[#64748b]">{changes}</p>}
                {event.eventType === "push_delivery" && <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-1 text-[9px] text-[#98a2b3]">
                  <span>{notificationAuditSourceLabel(event)}</span>
                  <span>{event.acceptedDevices}/{event.targetedDevices} accepted by push service</span>
                  {event.receivedAt && <span>Device receipt {fmtDateTime(event.receivedAt)}</span>}
                  {event.clickedAt && <span>Clicked {fmtDateTime(event.clickedAt)}</span>}
                </div>}
                {event.eventType !== "push_delivery" && <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-1 text-[9px] text-[#98a2b3]"><span>{notificationAuditSourceLabel(event)}</span>{event.platform && <span>{event.platform}</span>}{event.actor === "admin" && <span>Changed by admin</span>}</div>}
              </div>
              <time className="shrink-0 text-[9px] text-[#98a2b3]">{fmtDateTime(event.createdAt)}</time>
            </article>
          })}
        </div> : !loading ? <div className="px-4 py-7 text-center text-xs text-[#98a2b3]">No notification activity has been recorded for this account yet.</div> : null}
      {loading && <div className="px-4 py-3 text-[10px] text-[#98a2b3]">Loading notification history…</div>}
      {history && history.events.length < history.total && <div className="border-t border-[#f0f2f6] p-3 text-center"><button type="button" onClick={() => setPage(value => value + 1)} disabled={loading} className="h-8 rounded-full border border-[#e6e8ec] px-3 text-[10px] font-bold text-[#64748b] hover:bg-[#fafbfc] disabled:opacity-50">Load older activity</button></div>}
    </div>}
  </section>
}

function ReplyIcon() {
  return <Send size={12} className="rotate-180" />
}

function QuotaCard({
  icon, label, used, limit, resetAt, plan,
}: {
  icon: React.ReactNode
  label: string
  used: number
  limit: number
  resetAt?: string
  plan: string
}) {
  const remaining = Math.max(0, limit - used)
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0
  return (
    <div className="rounded-xl bg-[#faf9ff] border border-[#e8e4f5] px-3 py-2.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] uppercase tracking-wider font-bold text-[#64748b] flex items-center gap-1.5 min-w-0">
          <span className="text-[#7563a8] shrink-0">{icon}</span><span className="truncate">{label}</span>
        </div>
        <span className="text-[9px] font-bold uppercase text-[#8a7ab5] shrink-0">{planLabel(plan)}</span>
      </div>
      <div className="flex items-baseline gap-1 mt-1">
        <span className="text-sm font-bold text-[#2f2b54] tabular-nums">{used.toLocaleString()}</span>
        <span className="text-[11px] text-[#8790a0]">/ {limit.toLocaleString()}</span>
        <span className="ml-auto text-[10px] text-[#64748b]">{remaining.toLocaleString()} left</span>
      </div>
      <div className="h-1.5 rounded-full bg-[#e9e6f2] overflow-hidden mt-1.5">
        <div className="h-full rounded-full bg-gradient-to-r from-[#f2bb56] via-[#ed8c84] to-[#7663cf] transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <div className="text-[9px] text-[#98a2b3] mt-1">Current plan period{resetAt ? ` · resets ${fmt(resetAt)}` : ""}</div>
    </div>
  )
}

function StatPill({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | string }) {
  return (
    <div className="rounded-xl bg-[#f8f9fb] border border-[#e6e8ec] px-2.5 py-2 flex flex-col gap-1 min-w-0">
      <div className="text-[9px] uppercase tracking-wider font-bold text-[#98a2b3] flex items-center gap-1 truncate">{icon}{label}</div>
      <div className="text-sm font-bold text-[#2f2b54] tabular-nums">{value}</div>
    </div>
  )
}

function UsageRow({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="text-[10px] uppercase tracking-wider text-[#98a2b3] font-bold">{label}</div>
      <div className="text-sm font-bold text-[#2f2b54] tabular-nums">{value}</div>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase()
  const cls = s === "sent" || s === "delivered"
    ? "bg-emerald-100 text-emerald-700"
    : s === "failed" || s === "bounced"
      ? "bg-red-100 text-red-700"
      : "bg-[#f0f2f6] text-[#64748b]"
  return <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 uppercase ${cls}`}>{s}</span>
}

// ===== Plan badge ===== (4-tier color-coded)
function PlanBadge({ plan }: { plan: AdminUserRow["plan"] }) {
  if (plan === "free") return null
  const cfg = {
    pro:  { label: "PRO",  cls: "bg-[#e9e3ff] text-[#5e51a8] border border-[#d4c5fc]" },
    plus: { label: "PLUS", cls: "bg-gradient-to-r from-amber-300 to-pink-400 text-white" },
    max:  { label: "MAX",  cls: "bg-gradient-to-r from-[#1a1834] to-[#5e51a8] text-white" },
  }[plan as "pro" | "plus" | "max"]
  if (!cfg) return null
  return (
    <span className={`text-[10px] font-bold tracking-wider rounded px-1.5 py-0.5 ${cfg.cls}`}>
      {cfg.label}
    </span>
  )
}

// ===== Email validity stats card =====
function EmailStatsCard({ stats }: { stats: NonNullable<AdminUserDetail["emailStats"]> }) {
  const total = stats.outbound || 0
  const pct = (n: number) => total > 0 ? Math.round((n / total) * 100) : 0
  const deliveryRate = pct(stats.delivered)
  const bounceRate   = pct(stats.bounced)
  const openRate     = pct(stats.opened)
  const replyRate    = pct(stats.replied)
  return (
    <div className="rounded-2xl border border-[#e6e8ec] p-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <UsageRow label="Outbound (total)"           value={stats.outbound} />
        <UsageRow label={`Delivered (${deliveryRate}%)`} value={stats.delivered} />
        <UsageRow label={`Bounced (${bounceRate}%)`}     value={stats.bounced} />
        <UsageRow label={`Opened (${openRate}%)`}        value={stats.opened} />
        <UsageRow label={`Replied (${replyRate}%)`}      value={stats.replied} />
      </div>
      {/* Bounce rate alert se >5% — sinal de lista ruim ou conteúdo spammy */}
      {total >= 10 && bounceRate > 5 && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-2.5 text-[11px] text-red-700">
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          <span><strong>High bounce rate.</strong> {bounceRate}% is above the 5% sender-reputation threshold. Consider auditing this user's contact list.</span>
        </div>
      )}
    </div>
  )
}

// ===== Campaigns panel — select + detalhe expandido =====
// Sempre visível no topo do popup quando o user tem ao menos 1 campanha.
// Quando há múltiplas, mostra um <select> compacto pra alternar.
type Campaign = NonNullable<AdminUserDetail["campaigns"]>[number]

const CAMPAIGN_STATUS_CFG: Record<string, { label: string; cls: string }> = {
  draft:     { label: "DRAFT",     cls: "bg-[#f0f2f6] text-[#64748b]" },
  active:    { label: "ACTIVE",    cls: "bg-emerald-100 text-emerald-700" },
  paused:    { label: "PAUSED",    cls: "bg-amber-100 text-amber-700" },
  completed: { label: "COMPLETED", cls: "bg-[#f0eaff] text-[#5e51a8]" },
  archived:  { label: "ARCHIVED",  cls: "bg-[#f8f9fb] text-[#98a2b3]" },
}

function CampaignsPanel({
  campaigns, selectedId, onSelect, onViewSchedule, onAction, actionBusy, onEdit,
}: {
  campaigns: Campaign[]
  selectedId: string
  onSelect: (id: string) => void
  onViewSchedule: (campaignId: string) => void
  onAction: (campaignId: string, action: AdminCampaignActionKind) => void
  actionBusy: boolean
  onEdit: (campaign: Campaign) => void
}) {
  const current = campaigns.find((c) => c.id === selectedId) || campaigns[0]
  if (!current) return null
  // Toggle único: start (draft), pause (active), resume (paused). Nada pra
  // completed/archived — admin pode mexer pelo editor se precisar.
  const status = current.status
  const toggle =
    status === "draft"  ? { key: "start"  as const, label: "Start",  icon: <Play size={12} />,  cls: "bg-emerald-500 text-white hover:bg-emerald-600" } :
    status === "active" ? { key: "pause"  as const, label: "Pause",  icon: <Pause size={12} />, cls: "bg-amber-500 text-white hover:bg-amber-600" } :
    status === "paused" ? { key: "resume" as const, label: "Resume", icon: <Play size={12} />,  cls: "bg-emerald-500 text-white hover:bg-emerald-600" } :
    null
  return (
    <div className="rounded-2xl border border-[#e9e3ff] bg-gradient-to-br from-[#faf7ff] to-white p-4">
      {/* Header: select OR titulo */}
      <div className="flex items-center gap-2 mb-3">
        <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#5e51a8] to-[#bf2d99] text-white flex items-center justify-center shrink-0">
          <Megaphone size={13} />
        </div>
        {campaigns.length > 1 ? (
          <select
            value={current.id}
            onChange={(e) => onSelect(e.target.value)}
            className="flex-1 min-w-0 h-9 px-3 rounded-full border border-[#e9e3ff] bg-white text-sm font-bold text-[#2f2b54] focus:outline-none focus:border-[#5e51a8] focus:ring-2 focus:ring-[#5e51a8]/10"
          >
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {(c.name || "Untitled")} · {(CAMPAIGN_STATUS_CFG[c.status]?.label || c.status)}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm font-bold text-[#2f2b54] truncate flex-1">{current.name || "Untitled campaign"}</span>
        )}
        <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase tracking-wider shrink-0 ${(CAMPAIGN_STATUS_CFG[current.status] || CAMPAIGN_STATUS_CFG.draft).cls}`}>
          {(CAMPAIGN_STATUS_CFG[current.status] || CAMPAIGN_STATUS_CFG.draft).label}
        </span>
      </div>
      {/* Toggle + Edit — logo abaixo do header, antes do detalhe */}
      <div className="mb-3 flex items-center gap-2 flex-wrap">
        {toggle && (
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => onAction(current.id, toggle.key)}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed transition ${toggle.cls}`}
          >
            {actionBusy ? <Loader2 size={12} className="animate-spin" /> : toggle.icon}
            {toggle.label}
          </button>
        )}
        <button
          type="button"
          onClick={() => onEdit(current)}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold bg-white text-[#5e51a8] border border-[#e9e3ff] hover:bg-[#f0eaff] transition"
        >
          <Settings size={12} /> Edit settings
        </button>
        <button
          type="button"
          onClick={() => onViewSchedule(current.id)}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold bg-white text-[#5e51a8] border border-[#e9e3ff] hover:bg-[#f0eaff] transition"
        >
          <Calendar size={12} /> Full schedule
        </button>
      </div>
      <CampaignDetailBlock c={current} />
    </div>
  )
}

const DAY_SHORT = ["S","M","T","W","T","F","S"]


function CampaignDetailBlock({ c }: { c: Campaign }) {
  const replyRate = c.stats.totalSent > 0 ? Math.round((c.stats.totalReplied / c.stats.totalSent) * 100) : 0
  return (
    <div className="flex flex-col gap-3">
      {/* Stats principais */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <UsageRow label="Brands"          value={c.brandIds.length} />
        <UsageRow label="Contacts queued" value={c.queueSize} />
        <UsageRow label="Sent"            value={c.stats.totalSent} />
        <UsageRow label={`Replied (${replyRate}%)`} value={c.stats.totalReplied} />
      </div>

      {/* Schedule — chips dias da semana + janela horária + cadência */}
      {c.schedule && (
        <div className="rounded-2xl border border-[#e9e3ff] bg-white p-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#5e51a8] mb-2 flex items-center gap-1.5">
            <Calendar size={11} /> Schedule
          </div>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            {DAY_SHORT.map((d, i) => {
              const on = c.schedule!.sendDays.includes(i)
              return (
                <span
                  key={i}
                  className={`w-7 h-7 rounded-full text-[11px] font-bold flex items-center justify-center ${
                    on ? "bg-[#5e51a8] text-white" : "bg-[#f0f2f6] text-[#cbd5e1]"
                  }`}
                >
                  {d}
                </span>
              )
            })}
            <span className="text-[11px] text-[#64748b] inline-flex items-center gap-1 ml-2">
              <Clock size={11} /> {formatHour12(c.schedule.sendHourStart)} – {formatHour12(c.schedule.sendHourEnd)}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            <UsageRow label="Per week"        value={c.schedule.contactsPerWeek} />
            <UsageRow label="Loop cooldown"   value={`${c.schedule.loopCooldownDays}d`} />
            <UsageRow label="Template rules"  value={c.templateRulesCount} />
          </div>
        </div>
      )}

      {/* Follow-up + Opened-no-reply */}
      {(c.followup || c.openedNoreply) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {c.followup && (
            <div className={`rounded-2xl border p-3 ${c.followup.enabled ? "border-[#e9e3ff] bg-white" : "border-[#e6e8ec] bg-[#fafbfc]"}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider mb-1.5 flex items-center gap-1.5 text-[#5e51a8]">
                <Repeat size={11} /> Follow-up
                <span className={`text-[9px] font-bold rounded-full px-1.5 py-0 ${c.followup.enabled ? "bg-emerald-100 text-emerald-700" : "bg-[#f0f2f6] text-[#98a2b3]"}`}>
                  {c.followup.enabled ? "ON" : "OFF"}
                </span>
              </div>
              {c.followup.enabled && (
                <div className="text-xs text-[#2f2b54]">
                  <strong>{c.followup.steps}</strong> step{c.followup.steps === 1 ? "" : "s"} · every <strong>{c.followup.delayDays}d</strong>
                </div>
              )}
            </div>
          )}
          {c.openedNoreply && (
            <div className={`rounded-2xl border p-3 ${c.openedNoreply.enabled ? "border-[#e9e3ff] bg-white" : "border-[#e6e8ec] bg-[#fafbfc]"}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider mb-1.5 flex items-center gap-1.5 text-[#5e51a8]">
                <Eye size={11} /> Opened · no reply
                <span className={`text-[9px] font-bold rounded-full px-1.5 py-0 ${c.openedNoreply.enabled ? "bg-emerald-100 text-emerald-700" : "bg-[#f0f2f6] text-[#98a2b3]"}`}>
                  {c.openedNoreply.enabled ? "ON" : "OFF"}
                </span>
              </div>
              {c.openedNoreply.enabled && (
                <div className="text-xs text-[#2f2b54]">
                  fires <strong>{c.openedNoreply.delayDays}d</strong> after open
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Datas + opened */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <UsageRow label="Opened"     value={c.stats.totalOpened} />
        {c.launchedAt   && <UsageRow label="Launched"   value={fmt(c.launchedAt)} />}
        {c.pausedAt     && <UsageRow label="Paused"     value={fmt(c.pausedAt)} />}
        {c.completedAt  && <UsageRow label="Completed"  value={fmt(c.completedAt)} />}
        {c.stats.lastSentAt && <UsageRow label="Last sent" value={fmt(c.stats.lastSentAt)} />}
      </div>

      {/* Activity log — events append-only do Campaign doc (últimos 10) */}
      {c.events.length > 0 && (
        <div className="rounded-2xl border border-[#e9e3ff] bg-white p-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#5e51a8] mb-2 flex items-center gap-1.5">
            <Clock size={11} /> Activity log
          </div>
          <ul className="divide-y divide-[#f0f2f6]">
            {c.events.map((ev, i) => (
              <li key={i} className="flex items-center gap-2 py-1.5 text-[11px]">
                <CampaignEventDot kind={ev.kind} />
                <span className="text-[#2f2b54] font-semibold truncate flex-1">{ev.text}</span>
                <span className="text-[#98a2b3] shrink-0">{fmt(ev.at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Recent emails — últimos 10 messages associados à campanha */}
      {c.recentEmails.length > 0 && (
        <div className="rounded-2xl border border-[#e9e3ff] bg-white p-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#5e51a8] mb-2 flex items-center gap-1.5">
            <Send size={11} /> Recent emails ({c.recentEmails.length})
          </div>
          <ul className="divide-y divide-[#f0f2f6]">
            {c.recentEmails.map((m) => (
              <li key={m.id} className="flex items-center gap-2 py-1.5 text-[11px]">
                <span className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center ${
                  m.direction === "outbound" ? "bg-[#eaeaf6] text-[#2f2b54]" : "bg-emerald-50 text-emerald-600"
                }`}>
                  {m.direction === "outbound" ? <Send size={10} /> : <InboxIcon size={10} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[#2f2b54] font-semibold truncate">{m.subject || "(no subject)"}</div>
                  <div className="text-[#98a2b3] truncate">
                    {m.direction === "outbound" ? `to ${m.toAddress}` : `from ${m.fromAddress}`}
                    {m.isFollowup && <span className="ml-1 text-[#bf2d99] font-bold">· FU</span>}
                    {m.opened && <span className="ml-1 text-blue-600 font-bold">· opened</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {m.status && (
                    <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 ${
                      m.status === "delivered" || m.status === "sent" ? "bg-emerald-50 text-emerald-700" :
                      m.status === "bounced" || m.status === "failed" ? "bg-red-50 text-red-700" :
                      "bg-[#f0f2f6] text-[#64748b]"
                    } uppercase`}>{m.status}</span>
                  )}
                  <span className="text-[#98a2b3]">{fmt(m.createdAt)}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// ===== Sub-modal: full schedule de uma campanha =====
// Carrega queue + config via /admin/campaigns/:id, roda buildContactSchedule
// (mesma engine que o user vê) e lista os próximos sends agrupados por dia.
function CampaignSchedulePopup({
  campaignId, onClose,
}: {
  campaignId: string
  onClose: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [data, setData] = useState<AdminCampaignSchedule | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true); setErr(null)
    getAdminCampaignSchedule(campaignId)
      .then((r) => { if (alive) setData(r.campaign) })
      .catch((e) => alive && setErr(e?.message || "Failed to load schedule"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [campaignId])

  const schedule = useMemo(() => {
    if (!data) return null
    const sched = data.schedule
    if (!sched) return null
    const contacts = data.queue.flatMap((q) =>
      (q.emails || []).map((email) => ({ brandId: q.brandId, email })),
    )
    const today = new Date()
    const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const simStart = data.launchedAt || data.createdAt
    const rawStart = simStart
      ? new Date(new Date(simStart).getFullYear(), new Date(simStart).getMonth(), new Date(simStart).getDate())
      : todayMidnight
    const startDate = effectiveStartDate(rawStart, todayMidnight)
    const campaignBudget = data.accountMonthlyEmailLimit > 0
      ? Math.floor(data.accountMonthlyEmailLimit * 0.8)
      : null
    return buildContactSchedule({
      contacts,
      followupEnabled: !!data.followup?.enabled,
      followupSteps:   data.followup?.steps || 0,
      followupDelayDays: data.followup?.delayDays || 7,
      loopCooldownDays:  sched.loopCooldownDays,
      sendDays:          sched.sendDays,
      sendHourStart:     sched.sendHourStart,
      sendHourEnd:       sched.sendHourEnd,
      maxPerDay:         15,  // HARD_DAILY_CAP igual ao backend
      contactsPerWeek:   sched.contactsPerWeek,
      monthlyEmailBudget: campaignBudget,
      startDate,
    })
  }, [data])

  // Mapa brandId → name pra renderizar os rows sem segunda lookup
  const brandNameById = useMemo(() => {
    const m = new Map<string, string>()
    if (data) for (const q of data.queue) m.set(q.brandId, q.brandName)
    return m
  }, [data])

  // Dias com sends, ordenados ASC
  const days = useMemo(() => {
    if (!schedule) return []
    return Array.from(schedule.byDay.entries())
      .map(([key, list]) => ({ key, list, date: parseDateKey(key) }))
      .sort((a, b) => +a.date - +b.date)
  }, [schedule])

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1110] bg-black/60 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex flex-col w-full h-full sm:h-auto max-w-2xl sm:max-h-[90vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
        >
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#5e51a8] to-[#bf2d99] text-white flex items-center justify-center shrink-0">
                <Calendar size={14} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#2f2b54] truncate">Full schedule</h3>
                {data && <p className="text-[11px] text-[#64748b] truncate">{data.name || "Untitled"}</p>}
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]"
            >
              <X size={18} />
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-5">
            {loading ? (
              <p className="text-sm text-[#64748b] text-center py-12">Loading…</p>
            ) : err ? (
              <p className="text-sm text-red-500 text-center py-12">{err}</p>
            ) : !data || !schedule || days.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] p-8 text-center">
                <Calendar size={28} className="text-[#cbd5e1] mx-auto" />
                <p className="mt-3 text-sm text-[#64748b]">No sends scheduled.</p>
                <p className="mt-1 text-[11px] text-[#98a2b3]">Queue is empty or campaign has no contacts.</p>
              </div>
            ) : (
              <>
                <div className="mb-3 grid grid-cols-3 gap-2 text-[11px]">
                  <UsageRow label="Total sends" value={schedule.flat.length} />
                  <UsageRow label="Days with sends" value={days.length} />
                  <UsageRow label="Initials / FUs" value={`${schedule.flat.filter(a => a.kind === "initial" || a.kind === "re-initial").length} / ${schedule.flat.filter(a => a.kind === "followup").length}`} />
                </div>
                <ul className="flex flex-col gap-3">
                  {days.map(({ key, list, date }) => (
                    <li key={key} className="rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
                      <div className="flex items-center justify-between px-3 py-2 bg-[#fafbfc] border-b border-[#f0f2f6]">
                        <div>
                          <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">
                            {date.toLocaleDateString(undefined, { weekday: "long" })}
                          </div>
                          <div className="text-xs font-bold text-[#2f2b54]">
                            {date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                          </div>
                        </div>
                        <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#f0eaff] text-[#5e51a8] tabular-nums">
                          {list.length} send{list.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <ul className="divide-y divide-[#f0f2f6]">
                        {list.map((a, i) => (
                          <li key={i} className="flex items-center gap-2 px-3 py-2 text-[11px]">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              a.kind === "followup" ? "bg-[#bf2d99]" :
                              a.kind === "re-initial" ? "bg-emerald-500" :
                              "bg-[#5e51a8]"
                            }`} />
                            <span className="font-mono tabular-nums text-[#64748b] shrink-0 w-12">
                              {a.datetime.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                            </span>
                            <span className="font-semibold text-[#2f2b54] truncate flex-1">
                              {brandNameById.get(a.brandId) || "(unknown)"}
                            </span>
                            <span className="text-[#98a2b3] truncate max-w-[180px]">
                              {maskEmail(a.email)}
                            </span>
                            <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#f0f2f6] text-[#64748b] uppercase shrink-0">
                              {a.kind === "followup" ? `FU${a.step ? " #" + a.step : ""}` : a.kind === "re-initial" ? `RE ${a.cycle}` : "INIT"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>
    </Portal>
  )
}
function parseDateKey(k: string): Date {
  const [y, m, d] = k.split("-").map(Number)
  return new Date(y, m - 1, d)
}
function maskEmail(email: string): string {
  if (!email || !email.includes("@")) return "***"
  const [local, domain] = email.split("@")
  const visible = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1)
  return `${visible}***@${domain}`
}

// ===== Sub-modal: edit campaign settings =====
// Cobre o que faz sentido editar fora do contexto do user: name, schedule
// (dias, janela, contacts/week, loop cooldown), follow-up (enabled + delay)
// e ONR (enabled + delay). Brands e templates ficam read-only — precisam dos
// dados do user pra escolher e seria refactor grande.
function formatHour12(h: number): string {
  if (h === 0)  return "12 AM"
  if (h === 12) return "12 PM"
  if (h === 24) return "12 AM (next day)"
  if (h < 12)   return `${h} AM`
  return `${h - 12} PM`
}

function CampaignEditModal({
  campaignId, userTemplates, onClose, onSaved,
}: {
  campaignId: string
  userTemplates: AdminTemplate[]
  onClose: () => void
  onSaved: () => void
}) {
  // Carrega o detail completo (queue + IDs de template + budget) ao montar
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [data, setData] = useState<AdminCampaignSchedule | null>(null)
  // Form state
  const [name, setName] = useState("")
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().slice(0, 10))
  const [sendDays, setSendDays] = useState<number[]>([1,2,3,4,5])
  const [sendHourStart, setSendHourStart] = useState<number>(9)
  const [sendHourEnd, setSendHourEnd] = useState<number>(18)
  const [contactsPerWeek, setContactsPerWeek] = useState<number>(5)
  const [loopCooldownDays, setLoopCooldownDays] = useState<number>(30)
  const [budgetPct, setBudgetPct] = useState<number>(80)
  const [initialTemplateId, setInitialTemplateId] = useState<string>("")
  const [fuEnabled, setFuEnabled] = useState<boolean>(false)
  const [fuDelay, setFuDelay] = useState<number>(7)
  const [fuTemplateIds, setFuTemplateIds] = useState<string[]>([])
  const [onrEnabled, setOnrEnabled] = useState<boolean>(false)
  const [onrDelay, setOnrDelay] = useState<number>(2)
  const [onrTemplateId, setOnrTemplateId] = useState<string>("")
  const [queue, setQueue] = useState<AdminCampaignSchedule["queue"]>([])
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true); setLoadErr(null)
    getAdminCampaignSchedule(campaignId)
      .then((r) => {
        if (!alive) return
        const c = r.campaign
        setData(c)
        setName(c.name || "")
        if (c.schedule?.startDate) setStartDate(new Date(c.schedule.startDate).toISOString().slice(0, 10))
        else if (c.launchedAt)     setStartDate(new Date(c.launchedAt).toISOString().slice(0, 10))
        if (c.schedule) {
          setSendDays(c.schedule.sendDays || [1,2,3,4,5])
          setSendHourStart(c.schedule.sendHourStart)
          setSendHourEnd(c.schedule.sendHourEnd)
          setContactsPerWeek(c.schedule.contactsPerWeek)
          setLoopCooldownDays(c.schedule.loopCooldownDays)
        }
        setBudgetPct(Math.round((c.campaignQuotaPct ?? 0.8) * 100))
        setInitialTemplateId(c.initialTemplateId || "")
        if (c.followup) {
          setFuEnabled(c.followup.enabled)
          setFuDelay(c.followup.delayDays)
          setFuTemplateIds(c.followup.templateIds || [])
        }
        if (c.openedNoreply) {
          setOnrEnabled(c.openedNoreply.enabled)
          setOnrDelay(c.openedNoreply.delayDays)
          setOnrTemplateId(c.openedNoreply.templateId || "")
        }
        setQueue(c.queue || [])
      })
      .catch((e) => alive && setLoadErr(e?.message || "Failed to load campaign"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [campaignId])

  // Templates do user filtrados por tipo
  const initialTemplates  = useMemo(() => userTemplates.filter((t) => (t.type || "initial") === "initial"),       [userTemplates])
  const followupTemplates = useMemo(() => userTemplates.filter((t) => t.type === "followup"),                      [userTemplates])
  const onrTemplates      = useMemo(() => userTemplates.filter((t) => t.type === "opened_noreply"),                [userTemplates])

  // Opções de hora pros AiSelect
  const hourStartOptions = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: formatHour12(h) }))
  const hourEndOptions = Array.from({ length: 24 }, (_, h) => ({ value: String(h + 1), label: formatHour12(h + 1) }))
    .filter((o) => Number(o.value) > sendHourStart)

  // Cap (mesma fórmula do CampaignNew)
  const EMAILS_PER_HOUR = 2
  const HARD_DAILY_CAP = 15
  const hoursWindow = Math.max(1, sendHourEnd - sendHourStart)
  const maxPerDay = Math.min(HARD_DAILY_CAP, hoursWindow * EMAILS_PER_HOUR)
  const maxPerWeek = Math.max(1, maxPerDay * sendDays.length)

  // Budget mensal real (derivado do plano + percentual)
  const accountLimit = data?.accountMonthlyEmailLimit || 0
  const monthlyBudget = Math.floor(accountLimit * (budgetPct / 100))

  // Cap "sustentável" de emails on-rotation — mesma fórmula do editor do user.
  // sendsPerCycle = 1 initial + N follow-ups (se enabled). cycleLength = loop cooldown.
  // O cap é o MENOR entre limite semanal, diário e mensal da conta.
  const followupSteps = fuEnabled ? fuTemplateIds.length : 0
  const sendsPerCycleTotal = 1 + followupSteps
  const cycleLengthDays = Math.max(1, loopCooldownDays)
  const planningDays = 30
  const maxByWeekly  = sendsPerCycleTotal > 0 ? Math.floor(contactsPerWeek * cycleLengthDays / 7 / sendsPerCycleTotal) : 0
  const maxByDaily   = sendsPerCycleTotal > 0 ? Math.floor(maxPerDay * cycleLengthDays * sendDays.length / 7 / sendsPerCycleTotal) : 0
  const maxByAccount = monthlyBudget > 0 && sendsPerCycleTotal > 0 ? Math.floor(monthlyBudget * cycleLengthDays / planningDays / sendsPerCycleTotal) : 0
  const capCandidates = [maxByWeekly, maxByDaily, maxByAccount].filter((n) => n > 0)
  const maxSustainable = capCandidates.length > 0 ? Math.min(...capCandidates) : 0
  const totalEmailsQueued = queue.reduce((s, q) => s + q.emails.length, 0)
  const overCap = maxSustainable > 0 && totalEmailsQueued > maxSustainable
  const capLimitedBy =
    maxSustainable === 0 ? null :
    maxByAccount === maxSustainable ? "account" :
    maxByDaily   === maxSustainable ? "daily"   : "weekly"

  function toggleDay(d: number) {
    setSendDays((prev) => prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort())
  }

  function moveFu(idx: number, dir: -1 | 1) {
    setFuTemplateIds((prev) => {
      const next = [...prev]
      const j = idx + dir
      if (j < 0 || j >= next.length) return prev
      ;[next[idx], next[j]] = [next[j], next[idx]]
      return next
    })
  }

  async function handleSave() {
    if (sendDays.length === 0) { setErr("Pick at least one send day."); return }
    if (sendHourEnd <= sendHourStart) { setErr("End hour must be after start hour."); return }
    if (!initialTemplateId) { setErr("Pick an initial template."); return }
    if (overCap) {
      const label = capLimitedBy === "account" ? "monthly account budget"
        : capLimitedBy === "daily" ? "daily send window"
        : "weekly contacts cap"
      setErr(`Over sustainable cap (${totalEmailsQueued} / ${maxSustainable}) — limited by ${label}. Remove emails or raise the cap.`)
      return
    }
    setSaving(true); setErr(null)
    try {
      const body: AdminCampaignSettingsPatch = {
        name: name.trim(),
        campaignQuotaPct: budgetPct / 100,
        initialTemplateId,
        schedule: { sendDays, sendHourStart, sendHourEnd, contactsPerWeek, loopCooldownDays, startDate },
        followup: { enabled: fuEnabled, delayDays: fuDelay, templateIds: fuTemplateIds },
        openedNoreply: { enabled: onrEnabled, delayDays: onrDelay, templateId: onrTemplateId },
        queue: queue.map((q) => ({ brandId: q.brandId, emails: q.emails })),
      }
      await adminUpdateCampaign(campaignId, body)
      onSaved()
    } catch (e: any) {
      setErr(e?.message || "Failed to save")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1110] bg-black/60 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
        onClick={() => { if (!saving) onClose() }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex flex-col w-full h-full sm:h-auto max-w-3xl sm:max-h-[92vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
        >
          {/* Header limpo — sem gradient */}
          <div className="shrink-0 bg-white px-5 py-4 border-b border-[#e6e8ec]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
                  <Settings size={16} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[#2f2b54] truncate">Edit campaign settings</h3>
                  {data && <p className="text-[11px] text-[#64748b] truncate">{data.name || "Untitled"}</p>}
                </div>
              </div>
              <button
                onClick={onClose}
                disabled={saving}
                aria-label="Close"
                className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] text-[#64748b] flex items-center justify-center disabled:opacity-50 transition"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4 bg-gradient-to-b from-[#faf7ff] to-white">
            {loading ? (
              <p className="text-sm text-[#64748b] text-center py-8">Loading…</p>
            ) : loadErr ? (
              <p className="text-sm text-red-500 text-center py-8">{loadErr}</p>
            ) : (
              <>
                <SettingsSection icon={<FileText size={14} />} accent="violet" title="Campaign name">
                  <TextInput value={name} onChange={setName} />
                </SettingsSection>

                {/* ===== Account budget for this campaign ===== */}
                <SettingsSection icon={<Gift size={14} />} accent="amber" title="Account budget" hint={`Out of the user's ${accountLimit} emails/month plan limit.`}>
                  <div className="flex flex-col gap-3">
                    {/* Display grande do valor calculado em pílulas */}
                    <div className="flex items-end justify-between gap-3 flex-wrap">
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-bold text-[#2f2b54] tabular-nums leading-none">{monthlyBudget}</span>
                        <span className="text-xs text-[#98a2b3]">emails / month</span>
                      </div>
                      <span className="text-lg font-bold text-[#5e51a8] tabular-nums bg-[#f0eaff] border border-[#e9e3ff] rounded-full px-3 py-1">
                        {budgetPct}%
                      </span>
                    </div>

                    {/* Barra de progresso visual com track + fill animado */}
                    <div className="relative">
                      <div className="h-2.5 rounded-full bg-[#f0f2f6] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-amber-400 via-pink-500 to-[#5e51a8] transition-all duration-200"
                          style={{ width: `${budgetPct}%` }}
                        />
                      </div>
                      <input
                        type="range" min={10} max={100} step={5}
                        value={budgetPct}
                        onChange={(e) => setBudgetPct(Number(e.target.value))}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        aria-label="Account budget percentage"
                      />
                    </div>

                    {/* Presets rápidos */}
                    <div className="flex items-center gap-1.5">
                      {[25, 50, 75, 100].map((p) => {
                        const active = budgetPct === p
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setBudgetPct(p)}
                            className={`flex-1 h-8 rounded-full text-[11px] font-bold tabular-nums transition ${
                              active
                                ? "bg-[#5e51a8] text-white shadow-sm"
                                : "bg-[#f0f2f6] text-[#64748b] hover:bg-[#e6e8ec]"
                            }`}
                          >
                            {p}%
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </SettingsSection>

                {/* ===== Templates ===== */}
                <SettingsSection icon={<FileText size={14} />} accent="pink" title="Templates" hint="From the user's saved templates.">
                  <div className="flex flex-col gap-4">
                    <AiSelect
                      label="Initial template"
                      value={initialTemplateId}
                      options={[
                        { value: "", label: "— pick a template —" },
                        ...initialTemplates.map((t) => ({ value: t.id, label: t.name || "(no name)", hint: t.title })),
                      ]}
                      onChange={setInitialTemplateId}
                    />
                    {/* Follow-up templates — ordered list com + e reorder */}
                    <div className="flex flex-col gap-2">
                      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">Follow-up sequence (up to 3)</div>
                      {fuTemplateIds.length === 0 && (
                        <p className="text-[11px] text-[#98a2b3] italic">No follow-ups configured.</p>
                      )}
                      {fuTemplateIds.map((id, i) => {
                        const t = followupTemplates.find((x) => x.id === id)
                        return (
                          <div key={`${id}-${i}`} className="flex items-center gap-2">
                            <span className="text-[10px] font-bold text-[#98a2b3] tabular-nums w-5">#{i+1}</span>
                            <div className="flex-1 min-w-0">
                              <AiSelect
                                label=""
                                value={id}
                                options={followupTemplates.map((t) => ({ value: t.id, label: t.name || "(no name)", hint: t.title }))}
                                onChange={(v) => setFuTemplateIds((prev) => prev.map((x, j) => j === i ? v : x))}
                              />
                            </div>
                            <button type="button" onClick={() => moveFu(i, -1)} disabled={i === 0} className="w-7 h-7 rounded-full text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-30">↑</button>
                            <button type="button" onClick={() => moveFu(i, 1)} disabled={i === fuTemplateIds.length - 1} className="w-7 h-7 rounded-full text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-30">↓</button>
                            <button type="button" onClick={() => setFuTemplateIds((prev) => prev.filter((_, j) => j !== i))} aria-label="Remove" className="w-7 h-7 rounded-full text-red-500 hover:bg-red-50 flex items-center justify-center"><Trash2 size={12} /></button>
                            {!t && (
                              <span className="text-[9px] font-bold text-red-700">missing</span>
                            )}
                          </div>
                        )
                      })}
                      {fuTemplateIds.length < 3 && followupTemplates.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setFuTemplateIds((prev) => [...prev, followupTemplates[0].id])}
                          className="self-start inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#f0eaff] text-[#5e51a8] text-xs font-bold hover:bg-[#e6dcff]"
                        >
                          <Plus size={12} /> Add follow-up step
                        </button>
                      )}
                    </div>
                    <AiSelect
                      label="Opened · No reply template"
                      value={onrTemplateId}
                      options={[
                        { value: "", label: "— none —" },
                        ...onrTemplates.map((t) => ({ value: t.id, label: t.name || "(no name)", hint: t.title })),
                      ]}
                      onChange={setOnrTemplateId}
                    />
                  </div>
                </SettingsSection>

                {/* ===== Schedule ===== */}
                <SettingsSection icon={<Calendar size={14} />} accent="violet" title="Schedule" hint="When and how often the engine fires.">
                  <div className="flex flex-col gap-3">
                    <Field label="Start date">
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm text-[#2f2b54] focus:outline-none focus:border-[#5e51a8]"
                      />
                    </Field>
                    <div>
                      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-2">Send days</div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {["S","M","T","W","T","F","S"].map((d, i) => {
                          const on = sendDays.includes(i)
                          return (
                            <button
                              key={i} type="button" onClick={() => toggleDay(i)}
                              className={`w-9 h-9 rounded-full text-xs font-bold transition ${on ? "bg-[#5e51a8] text-white" : "bg-[#f0f2f6] text-[#64748b] hover:bg-[#e6e8ec]"}`}
                            >{d}</button>
                          )
                        })}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <AiSelect label="Start hour" value={String(sendHourStart)} options={hourStartOptions}
                        onChange={(v) => { const n = Number(v); setSendHourStart(n); if (n >= sendHourEnd) setSendHourEnd(Math.min(24, n + 1)) }} />
                      <AiSelect label="End hour" value={String(sendHourEnd)} options={hourEndOptions}
                        onChange={(v) => setSendHourEnd(Math.max(sendHourStart + 1, Number(v)))} />
                      <Field label={`Contacts / week (max ${maxPerWeek})`}>
                        <div className="flex items-center gap-2">
                          <input
                            type="number" min={1} max={maxPerWeek}
                            value={contactsPerWeek}
                            onChange={(e) => setContactsPerWeek(Math.max(1, Math.min(maxPerWeek, Number(e.target.value) || 1)))}
                            className="flex-1 min-w-0 h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none focus:border-[#5e51a8] no-spinner"
                          />
                          <button type="button" onClick={() => setContactsPerWeek(maxPerWeek)} disabled={contactsPerWeek === maxPerWeek}
                            className="shrink-0 h-9 px-3 rounded-full bg-[#f0eaff] text-[#5e51a8] text-[10px] font-bold hover:bg-[#e6dcff] disabled:opacity-40 disabled:cursor-not-allowed uppercase tracking-wider transition">
                            Max
                          </button>
                        </div>
                      </Field>
                      <Field label="Loop cooldown (days)">
                        <input type="number" min={7} max={365} value={loopCooldownDays}
                          onChange={(e) => setLoopCooldownDays(Math.max(7, Math.min(365, Number(e.target.value) || 7)))}
                          className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none focus:border-[#5e51a8] no-spinner" />
                      </Field>
                    </div>
                  </div>
                </SettingsSection>

                {/* ===== Follow-up / ONR ===== */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <SettingsSection icon={<Repeat size={14} />} accent="pink" title="Follow-up" rightSlot={<Toggle checked={fuEnabled} onChange={setFuEnabled} />}>
                    <Field label="Delay between FUs (days)">
                      <input type="number" min={1} max={60} value={fuDelay} disabled={!fuEnabled}
                        onChange={(e) => setFuDelay(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
                        className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none focus:border-[#5e51a8] disabled:opacity-50 no-spinner" />
                    </Field>
                  </SettingsSection>
                  <SettingsSection icon={<Eye size={14} />} accent="cyan" title="Opened · No reply" rightSlot={<Toggle checked={onrEnabled} onChange={setOnrEnabled} />}>
                    <Field label="Delay after open (days)">
                      <input type="number" min={0} max={14} value={onrDelay} disabled={!onrEnabled}
                        onChange={(e) => setOnrDelay(Math.max(0, Math.min(14, Number(e.target.value) || 0)))}
                        className="w-full h-9 px-3 rounded-full border border-[#e6e8ec] text-sm focus:outline-none focus:border-[#5e51a8] disabled:opacity-50 no-spinner" />
                    </Field>
                  </SettingsSection>
                </div>

                {/* ===== Brands ===== */}
                <SettingsSection
                  icon={<Megaphone size={14} />}
                  accent="violet"
                  title={`Brands (${queue.length})`}
                  hint="Pick brands + which emails to include. Status comes from conversations."
                >
                  <BrandsManager
                    queue={queue}
                    setQueue={setQueue}
                    totalEmailsQueued={totalEmailsQueued}
                    maxSustainable={maxSustainable}
                    overCap={overCap}
                    capLimitedBy={capLimitedBy}
                  />
                </SettingsSection>

                {err && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 flex items-center gap-1.5">
                    <AlertCircle size={12} /> {err}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="border-t border-[#e6e8ec] bg-white px-5 py-3 flex justify-end gap-2 shrink-0">
            <button onClick={onClose} disabled={saving}
              className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-50 transition">Cancel</button>
            <button onClick={handleSave} disabled={saving || loading}
              className="flex items-center gap-2 h-10 px-6 rounded-full gradient-brand text-white text-sm font-bold hover:opacity-90 disabled:opacity-50 shadow-lg shadow-fuchsia-500/20 transition">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

// ===== Email status pill + dot =====
const STATUS_STYLE: Record<string, { bg: string; color: string; label: string }> = {
  replied:  { bg: "bg-emerald-100", color: "text-emerald-700", label: "Replied" },
  sent:     { bg: "bg-blue-100",    color: "text-blue-700",    label: "Sent" },
  open:     { bg: "bg-blue-100",    color: "text-blue-700",    label: "Sent" },
  bounced:  { bg: "bg-red-100",     color: "text-red-700",     label: "Bounced" },
  pending:  { bg: "bg-[#f0f2f6]",   color: "text-[#64748b]",   label: "Pending" },
}
function EmailStatusBadge({ status }: { status: string }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.pending
  return (
    <span className={`text-[9px] font-bold rounded-full px-2 py-0.5 uppercase tracking-wider ${s.bg} ${s.color}`}>
      {s.label}
    </span>
  )
}

// ===== Brands manager — cap-aware + per-brand email picker =====
// Compõe stats no topo (count + cap + warning), lista de brands no queue como
// cards expansíveis com checkboxes de TODOS os emails da brand (não só os no
// queue), busca + adição de nova brand. Respeita o sustainable cap.
function BrandsManager({
  queue, setQueue, totalEmailsQueued, maxSustainable, overCap, capLimitedBy,
}: {
  queue: AdminCampaignSchedule["queue"]
  setQueue: React.Dispatch<React.SetStateAction<AdminCampaignSchedule["queue"]>>
  totalEmailsQueued: number
  maxSustainable: number
  overCap: boolean
  capLimitedBy: "account" | "weekly" | "daily" | null
}) {
  const [expandedBrandId, setExpandedBrandId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  // Quantos emails ainda cabem no queue antes de bater no cap. Quando = 0,
  // checkboxes não-marcados ficam disabled — não dá pra ADD mais nada.
  const roomLeft = maxSustainable > 0 ? Math.max(0, maxSustainable - totalEmailsQueued) : Infinity
  const capLabel = capLimitedBy === "account" ? "monthly account budget"
    : capLimitedBy === "daily" ? "daily send window"
    : capLimitedBy === "weekly" ? "weekly contacts cap" : null

  return (
    <div className="flex flex-col gap-3">
      {/* Stats header */}
      <div className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-3 flex-wrap ${
        overCap ? "border-red-300 bg-red-50"
        : roomLeft === 0 ? "border-amber-300 bg-amber-50"
        : "border-[#e9e3ff] bg-[#faf7ff]"
      }`}>
        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-baseline gap-1">
            <strong className={`text-base tabular-nums ${overCap ? "text-red-700" : "text-[#2f2b54]"}`}>{totalEmailsQueued}</strong>
            <span className="text-[#64748b]">/ {maxSustainable || "—"} emails</span>
          </span>
          <span className="text-[#cbd5e1]">·</span>
          <span className="text-[#64748b]">{queue.length} brand{queue.length === 1 ? "" : "s"}</span>
          {!overCap && Number.isFinite(roomLeft) && (
            <>
              <span className="text-[#cbd5e1]">·</span>
              <span className={roomLeft === 0 ? "text-amber-700 font-bold" : "text-[#64748b]"}>
                {roomLeft} room
              </span>
            </>
          )}
        </div>
        {overCap ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700">
            <AlertTriangle size={11} /> Over cap — remove emails (limited by {capLabel})
          </span>
        ) : roomLeft === 0 && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700">
            <AlertTriangle size={11} /> Cap reached — limited by {capLabel}
          </span>
        )}
      </div>

      {/* Lista de brands no queue */}
      {queue.length === 0 ? (
        <p className="text-[11px] text-[#98a2b3] italic">Queue is empty. Add a brand below.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {queue.map((q) => (
            <BrandQueueCard
              key={q.brandId}
              entry={q}
              roomLeft={roomLeft}
              expanded={expandedBrandId === q.brandId}
              onToggle={() => setExpandedBrandId((prev) => prev === q.brandId ? null : q.brandId)}
              onChangeEmails={(emails) => setQueue((prev) => prev
                .map((x) => x.brandId === q.brandId ? { ...x, emails } : x)
                .filter((x) => x.emails.length > 0),
              )}
              onRemove={() => setQueue((prev) => prev.filter((x) => x.brandId !== q.brandId))}
            />
          ))}
        </ul>
      )}

      {/* Add brand */}
      {!adding ? (
        <button
          type="button"
          onClick={() => setAdding(true)}
          disabled={roomLeft === 0}
          title={roomLeft === 0 ? `Cap reached (${maxSustainable}). Remove emails or raise the cap.` : undefined}
          className="self-start inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#f0eaff] text-[#5e51a8] text-xs font-bold hover:bg-[#e6dcff] disabled:opacity-50 disabled:cursor-not-allowed transition"
        >
          <Plus size={12} /> Add brand
        </button>
      ) : (
        <AddBrandSearch
          existingBrandIds={queue.map((q) => q.brandId)}
          roomLeft={roomLeft}
          onCancel={() => setAdding(false)}
          onPick={(brand, emails) => {
            setQueue((prev) => {
              const exists = prev.find((q) => q.brandId === brand._id)
              if (exists) {
                return prev.map((q) => q.brandId === brand._id ? {
                  ...q,
                  emails: Array.from(new Set([...q.emails, ...emails])),
                } : q)
              }
              return [...prev, { brandId: brand._id, brandName: brand.name, emails, emailStatus: {} }]
            })
            setAdding(false)
            setExpandedBrandId(brand._id)
          }}
        />
      )}
    </div>
  )
}

// Card de brand no queue — expansível, mostra TODOS os emails da brand (busca
// via getBrand on-demand quando expande) com checkbox + status.
function BrandQueueCard({
  entry, roomLeft, expanded, onToggle, onChangeEmails, onRemove,
}: {
  entry: AdminCampaignSchedule["queue"][number]
  roomLeft: number
  expanded: boolean
  onToggle: () => void
  onChangeEmails: (emails: string[]) => void
  onRemove: () => void
}) {
  const [allEmails, setAllEmails] = useState<Array<{ email: string; pro?: boolean }> | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!expanded || allEmails !== null) return
    let alive = true
    setLoading(true)
    getBrand(entry.brandId)
      .then((b) => {
        if (!alive) return
        const list = Array.isArray(b.emailList) ? b.emailList : []
        const norm = list
          .map((x: any) => typeof x === "string" ? { email: x } : { email: x?.email, pro: !!x?.pro })
          .filter((x) => !!x.email)
        setAllEmails(norm as any)
      })
      .catch(() => alive && setAllEmails([]))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [expanded, allEmails, entry.brandId])

  const statuses = entry.emails.map((e) => entry.emailStatus?.[e] || "pending")
  const brandStatus =
    statuses.includes("replied") ? "replied" :
    statuses.some((s) => s === "sent" || s === "open") ? "sent" :
    "pending"

  return (
    <li className="rounded-xl border border-[#e9e3ff] bg-white overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          className="flex-1 min-w-0 flex items-center gap-2 text-left"
        >
          <ChevronDown size={14} className={`text-[#98a2b3] shrink-0 transition-transform ${expanded ? "rotate-180" : "-rotate-90"}`} />
          <span className="text-sm font-bold text-[#2f2b54] truncate">{entry.brandName}</span>
          <EmailStatusBadge status={brandStatus} />
          <span className="text-[10px] text-[#98a2b3] tabular-nums">{entry.emails.length}</span>
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove brand"
          className="w-7 h-7 rounded-full text-red-500 hover:bg-red-50 flex items-center justify-center shrink-0"
        ><Trash2 size={12} /></button>
      </div>
      {expanded && (
        <div className="border-t border-[#f0eaff] bg-[#fafbff] p-3">
          {loading ? (
            <p className="text-[11px] text-[#98a2b3] text-center py-2">Loading emails…</p>
          ) : !allEmails || allEmails.length === 0 ? (
            <p className="text-[11px] text-[#98a2b3] text-center py-2">No emails on this brand.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {allEmails.map(({ email, pro }) => {
                const inQueue = entry.emails.includes(email)
                const status = entry.emailStatus?.[email] || "pending"
                const replied = status === "replied"
                // Quando o cap chegou em 0, bloqueia adicionar novos — mas
                // ainda permite desmarcar (UX: usuário tem que tirar antes de
                // adicionar outro). Cap reached → checkbox vazio fica disabled.
                const blocked = !inQueue && roomLeft <= 0
                return (
                  <li key={email}>
                    <label
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg ${
                        replied ? "bg-emerald-50" : "hover:bg-white"
                      } ${blocked ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                      title={blocked ? "Cap reached — remove emails before adding more." : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={inQueue}
                        disabled={blocked}
                        onChange={() => {
                          if (inQueue) onChangeEmails(entry.emails.filter((e) => e !== email))
                          else onChangeEmails([...entry.emails, email])
                        }}
                        className="accent-[#5e51a8] disabled:cursor-not-allowed"
                      />
                      <span className="text-xs text-[#2f2b54] truncate flex-1">{email}</span>
                      {pro && (
                        <span className="text-[8px] font-bold rounded px-1.5 py-0.5 bg-gradient-to-r from-amber-300 to-pink-400 text-white shrink-0">PRO</span>
                      )}
                      {inQueue && <EmailStatusBadge status={status} />}
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="text-[10px] text-[#98a2b3] mt-2">
            Uncheck to remove. Brands with <strong>0 emails</strong> are dropped from the queue on save.
          </p>
        </div>
      )}
    </li>
  )
}

// Inline search pra adicionar brand nova — listBrands (debounced)
function AddBrandSearch({
  existingBrandIds, roomLeft, onPick, onCancel,
}: {
  existingBrandIds: string[]
  roomLeft: number
  onPick: (brand: Brand, emails: string[]) => void
  onCancel: () => void
}) {
  const [q, setQ] = useState("")
  const [results, setResults] = useState<Brand[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [selected, setSelected] = useState<Brand | null>(null)
  const [pickedEmails, setPickedEmails] = useState<string[]>([])
  const PAGE_SIZE = 20

  // Reset paginação quando query muda
  useEffect(() => {
    let alive = true
    const t = setTimeout(() => {
      setLoading(true)
      setPage(1)
      listBrands({ q: q.trim() || undefined, limit: PAGE_SIZE, page: 1 })
        .then((r) => {
          if (!alive) return
          setResults(r.data)
          setTotalPages(r.totalPages || 1)
          setTotal(r.total || r.data.length)
        })
        .catch(() => { if (alive) { setResults([]); setTotalPages(1); setTotal(0) } })
        .finally(() => { if (alive) setLoading(false) })
    }, 250)
    return () => { clearTimeout(t); alive = false }
  }, [q])

  async function loadMore() {
    if (loadingMore || page >= totalPages) return
    setLoadingMore(true)
    try {
      const next = page + 1
      const r = await listBrands({ q: q.trim() || undefined, limit: PAGE_SIZE, page: next })
      setResults((prev) => [...prev, ...r.data])
      setPage(next)
      setTotalPages(r.totalPages || totalPages)
    } catch { /* swallow */ }
    finally { setLoadingMore(false) }
  }

  function pickBrand(b: Brand) {
    setSelected(b)
    const list = Array.isArray(b.emailList) ? b.emailList : []
    const emails = list.map((x: any) => typeof x === "string" ? x : x?.email).filter(Boolean) as string[]
    // Pré-marca só até o cap (não enche além do permitido)
    setPickedEmails(Number.isFinite(roomLeft) ? emails.slice(0, roomLeft) : emails)
  }

  const overPick = pickedEmails.length > roomLeft
  const wouldExceed = (currentCount: number, willAdd: boolean) =>
    willAdd && Number.isFinite(roomLeft) && currentCount >= roomLeft

  return (
    <div className="rounded-xl border border-[#e9e3ff] bg-[#faf7ff] p-3 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#5e51a8]">{selected ? "Pick emails" : "Search brand"}</span>
        <div className="flex items-center gap-2">
          {Number.isFinite(roomLeft) && (
            <span className="text-[10px] font-bold text-[#5e51a8] bg-white border border-[#e9e3ff] rounded-full px-2 py-0.5 tabular-nums">
              {roomLeft} left
            </span>
          )}
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="w-7 h-7 rounded-full hover:bg-white text-[#64748b] flex items-center justify-center"
          ><X size={14} /></button>
        </div>
      </div>

      {!selected ? (
        <>
          <div className="relative">
            <SearchIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search brands…"
              className="w-full h-9 pl-9 pr-3 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] focus:outline-none focus:border-[#5e51a8]"
            />
          </div>
          {loading ? (
            <p className="text-[11px] text-[#98a2b3] text-center py-2">Searching…</p>
          ) : results.length === 0 ? (
            <p className="text-[11px] text-[#98a2b3] text-center py-2">No brands found.</p>
          ) : (
            <>
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] text-[#98a2b3]">
                  Showing <strong className="text-[#64748b] tabular-nums">{results.length}</strong> of <strong className="text-[#64748b] tabular-nums">{total}</strong>
                </span>
              </div>
              <ul className="max-h-[280px] overflow-y-auto bg-white rounded-xl border border-[#e6e8ec] divide-y divide-[#f0f2f6]">
                {results.map((b) => {
                  const already = existingBrandIds.includes(b._id)
                  return (
                    <li key={b._id}>
                      <button
                        type="button"
                        disabled={already}
                        onClick={() => pickBrand(b)}
                        className="w-full text-left px-3 py-2 hover:bg-[#f8f9fb] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#2f2b54] truncate">{b.name}</div>
                          <div className="text-[10px] text-[#98a2b3] truncate">{(b.tags || []).join(" · ")}</div>
                        </div>
                        {already && <span className="text-[9px] font-bold text-[#98a2b3] uppercase shrink-0">In queue</span>}
                      </button>
                    </li>
                  )
                })}
                {page < totalPages && (
                  <li>
                    <button
                      type="button"
                      onClick={loadMore}
                      disabled={loadingMore}
                      className="w-full px-3 py-2.5 text-xs font-bold text-[#5e51a8] hover:bg-[#faf7ff] disabled:opacity-50 flex items-center justify-center gap-1.5"
                    >
                      {loadingMore ? <Loader2 size={12} className="animate-spin" /> : <ChevronDown size={12} />}
                      {loadingMore ? "Loading…" : `Load more (${total - results.length} remaining)`}
                    </button>
                  </li>
                )}
              </ul>
            </>
          )}
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#2f2b54] truncate">{selected.name}</div>
              <div className="text-[10px] text-[#98a2b3]">Pick which emails to add</div>
            </div>
            <button
              type="button"
              onClick={() => { setSelected(null); setPickedEmails([]) }}
              className="text-[10px] font-bold text-[#5e51a8] hover:underline"
            >← back</button>
          </div>
          <ul className="bg-white rounded-xl border border-[#e6e8ec] divide-y divide-[#f0f2f6] max-h-[200px] overflow-y-auto">
            {(Array.isArray(selected.emailList) ? selected.emailList : []).map((raw: any, i: number) => {
              const e = (typeof raw === "string" ? raw : raw?.email) as string
              if (!e) return null
              const checked = pickedEmails.includes(e)
              const blocked = wouldExceed(pickedEmails.length, !checked)
              return (
                <li key={`${e}-${i}`}>
                  <label
                    className={`flex items-center gap-2 px-3 py-2 ${blocked ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:bg-[#f8f9fb]"}`}
                    title={blocked ? "Cap reached — uncheck others first." : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={blocked}
                      onChange={() => setPickedEmails((prev) => checked ? prev.filter((x) => x !== e) : [...prev, e])}
                      className="accent-[#5e51a8] disabled:cursor-not-allowed"
                    />
                    <span className="text-xs text-[#2f2b54] truncate flex-1">{e}</span>
                    {(typeof raw === "object" && raw?.pro) && (
                      <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-gradient-to-r from-amber-300 to-pink-400 text-white shrink-0">PRO</span>
                    )}
                  </label>
                </li>
              )
            })}
          </ul>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] font-bold tabular-nums ${overPick ? "text-red-600" : "text-[#64748b]"}`}>
              {pickedEmails.length} selected{Number.isFinite(roomLeft) ? ` / ${roomLeft} fit` : ""}
            </span>
            <button
              type="button"
              onClick={() => onPick(selected, pickedEmails)}
              disabled={pickedEmails.length === 0 || overPick}
              title={overPick ? "Selection exceeds cap." : undefined}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full gradient-brand text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 transition"
            >
              <Plus size={12} /> Add {pickedEmails.length} email{pickedEmails.length === 1 ? "" : "s"}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// ===== Section card pro CampaignEditModal =====
// Cores hex inline pra evitar purge do Tailwind em classes dinâmicas (from-X-100
// montadas via Record acabavam não sendo emitidas no CSS, deixando o header sem
// background). Inline styles sempre funcionam.
const SECTION_ACCENT_STYLE: Record<string, { bg: string; color: string }> = {
  violet: { bg: "#f0eaff", color: "#5e51a8" },
  pink:   { bg: "#fce7f3", color: "#bf2d99" },
  amber:  { bg: "#fef3c7", color: "#b45309" },
  cyan:   { bg: "#cffafe", color: "#0e7490" },
}
function SettingsSection({
  icon, accent, title, hint, rightSlot, children,
}: {
  icon: React.ReactNode
  accent: keyof typeof SECTION_ACCENT_STYLE
  title: string
  hint?: string
  rightSlot?: React.ReactNode
  children: React.ReactNode
}) {
  const a = SECTION_ACCENT_STYLE[accent] || SECTION_ACCENT_STYLE.violet
  return (
    <section className="rounded-2xl bg-white border border-[#e9e3ff] shadow-sm">
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#f0eaff]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            style={{ background: a.bg, color: a.color }}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#2f2b54] leading-tight">{title}</div>
            {hint && <div className="text-[10px] text-[#98a2b3] leading-tight mt-0.5">{hint}</div>}
          </div>
        </div>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </header>
      <div className="p-4">{children}</div>
    </section>
  )
}

const EVENT_DOT_CLS: Record<string, string> = {
  created:   "bg-[#5e51a8]",
  launched:  "bg-emerald-500",
  paused:    "bg-amber-500",
  resumed:   "bg-emerald-500",
  completed: "bg-[#5e51a8]",
  sent:      "bg-[#cbd5e1]",
  reply:     "bg-pink-500",
  skipped:   "bg-[#cbd5e1]",
  swapped:   "bg-blue-500",
  contact_paused:  "bg-amber-500",
  contact_resumed: "bg-emerald-500",
  contacts_paused:  "bg-amber-500",
  contacts_resumed: "bg-emerald-500",
  contact_removed: "bg-red-500",
  contact_added:   "bg-[#5e51a8]",
}
function CampaignEventDot({ kind }: { kind: string }) {
  return <span className={`w-2 h-2 rounded-full shrink-0 ${EVENT_DOT_CLS[kind] || "bg-[#cbd5e1]"}`} />
}

// ===== Template card — mesmo visual do InfluencerTemplate (card-grid) =====
function htmlPreview(html: string, maxLen = 140): string {
  const text = (html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  return text.length > maxLen ? text.slice(0, maxLen) + "…" : text
}
function relTime(iso?: string): string {
  if (!iso) return ""
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1)   return "just now"
  if (m < 60)  return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24)  return `${h}h ago`
  const d = Math.floor(h / 24)
  if (d < 30)  return `${d}d ago`
  return new Date(iso).toLocaleDateString()
}
function AdminTemplateCard({
  t, onEdit, onDelete,
}: {
  t: AdminTemplate
  onEdit: () => void
  onDelete: () => void
}) {
  const preview = htmlPreview(t.body, 160)
  return (
    <div className="group min-w-0 overflow-hidden flex flex-col gap-2 p-4 rounded-2xl border border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 hover:shadow-md transition relative">
      <button
        onClick={onDelete}
        aria-label="Delete template"
        className="absolute top-3 right-3 z-10 w-7 h-7 rounded-full text-red-500 hover:bg-red-50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition"
      >
        <Trash2 size={12} />
      </button>
      <button
        onClick={onEdit}
        className="text-left flex flex-col gap-2 w-full min-w-0 pr-8"
      >
        <h3 className="text-sm font-bold text-[#2f2b54] truncate w-full">{t.name || "(no name)"}</h3>
        {t.title && (
          <p className="text-[11px] text-[#64748b] truncate w-full">
            <span className="font-semibold">Subject:</span> {t.title}
          </p>
        )}
        <p
          className="text-[11px] text-[#64748b] leading-relaxed w-full"
          style={{
            display: "-webkit-box",
            WebkitLineClamp: 3,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            wordBreak: "break-word",
            overflowWrap: "anywhere",
          }}
        >
          {preview || "(empty)"}
        </p>
        <div className="mt-1 flex items-center justify-between gap-3 w-full min-w-0">
          <span className="text-[10px] text-[#98a2b3] truncate">
            {t.updatedAt ? `Updated ${relTime(t.updatedAt)}` : "—"}
          </span>
          <span className="text-[10px] font-bold text-[#5e51a8] inline-flex items-center gap-0.5 shrink-0 transition-all group-hover:gap-1">
            Edit <span aria-hidden>→</span>
          </span>
        </div>
      </button>
    </div>
  )
}

// ===== Access log =====
// Derivado das `sessions` do Better Auth. Sem instrumentação extra:
//   createdAt = login; updatedAt = última atividade; expiresAt > now = ativa.
// Logout não é registrado, então "Total time" é estimativa pelo updatedAt.
function fmtDateTime(iso?: string | null) {
  if (!iso) return "—"
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  })
}
function fmtDuration(ms: number) {
  if (!ms || ms < 0) return "0m"
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m`
  return "<1m"
}
function AccessLogCard({ log }: { log: NonNullable<AdminUserDetail["accessLog"]> }) {
  return (
    <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <UsageRow label="Total logins" value={log.totalSessions} />
        <UsageRow label="Active sessions" value={log.activeSessions} />
        <UsageRow label="Total time on platform" value={fmtDuration(log.totalTimeMs)} />
        <UsageRow label="First login" value={fmtDateTime(log.firstLoginAt)} />
        <UsageRow label="Last login" value={fmtDateTime(log.lastLoginAt)} />
        <UsageRow label="Last activity" value={fmtDateTime(log.lastActivityAt)} />
      </div>
      {log.recent.length > 0 && (
        <div className="border-t border-[#f0f2f6] pt-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] mb-2">
            Recent sessions (last {log.recent.length})
          </div>
          <ul className="divide-y divide-[#f0f2f6]">
            {log.recent.map((s, i) => (
              <li key={i} className="flex items-center gap-3 py-2 text-xs">
                <Clock size={12} className="text-[#98a2b3] shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[#2f2b54] truncate">
                    {fmtDateTime(s.loginAt)}
                  </div>
                  <div className="text-[#64748b] truncate">
                    Last activity {fmtDateTime(s.lastActivityAt)} · {fmtDuration(s.durationMs)}
                  </div>
                </div>
                {s.active ? (
                  <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-emerald-100 text-emerald-700 uppercase shrink-0">Active</span>
                ) : (
                  <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#f0f2f6] text-[#98a2b3] uppercase shrink-0">Ended</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[10px] text-[#98a2b3] italic">
        Logout time isn't recorded — sessions end when they expire. Total time is an estimate based on last activity.
      </p>
    </div>
  )
}

// ===== Profile counts (addresses + socials) =====
// ===== Social accounts card — handle, followers, engagement, source =====
function fmtCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
  if (n >= 1_000)     return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`
  return String(n)
}
// ===== Addresses editor — multi-país, com primary toggle =====
function AddressesEditor({
  addresses, onChange,
}: {
  addresses: Array<Partial<AdminAddressEntry>>
  onChange: (next: Array<Partial<AdminAddressEntry>>) => void
}) {
  const update = (idx: number, patch: Partial<AdminAddressEntry>) => {
    onChange(addresses.map((a, i) => i === idx ? { ...a, ...patch } : a))
  }
  const remove = (idx: number) => {
    onChange(addresses.filter((_, i) => i !== idx))
  }
  const add = () => {
    onChange([
      ...addresses,
      { label: "", country: "", city: "", street: "", number: "", complement: "", neighborhood: "", state: "", zipCode: "", isPrimary: addresses.length === 0 },
    ])
  }
  const markPrimary = (idx: number) => {
    onChange(addresses.map((a, i) => ({ ...a, isPrimary: i === idx })))
  }
  if (addresses.length === 0) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] p-6 text-center">
        <p className="text-xs text-[#98a2b3] mb-3">No addresses yet.</p>
        <button
          type="button"
          onClick={add}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#f0eaff] text-[#5e51a8] text-xs font-bold hover:bg-[#e6dcff] transition"
        >
          <Plus size={12} strokeWidth={2.5} /> Add address
        </button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      {addresses.map((a, idx) => {
        const isPrimary = !!a.isPrimary
        return (
          <div
            key={a.id || `new-${idx}`}
            className={`rounded-2xl border p-3.5 flex flex-col gap-3 ${isPrimary ? "border-[#5e51a8] bg-[#faf7ff]" : "border-[#e6e8ec] bg-white"}`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[10px] font-bold text-[#98a2b3] tabular-nums">#{idx + 1}</span>
                {isPrimary ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2 py-0.5 bg-[#5e51a8] text-white uppercase tracking-wider">
                    <CheckCircle2 size={10} /> Primary
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => markPrimary(idx)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2 py-0.5 border border-[#e6e8ec] text-[#64748b] hover:border-[#5e51a8] hover:text-[#5e51a8] uppercase tracking-wider"
                  >
                    Make primary
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => remove(idx)}
                aria-label="Remove address"
                className="w-7 h-7 rounded-full text-red-500 hover:bg-red-50 flex items-center justify-center"
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-5">
                <Field label="Label">
                  <TextInput value={a.label ?? ""} onChange={(v) => update(idx, { label: v })} />
                </Field>
              </div>
              <div className="sm:col-span-4">
                <Field label="Country" icon={<MapPin size={12} />}>
                  <TextInput value={a.country ?? ""} onChange={(v) => update(idx, { country: v })} />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="City">
                  <TextInput value={a.city ?? ""} onChange={(v) => update(idx, { city: v })} />
                </Field>
              </div>
              <div className="sm:col-span-7">
                <Field label="Street">
                  <TextInput value={a.street ?? ""} onChange={(v) => update(idx, { street: v })} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Number">
                  <TextInput value={a.number ?? ""} onChange={(v) => update(idx, { number: v })} />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Zip code">
                  <TextInput value={a.zipCode ?? ""} onChange={(v) => update(idx, { zipCode: v })} />
                </Field>
              </div>
              <div className="sm:col-span-5">
                <Field label="Complement">
                  <TextInput value={a.complement ?? ""} onChange={(v) => update(idx, { complement: v })} />
                </Field>
              </div>
              <div className="sm:col-span-4">
                <Field label="Neighborhood">
                  <TextInput value={a.neighborhood ?? ""} onChange={(v) => update(idx, { neighborhood: v })} />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="State">
                  <TextInput value={a.state ?? ""} onChange={(v) => update(idx, { state: v })} />
                </Field>
              </div>
            </div>
          </div>
        )
      })}
      <button
        type="button"
        onClick={add}
        className="self-start inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#f0eaff] text-[#5e51a8] text-xs font-bold hover:bg-[#e6dcff] transition"
      >
        <Plus size={12} strokeWidth={2.5} /> Add address
      </button>
    </div>
  )
}

type SocialKey = "instagram" | "tiktok" | "youtube"
type SocialEditPatch = { handle?: string | null; followers?: number; mediaCount?: number; engagementRate?: number }

function SocialAccountsCard({
  accounts, edits, onChange,
}: {
  accounts: NonNullable<AdminUserDetail["socialAccounts"]>
  edits: Partial<Record<SocialKey, SocialEditPatch>>
  onChange: (platform: SocialKey, patch: SocialEditPatch) => void
}) {
  const items: Array<{ key: SocialKey; label: string; icon: React.ReactNode; gradient: string }> = [
    { key: "instagram", label: "Instagram", icon: <Instagram size={14} />,    gradient: "from-pink-400 to-fuchsia-500" },
    { key: "tiktok",    label: "TikTok",    icon: <MessageCircle size={14} />, gradient: "from-cyan-400 to-sky-500" },
    { key: "youtube",   label: "YouTube",   icon: <Youtube size={14} />,      gradient: "from-red-400 to-rose-500" },
  ]
  // Valor exibido: edit pendente > original do backend > vazio.
  const getValue = <K extends keyof SocialEditPatch>(platform: SocialKey, field: K, fallback: any): any => {
    const e = edits[platform]
    if (e && field in e) return e[field]
    return fallback
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {items.map((it) => {
        const acc = accounts[it.key]
        const source = acc?.source
        const isOAuth = source === "oauth"
        const handleVal     = String(getValue(it.key, "handle", acc?.handle || "") || "")
        const followersVal  = Number(getValue(it.key, "followers", acc?.followers || 0))
        const mediaVal      = Number(getValue(it.key, "mediaCount", acc?.mediaCount || 0))
        const engageVal     = Number(getValue(it.key, "engagementRate", acc?.engagementRate || 0))
        return (
          <div
            key={it.key}
            className={`rounded-2xl border p-3 flex flex-col gap-2.5 ${isOAuth ? "border-emerald-200 bg-emerald-50/30" : "border-[#e9e3ff] bg-white"}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className={`w-7 h-7 rounded-full bg-gradient-to-br ${it.gradient} text-white flex items-center justify-center shrink-0`}>
                  {it.icon}
                </div>
                <div className="text-sm font-bold text-[#2f2b54]">{it.label}</div>
              </div>
              {isOAuth ? (
                <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-emerald-100 text-emerald-700 uppercase shrink-0">Verified</span>
              ) : acc?.connected ? (
                <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#e9e3ff] text-[#5e51a8] uppercase shrink-0">Manual</span>
              ) : (
                <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#f0f2f6] text-[#98a2b3] uppercase shrink-0">Empty</span>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3] text-xs pointer-events-none">@</span>
                <input
                  type="text"
                  value={handleVal.replace(/^@/, "")}
                  onChange={(e) => onChange(it.key, { handle: e.target.value.trim() || null })}
                  placeholder="handle"
                  className="w-full h-8 pl-6 pr-2 rounded-lg border border-[#e6e8ec] bg-white text-xs text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#5e51a8] focus:ring-1 focus:ring-[#5e51a8]/20"
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <SocialNumInput
                  label="followers"
                  value={followersVal}
                  onChange={(v) => onChange(it.key, { followers: v })}
                  placeholder="0"
                  display={fmtCompact(followersVal)}
                />
                <SocialNumInput
                  label={it.key === "youtube" ? "videos" : "posts"}
                  value={mediaVal}
                  onChange={(v) => onChange(it.key, { mediaCount: v })}
                  placeholder="0"
                  display={fmtCompact(mediaVal)}
                />
                <SocialNumInput
                  label="engage %"
                  value={engageVal}
                  step={0.1}
                  onChange={(v) => onChange(it.key, { engagementRate: v })}
                  placeholder="0"
                  display={`${engageVal.toFixed(1)}%`}
                />
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function SocialNumInput({
  label, value, onChange, placeholder, display, step,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  placeholder?: string
  display: string
  step?: number
}) {
  const [editing, setEditing] = useState(false)
  return (
    <div className="text-center">
      {editing ? (
        <input
          type="number"
          autoFocus
          min={0}
          step={step ?? 1}
          value={value}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          onBlur={() => setEditing(false)}
          placeholder={placeholder}
          className="w-full h-6 px-1 rounded border border-[#e6e8ec] bg-white text-xs text-[#2f2b54] text-center font-bold tabular-nums no-spinner focus:outline-none focus:border-[#5e51a8]"
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="w-full text-xs font-bold text-[#2f2b54] tabular-nums hover:bg-[#f0eaff] rounded px-1 leading-6"
        >
          {display}
        </button>
      )}
      <div className="text-[9px] text-[#98a2b3]">{label}</div>
    </div>
  )
}
