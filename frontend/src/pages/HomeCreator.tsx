import { useEffect, useMemo, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { Mail, Lightbulb, Inbox as InboxIcon, ArrowRight, AlertTriangle, Sparkles, Copy, Check, AtSign, Tag, CalendarDays, Gift, Briefcase, Smartphone, Download, BellRing, X, Share, Plus, MoreHorizontal, Lock, Infinity } from "lucide-react"
import UpgradePlan from "../components/UpgradePlan"
import EmailQuotaAddonCard from "../components/EmailQuotaAddonCard"
import { BrandWordmark } from "../components/BrandIdentity"
import { authClient } from "../lib/authClient"
import { apiFetch, fetchCurrentUser, getUserPushSettings, saveUserPushSubscription, getUserNotificationPopupStatus, recordSystemPopupEvent, listConversations, listInboxCategories, getCreatorPlannerSummary, toPublicUrl, hasFollowups, hasAiWriting, type ConversationListItem, type InboxCategory, type PlanName, type PlanFeatures, type CreatorPlannerSummary, type SystemPopupAction, type UserPushSettings } from "../lib/api"
import BrandPreview from "../components/BrandPreview"
import BrandPopup from "../components/BrandPopup"
import SuggestBrandModal from "../components/SuggestBrandModal"
import Portal from "../components/Portal"
import { usePwaInstall } from "../components/PwaInstallProvider"
import HomeCollabMessage from "../components/HomeCollabMessage"
import CreatorPlannerHomeSummary from "../components/CreatorPlannerHomeSummary"

import type { Brand as ApiBrand } from "../lib/api"
import { recommendFeaturedBrand } from "../lib/brand-reco"
import { gradientFromString, initialOf } from "../lib/brandAvatar"
import { formatAiCreditsUsage } from "../lib/aiCreditsPresentation"

const CATEGORY_ICON_COMPONENTS: Record<InboxCategory["icon"], typeof Tag> = {
  tag: Tag,
  calendar: CalendarDays,
  gift: Gift,
  briefcase: Briefcase,
}

function CategoryMarker({ category }: { category?: InboxCategory }) {
  if (!category) return null
  const Icon = CATEGORY_ICON_COMPONENTS[category.icon] || Tag
  return <span title={category.name} aria-label={category.name} className="shrink-0"><Icon size={14} style={{ color: category.color }} /></span>
}

// ---------------- helpers: fixa a brand por DIA (America/New_York) ----------------
function todayInTZ(tz: string) {
  const d = new Date()
  const y = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric" }).format(d) // 2025
  const m = new Intl.DateTimeFormat("en-CA", { timeZone: tz, month: "2-digit" }).format(d) // 10
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, day: "2-digit" }).format(d)  // 16
  return `${y}-${m}-${day}`
}
function dailyKey(userId?: string | null, ymd?: string) {
  const uid = userId || "anon"
  const day = ymd || todayInTZ("America/New_York")
  return `featuredBrand.daily:${uid}:${day}`
}
// ----------------------------------------------------------------------------------

// detecta desktop (lg: 1024px)
function useIsDesktop(breakpoint = 1024) {
  const getMatch = () =>
    typeof window !== "undefined"
      ? window.matchMedia(`(min-width: ${breakpoint}px)`).matches
      : true // em SSR assume desktop para evitar piscadas

  const [isDesktop, setIsDesktop] = useState<boolean>(getMatch)

  useEffect(() => {
    if (typeof window === "undefined") return
    const mq = window.matchMedia(`(min-width: ${breakpoint}px)`)
    const onChange = () => setIsDesktop(mq.matches)
    if (mq.addEventListener) mq.addEventListener("change", onChange)
    else mq.addListener(onChange)
    onChange()
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", onChange)
      else mq.removeListener(onChange)
    }
  }, [breakpoint])

  return isDesktop
}

type UserInfo = {
  id: string
  email?: string
  firstName?: string
  username?: string  // local-part do email da plataforma: <username>@wecollably.com
  emailVerified?: boolean
  plan: PlanName
  planFeatures?: PlanFeatures
  totalEmailsSent: number
  monthEmailsSent: number
  emailsPerMonthLimit: number
  emailQuotaUnlimited?: boolean
  totalFollowupEmailsSent: number
  monthFollowupsSent: number
  followupSettings?: { monthlyLimit: number | null }
  aiCredits?: { limit: number; used: number; reserved?: number; remaining: number; suspended?: boolean; monthKey: string; resetAt?: string }
  quotaResetAt?: string
  emailQuotaAddons?: { remaining: number }
}

function mapHomeUser(u: any): UserInfo {
  return {
    id: u.id,
    email: u.email,
    firstName: u.firstName,
    username: u.username,
    emailVerified: !!u.emailVerified,
    plan: ((u.plan as PlanName) || "free"),
    planFeatures: u.planFeatures,
    totalEmailsSent: u.totalEmailsSent ?? 0,
    monthEmailsSent: u.monthEmailsSent ?? 0,
    emailsPerMonthLimit: u.emailsPerMonthLimit ?? 0,
    emailQuotaUnlimited: u.emailQuotaUnlimited === true,
    totalFollowupEmailsSent: u.totalFollowupEmailsSent ?? 0,
    monthFollowupsSent: u.monthFollowupsSent ?? 0,
    followupSettings: {
      monthlyLimit: typeof u?.followupSettings?.monthlyLimit === "number"
        ? u.followupSettings.monthlyLimit
        : null,
    },
    aiCredits: u?.aiCredits ? {
      limit: Number(u.aiCredits.limit ?? 0),
      used: Number(u.aiCredits.used ?? 0),
      reserved: Number(u.aiCredits.reserved ?? 0),
      remaining: Number(u.aiCredits.remaining ?? 0),
      suspended: u.aiCredits.suspended === true,
      monthKey: String(u.aiCredits.monthKey ?? ""),
      resetAt: u.aiCredits.resetAt ? String(u.aiCredits.resetAt) : undefined,
    } : undefined,
    quotaResetAt: u?.quotaResetAt ? String(u.quotaResetAt) : undefined,
    emailQuotaAddons: { remaining: Math.max(0, Number(u?.emailQuotaAddons?.remaining || 0)) },
  }
}

