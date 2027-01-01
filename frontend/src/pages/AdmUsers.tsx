import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  X, Search as SearchIcon, ChevronLeft, ChevronRight, ChevronDown, CheckCircle2, AlertCircle,
  Mail, MailPlus, MapPin, Phone, MessageCircle, Send, Inbox as InboxIcon, FileText, RefreshCw,
  User as UserIcon, Plus, Trash2, Clock, Gift, Copy, Link2, Ban, RotateCcw, Pencil,
  AlertTriangle, Instagram, Youtube, DollarSign, Wallet, UsersRound,
  Repeat, Sparkles, Loader2, Smartphone, Bot, Brain,
} from "lucide-react"
import Portal from "../components/Portal"
import ProfilePhotoZoom from "../components/ProfilePhotoZoom"
import Toast from "../components/Toast"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import AiSelect from "../components/AiSelect"
import { bindEmailHtmlLinkClicks, prepareEmailHtmlForExternalLinks } from "../lib/emailHtmlLinks"
import {
  AI_TONE_OPTIONS, AI_LENGTH_OPTIONS, AI_GOAL_OPTIONS,
  AI_LANGUAGE_OPTIONS, AI_FORMAT_OPTIONS, AI_EMOJI_OPTIONS,
} from "../lib/aiGeneratorOptions"
import {
  isAdmin, updateAdminTalentOffer, updateAdminUserAiStudioAccess,
  listAdminUsers, getAdminUser, updateAdminUser, grantAdminEmailAddon, adminUpdateUserPushPreferences, getAdminConversation, adminUpdateAffiliateReferral,
  getAdminUserNotificationHistory,
  getAdminUserAiContext, updateAdminCreatorMemory, getAdminUserAiCredits, updateAdminUserAiCredits,
  adminUpdateAffiliateAccess, adminUpdateAffiliateCommissionRate, adminSetAffiliateWithdrawalAccess, adminCreateAffiliateSupportCode, adminUpdateAffiliateSupportCode,
  toPublicUrl, planLabel, aiGenerateTemplate,
  checkUsernameAvailable,
  getAdminUserActivity,
  type AdminUserRow, type AdminUserDetail, type AdminTemplate, type AdminConversationView, type AdminTalentOffer,
  type AdminNotificationAuditEvent, type AdminNotificationAuditResponse,
  type AdminUserActivity, type AdminUserActivityWindow,
  type AdminCreatorMemoryContext,
  type AdminAddressEntry,
  type AiTone, type AiLength, type AiGoal, type AiLanguage, type AiFormat, type AiEmoji,
  type UserPushPreferences,
} from "../lib/api"