async function refreshMeToLocal() {
  const res = await apiFetch(`${import.meta.env.VITE_API_URL}/user/me`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    globalLoading: false,
    timeoutMs: 15_000,
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok && data?.user) {
    localStorage.setItem("user", JSON.stringify(data.user))
  }
}

export default function Home() {
  const location = useLocation()
  const navigate = useNavigate()
  const [user, setUser] = useState<UserInfo | null>(null)
  const [showUpgrade, setShowUpgrade] = useState(false)
  const [upgradeDefaultPlan, setUpgradeDefaultPlan] = useState<"pro" | "plus" | "max">("plus")
  const [pendingCheckoutPlan, setPendingCheckoutPlan] = useState<"pro" | "plus" | "max" | null>(null)
  const [conversations, setConversations] = useState<ConversationListItem[]>([])
  const [inboxCategories, setInboxCategories] = useState<InboxCategory[]>([])
  const [totalUnread, setTotalUnread] = useState(0)
  const [convLoading, setConvLoading] = useState(true)
  const [plannerSummary, setPlannerSummary] = useState<CreatorPlannerSummary | null>(null)
  const categoriesById = useMemo(() => new Map(inboxCategories.map(category => [category.id, category])), [inboxCategories])

  useEffect(() => {
    if (!user?.planFeatures?.creatorPlanner) {
      setPlannerSummary(null)
      return
    }
    let active = true
    void getCreatorPlannerSummary().then((summary) => { if (active) setPlannerSummary(summary) }).catch(() => { if (active) setPlannerSummary(null) })
    return () => { active = false }
  }, [user?.id, user?.planFeatures?.creatorPlanner])

  useEffect(() => {
    const requested = new URLSearchParams(location.search).get("checkoutPlan")
      || (location.state as { openPlanCheckout?: unknown } | null)?.openPlanCheckout
    if (requested !== "pro" && requested !== "plus" && requested !== "max") return
    setPendingCheckoutPlan(requested)
    navigate(`${location.pathname}${location.hash}`, { replace: true, state: null })
  }, [location.hash, location.pathname, location.search, location.state, navigate])

  useEffect(() => {
    if (!pendingCheckoutPlan || !user) return
    const initialPlan = pendingCheckoutPlan === user.plan
      ? (pendingCheckoutPlan === "max" ? "plus" : "max")
      : pendingCheckoutPlan
    setUpgradeDefaultPlan(initialPlan)
    setShowUpgrade(true)
    setPendingCheckoutPlan(null)
  }, [pendingCheckoutPlan, user])

  function openUpgrade(defaultPlan: "pro" | "plus" | "max" = "plus") {
    setUpgradeDefaultPlan(defaultPlan)
    setShowUpgrade(true)
  }

  // destaque de brand
  const [featuredBrand, setFeaturedBrand] = useState<ApiBrand | null>(null)
  const [brandErr, setBrandErr] = useState<string | null>(null)
  const [brandLoading, setBrandLoading] = useState(false)

  // --- popup state (igual da página Brands) ---
  const [selectedBrand, setSelectedBrand] = useState<ApiBrand | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const isDesktop = useIsDesktop() // mantém mesma lógica desktop/mobile
  const [suggestOpen, setSuggestOpen] = useState(false)

  // ===== Email verification banner =====
  const [verifyState, setVerifyState] = useState<"idle" | "sending" | "sent" | "error">("idle")
  async function handleResendVerification() {
    if (!user?.email || verifyState === "sending") return
    setVerifyState("sending")
    try {
      const { error } = await authClient.sendVerificationEmail({
        email: user.email,
        callbackURL: `${window.location.origin}/HomeCreator`,
      })
      setVerifyState(error ? "error" : "sent")
    } catch {
      setVerifyState("error")
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const fromCheckout = params.get("fromCheckout") === "1"
    const fromEmailAddon = params.get("emailAddon") === "1"
    if (!fromCheckout && !fromEmailAddon) return

    async function syncAfterCheckout() {
      try {
        const me = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
        if (me) {
          localStorage.setItem("user", JSON.stringify(me))
          setUser?.(me)
        }
      } finally {
        // remove o query param para não repetir
        const newUrl = window.location.pathname + window.location.hash
        window.history.replaceState({}, "", newUrl)
      }
    }

    syncAfterCheckout()
  }, [location.search, setUser])

  // carregar usuário (localStorage / retorno stripe)
  useEffect(() => {
    let alive = true
    const fromStripe = sessionStorage.getItem("awaitStripeReturn") === "1"
    const load = async () => {
      let u: any = null
      const readCachedUser = () => {
        try {
          const raw = localStorage.getItem("user")
          return raw ? JSON.parse(raw) : null
        } catch {
          return null
        }
      }

      u = readCachedUser()
      // Renderiza o cache já na primeira abertura; a atualização de rede não
      // deve deixar a Home vazia enquanto a sessão termina de sincronizar.
      if (alive && u) setUser(mapHomeUser(u))

      if (fromStripe) {
        await new Promise((r) => setTimeout(r, 600))
        try {
          await refreshMeToLocal()
        } catch {
          // O retorno do checkout não deve prender a Home se a API estiver lenta.
        } finally {
          sessionStorage.removeItem("awaitStripeReturn")
        }
        u = readCachedUser() || u
        if (alive && u) setUser(mapHomeUser(u))
      }

      // Atualiza sessão e quotas sem cobrir a interface com o loader global.
      try {
        const fresh = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
        if (fresh) {
          u = fresh
          localStorage.setItem("user", JSON.stringify(fresh))
        }
      } catch {
        // Mantém o usuário cacheado para a Home continuar utilizável offline/lenta.
      }

      if (alive && u) setUser(mapHomeUser(u))
    }
    void load()
    return () => { alive = false }
  }, [])

  // Um grant manual pode ser alterado enquanto a Home está aberta em outra aba.
  // Atualiza as quotas quando a pessoa retorna à janela, sem exigir reload.
  useEffect(() => {
    let alive = true
    let inFlight = false
    const syncUser = async () => {
      if (!alive || inFlight || document.visibilityState === "hidden") return
      inFlight = true
      try {
        const fresh = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
        if (!alive || !fresh) return
        localStorage.setItem("user", JSON.stringify(fresh))
        setUser(mapHomeUser(fresh))
      } catch {
        // Mantém os dados atuais se a atualização ao voltar à aba falhar.
      } finally {
        inFlight = false
      }
    }
    window.addEventListener("focus", syncUser)
    document.addEventListener("visibilitychange", syncUser)
    return () => {
      alive = false
      window.removeEventListener("focus", syncUser)
      document.removeEventListener("visibilitychange", syncUser)
    }
  }, [])

  // Fetch conversations recentes pra Recent Replies
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setConvLoading(true)
        const data = await listConversations({ limit: 10, globalLoading: false })
        if (!alive) return
        // Filtra archived (mantém open/replied) e ordena: unread primeiro, depois data.
        // Mostra 6 — cada linha estica pra preencher a altura disponível do card.
        const items = data.items
          .filter(c => c.status !== "archived")
          .sort((a, b) => {
            if ((b.unreadCount || 0) !== (a.unreadCount || 0)) return (b.unreadCount || 0) - (a.unreadCount || 0)
            return +new Date(b.lastMessageAt) - +new Date(a.lastMessageAt)
          })
          .slice(0, 6)
        setConversations(items)
        setTotalUnread(data.totalUnread || 0)
      } catch {
        if (alive) { setConversations([]); setTotalUnread(0) }
      } finally {
        if (alive) setConvLoading(false)
      }
    })()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    listInboxCategories({ globalLoading: false })
      .then(result => { if (alive) setInboxCategories(result.categories) })
      .catch(() => { if (alive) setInboxCategories([]) })
    return () => { alive = false }
  }, [])

  // recomendação de brand (fixa por dia em America/New_York)
  useEffect(() => {
    let cancelled = false

    const run = async () => {
      if (!user) return
      setBrandLoading(true)
      setBrandErr(null)

      try {
        const ymd = todayInTZ("America/New_York")
        const key = dailyKey(user.id, ymd)
        const storedId = localStorage.getItem(key)

        if (storedId) {
          // já temos a brand do dia → busca e usa
          try {
            const { getBrand } = await import("../lib/api")
            const b = await getBrand(storedId, { globalLoading: false })
            if (!cancelled) setFeaturedBrand(b)
            return
          } catch {
            // if it fails (brand removed, etc.), recalc and overwrite
          }
        }

        // não havia brand do dia → calcula, salva e usa
        const res = await recommendFeaturedBrand({ id: user.id, firstName: user.firstName })
        if (cancelled) return

        if (res?.brand?._id) {
          setFeaturedBrand(res.brand)
          localStorage.setItem(key, res.brand._id) // fixa para o dia
        } else {
          setFeaturedBrand(null)
          setBrandErr("No brands found")
        }
      } catch (e: any) {
        if (!cancelled) {
          setFeaturedBrand(null)
          setBrandErr(e?.message || "Failed to load brand")
        }
      } finally {
        if (!cancelled) setBrandLoading(false)
      }
    }

    run()
    return () => { cancelled = true }
  }, [user?.id, user?.firstName])

  // ======= POPUP handlers (mesma experiência da página Brands) =======
  function handleReadMore(brand: ApiBrand) {
    setSelectedBrand(brand)
    setDetailsOpen(true)
    setContactOpen(false)
  }

  function handleContact(brand: ApiBrand) {
    // Sempre abre só o contact (o BrandPopup renderiza uma view por vez).
    // Antes setávamos detailsOpen=true no desktop, mas o popup só mostra contact
    // por precedência — resultado era "ao fechar o X aparecia o details por trás".
    setSelectedBrand(brand)
    setDetailsOpen(false)
    setContactOpen(true)
  }

  function closeDetails() {
    setDetailsOpen(false)
    if (!contactOpen) setSelectedBrand(null)
  }
  function closeContact() {
    setContactOpen(false)
    if (!detailsOpen) setSelectedBrand(null)
  }
  function closeAll() {
    setDetailsOpen(false)
    setContactOpen(false)
    setSelectedBrand(null)
  }
  // ================================================================

  const {
    emailUsed,
    emailLimit,
    emailPct,
    fuUsed,
    fuLimit,
    aiCreditsLimit,
    aiCreditsUsed,
    aiCreditsPct,
    resetLabel,
  } = useMemo(() => {
    const emailUsed = user?.monthEmailsSent ?? 0
    const emailLimit = user?.emailsPerMonthLimit ?? 0
    const emailPct = emailLimit ? (emailUsed / emailLimit) * 100 : 0

    const fuUsed = user?.monthFollowupsSent ?? 0
    const fuLimit =
      typeof user?.followupSettings?.monthlyLimit === "number"
        ? user.followupSettings!.monthlyLimit!
        : null
    const aiCreditsUsed      = user?.aiCredits?.used      ?? 0
    const aiCreditsLimit     = typeof user?.aiCredits?.limit === "number" ? user.aiCredits.limit : 0
    const aiCreditsPct       = aiCreditsLimit ? (aiCreditsUsed / aiCreditsLimit) * 100 : 0

    // Reset hint: Pro = "Apr 15" (dia do billing); Free = "the 1st"
    const resetLabel = (() => {
      if (hasFollowups(user?.planFeatures) && user?.quotaResetAt) {
        return new Date(user.quotaResetAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
      }
      return "the 1st"
    })()

    return {
      emailUsed, emailLimit, emailPct,
      fuUsed, fuLimit,
      aiCreditsLimit, aiCreditsUsed, aiCreditsPct,
      resetLabel,
    }
  }, [user])

  // Saudação contextual baseada na hora local
  const greeting = useMemo(() => {
    const h = new Date().getHours()
    if (h < 12) return "Good morning"
    if (h < 18) return "Good afternoon"
    return "Good evening"
  }, [])

  const subtitle = totalUnread > 0
    ? `You have ${totalUnread} unread ${totalUnread === 1 ? "reply" : "replies"} waiting.`
    : "All caught up — time to discover new brands."

  function formatRelative(iso: string): string {
    const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
    if (m < 1) return "now"
    if (m < 60) return `${m}m`
    const h = Math.floor(m / 60)
    if (h < 24) return `${h}h`
    const d = Math.floor(h / 24)
    if (d < 7) return `${d}d`
    return new Date(iso).toLocaleDateString()
  }



  return (
    <div className="flex flex-col gap-6 my-10 px-4 lg:px-10">
      {/* POPUP global */}
      <BrandPopup
        brand={selectedBrand}
        detailsOpen={detailsOpen}
        contactOpen={contactOpen}
        onCloseDetails={closeDetails}
        onCloseContact={closeContact}
        onOpenContact={() => {
          setContactOpen(true)
          if (!isDesktop) setDetailsOpen(false)
        }}
        onDismissAll={closeAll}
      />
      <SuggestBrandModal open={suggestOpen} onClose={() => setSuggestOpen(false)} />
      {user && <NotificationNudge userId={user.id} />}

      {/* ===== Verify email banner ===== */}
      {user && !user.emailVerified && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle size={18} />
            </div>
            <div>
              <p className="text-sm font-bold text-[#2f2b54]">Verify your email</p>
              <p className="text-xs text-[#64748b] mt-0.5">
                We sent a verification link to <span className="font-semibold text-[#2f2b54]">{user.email}</span>. Check your inbox (and spam) to confirm your account.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResendVerification}
            disabled={verifyState === "sending" || verifyState === "sent"}
            className="self-start sm:self-auto whitespace-nowrap inline-flex items-center gap-2 rounded-full bg-[#2f2b54] hover:bg-[#3b3768] disabled:opacity-50 text-white text-xs font-bold px-4 h-[36px] transition"
          >
            <Mail size={14} />
            {verifyState === "sending" ? "Sending…"
              : verifyState === "sent" ? "Email sent ✓"
              : verifyState === "error" ? "Try again"
              : "Resend email"}
          </button>
        </div>
      )}

      {/* ===== Header — greeting + unread ===== */}
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-[#2f2b54]">
            {greeting}{user?.firstName ? `, ${user.firstName}` : ""} 👋
          </h1>
          <p className="text-sm text-[#64748b] mt-1">{subtitle}</p>
        </div>
        {user && (user.plan === "max" || (import.meta.env.DEV && user.email?.toLowerCase() === "demo@wecollably.com")) && <HomeCollabMessage
          userId={user.id}
          previewDemo={import.meta.env.DEV && user.email?.toLowerCase() === "demo@wecollably.com"}
        />}
      </div>

      {plannerSummary && user?.planFeatures?.creatorPlanner && <CreatorPlannerHomeSummary summary={plannerSummary} />}

      {/* ===== Quotas — logo abaixo da saudação: é o "como estou hoje"
            que enquadra tudo que vem depois.
            A grade e a linha de renovação vivem no MESMO container: como
            filhas diretas do flex gap-6 da página, a nota ganhava 24px de
            cada lado e virava um vão. ===== */}
      {user && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <StatTile
            icon={<Mail size={14} />}
            label="Emails"
            labelSubtitle={user.emailQuotaUnlimited ? "Talent access · unlimited sends" : `Monthly plan · renews ${user.plan !== "free" ? resetLabel : "the 1st"}`}
            value={emailLimit ? `${Math.min(emailUsed, emailLimit)} / ${emailLimit}` : String(emailUsed)}
            pct={emailLimit ? Math.min(100, emailPct) : null}
            warn={emailLimit && emailUsed < emailLimit ? (emailPct >= 95 ? "danger" : emailPct >= 80 ? "warn" : null) : null}
            extraContent={(
              <EmailQuotaAddonCard
                balance={user.emailQuotaAddons?.remaining ?? 0}
                followupUsed={fuUsed}
                followupLimit={fuLimit}
                followupsAvailable={hasFollowups(user.planFeatures)}
              />
            )}
          />
          {hasAiWriting(user.planFeatures) ? (
            <StatTile
              icon={<Sparkles size={14} />}
              label="Credits"
              value={formatAiCreditsUsage(aiCreditsUsed, aiCreditsLimit)}
              pct={aiCreditsLimit ? aiCreditsPct : null}
              warn={aiCreditsLimit ? (aiCreditsPct >= 95 ? "danger" : aiCreditsPct >= 80 ? "warn" : null) : null}
              extraContent={(
                <div className="mt-1 grid grid-cols-2 gap-3 border-t border-[#eef0f4] pt-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-[9px] font-bold text-[#98a2b3]">AI writing</div>
                    <div className="mt-0.5 truncate text-[10px] font-extrabold text-[#514477]">Included</div>
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[9px] font-bold text-[#98a2b3]">Manager chat</div>
                    <div className="mt-0.5 truncate text-[10px] font-extrabold text-[#514477]">Max plan</div>
                  </div>
                </div>
              )}
            />
          ) : (
            <button type="button" onClick={() => openUpgrade("plus")} className="group relative min-h-[132px] rounded-2xl border border-[#e6e2ef] bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#c9bde0] hover:shadow-md">
              <div className="flex items-center gap-2 text-[#71678e]"><Lock size={14} /><span className="text-[10px] font-bold uppercase tracking-wider">AI writing</span><span className="ml-auto rounded-full bg-[#f2edff] px-2 py-0.5 text-[9px] font-extrabold uppercase text-[#5e51a8]">Plus</span></div>
              <div className="mt-4 text-lg font-extrabold text-[#2f2b54]">Unlock AI assistance</div>
              <div className="mt-1 text-[11px] text-[#77718f]">AI writing and monthly credits start on Plus.</div>
              <div className="mt-3 inline-flex items-center gap-1 text-[10px] font-bold text-[#5e51a8]">Compare plans <ArrowRight size={11} /></div>
            </button>
          )}
          <Link
            to="/brands"
            aria-label="Explore brands on WeCollably"
            className="group relative isolate flex h-full min-h-[148px] flex-col justify-between overflow-hidden rounded-2xl border border-white/20 bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_30%,#bf2d99_70%,#e87428_100%)] bg-[length:180%_180%] p-4 text-white shadow-lg shadow-[#5e51a8]/15 transition duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-[#5e51a8]/25 animate-[plan-shimmer_8s_ease-in-out_infinite] motion-reduce:animate-none"
          >
            <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 -z-10 h-44 w-44 rounded-full border border-white/20 bg-white/10 blur-2xl" />
            <span aria-hidden="true" className="pointer-events-none absolute bottom-[-56px] left-1/3 -z-10 h-32 w-32 rounded-full border border-white/15 bg-[#f3bf3f]/20 blur-2xl" />
            <div className="relative flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
                <Sparkles size={12} /> <BrandWordmark trademarkColor="#f3bf3f" />
              </span>
              <span className="text-[9px] font-extrabold uppercase tracking-[0.15em] text-white/75">Creator spotlight</span>
            </div>
            <div className="relative mt-3">
              <h2 className="max-w-xs text-[15px] font-extrabold leading-snug text-white">Your next brand partnership starts here</h2>
              <p className="mt-1.5 max-w-sm text-[11px] leading-relaxed text-white/80">Discover brands, find the right contact, and manage every conversation in one inbox.</p>
            </div>
            <span className="relative mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[10px] font-extrabold text-[#514477] shadow-sm transition group-hover:gap-2.5">
              Explore brands <ArrowRight size={12} />
            </span>
          </Link>
        </div>
      )}

      {/* ===== Recently received (2/3) + Featured Brand (1/3) ===== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recently received — altura travada na do BrandPreview (420px) +
            o título da coluna ao lado (~36px) pra não estourar a grid. */}
        <section className="lg:col-span-2 lg:h-[456px] flex flex-col rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <div className="flex items-center gap-2">
              <InboxIcon size={16} className="text-[#2f2b54]" />
              <h2 className="text-sm font-bold text-[#2f2b54]">Recently received</h2>
              {totalUnread > 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#2f2b54] text-white">
                  {totalUnread}
                </span>
              )}
            </div>
            <Link to="/inbox" className="text-xs font-semibold text-[#6f6aa1] hover:underline flex items-center gap-1">
              View all <ArrowRight size={12} />
            </Link>
          </div>

          {convLoading ? (
            <div className="px-5 py-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 animate-pulse">
                  <div className="w-9 h-9 rounded-full bg-gray-100" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-1/3 bg-gray-100 rounded" />
                    <div className="h-3 w-2/3 bg-gray-100 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <div className="flex flex-col items-center text-center px-5 py-12 gap-2">
              <div className="w-12 h-12 rounded-full bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
                <InboxIcon size={22} />
              </div>
              <p className="text-sm font-semibold text-[#2f2b54]">No conversations yet</p>
              <p className="text-xs text-[#64748b]">Start by contacting a brand from the Brands page.</p>
              <Link to="/brands" className="mt-2 text-xs font-bold text-[#2f2b54] hover:underline flex items-center gap-1">
                Browse brands <ArrowRight size={12} />
              </Link>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col divide-y divide-[#e6e8ec]">
              {conversations.map(c => (
                <Link
                  key={c.id}
                  to={`/inbox?conv=${c.id}`}
                  className="py-2.5 lg:py-0 lg:flex-1 lg:min-h-0 flex items-center gap-2.5 px-4 sm:px-5 hover:bg-[#f8f9fb] transition"
                >
                  <div className="relative h-7 w-7 shrink-0">
                    <div
                      className={`flex h-full w-full items-center justify-center overflow-hidden rounded-full ${
                        c.brandImageUrl
                          ? "bg-gray-200"
                          : `bg-gradient-to-br ${gradientFromString(c.brandName)}`
                      }`}
                    >
                      {c.brandImageUrl ? (
                        <img src={toPublicUrl(c.brandImageUrl)} alt={c.brandName} loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-[10px] font-bold text-white">{initialOf(c.brandName)}</span>
                      )}
                    </div>
                    {c.unreadCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] px-1 text-[9px] font-bold tabular-nums text-white shadow ring-2 ring-white">{c.unreadCount}</span>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className={`min-w-0 flex-1 truncate text-[12px] ${c.unreadCount > 0 ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
                        {c.brandName}
                      </span>
                    </div>
                    <p className={`mt-0.5 truncate text-[12px] leading-tight ${c.unreadCount > 0 ? "font-semibold text-[#2f2b54]" : "font-medium text-[#475467]"}`}>{c.subject || <span className="italic font-normal text-[#98a2b3]">(no subject)</span>}</p>
                    <p className="mt-0.5 truncate text-[10px] leading-tight text-[#64748b]">{c.lastDirection === "outbound" ? "You: " : ""}{c.lastPreview || "No message preview"}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[10px] tabular-nums text-[#98a2b3]">{formatRelative(c.lastMessageAt)}</span>
                    {c.lastDirection === "inbound" && <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-[#bf2d99]"><InboxIcon size={10} />Received</span>}
                  </div>
                  <CategoryMarker category={c.categoryId ? categoriesById.get(c.categoryId) : undefined} />
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Featured Brand */}
        <section className="lg:col-span-1 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#2f2b54]">Featured for you</h2>
            <Link
              to="/brands"
              className="inline-flex h-9 items-center gap-2 rounded-full border border-[#ddd8ee] bg-[#f5f3fb] px-3.5 text-xs font-bold text-[#2f2b54] transition hover:border-[#bdb5df] hover:bg-[#ece9f7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6f6aa1]/40"
            >
              View all brands <ArrowRight size={14} />
            </Link>
          </div>

          {brandErr && (
            <div className="rounded-2xl border bg-white p-4 text-sm text-red-600">{brandErr}</div>
          )}

          {brandLoading && !brandErr && !featuredBrand && (
            <div className="rounded-2xl border bg-white p-4 h-[420px]">
              <div className="h-full bg-gray-100 rounded animate-pulse" />
            </div>
          )}

          {featuredBrand && (
            <BrandPreview
              brand={featuredBrand}
              onReadMore={() => handleReadMore(featuredBrand)}
              onContact={() => handleContact(featuredBrand)}
            />
          )}
        </section>
      </div>

      {/* ===== Endereço da plataforma — referência, não ação ===== */}
      {user && <PlatformEmailCard username={user.username} />}
      {user && <AppInstallCard />}

      {/* ===== Suggest brand — fica junto do bloco de brands, que é o
            contexto em que a pessoa sente falta de uma marca ===== */}
      <button
        onClick={() => setSuggestOpen(true)}
        className="group flex items-center justify-between gap-4 rounded-2xl border border-[#e6e8ec] bg-white px-5 py-3 hover:border-[#2f2b54]/40 transition"
      >
        <div className="flex items-center gap-3 text-left">
          <Lightbulb size={16} className="text-[#6f6aa1] shrink-0" />
          <div>
            <div className="text-sm font-bold text-[#2f2b54]">Know a brand we should add?</div>
            <div className="text-xs text-[#64748b]">Send a suggestion and we'll review it.</div>
          </div>
        </div>
        <span className="text-xs font-bold text-[#2f2b54] flex items-center gap-1 shrink-0">
          Suggest <ArrowRight size={12} className="transition-transform group-hover:translate-x-1" />
        </span>
      </button>

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
        defaultPlan={upgradeDefaultPlan}
        user={{
          plan: user?.plan,
          monthEmailsSent: user?.monthEmailsSent,
          emailsPerMonthLimit: user?.emailsPerMonthLimit,
        }}
      />
    </div>
  )
}

// ===== StatTile (inline) =====
function StatTile({
  icon, label, labelSubtitle, value, pct, hint, warn, unlimited, extraContent,
}: {
  icon: React.ReactNode
  label: string
  labelSubtitle?: string
  value: string
  pct?: number | null
  hint?: string
  warn?: "warn" | "danger" | null
  unlimited?: boolean
  extraContent?: React.ReactNode
}) {
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 flex flex-col gap-2">
      <div className="flex items-center gap-2 text-[#64748b]">
        {icon}
        <span className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">{label}</span>
        {labelSubtitle && <span className="ml-auto min-w-0 truncate text-right text-[9px] font-medium normal-case tracking-normal text-[#a2a9b6]">{labelSubtitle}</span>}
      </div>
      <div className="text-lg font-bold text-[#2f2b54] tabular-nums">{value}</div>
      {pct !== null && pct !== undefined && (
        <div className="h-1.5 w-full bg-[#f0f2f6] rounded-full overflow-hidden">
          <div
            className={`h-full ${
              warn === "danger" ? "bg-red-400" : warn === "warn" ? "bg-amber-400" : "bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1]"
            }`}
            style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
          />
        </div>
      )}
      {unlimited && (
        <div className="relative h-1.5 w-full" aria-label="Unlimited usage">
          <div className="absolute inset-y-0 left-0 right-5 rounded-full bg-gradient-to-r from-[#2f2b54]/15 via-[#8b6fc2]/45 to-[#e87428]/35" />
          <Infinity size={14} strokeWidth={2.5} className="absolute right-0 top-1/2 -translate-y-1/2 text-[#5e51a8]" />
        </div>
      )}
      {hint && <div className="text-[11px] text-[#98a2b3]">{hint}</div>}
      {extraContent}
    </div>
  )
}

// ===== App installation card =====
function AppInstallCard() {
  const { isInstalled, installAvailable, install } = usePwaInstall()
  const [helperOpen, setHelperOpen] = useState(false)
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)

  useEffect(() => {
    const openHelper = () => setHelperOpen(true)
    window.addEventListener("wecollably:open-install-helper", openHelper)
    return () => window.removeEventListener("wecollably:open-install-helper", openHelper)
  }, [])

  async function handleInstall() {
    if (!installAvailable) {
      setHelperOpen(true)
      return
    }
    const outcome = await install()
    if (outcome !== "accepted") setHelperOpen(true)
  }

  return (
    <section className="rounded-2xl border border-[#e6e8ec] bg-white px-5 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#fff1c2] via-[#ffe0c9] to-[#f5d9ef] text-[#7252a2]"><Smartphone size={16} /></span>
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-[#2f2b54]">Take <BrandWordmark /> with you</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748b]">Add WeCollably™ to your Home Screen for quick, app-like access. Push notifications can be enabled separately.</p>
          </div>
        </div>
        {isInstalled
          ? <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#e6e8ec] bg-[#fafbfc] px-3 text-[10px] font-bold text-[#5e51a8]"><Check size={12} /> App installed</span>
          : <button type="button" onClick={() => void handleInstall()} className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] px-3 text-[10px] font-bold text-white hover:opacity-90"><Download size={12} /> {ios ? "Show install steps" : "Add to Home Screen"}</button>}
      </div>
      {helperOpen && <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-[#19162b]/55 p-4 backdrop-blur-sm" onClick={() => setHelperOpen(false)}>
        <section role="dialog" aria-modal="true" aria-labelledby="install-helper-title" className="w-full max-w-md overflow-hidden rounded-3xl border border-white/70 bg-white shadow-[0_24px_90px_rgba(24,20,46,0.28)]" onClick={event => event.stopPropagation()}>
          <div className="h-1.5 bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7]" />
          <div className="p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <img src="/icons/wecollably-180-white.png" alt="" className="h-16 w-16 shrink-0 rounded-[20px] border border-[#ececf1] bg-white shadow-sm" />
              <div className="min-w-0 flex-1">
                <h2 id="install-helper-title" className="text-base font-bold text-[#2f2b54]">Install <BrandWordmark /></h2>
                <p className="mt-1 text-xs leading-relaxed text-[#64748b]">Keep your inbox one tap away with an app-like shortcut on your phone.</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => setHelperOpen(false)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#8790a0] hover:bg-[#f3f4f7]"><X size={16} /></button>
            </div>

            {ios ? <div className="mt-5 rounded-2xl border border-[#eeeaf7] bg-[#faf9fd] p-4">
              <p className="text-xs font-bold text-[#2f2b54]">On iPhone or iPad</p>
              <ol className="mt-3 space-y-3 text-xs leading-relaxed text-[#566174]">
                <li className="flex gap-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[#7252a2] shadow-sm"><Share size={13} /></span><span>Open this page in <strong>Safari</strong> and tap <strong>Share</strong>.</span></li>
                <li className="flex gap-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[#7252a2] shadow-sm"><Plus size={14} /></span><span>Choose <strong>Add to Home Screen</strong>.</span></li>
                <li className="flex gap-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[#7252a2] shadow-sm"><Check size={13} /></span><span>Turn on <strong>Open as Web App</strong> if it appears, then tap <strong>Add</strong>.</span></li>
              </ol>
              <p className="mt-3 pl-[34px] text-[10px] leading-relaxed text-[#8a91a0]">If you opened this in another browser, copy this page address and open it in Safari first.</p>
            </div> : <div className="mt-5 rounded-2xl border border-[#eeeaf7] bg-[#faf9fd] p-4">
              <p className="text-xs font-bold text-[#2f2b54]">On Android or desktop</p>
              <p className="mt-2 text-xs leading-relaxed text-[#566174]">Open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>. If your browser offers an Install button in the address bar, you can use that too.</p>
              <div className="mt-3 flex items-center gap-2 text-[10px] text-[#8a91a0]"><MoreHorizontal size={15} /> The wording depends on your browser.</div>
            </div>}

            <p className="mt-4 text-[10px] leading-relaxed text-[#8a91a0]">Adding the app shortcut does not turn notifications on automatically. You can enable push alerts separately in your account settings.</p>
            <button type="button" onClick={() => setHelperOpen(false)} className="mt-5 flex h-10 w-full items-center justify-center rounded-full bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] text-xs font-bold text-white hover:opacity-90">Got it</button>
          </div>
        </section>
      </div>}
    </section>
  )
}

type NotificationNudgeRecord = {
  visitDays: number
  lastVisitDay?: string
  lastAttemptDay?: string
  lastPromptAt?: number
  snoozedUntil?: number
  firstInstalledPrompted?: boolean
}

const PUSH_ACTIVATION_POPUP_KEY = "push_activation_nudge"
const PUSH_NUDGE_INTERVAL_MS = 2 * 24 * 60 * 60 * 1000

function base64UrlToBytes(value: string) {
  const padded = value + "=".repeat((4 - value.length % 4) % 4)
  const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

function newNotificationPopupDisplayId() {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID()
  } catch { /* use a local fallback */ }
  return `display-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`
}

function NotificationNudge({ userId }: { userId: string }) {
  const { isInstalled } = usePwaInstall()
  const [open, setOpen] = useState(false)
  const [displayId, setDisplayId] = useState("")
  const [pushSettings, setPushSettings] = useState<UserPushSettings | null>(null)
  const [activating, setActivating] = useState(false)
  const [activationMessage, setActivationMessage] = useState("")
  const saveRecord = (key: string, record: NotificationNudgeRecord) => {
    try { localStorage.setItem(key, JSON.stringify(record)) } catch { /* storage may be unavailable in private browsing */ }
  }

  useEffect(() => {
    let canceled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    const canEnablePushHere = typeof Notification !== "undefined" && "serviceWorker" in navigator && "PushManager" in window
    const canShowIosInstallHelp = ios && !isInstalled
    if ((!canEnablePushHere && !canShowIosInstallHelp) || (typeof Notification !== "undefined" && Notification.permission === "denied")) return

    const storageKey = `wecollably.push-nudge.${userId}`
    const today = new Date().toISOString().slice(0, 10)
    let record: NotificationNudgeRecord
    try {
      record = { visitDays: 0, ...(JSON.parse(localStorage.getItem(storageKey) || "{}") as Partial<NotificationNudgeRecord>) }
    } catch {
      record = { visitDays: 0 }
    }
    const firstInstalledPrompt = isInstalled && !record.firstInstalledPrompted
    record.visitDays = Number(record.visitDays || 0) + (record.lastVisitDay === today ? 0 : 1)
    record.lastVisitDay = today
    if (record.lastAttemptDay === today && !firstInstalledPrompt) {
      saveRecord(storageKey, record)
      return
    }
    record.lastAttemptDay = today
    saveRecord(storageKey, record)

    const now = Date.now()
    // Older versions snoozed the reminder for 14–30 days. Shorten that saved
    // cooldown to the new two-day interval as well as using it for future dismissals.
    if (record.lastPromptAt && record.snoozedUntil && record.snoozedUntil > record.lastPromptAt + PUSH_NUDGE_INTERVAL_MS) {
      record.snoozedUntil = record.lastPromptAt + PUSH_NUDGE_INTERVAL_MS
      saveRecord(storageKey, record)
    }
    if (!firstInstalledPrompt && (record.visitDays < 2 || (record.snoozedUntil || 0) > now || (record.lastPromptAt && now - record.lastPromptAt < PUSH_NUDGE_INTERVAL_MS))) return

    timer = setTimeout(() => {
      const currentDeviceSubscription = "serviceWorker" in navigator
        ? navigator.serviceWorker.getRegistration().then(registration => registration?.pushManager.getSubscription() || null).catch(() => null)
        : Promise.resolve(null)
      void Promise.all([getUserPushSettings(), getUserNotificationPopupStatus(), currentDeviceSubscription]).then(([settings, popupStatus, subscription]) => {
        if (canceled || !settings.configured || (settings.subscribed && subscription) || !popupStatus[PUSH_ACTIVATION_POPUP_KEY]) return
        setPushSettings(settings)
        record.lastPromptAt = Date.now()
        if (firstInstalledPrompt) record.firstInstalledPrompted = true
        saveRecord(storageKey, record)
        const nextDisplayId = newNotificationPopupDisplayId()
        setDisplayId(nextDisplayId)
        void recordSystemPopupEvent({ popupKey: PUSH_ACTIVATION_POPUP_KEY, displayId: nextDisplayId, action: "shown" }).catch(() => undefined)
        setOpen(true)
      }).catch(() => undefined)
    }, firstInstalledPrompt ? 1000 : 5500)

    return () => {
      canceled = true
      if (timer) clearTimeout(timer)
    }
  }, [userId, isInstalled])

  function snooze() {
    const storageKey = `wecollably.push-nudge.${userId}`
    let record: NotificationNudgeRecord
    try { record = { visitDays: 0, ...(JSON.parse(localStorage.getItem(storageKey) || "{}") as Partial<NotificationNudgeRecord>) } }
    catch { record = { visitDays: 0 } }
    record.snoozedUntil = Date.now() + PUSH_NUDGE_INTERVAL_MS
    saveRecord(storageKey, record)
    setOpen(false)
  }

  function trackAction(action: SystemPopupAction) {
    if (!displayId) return
    void recordSystemPopupEvent({ popupKey: PUSH_ACTIVATION_POPUP_KEY, displayId, action }).catch(() => undefined)
  }

  async function enablePushFromPopup() {
    trackAction("cta_click")
    setActivationMessage("")
    setActivating(true)
    try {
      if (!pushSettings?.configured || !pushSettings.publicKey) throw new Error("Push notifications are not configured yet.")
      if (typeof Notification === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error("This browser does not support app notifications.")
      }
      const permission = await Notification.requestPermission()
      if (permission !== "granted") {
        throw new Error(permission === "denied"
          ? "Notifications are blocked in browser settings. Allow them there, then try again."
          : "Notification permission was not granted.")
      }

      await navigator.serviceWorker.register("/service-worker.js")
      const registration = await navigator.serviceWorker.ready
      const existing = await registration.pushManager.getSubscription()
      const subscription = existing || await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(pushSettings.publicKey) as BufferSource,
      })
      await saveUserPushSubscription(subscription.toJSON())
      setOpen(false)
    } catch (error: any) {
      setActivationMessage(error?.message || "Could not enable notifications on this device.")
    } finally {
      setActivating(false)
    }
  }

  if (!open) return null
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  const needsInstall = ios && !isInstalled

  return <Portal><aside role="dialog" aria-label="WeCollably™ notifications" className="fixed bottom-[calc(5.25rem_+_env(safe-area-inset-bottom))] right-3 z-[300] w-[min(380px,calc(100vw_-_1.5rem))] overflow-hidden rounded-2xl border border-[#e9e3ff] bg-white shadow-[0_18px_60px_rgba(47,43,84,0.22)] lg:bottom-5 lg:right-5 lg:w-[min(380px,calc(100vw_-_2rem))]">
    <div className="h-1 bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7]" />
    <div className="p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#fff1c2] via-[#ffe0c9] to-[#f5d9ef] text-[#7252a2]"><BellRing size={16} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-xs font-bold text-[#2f2b54]">{needsInstall ? "Keep WeCollably™ close" : "Don't miss a brand reply"}</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-[#64748b]">{needsInstall ? "Add WeCollably™ to your Home Screen, then turn on alerts for brand replies and important plan updates." : "Get a notification when a brand replies, plus important plan updates. You can change alert choices in Settings."}</p>
        </div>
        <button type="button" onClick={() => { trackAction("close"); snooze() }} aria-label="Close notification reminder" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[#98a2b3] hover:bg-[#f0f2f6] hover:text-[#475569]"><X size={14} /></button>
      </div>
      {activationMessage && <p role="status" className="mt-3 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 text-[10px] leading-relaxed text-amber-800">{activationMessage}</p>}
      <div className="mt-3 flex items-center justify-between gap-3 pl-12">
        <button type="button" disabled={activating} onClick={() => { trackAction("not_now"); snooze() }} className="text-[10px] font-semibold text-[#98a2b3] hover:text-[#64748b] disabled:opacity-50">Not now</button>
        {needsInstall
          ? <button type="button" onClick={() => { trackAction("cta_click"); snooze(); window.dispatchEvent(new Event("wecollably:open-install-helper")) }} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] px-3 text-[10px] font-bold text-white hover:opacity-90">Show install steps<ArrowRight size={12} /></button>
          : <button type="button" disabled={activating} onClick={() => void enablePushFromPopup()} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] px-3 text-[10px] font-bold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-60">{activating ? "Enabling…" : "Enable notifications"}<ArrowRight size={12} /></button>}
      </div>
    </div>
  </aside></Portal>
}

// Mostra <username>@wecollably.com bem visível na home — esse é o endereço que
// o creator usa pra mandar (from) e onde brand replies chegam (inbox).
// User legado sem username vê fallback com CTA pra reivindicar um.
function PlatformEmailCard({ username }: { username?: string | null }) {
  const [copied, setCopied] = useState(false)
  // O domínio é fixo (MAIL_FROM_DOMAIN no backend). Hardcoded aqui pq é
  // marketing-grade — se um dia mudar, atualiza nos 2 lugares.
  const DOMAIN = "wecollably.com"
  const platformEmail = username ? `${username}@${DOMAIN}` : null

  async function copy() {
    if (!platformEmail) return
    try {
      await navigator.clipboard.writeText(platformEmail)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard pode falhar em http insecure / browser antigo */ }
  }

  if (!platformEmail) {
    // Estado vazio: user legado / signup novo sem username escolhido ainda
    return (
      <div className="rounded-2xl border border-dashed border-[#cbd5e1] bg-[#fafbfc] px-5 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
              <AtSign size={18} />
            </div>
            <div>
              <p className="text-sm font-bold text-[#2f2b54]">Pick your platform email</p>
              <p className="text-xs text-[#64748b] mt-0.5">
                Claim a username to get <span className="font-mono text-[#5e51a8]">@{DOMAIN}</span> — the address you'll send pitches from.
              </p>
            </div>
          </div>
          <Link
            to="/profile-influencer"
            className="self-start sm:self-auto whitespace-nowrap inline-flex items-center gap-1.5 rounded-full bg-[#5e51a8] hover:bg-[#4e4290] text-white text-xs font-bold px-4 h-[36px] transition"
          >
            Choose username <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-[#e9e3ff] bg-gradient-to-r from-[#f7f3ff] via-white to-[#fff1f8] px-5 py-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-full bg-white border border-[#e9e3ff] text-[#5e51a8] flex items-center justify-center shrink-0 shadow-sm">
          <AtSign size={18} />
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">
            Your platform email
          </p>
          <p className="text-sm sm:text-base font-bold text-[#2f2b54] font-mono truncate">
            {platformEmail}
          </p>
          <p className="text-[11px] text-[#64748b] mt-0.5">
            You send from here · brand replies land in your <Link to="/inbox" className="font-bold text-[#5e51a8] hover:underline">inbox</Link>.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={copy}
        aria-label="Copy email"
        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-full bg-white hover:bg-[#f7f3ff] border border-[#e9e3ff] text-[#5e51a8] text-xs font-bold px-4 h-[36px] transition whitespace-nowrap"
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
        {copied ? "Copied" : "Copy"}
      </button>
      </div>
    </div>
  )
}