type Tab = "account" | "settings" | "affiliate" | "templates" | "inbox" | "memory" | "ai-usage" | "talent" | "talent-offers"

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
  const [role, setRole] = useState<"" | "Creator" | "Adm">("")
  const [accountType, setAccountType] = useState<"" | "creator" | "talentUser" | "talentManager">("")
  // "gifted" é filtro sintético: planGrantedAt != null AND plan != free
  const [plan, setPlan] = useState<"" | "free" | "pro" | "plus" | "max" | "gifted" | "talent">("")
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
  const [managerWorkspaceView, setManagerWorkspaceView] = useState<"creator" | "talent">("creator")
  const [detailLoading, setDetailLoading] = useState(false)
  const [editingTalentOffer, setEditingTalentOffer] = useState<AdminTalentOffer | null>(null)
  const [savingTalentOffer, setSavingTalentOffer] = useState(false)
  const [editing, setEditing] = useState<Partial<AdminUserDetail["user"]>>({})
  // Edits pendentes nos social accounts (não estão dentro de `editing` porque o
  // backend retorna em campo top-level). Só envia no PATCH platforms com diff.
  type SocialPatch = { handle?: string | null; followers?: number; mediaCount?: number; engagementRate?: number }
  const [editingSocials, setEditingSocials] = useState<Partial<Record<"instagram" | "tiktok" | "youtube", SocialPatch>>>({})
  // Resultado da checagem do email handle (username available / taken)
  const [usernameCheck, setUsernameCheck] = useState<{ checking: boolean; result: { available: boolean; reason?: string } | null }>({ checking: false, result: null })
  const [planModalOpen, setPlanModalOpen] = useState(false)
  const [applyingPlan, setApplyingPlan] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savingPushPreference, setSavingPushPreference] = useState<keyof UserPushPreferences | null>(null)
  const [savingManagerChatAccess, setSavingManagerChatAccess] = useState(false)
  const [grantingEmailAddon, setGrantingEmailAddon] = useState(false)
  const [emailAddonPack, setEmailAddonPack] = useState<"20" | "50" | "100" | "200">("50")
  const [tab, setTab] = useState<Tab>("account")
  const [activityWindow, setActivityWindow] = useState<AdminUserActivityWindow>("all")
  const [activityStats, setActivityStats] = useState<AdminUserActivity | null>(null)
  const [activityLoading, setActivityLoading] = useState(false)
  const [aiContext, setAiContext] = useState<AdminCreatorMemoryContext | null>(null)
  const [aiContextLoading, setAiContextLoading] = useState(false)
  const [aiContextError, setAiContextError] = useState<string | null>(null)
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

  useEffect(() => { setPage(1) }, [debouncedQ, role, accountType, plan, perPage])
  useEffect(() => { localStorage.setItem("admUsers.perPage", String(perPage)) }, [perPage])

  // Load list
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setLoading(true)
        const resp = await listAdminUsers({ q: debouncedQ, role, accountType, plan, page, limit: perPage })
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
  }, [debouncedQ, role, accountType, plan, page, perPage])

  // Load detail when openId changes
  useEffect(() => {
    if (!openId) { setDetail(null); setEditing({}); setEditingSocials({}); setUsernameCheck({ checking: false, result: null }); setAiContext(null); setTab("account"); setManagerWorkspaceView("creator"); return }
    setManagerWorkspaceView("creator")
    let alive = true
    ;(async () => {
      try {
        setDetailLoading(true)
        const d = await getAdminUser(openId)
        if (!alive) return
        setDetail(d)
        // Nota: `role` propositadamente fora do editing — campo é informativo,
        // não editável pela UI pra evitar promoção acidental pra Adm. Pra mudar
        // role precisa direto no DB ou via endpoint dedicado com confirmação.
        setEditing({
          firstName: d.user.firstName,
          lastName:  d.user.lastName,
          username:  d.user.username || "",
          plan:      d.user.plan,
          managerChatEnabledByAdmin: d.user.managerChatEnabledByAdmin !== false,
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
    const activityWorkspace = detail?.talentContext?.asTalentManager && managerWorkspaceView === "talent" ? "talent" : "creator"
    getAdminUserActivity(openId, activityWindow, activityWorkspace)
      .then(stats => { if (alive) setActivityStats(stats) })
      .catch((error: any) => {
        if (alive) setToast({ type: "error", message: error?.message || "Could not load activity summary." })
      })
      .finally(() => { if (alive) setActivityLoading(false) })
    return () => { alive = false }
  }, [openId, activityWindow, managerWorkspaceView, detail?.talentContext?.asTalentManager])

  useEffect(() => {
    if (!openId || tab !== "memory") return
    let alive = true
    setAiContextLoading(true)
    setAiContextError(null)
    getAdminUserAiContext(openId)
      .then(context => { if (alive) setAiContext(context) })
      .catch((error: any) => { if (alive) setAiContextError(error?.message || "Could not load AI context.") })
      .finally(() => { if (alive) setAiContextLoading(false) })
    return () => { alive = false }
  }, [openId, tab])

  async function handleCreatorMemoryUpdate(memoryId: string, body: { action: "forget" | "restore" | "update"; value?: string }) {
    if (!openId) return
    await updateAdminCreatorMemory(openId, memoryId, body)
    const context = await getAdminUserAiContext(openId)
    setAiContext(context)
  }

  async function handlePushPreferenceChange(key: keyof UserPushPreferences) {
    if (!detail || !openId || savingPushPreference) return
    const current = detail.appExperience?.pushPreferences || { inbox: true, collabs: true, usage: true, billing: true, affiliate: true, productUpdates: true, talentOfferCreated: true, talentOfferManagerDecision: true }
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

  async function handleManagerChatAccessChange() {
    if (!detail || !openId || savingManagerChatAccess) return
    const enabled = detail.user.managerChatEnabledByAdmin === false
    setSavingManagerChatAccess(true)
    try {
      await updateAdminUser(openId, { managerChatEnabledByAdmin: enabled })
      setDetail(current => current?.user.id === openId
        ? { ...current, user: { ...current.user, managerChatEnabledByAdmin: enabled } }
        : current)
      setEditing(current => ({ ...current, managerChatEnabledByAdmin: enabled }))
      setRows(current => current.map(row => row.id === openId ? { ...row, managerChatEnabledByAdmin: enabled } : row))
      setToast({ type: "success", message: `Manager chat ${enabled ? "enabled" : "hidden"} for this account.` })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not update Manager chat access." })
    } finally {
      setSavingManagerChatAccess(false)
    }
  }

  async function handleDraftPilotToggle() {
    if (!detail || !openId || savingManagerChatAccess) return
    const current = detail.user.aiStudioAccess || { usePlanDefaults: true, collabIds: [], pitchWriterPilot: false }
    setSavingManagerChatAccess(true)
    try {
      const result: any = await updateAdminUserAiStudioAccess(openId, { usePlanDefaults: current.usePlanDefaults, collabIds: current.usePlanDefaults ? [] : [...current.collabIds, "pitch-writer"], pitchWriterPilot: !current.pitchWriterPilot })
      setDetail((value) => value ? { ...value, user: { ...value.user, aiStudioAccess: result.aiStudioAccess } } : value)
    } catch (error: any) { setToast({ type: "error", message: error?.message || "Could not update Draft pilot access" }) }
    finally { setSavingManagerChatAccess(false) }
  }

  async function handleGrantEmailAddon() {
    if (!detail || !openId || grantingEmailAddon) return
    setGrantingEmailAddon(true)
    try {
      const result = await grantAdminEmailAddon(openId, emailAddonPack)
      setDetail(current => current?.user.id === openId
        ? { ...current, user: { ...current.user, emailQuotaAddons: result.summary } }
        : current)
      setToast({ type: "success", message: `${Number(emailAddonPack)} extra emails granted to this account.` })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not grant email add-on." })
    } finally {
      setGrantingEmailAddon(false)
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
      setEditing(current => current ? { ...current, templates: d.user.templates || [] } : current)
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

  async function handleApplyGiftPlan({ plan, expiresAt }: PlanModalState): Promise<boolean> {
    if (!openId || applyingPlan) return false
    setApplyingPlan(true)
    try {
      // Keep this request scoped to billing fields: don't resend identity,
      // username, address, or template data just to apply a plan gift.
      const result = await updateAdminUser(openId, { plan, planExpiresAt: expiresAt })
      const planGrantedAt = result.user?.planGrantedAt ?? null
      setEditing(current => ({ ...current, plan, planExpiresAt: expiresAt }))
      setDetail(current => current?.user.id === openId
        ? { ...current, user: { ...current.user, ...result.user, plan, planExpiresAt: expiresAt } }
        : current)
      setRows(current => current.map(row => row.id === openId
        ? { ...row, plan, planExpiresAt: expiresAt, planGrantedAt, isGifted: plan !== "free" && Boolean(planGrantedAt) }
        : row))
      setPlanModalOpen(false)
      setToast({ type: "success", message: "Gift plan applied." })

      // Refresh quota and billing summaries without turning a successful PATCH
      // into a reported failure if the follow-up read has a transient error.
      void getAdminUser(openId).then(d => {
        setDetail(current => current?.user.id === openId ? d : current)
        setRows(current => current.map(row => row.id === openId ? { ...row, ...d.user, name: d.user.name } : row))
      }).catch(() => {})
      return true
    } catch (error: any) {
      const reference = error?.referenceId ? ` Reference: ${error.referenceId}.` : ""
      const message = error?.message === "failed_to_update_user"
        ? `Gift plan could not be saved.${reference || " Check the server logs and retry."}`
        : `${error?.message || "Gift plan could not be saved."}${reference}`
      setToast({ type: "error", message })
      return false
    } finally {
      setApplyingPlan(false)
    }
  }

  async function handleSaveTalentOffer(offer: AdminTalentOffer, update: Partial<AdminTalentOffer>) {
    if (savingTalentOffer) return
    setSavingTalentOffer(true)
    try {
      await updateAdminTalentOffer(offer.id, update as any)
      if (openId) {
        const fresh = await getAdminUser(openId)
        setDetail(fresh)
      }
      setEditingTalentOffer(null)
      setToast({ type: "success", message: "Talent offer updated and logged." })
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not update Talent offer." })
    } finally {
      setSavingTalentOffer(false)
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
            value={accountType}
            onChange={(e) => setAccountType(e.target.value as typeof accountType)}
            className="appearance-none flex-1 sm:flex-none h-[40px] pl-4 pr-9 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold cursor-pointer focus:outline-none"
          >
            <option value="">All account types</option>
            <option value="creator">Standard Creator</option>
            <option value="talentUser">Talent User</option>
            <option value="talentManager">Talent Manager</option>
          </select>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as any)}
            className="appearance-none flex-1 sm:flex-none h-[40px] pl-4 pr-9 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold cursor-pointer focus:outline-none"
          >
            <option value="">All roles</option>
            <option value="Creator">Creator</option>
            <option value="Adm">Admin</option>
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
            <option value="talent">Talent access</option>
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
                      {u.role === "Adm" && <><Badge text="ADMIN" tone="purple" /><Badge text="CREATOR" tone="purple" /></>}
                      {u.role === "Business" && <Badge text="BUSINESS" tone="gold" />}
                      {u.accountTypes?.includes("Talent User") && <Badge text="TALENT USER" tone="purple" />}
                      {u.accountTypes?.includes("Talent Manager") && <Badge text="TALENT MANAGER" tone="purple" />}
                      {u.plan === "talent" ? <Badge text="TALENT ACCESS" tone="purple" /> : u.plan !== "free" && <PlanBadge plan={u.plan} />}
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
                    <div className="flex min-w-0 items-center gap-2"><h2 className="text-base font-bold text-[#2f2b54] truncate">{detail?.user.name || "…"}</h2>{detail?.talentContext?.asTalentUser && <Badge text="TALENT USER" tone="purple" />}{detail?.talentContext?.asTalentManager && <Badge text="TALENT MANAGER" tone="purple" />}</div>
                    <p className="text-xs text-[#64748b] truncate">{detail?.user.email}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {detail?.talentContext?.asTalentManager && <div role="group" aria-label="Manager account view" className="flex items-center rounded-full border border-[#e6e8ec] bg-[#f8f9fb] p-0.5">
                    <button type="button" onClick={() => { setManagerWorkspaceView("creator"); setTab("account") }} aria-pressed={managerWorkspaceView === "creator"} className={`h-8 rounded-full px-3 text-[10px] font-bold transition ${managerWorkspaceView === "creator" ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#7c8494] hover:text-[#2f2b54]"}`}>Creator</button>
                    <button type="button" onClick={() => setManagerWorkspaceView("talent")} aria-pressed={managerWorkspaceView === "talent"} className={`h-8 rounded-full px-3 text-[10px] font-bold transition ${managerWorkspaceView === "talent" ? "bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] text-white shadow-sm" : "text-[#7c8494] hover:text-[#2f2b54]"}`}>Talent</button>
                  </div>}
                  <button onClick={() => setOpenId(null)} aria-label="Close" className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]"><X size={18} /></button>
                </div>
              </div>

              {/* Activity and quota summary — fixed in the desktop header */}
              {detail && !detail.talentContext?.asTalentUser && (
                <div className="hidden sm:block px-5 pt-2 pb-2 border-b border-[#e6e8ec] shrink-0">
                  <ActivitySummary
                    activity={activityStats}
                    loading={activityLoading}
                    window={activityWindow}
                    onWindowChange={setActivityWindow}
                    templates={detail.stats.templates}
                    workspace={managerWorkspaceView}
                    compact
                  />
                  {managerWorkspaceView === "creator" && <div className="grid grid-cols-3 gap-1 mt-1">
                    <QuotaCard
                      icon={<Mail size={13} />}
                      label="Email plan"
                      used={detail.user.emailQuota?.used ?? 0}
                      limit={detail.user.emailQuota?.limit ?? 0}
                    />
                    <EmailAddonBalanceCard balance={detail.user.emailQuotaAddons?.remaining ?? 0} />
                    <QuotaCard
                      icon={<Sparkles size={13} />}
                      label="AI credits"
                      used={detail.user.aiCredits?.used ?? 0}
                      limit={detail.user.aiCredits?.limit ?? 0}
                    />
                  </div>}
                </div>
              )}
              {detail?.talentContext?.asTalentManager && managerWorkspaceView === "talent" && <div className="px-5 py-2 border-b border-[#e6e8ec] sm:hidden">
                <ActivitySummary activity={activityStats} loading={activityLoading} window={activityWindow} onWindowChange={setActivityWindow} templates={detail.stats.templates} workspace="talent"/>
              </div>}

              {/* Tabs */}
              {!(detail?.talentContext?.asTalentManager && managerWorkspaceView === "talent") && <div className="flex border-b border-[#e6e8ec] px-2 shrink-0 overflow-x-auto">
                <TabButton active={tab === "account"} onClick={() => setTab("account")} icon={<UserIcon size={14} />}>Account</TabButton>
                {!detail?.talentContext?.asTalentUser && <TabButton active={tab === "affiliate"} onClick={() => setTab("affiliate")} icon={<Gift size={14} />}>
                  Affiliates{detail?.affiliate?.referrals ? ` (${detail.affiliate.referrals.length})` : ""}
                </TabButton>}
                {!detail?.talentContext?.asTalentUser && <TabButton active={tab === "templates"} onClick={() => setTab("templates")} icon={<FileText size={14} />}>
                  Templates{detail ? ` (${detail.user.templates?.length || 0})` : ""}
                </TabButton>}
                {!detail?.talentContext?.asTalentUser && <TabButton active={tab === "inbox"} onClick={() => setTab("inbox")} icon={<InboxIcon size={14} />}>
                  Inbox{detail ? ` (${detail.stats.conversations})` : ""}
                </TabButton>}
                {detail?.talentContext?.asTalentUser && <>
                  <TabButton active={tab === "templates"} onClick={() => setTab("templates")} icon={<FileText size={14} />}>Templates ({detail.talentContext.asTalentUser.templates.length})</TabButton>
                  <TabButton active={tab === "talent-offers"} onClick={() => setTab("talent-offers")} icon={<DollarSign size={14} />}>Campaigns &amp; PRs ({detail.talentContext.asTalentUser.offers.length})</TabButton>
                </>}
                {detail?.talentContext?.asTalentManager && <TabButton active={tab === "talent"} onClick={() => setTab("talent")} icon={<UsersRound size={14} />}>Talent</TabButton>}
                <TabButton active={tab === "memory"} onClick={() => setTab("memory")} icon={<Brain size={14} />}>AI Context</TabButton>
                {!detail?.talentContext?.asTalentUser && <TabButton active={tab === "ai-usage"} onClick={() => setTab("ai-usage")} icon={<Sparkles size={14} />}>AI Usage</TabButton>}
                <TabButton active={tab === "settings"} onClick={() => setTab("settings")} icon={<Smartphone size={14} />}>App & Notifications</TabButton>
              </div>}

              {/* Body */}
              <div className="flex-1 min-h-0 overflow-y-auto">
                {detailLoading || !detail ? (
                  <p className="p-8 text-sm text-[#64748b] text-center">Loading…</p>
                ) : detail.talentContext?.asTalentManager && managerWorkspaceView === "talent" ? (
                  <AdminTalentManagerWorkspace context={detail.talentContext.asTalentManager} onEditOffer={setEditingTalentOffer} onOpenConversation={openConversation} />
                ) : (
                  <div className="flex flex-col gap-5 p-5">
                    {tab === "account" && (
                      <>
                        {/* Stats strip — só no mobile + só na tab Account.
                            Em sm+ a versão fixa do header é exibida. */}
                        {!detail.talentContext?.asTalentUser && <div className="sm:hidden -mt-1">
                          <ActivitySummary
                            activity={activityStats}
                            loading={activityLoading}
                            window={activityWindow}
                            onWindowChange={setActivityWindow}
                            templates={detail.stats.templates}
                          />
                          <div className="grid grid-cols-1 gap-1 mt-1">
                            <QuotaCard
                              icon={<Mail size={13} />}
                              label="Email plan"
                              used={detail.user.emailQuota?.used ?? 0}
                              limit={detail.user.emailQuota?.limit ?? 0}
                            />
                            <EmailAddonBalanceCard balance={detail.user.emailQuotaAddons?.remaining ?? 0} />
                            <QuotaCard
                              icon={<Sparkles size={13} />}
                              label="AI credits"
                              used={detail.user.aiCredits?.used ?? 0}
                              limit={detail.user.aiCredits?.limit ?? 0}
                            />
                          </div>
                        </div>}

                        {detail.talentContext?.asTalentUser && <>
                          <section className="rounded-2xl border border-[#e6dcf5] bg-gradient-to-r from-[#fbf8ff] to-[#fff8fc] p-4">
                            <div className="mb-3 flex items-center gap-2 text-xs font-extrabold text-[#5e51a8]"><UsersRound size={14} /> Talent Manager</div>
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/80 bg-white/75 px-3 py-3">
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#f0eaff] text-[#5e51a8]"><UserIcon size={17} /></div>
                                <div className="min-w-0"><div className="truncate text-sm font-bold text-[#2f2b54]">{detail.talentContext.asTalentUser.manager.name || "Unnamed manager"}</div><div className="mt-0.5 truncate text-[10px] text-[#64748b]">{detail.talentContext.asTalentUser.manager.email}</div></div>
                              </div>
                              <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end"><Badge text={detail.talentContext.asTalentUser.status.toUpperCase()} tone={detail.talentContext.asTalentUser.status === "active" ? "green" : "gray"} /><span className="text-[9px] text-[#98a2b3]">Linked {fmt(detail.talentContext.asTalentUser.manager.linkedAt || "")}</span></div>
                            </div>
                          </section>
                          <section className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
                            <div className="mb-3 flex items-center gap-2 text-xs font-extrabold text-[#2f2b54]"><Mail size={14} className="text-[#6b57ae]" /> Talent Account activity</div>
                            <div className="grid gap-2 sm:grid-cols-3"><Metric label="Talent emails sent" value={detail.talentContext.asTalentUser.emails.sentByManager} /><Metric label="Talent emails received" value={detail.talentContext.asTalentUser.emails.received} /><Metric label="Talent conversations" value={detail.talentContext.asTalentUser.emails.conversations} /></div>
                            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">{["pending", "approved", "declined", "expired"].map((key) => <Metric key={key} label={`Offers ${key}`} value={detail.talentContext!.asTalentUser!.offerCounts[key] || 0} />)}</div>
                          </section>
                        </>}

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
                                    <span className="flex items-center gap-1.5"><span className="text-[10px] font-bold rounded px-2 py-0.5 bg-[#2f2b54] text-white">ADMIN</span><span className="text-[10px] font-bold rounded px-2 py-0.5 bg-[#f0f2f6] text-[#64748b]">CREATOR</span></span>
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

                        {(["Creator", "Adm"].includes(detail.user.role)) && (
                          <section>
                            <Label>AI Studio Access</Label>
                            <div className="mb-3 flex items-center justify-between rounded-2xl border border-violet-200 bg-violet-50 p-4">
                              <div><div className="text-xs font-bold text-[#342d5d]">Pitch Writer Learning Pilot</div><p className="mt-1 text-[10px] text-[#817a95]">Grants Draft access only. Hub, inbox and other Collabs still require their normal entitlements.</p></div>
                              <button type="button" disabled={savingManagerChatAccess} onClick={() => void handleDraftPilotToggle()} className={`rounded-lg px-3 py-2 text-xs font-bold text-white ${detail.user.aiStudioAccess?.pitchWriterPilot ? "bg-rose-600" : "bg-violet-700"}`}>{detail.user.aiStudioAccess?.pitchWriterPilot ? "Revoke pilot" : "Enable pilot"}</button>
                            </div>
                            <div className="mb-3 rounded-xl border border-[#e7e1f0] p-3">
                              <div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">Collab Access</div>
                              <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={detail.user.aiStudioAccess?.usePlanDefaults !== false} disabled={savingManagerChatAccess} onChange={async (event) => { const current = detail.user.aiStudioAccess || { usePlanDefaults: true, collabIds: [], pitchWriterPilot: false }; const usePlanDefaults = event.target.checked; try { const result: any = await updateAdminUserAiStudioAccess(openId!, { usePlanDefaults, collabIds: usePlanDefaults ? [] : current.collabIds, pitchWriterPilot: current.pitchWriterPilot }); setDetail(value => value ? { ...value, user: { ...value.user, aiStudioAccess: result.aiStudioAccess } } : value) } catch (error: any) { setToast({ type: "error", message: error?.message || "Could not update Collab access" }) } }} />Use plan defaults</label>
                              {detail.user.aiStudioAccess?.usePlanDefaults === false && <div className="mt-2 grid grid-cols-2 gap-2">{[["pitch-writer", "Draft · Pitch Writer"], ["creator-account-manager", "Compass"], ["follow-up-writer", "Follow-up Writer"], ["profile-bio-writer", "Profile Bio Writer"], ["template-content-writer", "Template Writer"], ["email-signature-designer", "Signature Designer"], ["affiliate-specialist", "Affiliate Specialist"], ["brand-enrichment-specialist", "Brand Specialist"], ["pulse-specialist", "Pulse"], ["maven-specialist", "Maven"], ["radar-specialist", "Radar"]].map(([id, label]) => <label key={id} className="flex items-center gap-2 text-[10px] text-slate-600"><input type="checkbox" checked={(detail.user.aiStudioAccess?.collabIds || []).includes(id)} disabled={savingManagerChatAccess} onChange={async (event) => { const current = detail.user.aiStudioAccess || { usePlanDefaults: false, collabIds: [], pitchWriterPilot: false }; const collabIds = event.target.checked ? [...new Set([...current.collabIds, id])] : current.collabIds.filter(value => value !== id); try { const result: any = await updateAdminUserAiStudioAccess(openId!, { usePlanDefaults: false, collabIds, pitchWriterPilot: current.pitchWriterPilot && collabIds.includes("pitch-writer") }); setDetail(value => value ? { ...value, user: { ...value.user, aiStudioAccess: result.aiStudioAccess } } : value) } catch (error: any) { setToast({ type: "error", message: error?.message || "Could not update Collab access" }) } }} />{label}</label>)}</div>}
                            </div>
                            {detail.user.aiStudioAccess?.usePlanDefaults === false && <p className="mb-3 text-[10px] text-slate-500">Custom Collabs: {(detail.user.aiStudioAccess.collabIds || []).join(", ") || "none"}</p>}
                            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e7e1f0] bg-gradient-to-r from-[#fbf9ff] to-white p-4">
                              <div className="flex min-w-0 items-start gap-3">
                                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f0eaff] text-[#6654a6]"><Bot size={16} /></span>
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-[#342d5d]">Manager chat visibility</div>
                                  <p className="mt-1 max-w-2xl text-[10px] leading-4 text-[#817a95]">Show or hide the floating Manager chat for this Max account. Active Max access and the global AI Team switch are still required.</p>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className={`text-[10px] font-bold ${detail.user.managerChatEnabledByAdmin !== false ? "text-emerald-700" : "text-[#8d8799]"}`}>{savingManagerChatAccess ? "Saving…" : detail.user.managerChatEnabledByAdmin !== false ? "Visible" : "Hidden"}</span>
                                <button type="button" role="switch" aria-checked={detail.user.managerChatEnabledByAdmin !== false} aria-label="Show Manager chat for this account" disabled={savingManagerChatAccess} onClick={() => void handleManagerChatAccessChange()} className={`relative h-6 w-11 rounded-full transition disabled:cursor-wait disabled:opacity-60 ${detail.user.managerChatEnabledByAdmin !== false ? "bg-[#6f5bc4]" : "bg-[#cbd0d8]"}`}>
                                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${detail.user.managerChatEnabledByAdmin !== false ? "left-5" : "left-0.5"}`} />
                                </button>
                              </div>
                            </div>
                          </section>
                        )}

                        {/* ===== Location & timezone — info geográfica geral do user ===== */}
                        {!detail.talentContext?.asTalentUser && <section>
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
                        </section>}

                        {/* ===== Shipping addresses — multi-país, com primary toggle ===== */}
                        <section>
                          <Label>Shipping addresses</Label>
                          <AddressesEditor
                            addresses={editing.addresses ?? detail.user.addresses ?? []}
                            onChange={(next) => setEditing(p => ({ ...p, addresses: next }))}
                          />
                        </section>

                        {!detail.talentContext?.asTalentUser && <section>
                          <Label>Usage</Label>
                          <div className="rounded-2xl border border-[#e6e8ec] p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                            <UsageRow label="Emails sent (lifetime, excludes manual replies)" value={detail.user.totalEmailsSent} />
                            <UsageRow label="Follow-ups sent (lifetime)" value={detail.user.totalFollowupEmailsSent} />
                            <UsageRow label="Plan emails used this period" value={`${detail.user.emailQuota?.used ?? 0} / ${detail.user.emailQuota?.limit ?? 0}`} />
                            <UsageRow label="Add-on emails used this period" value={detail.user.emailQuota?.addonUsedThisPeriod ?? 0} />
                            {detail.user.aiCredits && (
                              <UsageRow
                                label="AI usage credits / limit"
                                value={`${detail.user.aiCredits.used} / ${detail.user.aiCredits.limit}`}
                              />
                            )}
                            {detail.user.aiCredits && (
                              <UsageRow
                                label="AI credits remaining"
                                value={detail.user.aiCredits.remaining ?? 0}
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
                        </section>}

                        {!detail.talentContext?.asTalentUser && <section>
                          <div className="mb-2 flex items-center justify-between gap-3">
                            <Label>Extra email add-ons</Label>
                            <span className="rounded-full bg-[#f2edff] px-2.5 py-1 text-[10px] font-extrabold text-[#6654a6]">Separate from plan quota</span>
                          </div>
                          <div className="rounded-2xl border border-[#e5ddf1] bg-gradient-to-br from-white via-[#fcfaff] to-[#fff8f3] p-4">
                            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                              <div>
                                <div className="text-lg font-extrabold tabular-nums text-[#342d5d]">{new Intl.NumberFormat().format(detail.user.emailQuotaAddons?.remaining ?? 0)} emails available</div>
                                <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-[#817a95]">Add-on balance is used after the user's monthly plan allowance and carries over until spent.</p>
                              </div>
                              <div className="flex shrink-0 flex-col gap-2 sm:w-64">
                                <select value={emailAddonPack} onChange={(event) => setEmailAddonPack(event.target.value as typeof emailAddonPack)} className="h-10 rounded-xl border border-[#ddd5e8] bg-white px-3 text-xs font-semibold text-[#433b5b] outline-none focus:border-[#8b70c4]">
                                  <option value="20">Gift 20 emails</option>
                                  <option value="50">Gift 50 emails</option>
                                  <option value="100">Gift 100 emails</option>
                                  <option value="200">Gift 200 emails</option>
                                </select>
                                <button type="button" disabled={grantingEmailAddon || detail.user.role === "Business"} onClick={() => void handleGrantEmailAddon()} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] px-4 text-xs font-extrabold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">
                                  {grantingEmailAddon ? <><Loader2 size={13} className="animate-spin" /> Granting…</> : <><Gift size={13} /> Give free add-on</>}
                                </button>
                              </div>
                            </div>
                            {(detail.user.emailQuotaAddons?.recentGrants?.length ?? 0) > 0 && (
                              <div className="mt-4 border-t border-[#ece6f3] pt-3">
                                <div className="mb-2 text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#9a91ac]">Recent grants and purchases</div>
                                <div className="grid gap-2 sm:grid-cols-2">
                                  {detail.user.emailQuotaAddons.recentGrants.slice(0, 4).map((grant) => (
                                    <div key={grant.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#eee9f5] bg-white/80 px-3 py-2">
                                      <div className="min-w-0">
                                        <div className="text-[11px] font-bold text-[#514477]">{new Intl.NumberFormat().format(grant.emailsRemaining)} remaining</div>
                                        <div className="text-[9px] text-[#9a91ac]">{grant.source === "admin_gift" ? "Admin gift" : "Stripe purchase"} · {fmt(grant.createdAt)}</div>
                                      </div>
                                      <span className="shrink-0 text-[10px] font-semibold text-[#817a95]">of {new Intl.NumberFormat().format(grant.emailsGranted)}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </section>}

                        {/* ===== Billing & Payments ===== */}
                        {!detail.talentContext?.asTalentUser && <section>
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
                                  <Gift size={12} /> Gift plan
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
                                  <Gift size={12} /> Gift plan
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
                        </section>}

                        {/* ===== Email validity stats ===== */}
                        {!detail.talentContext?.asTalentUser && detail.emailStats && (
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
                        {!detail.talentContext?.asTalentUser && <section>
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
                        </section>}

                        {!detail.talentContext?.asTalentUser && <section>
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
                        </section>}
                      </>
                    )}

                    {tab === "talent" && detail.talentContext?.asTalentManager && <div className="flex flex-col gap-5">
                      {detail.talentContext.asTalentManager && <section>
                        <Label>Talent Manager workspace</Label>
                        <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-sm font-bold text-[#2f2b54]">Manager workspace</div><p className="mt-1 text-[10px] text-[#64748b]">These numbers only include messages sent through Talent and stay separate from this account’s Creator emails.</p></div><Badge text={detail.talentContext.asTalentManager.status.toUpperCase()} tone={detail.talentContext.asTalentManager.status === "active" ? "green" : "gray"} /></div>
                          <div className="mt-4 grid gap-2 sm:grid-cols-3"><Metric label="Talent emails sent" value={detail.talentContext.asTalentManager.emails.sentByManager} /><Metric label="Talent emails received" value={detail.talentContext.asTalentManager.emails.received} /><Metric label="Talent conversations" value={detail.talentContext.asTalentManager.emails.conversations} /></div>
                          <div className="mt-4 grid gap-2 sm:grid-cols-4">{["pending", "approved", "declined", "expired"].map((key) => <Metric key={key} label={`Offers ${key}`} value={detail.talentContext!.asTalentManager!.offerCounts[key] || 0} />)}</div>
                          <div className="mt-4 border-t border-[#f0f2f6] pt-3"><div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#98a2b3]">Per creator</div><div className="grid gap-2 sm:grid-cols-2">{detail.talentContext.asTalentManager.creators.map((creator) => { const activity = detail.talentContext!.asTalentManager!.creatorActivity.find((row) => row.creatorId === creator.id); return <div key={creator.id} className="rounded-xl border border-[#eef0f3] bg-[#fafbfc] px-3 py-2"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate text-[11px] font-bold text-[#2f2b54]">{creator.name}</div><div className="mt-0.5 truncate text-[9px] text-[#64748b]">{creator.email}</div></div><Badge text={creator.status.toUpperCase()} tone={creator.status === "active" ? "green" : "gray"} /></div><div className="mt-2 grid grid-cols-3 gap-1"><Metric label="Emails sent" value={activity?.emailsSent || 0} /><Metric label="Templates" value={activity?.templates || 0} /><Metric label="Offers" value={activity?.offers || 0} /></div></div> })}</div></div>
                          <AdminTalentTemplatesPanel templates={detail.talentContext.asTalentManager.templates} managerView />
                          <div className="mt-4 border-t border-[#f0f2f6] pt-3"><div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#98a2b3]">Latest Talent sends</div>{detail.talentContext.asTalentManager.recentSent.length ? <div className="divide-y divide-[#f0f2f6] rounded-xl border border-[#eef0f3]">{detail.talentContext.asTalentManager.recentSent.map((email) => <div key={email.id} className="grid gap-1 px-3 py-2 text-[10px] sm:grid-cols-[1fr_1fr_auto]"><div className="min-w-0"><div className="truncate font-bold text-[#2f2b54]">{email.brandName || email.subject || "Talent email"}</div><div className="truncate text-[#64748b]">{email.creatorName}</div></div><div className="min-w-0"><div className="truncate text-[#514a68]">To {email.recipient}</div><div className="truncate text-[#98a2b3]">{email.subject}</div></div><div className="text-[#98a2b3]">{fmt(email.sentAt || "")}</div></div>)}</div> : <p className="text-[10px] text-[#98a2b3]">No Talent emails sent yet.</p>}</div>
                        </div>
                      </section>}
                      {detail.talentContext.asTalentManager && <AdminTalentOffersPanel offers={detail.talentContext.asTalentManager.offers} creators={detail.talentContext.asTalentManager.creators} onEdit={setEditingTalentOffer} />}
                    </div>}

                    {tab === "templates" && detail.talentContext?.asTalentUser && <AdminTalentTemplatesPanel templates={detail.talentContext.asTalentUser.templates} />}
                    {tab === "talent-offers" && detail.talentContext?.asTalentUser && <AdminTalentOffersPanel offers={detail.talentContext.asTalentUser.offers} creators={[]} onEdit={setEditingTalentOffer} />}
                    {tab === "templates" && !detail.talentContext?.asTalentUser && (() => {
                      const allTpls = editing.templates || []
                      const sections: Array<{
                        type: "initial" | "followup" | "opened_noreply" | "signature"
                        title: string
                        pillCls: string
                      }> = [
                        { type: "initial",        title: "Initial outreach",  pillCls: "bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]" },
                        { type: "followup",       title: "Follow-ups",        pillCls: "bg-pink-100 text-pink-700 border border-pink-200" },
                        { type: "opened_noreply", title: "Opened · No reply", pillCls: "bg-cyan-100 text-cyan-700 border border-cyan-200" },
                        { type: "signature",      title: "Email signatures",  pillCls: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
                      ]
                      const removeAt = (idx: number) =>
                        setEditing(p => ({ ...p, templates: (p.templates || []).filter((_, i) => i !== idx) }))
                      const openBlank = (type: "initial" | "followup" | "opened_noreply" | "signature") =>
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
                                  {/* Signatures are written for the selected user, so avoid generating them from the admin account's own profile context. */}
                                  {sec.type === "signature" ? (
                                    <button type="button" onClick={() => openBlank(sec.type)} className="min-h-[160px] rounded-2xl border-2 border-dashed border-[#cbd5e1] flex flex-col items-center justify-center gap-2 text-emerald-700 font-bold hover:border-emerald-400 hover:bg-emerald-50/40 transition">
                                      <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-50 text-lg leading-none">+</span>
                                      <span className="text-xs">New signature</span>
                                    </button>
                                  ) : (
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
                                        onClick={() => {
                                          if (sec.type !== "signature") openAi(sec.type)
                                        }}
                                        className="flex flex-col items-center justify-center gap-1 text-[#5e51a8] font-bold hover:text-[#bf2d99] hover:bg-gradient-to-br hover:from-[#f7f3ff] hover:to-[#fff1f8] transition"
                                      >
                                        <Sparkles size={16} />
                                        <span className="text-xs">AI</span>
                                      </button>
                                    </div>
                                  )}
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
                        ["collabs", "Collabs and Talent chats"],
                        ["usage", "Usage limits"],
                        ["billing", "Plan and billing"],
                        ["affiliate", "Creator code activity"],
                        ["productUpdates", "WeCollably™ updates"],
                        ["talentOfferCreated", "Talent offer created"],
                        ["talentOfferManagerDecision", "Talent campaign / PR updates"],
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

                    {tab === "affiliate" && (
                      <AdminAffiliatePanel
                        userId={detail.user.id}
                        affiliate={getAffiliatePreview(detail.user.id, detail.affiliate, rows)}
                        preview={import.meta.env.DEV && !detail.affiliate.referrals.length && !detail.affiliate.referredBy}
                        onUpdated={setDetail}
                      />
                    )}

                    {tab === "memory" && <AdminCreatorAiContextPanel
                      context={aiContext}
                      loading={aiContextLoading}
                      error={aiContextError}
                      onMemoryUpdate={handleCreatorMemoryUpdate}
                    />}

                    {tab === "ai-usage" && <AdminAiCreditsPanel userId={detail.user.id} />}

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
                {detail?.talentContext?.asTalentManager && managerWorkspaceView === "talent" ? <button onClick={() => setOpenId(null)} className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6]">Close</button> : <div className="flex items-center gap-2">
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
                </div>}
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
        applying={applyingPlan}
        onCancel={() => setPlanModalOpen(false)}
        onApply={handleApplyGiftPlan}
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
                  {editingTemplate.id
                    ? `${editingTemplate.type === "signature" ? "Edit signature" : "Edit"} "${editingTemplate.name || "untitled"}"`
                    : editingTemplate.type === "signature" ? "New email signature" : "New template"}
                </h3>
                <div className="flex items-center gap-2 shrink-0">
                  {editingTemplate.type !== "signature" && <button
                    onClick={() => {
                      const type = (editingTemplate.type || "initial") as "initial" | "followup" | "opened_noreply"
                      setAiCreate({ type })
                      setAiPrompt("")
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full gradient-brand text-white text-xs font-bold hover:opacity-90 transition"
                  >
                    <Sparkles size={12} /> AI
                  </button>}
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
                <div className={`grid grid-cols-1 ${editingTemplate.type === "signature" ? "" : "sm:grid-cols-2"} gap-3`}>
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
                      { value: "signature",      label: "Email signature",   hint: "Reusable email footer inserted with its signature variable" },
                    ]}
                    onChange={(v) => setEditingTemplate(t => t && ({ ...t, type: v as AdminTemplate["type"] }))}
                  />
                </div>
                {editingTemplate.type !== "signature" && <Field label="Email subject">
                  <TextInput value={editingTemplate.title} onChange={(v) => setEditingTemplate(t => t && ({ ...t, title: v }))} />
                </Field>}
                {editingTemplate.type === "signature" && <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5 text-xs text-emerald-900">
                  <div className="font-bold">Reusable signature</div>
                  <div className="mt-1">{editingTemplate.signatureKey ? <code className="font-mono">{`{{signature_${editingTemplate.signatureKey}}}`}</code> : "A unique signature variable will be assigned when changes are saved."}</div>
                </div>}
                <div>
                  <Label>{editingTemplate.type === "signature" ? "Signature body" : "Message"}</Label>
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
                      signatureKey: editingTemplate.signatureKey || "",
                      attachments: editingTemplate.attachments || [],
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
                  {editingTemplate.id ? (editingTemplate.type === "signature" ? "Update signature" : "Update template") : editingTemplate.type === "signature" ? "Add signature" : "Add template"}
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
                                sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                srcDoc={prepareEmailHtmlForExternalLinks(m.html)}
                                onLoad={(event) => bindEmailHtmlLinkClicks(event.currentTarget)}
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

      {editingTalentOffer && <AdminTalentOfferEditor offer={editingTalentOffer} saving={savingTalentOffer} onClose={() => setEditingTalentOffer(null)} onSave={(update) => handleSaveTalentOffer(editingTalentOffer, update)} />}
      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

function AdminTalentManagerWorkspace({ context, onEditOffer, onOpenConversation }: { context: NonNullable<NonNullable<AdminUserDetail["talentContext"]>["asTalentManager"]>; onEditOffer: (offer: AdminTalentOffer) => void; onOpenConversation: (id: string) => void }) {
  const [creatorFilter, setCreatorFilter] = useState("")
  const [page, setPage] = useState<"overview" | "creators" | "templates" | "offers" | "inbox">("overview")
  const inboxItems = context.inboxItems.filter(item => !creatorFilter || item.creatorId === creatorFilter)
  const offers = context.offers.filter(offer => !creatorFilter || offer.creatorId === creatorFilter)
  const templates = context.templates.filter(template => !creatorFilter || template.availableToAll || template.creatorIds.includes(creatorFilter))
  const pages = [
    { id: "overview" as const, label: "Overview", icon: <UsersRound size={13}/> },
    { id: "creators" as const, label: "Creators", icon: <UserIcon size={13}/>, count: context.creators.length },
    { id: "templates" as const, label: "Templates", icon: <FileText size={13}/>, count: templates.length },
    { id: "offers" as const, label: "Campaigns & PRs", icon: <DollarSign size={13}/>, count: offers.length },
    { id: "inbox" as const, label: "Inbox", icon: <InboxIcon size={13}/>, count: inboxItems.length },
  ]
  return <div className="mx-auto flex w-full max-w-[1450px] flex-col gap-4 p-4 sm:p-6">
    <section className="rounded-2xl border border-[#e8e1f5] bg-gradient-to-r from-[#fbf9ff] to-[#fff8fc] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><UsersRound size={16} className="text-[#6b57ae]"/><h3 className="text-sm font-bold text-[#2f2b54]">Talent Manager workspace</h3><Badge text={context.status.toUpperCase()} tone={context.status === "active" ? "green" : "gray"}/></div><p className="mt-1 text-[10px] text-[#64748b]">Talent operation data is separate from the manager’s personal Creator account.</p></div>
      <label className="flex flex-col gap-1 text-[9px] font-bold uppercase tracking-wide text-[#98a2b3]">Creator filter<select value={creatorFilter} onChange={event => setCreatorFilter(event.target.value)} className="h-9 min-w-[200px] rounded-xl border border-[#e6e8ec] bg-white px-3 text-[10px] font-bold normal-case tracking-normal text-[#514a68]"><option value="">All managed creators</option>{context.creators.map(creator => <option key={creator.id} value={creator.id}>{creator.name}</option>)}</select></label></div>
    </section>
    <nav aria-label="Talent Manager admin sections" className="flex gap-1 overflow-x-auto rounded-xl border border-[#e8eaf0] bg-[#f8f9fb] p-1">{pages.map(item => <button key={item.id} type="button" onClick={() => setPage(item.id)} aria-current={page === item.id ? "page" : undefined} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[10px] font-bold transition ${page === item.id ? "bg-white text-[#514392] shadow-sm" : "text-[#7c8494] hover:bg-white/70 hover:text-[#2f2b54]"}`}>{item.icon}{item.label}{item.count != null && <span className="rounded-full bg-[#f0eaff] px-1.5 py-0.5 text-[8px] text-[#5e51a8]">{item.count}</span>}</button>)}</nav>
    {page === "overview" && <section><div className="mb-2"><Label>Manager overview</Label></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Metric label="Talent emails sent" value={context.emails.sentByManager}/><Metric label="Talent emails received" value={context.emails.received}/><Metric label="Talent conversations" value={context.emails.conversations}/><Metric label="Managed creators" value={context.creators.length}/></div><div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">{["pending", "approved", "declined", "expired"].map(key => <Metric key={key} label={`Offers ${key}`} value={offers.filter(offer => offer.status === key).length}/>)}</div><div className="mt-4 flex items-center justify-between"><Label>Latest Talent emails</Label><button type="button" onClick={() => setPage("inbox")} className="text-[10px] font-bold text-[#6b57ae]">Open inbox</button></div><div className="mt-2 divide-y divide-[#f0f2f6] rounded-xl border border-[#e6e8ec] bg-white">{inboxItems.slice(0, 5).map(item => <button key={item.id} type="button" disabled={!item.conversationId} onClick={() => item.conversationId && onOpenConversation(item.conversationId)} className="grid w-full gap-1 px-3 py-2 text-left hover:bg-[#faf9fd] sm:grid-cols-[1fr_1.4fr_auto]"><span className="truncate text-[10px] font-bold text-[#2f2b54]">{item.brandName || item.subject || "Talent email"} · {item.creatorName}</span><span className="truncate text-[10px] text-[#64748b]">{item.direction === "outbound" ? `To ${item.recipient}` : `From ${item.from || item.recipient}`} · {item.subject || "(no subject)"}</span><span className="text-[9px] text-[#98a2b3]">{fmt(item.sentAt || "")}</span></button>)}{!inboxItems.length && <p className="p-3 text-[10px] text-[#98a2b3]">No Talent emails found.</p>}</div></section>}
    {page === "creators" && <section><div className="mb-2 flex items-center justify-between"><Label>Managed creators</Label><span className="text-[10px] text-[#98a2b3]">{context.creators.length} linked accounts</span></div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{context.creators.map(creator => { const activity = context.creatorActivity.find(row => row.creatorId === creator.id); return <button key={creator.id} type="button" onClick={() => setCreatorFilter(current => current === creator.id ? "" : creator.id)} className={`rounded-2xl border p-3 text-left ${creatorFilter === creator.id ? "border-[#b6a7e0] bg-[#f7f3ff]" : "border-[#e6e8ec] bg-white hover:border-[#d8d0ea]"}`}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate text-xs font-bold text-[#2f2b54]">{creator.name}</div><div className="mt-1 truncate text-[10px] text-[#64748b]">{creator.email}</div><div className="mt-1 text-[9px] text-[#98a2b3]">Linked {fmt(creator.linkedAt || "")}</div></div><Badge text={creator.status.toUpperCase()} tone={creator.status === "active" ? "green" : "gray"}/></div><div className="mt-3 grid grid-cols-3 gap-1"><Metric label="Sent" value={activity?.emailsSent || 0}/><Metric label="Templates" value={activity?.templates || 0}/><Metric label="Offers" value={activity?.offers || 0}/></div></button> })}</div>{!context.creators.length && <p className="text-xs text-[#98a2b3]">No Talent creators are linked to this manager.</p>}</section>}
    {page === "templates" && <AdminTalentTemplatesPanel templates={templates} managerView/>}
    {page === "offers" && <AdminTalentOffersPanel offers={offers} creators={context.creators} onEdit={onEditOffer}/>}
    {page === "inbox" && <section><div className="mb-2 flex items-center justify-between"><Label>Talent inbox</Label><span className="text-[10px] text-[#98a2b3]">{inboxItems.length} messages · latest 100 available</span></div><div className="max-h-[560px] overflow-y-auto rounded-2xl border border-[#e6e8ec] bg-white">{inboxItems.map(item => <button key={item.id} type="button" disabled={!item.conversationId} onClick={() => item.conversationId && onOpenConversation(item.conversationId)} className="grid w-full gap-1 border-b border-[#f0f2f6] px-3 py-2.5 text-left last:border-b-0 hover:bg-[#faf9fd] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]"><div className="min-w-0"><div className="truncate text-[10px] font-bold text-[#2f2b54]">{item.brandName || item.subject || "Talent email"}</div><div className="truncate text-[9px] text-[#64748b]">{item.creatorName}</div></div><div className="min-w-0"><div className="truncate text-[10px] text-[#514a68]">{item.direction === "outbound" ? `To ${item.recipient}` : `From ${item.from || item.recipient}`}</div><div className="truncate text-[9px] text-[#98a2b3]">{item.subject || "(no subject)"}</div></div><div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end"><StatusBadge status={item.status}/><span className="text-[9px] text-[#98a2b3]">{fmt(item.sentAt || "")}</span></div></button>)}{!inboxItems.length && <p className="p-4 text-center text-xs text-[#98a2b3]">No Talent inbox messages found.</p>}</div></section>}
  </div>
}

function AdminTalentTemplatesPanel({ templates, managerView = false }: { templates: Array<{ id: string; name: string; type: string; subject: string; body: string; attachments: Array<{ filename: string; contentType: string }>; availableToAll?: boolean; creatorIds?: string[]; updatedAt: string | null }>; managerView?: boolean }) {
  return <section className="mt-4 border-t border-[#f0f2f6] pt-3"><div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#98a2b3]">{managerView ? "Talent templates by creator access" : "Templates assigned to this creator"}</div>{templates.length ? <div className="grid gap-2 lg:grid-cols-2">{templates.map((template) => <article key={template.id} className="min-w-0 rounded-xl border border-[#eee9f5] bg-[#fcfbff] p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate text-[11px] font-bold text-[#2f2b54]">{template.name}</div><div className="mt-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#8173b4]">{template.type.replaceAll("_", " ")}{managerView ? template.availableToAll ? " · all creators" : ` · ${template.creatorIds?.length || 0} assigned` : ""}</div></div><span className="shrink-0 text-[9px] text-[#98a2b3]">{fmt(template.updatedAt || "")}</span></div>{template.subject && <div className="mt-2 truncate text-[10px] font-semibold text-[#514a68]">Subject: {template.subject}</div>}<div className="mt-1 max-h-20 overflow-y-auto whitespace-pre-wrap break-words text-[10px] leading-4 text-[#64748b]">{template.body || "(Empty template)"}</div>{template.attachments.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{template.attachments.map((file, index) => <span key={`${file.filename}:${index}`} className="rounded-full bg-white px-2 py-0.5 text-[9px] text-[#64748b]">{file.filename}</span>)}</div>}</article>)}</div> : <p className="text-[10px] text-[#98a2b3]">No Talent templates are linked.</p>}</section>
}

function AdminTalentOffersPanel({ offers, creators, onEdit }: { offers: AdminTalentOffer[]; creators: Array<{ id: string; name: string; email: string }>; onEdit: (offer: AdminTalentOffer) => void }) {
  const nameById = new Map(creators.map((creator) => [creator.id, creator.name]))
  return <section><div className="mb-2 flex items-center justify-between gap-3"><Label>Campaigns & PRs</Label><span className="text-[10px] text-[#98a2b3]">{offers.length} records · newest first</span></div>{offers.length ? <div className="flex flex-col gap-2">{offers.map((offer) => <article key={offer.id} className="rounded-2xl border border-[#e6e8ec] bg-white p-3"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><div className="truncate text-xs font-bold text-[#2f2b54]">{offer.title}</div><Badge text={offer.status.toUpperCase()} tone={offer.status === "approved" ? "green" : offer.status === "pending" ? "amber" : offer.status === "declined" ? "gray" : "purple"} /><Badge text={offer.kind === "paid" ? "PAID CAMPAIGN" : "PR / PRODUCT"} tone="purple" /></div><div className="mt-1 text-[10px] text-[#64748b]">{offer.brandName}{creators.length ? ` · ${nameById.get(offer.creatorId) || "Creator"}` : ""} · created {fmt(offer.createdAt || "")}</div><p className="mt-2 line-clamp-3 whitespace-pre-wrap text-[10px] leading-4 text-[#514a68]">{offer.briefing}</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[9px] text-[#817a95]"><span>Creator receives: {offer.creatorNetAmount == null ? "Product / PR" : `${offer.currency} ${offer.creatorNetAmount.toFixed(2)}`}</span><span>Response due: {fmt(offer.responseDueAt || "")}</span><span>Delivery: {fmt(offer.expectedDeliveryAt || "")}</span>{offer.payoutStatus === "paid" && <span className="font-bold text-emerald-700">Paid {fmt(offer.paidAt || "")}</span>}</div></div><button type="button" onClick={() => onEdit(offer)} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#e5def7] px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-[#f5f0ff]"><Pencil size={12}/>Edit</button></div><details className="mt-3 border-t border-[#f0f2f6] pt-2"><summary className="cursor-pointer text-[10px] font-bold text-[#6f6aa1]">Activity history ({offer.events.length})</summary><div className="mt-2 flex flex-col gap-1.5">{offer.events.map((event) => <div key={event.id} className="grid gap-1 rounded-lg bg-[#fafbfc] px-2.5 py-2 text-[9px] sm:grid-cols-[130px_1fr_auto]"><span className="font-bold capitalize text-[#514a68]">{event.action.replaceAll("_", " ")}</span><span className="text-[#64748b]">{event.actorName} · {event.actorType}{event.note ? ` · ${event.note}` : ""}{event.changes.length ? ` · changed: ${event.changes.join(", ")}` : ""}</span><span className="text-[#98a2b3]">{event.at ? new Date(event.at).toLocaleString() : "—"}</span></div>)}</div></details></article>)}</div> : <div className="rounded-xl border border-dashed border-[#e6e8ec] p-4 text-center text-[11px] text-[#98a2b3]">No campaigns or PRs linked to this account.</div>}</section>
}

function AdminTalentOfferEditor({ offer, saving, onClose, onSave }: { offer: AdminTalentOffer; saving: boolean; onClose: () => void; onSave: (update: Partial<AdminTalentOffer>) => void }) {
  const [draft, setDraft] = useState(() => ({ ...offer, responseDueAt: offer.responseDueAt?.slice(0, 16) || "", expectedDeliveryAt: offer.expectedDeliveryAt?.slice(0, 16) || "", shippedAt: offer.shippedAt?.slice(0, 16) || "" }))
  const update = (key: string, value: string | number | null) => setDraft((current) => ({ ...current, [key]: value }))
  const input = (key: "brandName" | "title" | "shippingCarrier" | "trackingNumber" | "trackingUrl", label: string) => <label className="text-[10px] font-bold text-[#64748b]">{label}<input value={draft[key]} onChange={(event) => update(key, event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2.5 text-xs font-normal text-[#2f2b54] outline-none focus:border-[#8b7bc0]" /></label>
  const area = (key: "briefing" | "deliverables" | "deliveryNotes" | "creatorDecisionNote", label: string) => <label className="text-[10px] font-bold text-[#64748b]">{label}<textarea rows={3} value={draft[key]} onChange={(event) => update(key, event.target.value)} className="mt-1 w-full rounded-xl border border-[#e6e8ec] p-2.5 text-xs font-normal text-[#2f2b54] outline-none focus:border-[#8b7bc0]" /></label>
  return <Portal><div className="fixed inset-0 z-[1120] flex items-center justify-center bg-black/55 p-3 sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose() }}><form onSubmit={(event) => { event.preventDefault(); onSave({ kind: draft.kind, brandName: draft.brandName, title: draft.title, briefing: draft.briefing, deliverables: draft.deliverables, grossAmount: draft.kind === "paid" ? Number(draft.grossAmount || 0) : null, currency: draft.currency, status: draft.status, payoutStatus: draft.payoutStatus, responseDueAt: draft.responseDueAt || null, expectedDeliveryAt: draft.expectedDeliveryAt || null, shippingCarrier: draft.shippingCarrier, trackingNumber: draft.trackingNumber, trackingUrl: draft.trackingUrl, shippedAt: draft.shippedAt || null, deliveryNotes: draft.deliveryNotes, creatorDecisionNote: draft.creatorDecisionNote }) }} className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><header className="flex items-center justify-between border-b border-[#e6e8ec] px-4 py-3"><div><h3 className="text-sm font-bold text-[#2f2b54]">Edit Talent offer</h3><p className="mt-0.5 text-[10px] text-[#64748b]">Changes are recorded in the activity log.</p></div><button type="button" onClick={onClose} disabled={saving} className="grid h-8 w-8 place-items-center rounded-full text-[#64748b] hover:bg-[#f0f2f6]"><X size={16}/></button></header><div className="grid gap-3 overflow-y-auto p-4 sm:grid-cols-2">{input("brandName", "Brand")}{input("title", "Offer title")}<label className="text-[10px] font-bold text-[#64748b]">Offer type<select value={draft.kind} onChange={(event) => update("kind", event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2 text-xs text-[#2f2b54]"><option value="paid">Paid campaign</option><option value="pr">PR / product</option></select></label><label className="text-[10px] font-bold text-[#64748b]">Status<select value={draft.status} onChange={(event) => update("status", event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2 text-xs text-[#2f2b54]">{["pending", "approved", "declined", "cancelled", "expired"].map((status) => <option key={status}>{status}</option>)}</select></label>{draft.kind === "paid" && <><label className="text-[10px] font-bold text-[#64748b]">Brand payment<input type="number" min="0" step="0.01" value={draft.grossAmount ?? ""} onChange={(event) => update("grossAmount", event.target.value === "" ? null : Number(event.target.value))} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2.5 text-xs text-[#2f2b54]" /></label><label className="text-[10px] font-bold text-[#64748b]">Currency<select value={draft.currency} onChange={(event) => update("currency", event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2 text-xs text-[#2f2b54]">{["USD", "EUR", "GBP", "BRL"].map((currency) => <option key={currency}>{currency}</option>)}</select></label></>}<label className="text-[10px] font-bold text-[#64748b]">Response due<input type="datetime-local" value={draft.responseDueAt} onChange={(event) => update("responseDueAt", event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2.5 text-xs text-[#2f2b54]" /></label><label className="text-[10px] font-bold text-[#64748b]">Expected delivery<input type="datetime-local" value={draft.expectedDeliveryAt} onChange={(event) => update("expectedDeliveryAt", event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2.5 text-xs text-[#2f2b54]" /></label>{area("briefing", "Brief")}{area("deliverables", "Deliverables")}{input("shippingCarrier", "Shipping carrier")}{input("trackingNumber", "Tracking number")}{input("trackingUrl", "Tracking link")}<label className="text-[10px] font-bold text-[#64748b]">Shipped date<input type="datetime-local" value={draft.shippedAt} onChange={(event) => update("shippedAt", event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2.5 text-xs text-[#2f2b54]" /></label>{area("deliveryNotes", "Delivery notes")}{area("creatorDecisionNote", "Decision note")}{draft.kind === "paid" && <label className="text-[10px] font-bold text-[#64748b]">Payout status<select value={draft.payoutStatus} onChange={(event) => update("payoutStatus", event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e6e8ec] px-2 text-xs text-[#2f2b54]"><option value="unpaid">Pending payment</option><option value="paid">Paid</option></select></label>}</div><footer className="flex justify-end gap-2 border-t border-[#e6e8ec] px-4 py-3"><button type="button" onClick={onClose} disabled={saving} className="h-9 rounded-full px-4 text-xs font-semibold text-[#64748b] hover:bg-[#f8f9fb]">Cancel</button><button type="submit" disabled={saving} className="h-9 rounded-full bg-[#5e51a8] px-4 text-xs font-bold text-white disabled:opacity-50">{saving ? "Saving…" : "Save changes"}</button></footer></form></div></Portal>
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
          <p className="mt-1 text-xs text-[#64748b]">Each code is globally unique. Add another labeled code for a promotion; existing codes and past referrals stay attached to this creator.</p>
        </div>
        {affiliate.enabled && (
          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(150px,1fr)_minmax(130px,0.8fr)_auto_auto]">
            <input value={newSupportCode} onChange={event => setNewSupportCode(event.target.value.toUpperCase())} placeholder="Custom code (e.g. TIAGO-BLACK)" className="h-9 min-w-0 rounded-xl border border-[#e6e8ec] px-3 text-xs uppercase outline-none focus:border-[#8175c6]" />
            <input value={newSupportCodeLabel} onChange={event => setNewSupportCodeLabel(event.target.value)} placeholder="Source label (optional)" maxLength={50} className="h-9 min-w-0 rounded-xl border border-[#e6e8ec] px-3 text-xs outline-none focus:border-[#8175c6]" />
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

function AdminCreatorAiContextPanel({ context, loading, error, onMemoryUpdate }: {
  context: AdminCreatorMemoryContext | null
  loading: boolean
  error: string | null
  onMemoryUpdate: (memoryId: string, body: { action: "forget" | "restore" | "update"; value?: string }) => Promise<void>
}) {
  const [savingId, setSavingId] = useState<string | null>(null)
  const [expandedConversation, setExpandedConversation] = useState<string | null>(null)
  async function update(memoryId: string, body: { action: "forget" | "restore" | "update"; value?: string }) {
    setSavingId(memoryId)
    try { await onMemoryUpdate(memoryId, body) }
    catch (cause: any) { window.alert(cause?.message || "Could not update memory item.") }
    finally { setSavingId(null) }
  }
  if (loading) return <div className="flex items-center justify-center gap-2 py-16 text-xs text-[#77718f]"><Loader2 size={16} className="animate-spin" /> Loading creator AI context…</div>
  if (error) return <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">{error}</div>
  if (!context) return <p className="py-10 text-center text-xs text-[#77718f]">AI context has not been loaded.</p>
  const platform = context.platform
  const failures = context.executions.filter(item => item.status === "failed")
  const dateTime = (value?: string | null) => value ? new Date(value).toLocaleString() : "—"
  return <div className="space-y-5">
    <section className="rounded-2xl border border-[#e6e1ef] bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-sm font-extrabold text-[#2f2b54]">Platform data</h3><p className="mt-0.5 text-[10px] text-[#77718f]">Account facts already stored by WeCollab. These are the source of truth over remembered notes.</p></div><span className="rounded-full bg-[#f4f1f8] px-2.5 py-1 text-[9px] font-bold text-[#66558f]">{platform.account.plan}</span></div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{[
        ["Creator", platform.account.name], ["Username", platform.account.username || "—"], ["Email", platform.account.email], ["Niche", platform.creatorProfile.niche || "—"], ["Content style", platform.creatorProfile.contentStyle || "—"], ["Languages", (platform.creatorProfile.languages || []).join(", ") || "—"], ["Location", [platform.creatorProfile.city, platform.creatorProfile.country].filter(Boolean).join(", ") || "—"], ["Saved addresses", String(platform.addressCount)],
      ].map(([label, value]) => <div key={label} className="rounded-xl bg-[#faf9fc] p-2.5"><div className="text-[9px] font-bold uppercase tracking-wide text-[#9690a4]">{label}</div><div className="mt-1 break-words text-[11px] font-semibold text-[#514786]">{String(value || "—")}</div></div>)}</div>
      <div className="mt-3 flex flex-wrap gap-2">{Object.entries(platform.socialAccounts || {}).map(([name, account]: [string, any]) => <span key={name} className="rounded-full border border-[#e8e3f0] px-2.5 py-1 text-[9px] font-semibold text-[#66558f]">{name}: {account?.connected ? `@${String(account.handle || "").replace(/^@/, "")}` : "not connected"}</span>)}</div>
    </section>

    <section className="rounded-2xl border border-[#e6e1ef] bg-white p-4">
      <div className="mb-3 flex items-center justify-between"><div><h3 className="text-sm font-extrabold text-[#2f2b54]">Creator memory</h3><p className="mt-0.5 text-[10px] text-[#77718f]">Durable facts shared in chat, with source and update history.</p></div><span className="rounded-full bg-[#f4f1f8] px-2.5 py-1 text-[9px] font-bold text-[#66558f]">{context.memory.filter(item => item.status === "active").length} active</span></div>
      {context.memory.length === 0 ? <p className="rounded-xl bg-[#faf9fc] p-4 text-xs text-[#77718f]">No creator memory has been saved yet.</p> : <div className="space-y-2">{context.memory.map(item => <article key={item.id} className={`rounded-xl border p-3 ${item.status === "active" ? "border-[#e8e3f0] bg-[#fcfbfe]" : "border-slate-200 bg-slate-50 opacity-70"}`}>
        <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><code className="text-[10px] font-bold text-[#66558f]">{item.key}</code><span className="rounded-full bg-white px-2 py-0.5 text-[8px] font-semibold text-[#817a92]">{item.category.replaceAll("_", " ")}</span><span className={`rounded-full px-2 py-0.5 text-[8px] font-bold ${item.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{item.status}</span></div><p className="mt-1.5 text-xs leading-5 text-[#39344e]">{item.value}</p></div><div className="flex shrink-0 gap-1.5"><button disabled={savingId === item.id} onClick={() => { const value = window.prompt("Correct this memory item", item.value); if (value?.trim() && value.trim() !== item.value) void update(item.id, { action: "update", value: value.trim() }) }} className="rounded-lg border border-[#e6e1ef] bg-white px-2.5 py-1.5 text-[9px] font-bold text-[#66558f] disabled:opacity-50">Edit</button><button disabled={savingId === item.id} onClick={() => void update(item.id, { action: item.status === "active" ? "forget" : "restore" })} className="rounded-lg border border-[#e6e1ef] bg-white px-2.5 py-1.5 text-[9px] font-bold text-[#66558f] disabled:opacity-50">{item.status === "active" ? "Forget" : "Restore"}</button></div></div>
        <div className="mt-2 text-[9px] text-[#9690a4]">Confidence {Math.round(item.confidence * 100)}% · Updated {dateTime(item.updatedAt)}{item.sourceConversationId && <> · <a className="text-[#66558f] underline" href={`#ai-chat-${item.sourceConversationId}`} onClick={() => setExpandedConversation(item.sourceConversationId)}>View source chat</a></>}</div>
        {!!item.revisions.length && <details className="mt-2"><summary className="cursor-pointer text-[9px] font-semibold text-[#66558f]">Previous values ({item.revisions.length})</summary><div className="mt-1 space-y-1">{item.revisions.map((revision, index) => <p key={`${revision.changedAt}-${index}`} className="text-[9px] text-[#77718f]">{dateTime(revision.changedAt)} · {revision.value}</p>)}</div></details>}
      </article>)}</div>}
      <div className="mt-3 border-t border-[#f0edf4] pt-3"><h4 className="text-[10px] font-extrabold text-[#514786]">Memory activity and errors</h4>{context.memoryEvents.length ? <div className="mt-2 space-y-1.5">{context.memoryEvents.map(event => <div key={event.id} className="flex flex-wrap items-center gap-x-2 text-[9px]"><span className={`rounded-full px-2 py-0.5 font-bold ${event.status === "failed" ? "bg-rose-50 text-rose-700" : event.status === "skipped" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>{event.status}</span><span className="font-semibold text-[#514786]">{event.action} · {event.key || "—"}</span><span className="text-[#77718f]">{event.detail}</span><span className="ml-auto text-[#9690a4]">{dateTime(event.createdAt)}</span></div>)}</div> : <p className="mt-1 text-[10px] text-[#9690a4]">No memory write events recorded.</p>}</div>
    </section>

    <section className="rounded-2xl border border-[#e6e1ef] bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-sm font-extrabold text-[#2f2b54]">Conversation history</h3><p className="mt-0.5 text-[10px] text-[#77718f]">Recent Manager, coordinator, specialist, and workflow chats.</p></div><span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${failures.length ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{failures.length} recent AI errors</span></div>
      {context.conversations.length === 0 ? <p className="text-xs text-[#77718f]">No AI chats yet.</p> : <div className="space-y-2">{context.conversations.map(conversation => <article id={`ai-chat-${conversation.id}`} key={conversation.id} className="rounded-xl border border-[#eeeaf4] bg-[#fcfbfe]">
        <button type="button" onClick={() => setExpandedConversation(expandedConversation === conversation.id ? null : conversation.id)} className="flex w-full items-center justify-between gap-3 p-3 text-left"><span className="min-w-0"><span className="block truncate text-[11px] font-bold text-[#514786]">{conversation.title || "Untitled chat"}</span><span className="mt-0.5 block text-[9px] text-[#9690a4]">{conversation.collabId || "Hub"} · {dateTime(conversation.updatedAt)} · {conversation.messages.length} recent messages</span></span><ChevronDown size={14} className={`shrink-0 text-[#817a92] transition ${expandedConversation === conversation.id ? "rotate-180" : ""}`} /></button>
        {expandedConversation === conversation.id && <div className="max-h-[420px] space-y-2 overflow-y-auto border-t border-[#eeeaf4] p-3">
          {conversation.hubTaskMemory && <section className="rounded-xl border border-[#e8e3f0] bg-white p-3"><div className="flex flex-wrap items-center gap-2"><span className="text-[9px] font-extrabold uppercase tracking-wide text-[#66558f]">Hub task memory</span><span className="rounded-full bg-[#f4f1f8] px-2 py-0.5 text-[8px] font-bold text-[#66558f]">{conversation.hubTaskMemory.status.replaceAll("_", " ")}</span><span className="text-[8px] text-[#9690a4]">{conversation.hubTaskMemory.domain} · {dateTime(conversation.hubTaskMemory.updatedAt)}</span></div><p className="mt-1.5 text-[10px] font-bold text-[#514786]">{conversation.hubTaskMemory.objective}</p>{conversation.hubTaskMemory.decisions.length > 0 && <div className="mt-2 space-y-1">{conversation.hubTaskMemory.decisions.map((item, index) => <p key={`${item.key}-${index}`} className="text-[9px] text-[#625b73]"><span className="font-bold">{item.key.replaceAll("_", " ")}:</span> {item.value}</p>)}</div>}{conversation.hubTaskMemory.openQuestions.length > 0 && <div className="mt-2 space-y-1">{conversation.hubTaskMemory.openQuestions.map((item, index) => <p key={`${item.key}-${index}`} className="text-[9px] text-amber-800"><span className="font-bold">Still needed:</span> {item.question}</p>)}</div>}{conversation.hubTaskMemory.nextStep && <p className="mt-2 text-[9px] text-[#77718f]"><span className="font-bold">Next:</span> {conversation.hubTaskMemory.nextStep}</p>}</section>}
          {conversation.messages.map(message => <div key={message.id} className={`max-w-[90%] rounded-xl p-2.5 text-[10px] leading-relaxed ${message.role === "user" ? "ml-auto bg-[#f0ebf8] text-[#403561]" : "bg-white text-[#514786]"}`}><div className="mb-1 flex justify-between gap-3 text-[8px] text-[#9690a4]"><span className="font-bold uppercase">{message.role}</span><span>{dateTime(message.createdAt)}{message.model ? ` · ${message.model}` : ""}</span></div><div className="whitespace-pre-wrap break-words">{message.content}</div></div>)}
        </div>}
      </article>)}</div>}
      <details className="mt-4"><summary className="cursor-pointer text-[10px] font-extrabold text-[#514786]">Recent AI executions ({context.executions.length})</summary><div className="mt-2 space-y-1.5">{context.executions.map(execution => <div key={execution.id} className={`rounded-lg p-2.5 text-[9px] ${execution.status === "failed" ? "bg-rose-50 text-rose-800" : "bg-[#faf9fc] text-[#625b73]"}`}><div className="flex flex-wrap justify-between gap-2"><span className="font-bold">{execution.status} · {execution.intent || execution.automationId || execution.trigger}</span><span>{dateTime(execution.createdAt)}</span></div>{execution.errorCode && <div className="mt-1 font-mono">Error: {execution.errorCode}</div>}{execution.requestSummary && <div className="mt-1">Request: {execution.requestSummary}</div>}{execution.resultSummary && <div className="mt-1">Result: {execution.resultSummary}</div>}</div>)}</div></details>
    </section>
  </div>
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

function Badge({ text, tone }: { text: string; tone: "purple" | "gold" | "amber" | "green" | "gray" }) {
  const cls = tone === "gold"
    ? "bg-gradient-to-r from-amber-400 to-pink-500 text-white"
    : tone === "amber"
      ? "bg-amber-100 text-amber-700"
      : tone === "green"
        ? "bg-emerald-50 text-emerald-700"
        : tone === "gray"
          ? "bg-[#f0f2f6] text-[#64748b]"
      : "bg-[#2f2b54] text-white"
  return <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 ${cls}`}>{text}</span>
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-xl border border-[#eef0f3] bg-[#fafbfc] px-3 py-2"><div className="text-sm font-extrabold tabular-nums text-[#2f2b54]">{Number(value || 0).toLocaleString()}</div><div className="mt-0.5 text-[9px] font-semibold text-[#98a2b3]">{label}</div></div>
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
// Apply writes the gift immediately; it does not depend on the profile Save button.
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
  open, initialPlan, initialExpiresAt, applying, onCancel, onApply,
}: {
  open: boolean
  initialPlan: "free" | "pro" | "plus" | "max"
  initialExpiresAt: string | null
  applying: boolean
  onCancel: () => void
  onApply: (state: PlanModalState) => Promise<boolean>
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
            <h2 className="text-base font-bold text-[#2f2b54]">Gift plan</h2>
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
              disabled={applying}
              className="h-10 px-4 rounded-full text-sm font-bold text-[#64748b] hover:bg-[#f0f2f6]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => { await onApply({ plan, expiresAt }) }}
              disabled={applying || (durationMode === "custom" && !expiresAt)}
              className="h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {applying ? "Applying…" : "Apply Change"}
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
  activity, loading, window, onWindowChange, templates, compact = false, workspace = "creator",
}: {
  activity: AdminUserActivity | null
  loading: boolean
  window: AdminUserActivityWindow
  onWindowChange: (value: AdminUserActivityWindow) => void
  templates: number
  compact?: boolean
  workspace?: "creator" | "talent"
}) {
  const [expanded, setExpanded] = useState(false)
  const value = (key: keyof Pick<AdminUserActivity, "conversations" | "outbound" | "replies" | "followups" | "inbound" | "wecollab">) =>
    loading && !activity ? "…" : activity?.[key] ?? 0
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="text-[10px] uppercase tracking-wider font-bold text-[#64748b]">{workspace === "talent" ? "Talent inbox activity" : "Creator inbox activity"}</div>
        <div className="flex items-center gap-1.5">
          <select
            value={window}
            onChange={event => onWindowChange(event.target.value as AdminUserActivityWindow)}
            aria-label="Activity date range"
            className="h-8 rounded-lg border border-[#e6e8ec] bg-white px-2 text-[11px] font-semibold text-[#475569] outline-none focus:border-[#8b5cf6]"
          >
            <option value="24h">Last 24 hours</option>
            <option value="today">Today · New York</option>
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
          <StatPill icon={<MessageCircle size={12} />} label={workspace === "talent" ? "Talent threads" : "Conversations"} value={value("conversations")} />
          <StatPill icon={<Send size={12} />} label={workspace === "talent" ? "Talent sent" : "Sent"} value={value("outbound")} />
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
  if (event.eventType === "pwa_install") return event.details?.source === "appinstalled" ? "App installation detected" : "Opened WeCollably™ in app mode"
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
  icon, label, used, limit,
}: {
  icon: React.ReactNode
  label: string
  used: number
  limit: number | null
}) {
  const percent = limit && limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0
  return (
    <div className="flex min-h-[48px] min-w-0 flex-col justify-center rounded-lg border border-[#e8e4f5] bg-[#faf9ff] px-2 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">
        <span className="shrink-0 text-[#7563a8] [&>svg]:h-3 [&>svg]:w-3">{icon}</span><span className="truncate">{label}</span>
      </div>
      <div className="mt-0.5 flex items-baseline gap-1">
        <span className="text-xs font-extrabold text-[#2f2b54] tabular-nums">{used.toLocaleString()}</span>
        <span className="text-[9px] text-[#8790a0]">/ {limit === null ? "∞" : limit.toLocaleString()}</span>
      </div>
      {limit !== null && <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-[#e9e6f2]"><div className="h-full rounded-full bg-gradient-to-r from-[#f2bb56] via-[#ed8c84] to-[#7663cf] transition-[width]" style={{ width: `${percent}%` }} /></div>}
    </div>
  )
}

function EmailAddonBalanceCard({ balance }: { balance: number }) {
  return (
    <div className="flex min-h-[48px] min-w-0 flex-col justify-center rounded-lg border border-[#e8e4f5] bg-[#faf9ff] px-2 py-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-[#64748b]">
        <span className="shrink-0 text-[#7563a8]"><MailPlus size={12} /></span>
        <span className="truncate">Extra emails</span>
      </div>
      <div className="mt-0.5 flex items-baseline gap-1">
        <span className="text-xs font-extrabold text-[#2f2b54] tabular-nums">{balance.toLocaleString()}</span>
        <span className="text-[9px] text-[#64748b]">available</span>
      </div>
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
        <UsageRow label={`Open signals (${openRate}%)`} value={stats.opened} />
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
  const imageOnlySignature = t.type === "signature" && !preview && /<img\b/i.test(t.body || "")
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
        {t.signatureKey && (
          <code className="w-fit max-w-full break-all rounded-md bg-emerald-50 px-2 py-1 text-[10px] text-emerald-700">
            {`{{signature_${t.signatureKey}}}`}
          </code>
        )}
        {t.title && (
          <p className="text-[11px] text-[#64748b] truncate w-full">
            <span className="font-semibold">Subject:</span> {t.title}
          </p>
        )}
        {t.type === "signature" && t.signatureKey && (
          <code className="w-fit max-w-full truncate rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">
            {`{{signature_${t.signatureKey}}}`}
          </code>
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
          {preview || (imageOnlySignature ? "Image-based signature" : "(empty)")}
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

function AdminAiCreditsPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getAdminUserAiCredits>> | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [reason, setReason] = useState("")
  const [amount, setAmount] = useState("50")
  const [limit, setLimit] = useState("450")
  const [expiresAt, setExpiresAt] = useState("")
  const [error, setError] = useState("")
  const reload = async () => {
    setLoading(true)
    try { setData(await getAdminUserAiCredits(userId)); setError("") }
    catch (err: any) { setError(err?.message || "Could not load AI usage") }
    finally { setLoading(false) }
  }
  useEffect(() => { void reload() }, [userId])
  const apply = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!reason.trim()) { setError("An audit reason is required."); return }
    setSaving(true)
    try {
      await updateAdminUserAiCredits(userId, { action, reason: reason.trim(), ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}), ...extra } as any)
      setReason("")
      await reload()
    } catch (err: any) { setError(err?.message || "Could not update AI credits") }
    finally { setSaving(false) }
  }
  const credits = data?.credits
  return <section className="space-y-4">
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4">
      <div className="flex items-start justify-between gap-4">
        <div><h3 className="text-sm font-extrabold text-[#2f2b54]">AI Usage &amp; Credits</h3><p className="mt-1 text-xs text-[#64748b]">Provider cost is recorded in fractional credits. Plan feature permissions remain independent.</p></div>
        <button type="button" onClick={() => void reload()} className="rounded-lg p-2 text-[#64748b] hover:bg-[#f6f3fa]" aria-label="Refresh AI usage"><RefreshCw size={14}/></button>
      </div>
      {loading ? <p className="mt-4 text-xs text-[#64748b]">Loading usage…</p> : credits && <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <QuotaCard icon={<Sparkles size={13}/>} label="Allowance" used={credits.used} limit={credits.limit}/>
        <div className="rounded-xl border border-[#eeeaf4] bg-[#faf9fc] p-3"><div className="text-[10px] font-bold uppercase text-[#89839a]">Available</div><div className="mt-1 text-sm font-extrabold tabular-nums text-[#2f2b54]">{credits.remaining.toFixed(2)}</div><div className="text-[10px] text-[#89839a]">reserved {credits.reserved?.toFixed(2) || "0.00"}</div></div>
        <div className="rounded-xl border border-[#eeeaf4] bg-[#faf9fc] p-3"><div className="text-[10px] font-bold uppercase text-[#89839a]">Provider cost</div><div className="mt-1 text-sm font-extrabold tabular-nums text-[#2f2b54]">${(credits.used / 100).toFixed(4)}</div></div>
        <div className="rounded-xl border border-[#eeeaf4] bg-[#faf9fc] p-3"><div className="text-[10px] font-bold uppercase text-[#89839a]">Next renewal</div><div className="mt-1 text-sm font-extrabold text-[#2f2b54]">{fmt(credits.resetAt)}</div><div className="text-[10px] text-[#89839a]">{credits.suspended ? "AI suspended" : "AI access active"}</div></div>
      </div>}
      <div className="mt-4 grid gap-2 md:grid-cols-2">
        <label className="text-[10px] font-bold text-[#64748b]">Audit reason<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="mt-1 h-9 w-full rounded-lg border border-[#e6e8ec] px-3 text-xs text-[#2f2b54]" placeholder="Why is this adjustment needed?" /></label>
        <label className="text-[10px] font-bold text-[#64748b]">Override expiration (optional)<input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-[#e6e8ec] px-3 text-xs text-[#2f2b54]" /></label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input aria-label="Credits to grant" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-9 w-24 rounded-lg border border-[#e6e8ec] px-2 text-xs" />
        <button disabled={saving} onClick={() => void apply("grant", { amount: Number(amount) })} className="h-9 rounded-lg bg-[#5e51a8] px-3 text-xs font-bold text-white disabled:opacity-50">Grant credits</button>
        <input aria-label="Monthly credit limit" type="number" min="0" step="1" value={limit} onChange={(e) => setLimit(e.target.value)} className="h-9 w-24 rounded-lg border border-[#e6e8ec] px-2 text-xs" />
        <button disabled={saving} onClick={() => void apply("set_limit", { monthlyLimit: Number(limit) })} className="h-9 rounded-lg border border-[#ddd7ea] px-3 text-xs font-bold text-[#514477] disabled:opacity-50">Set monthly limit</button>
        <button disabled={saving} onClick={() => void apply(credits?.suspended ? "restore_access" : "suspend")} className="h-9 rounded-lg border border-[#ddd7ea] px-3 text-xs font-bold text-[#514477] disabled:opacity-50">{credits?.suspended ? "Restore AI access" : "Suspend AI access"}</button>
        <button disabled={saving} onClick={() => void apply("restore")} className="h-9 rounded-lg border border-[#ddd7ea] px-3 text-xs font-bold text-[#514477] disabled:opacity-50">Restore available balance</button>
        <button disabled={saving} onClick={() => void apply("remove_overrides")} className="h-9 rounded-lg border border-[#ddd7ea] px-3 text-xs font-bold text-[#514477] disabled:opacity-50">Remove overrides</button>
      </div>
      {error && <p role="alert" className="mt-3 text-xs font-semibold text-red-600">{error}</p>}
    </div>
    {!!data?.byCategory?.length && <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4"><h4 className="mb-3 text-xs font-extrabold uppercase tracking-wide text-[#5e51a8]">Usage by category, provider and model</h4><div className="space-y-2">{data.byCategory.slice(0, 12).map((row, index) => <div key={index} className="flex justify-between gap-3 text-xs"><span className="truncate text-[#4b4564]">{row._id.category} · {row._id.provider || "unknown"} · {row._id.model || "unknown"}</span><span className="shrink-0 font-bold tabular-nums text-[#2f2b54]">${(row.costMicroUsd / 1_000_000).toFixed(6)} · {row.events} calls</span></div>)}</div></div>}
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4"><h4 className="mb-3 text-xs font-extrabold uppercase tracking-wide text-[#5e51a8]">Recent credit events</h4>{!data?.events.length ? <p className="text-xs text-[#89839a]">No cost-based events have been recorded for this cycle.</p> : <div className="space-y-2">{data.events.slice(0, 15).map((event, index) => <div key={String(event._id || index)} className="flex justify-between gap-3 border-b border-[#f2eff6] pb-2 text-xs"><span className="min-w-0 truncate text-[#4b4564]">{event.category} · {event.kind} · {event.status}{event.userAttributed === false ? " · platform cost, not charged" : ""}{event.model ? ` · ${event.model}` : ""}{event.failureCode ? ` · ${event.failureCode}` : ""}</span><span className="shrink-0 tabular-nums text-[#64748b]">${(Number(event.actualCostMicroUsd || event.estimatedCostMicroUsd || 0) / 1_000_000).toFixed(6)}</span></div>)}</div>}</div>
  </section>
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
