import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Mail, Repeat, Send, Lightbulb, Inbox as InboxIcon, ArrowRight, Crown, AlertTriangle, Sparkles, Copy, Check, AtSign } from "lucide-react"
import UpgradePlan from "../components/UpgradePlan"
import { authClient } from "../lib/authClient"
import { fetchCurrentUser, listConversations, toPublicUrl, hasFollowups, type ConversationListItem, type PlanName } from "../lib/api"
import AchievementBadges from "../components/AchievementBadges"
import BrandPreview from "../components/BrandPreview"
import BrandPopup from "../components/BrandPopup"
import SuggestBrandModal from "../components/SuggestBrandModal"

import type { Brand as ApiBrand } from "../lib/api"
import { recommendFeaturedBrand } from "../lib/brand-reco"
import { gradientFromString, initialOf } from "../lib/brandAvatar"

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
  totalEmailsSent: number
  monthEmailsSent: number
  emailsPerMonthLimit: number
  totalFollowupEmailsSent: number
  monthFollowupsSent: number
  followupSettings?: { monthlyLimit: number | null }
  aiCredits?: { limit: number; used: number; remaining: number; monthKey: string; resetAt?: string }
  quotaResetAt?: string
}

async function refreshMeToLocal() {
  const res = await fetch(`${import.meta.env.VITE_API_URL}/user/me`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok && data?.user) {
    localStorage.setItem("user", JSON.stringify(data.user))
  }
}

export default function Home() {
  const [user, setUser] = useState<UserInfo | null>(null)
  const [showUpgrade, setShowUpgrade] = useState(false)
  const [conversations, setConversations] = useState<ConversationListItem[]>([])
  const [totalUnread, setTotalUnread] = useState(0)
  const [convLoading, setConvLoading] = useState(true)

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
    if (!fromCheckout) return

    async function syncAfterCheckout() {
      try {
        const me = await fetchCurrentUser()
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
    const fromStripe = sessionStorage.getItem("awaitStripeReturn") === "1"
    const load = async () => {
      if (fromStripe) {
        await new Promise((r) => setTimeout(r, 600))
        await refreshMeToLocal()
        sessionStorage.removeItem("awaitStripeReturn")
      }
      // Cache do localStorage só pra render inicial rápido — sempre refaz o
      // fetch pra garantir campos novos (emailVerified, etc).
      let u: any = null
      const raw = localStorage.getItem("user")
      if (raw) {
        try { u = JSON.parse(raw) } catch {}
      }
      const fresh = await fetchCurrentUser()
      if (fresh) {
        u = fresh
        localStorage.setItem("user", JSON.stringify(fresh))
      }
      if (!u) return

      const normalized: UserInfo = {
        id: u.id,
        email: u.email,
        firstName: u.firstName,
        username: u.username,
        emailVerified: !!u.emailVerified,
        plan: ((u.plan as PlanName) || "free"),
        totalEmailsSent: u.totalEmailsSent ?? 0,
        monthEmailsSent: u.monthEmailsSent ?? 0,
        emailsPerMonthLimit: u.emailsPerMonthLimit ?? 0,
        totalFollowupEmailsSent: u.totalFollowupEmailsSent ?? 0,
        monthFollowupsSent: u.monthFollowupsSent ?? 0,
        followupSettings: {
          monthlyLimit:
            typeof u?.followupSettings?.monthlyLimit === "number"
              ? u.followupSettings.monthlyLimit
              : null,
        },
        aiCredits: u?.aiCredits ? {
          limit:     Number(u.aiCredits.limit     ?? 0),
          used:      Number(u.aiCredits.used      ?? 0),
          remaining: Number(u.aiCredits.remaining ?? 0),
          monthKey:  String(u.aiCredits.monthKey  ?? ""),
          resetAt:   u.aiCredits.resetAt ? String(u.aiCredits.resetAt) : undefined,
        } : undefined,
        quotaResetAt: u?.quotaResetAt ? String(u.quotaResetAt) : undefined,
      }
      setUser(normalized)
    }
    load()
  }, [])

  // Fetch conversations recentes pra Recent Replies
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setConvLoading(true)
        const data = await listConversations({ limit: 10 })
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
            const b = await getBrand(storedId)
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
    fuRemaining,
    fuPct,
    aiCreditsLimit,
    aiCreditsRemaining,
    aiCreditsPct,
    resetLabel,
  } = useMemo(() => {
    const emailUsed = user?.monthEmailsSent ?? 0
    const emailLimit = user?.emailsPerMonthLimit ?? 0
    const emailRemaining = emailLimit ? Math.max(0, emailLimit - emailUsed) : 0
    const emailPct = emailLimit ? (emailUsed / emailLimit) * 100 : 0

    const fuUsed = user?.monthFollowupsSent ?? 0
    const fuLimit =
      typeof user?.followupSettings?.monthlyLimit === "number"
        ? user.followupSettings!.monthlyLimit!
        : null
    const fuRemaining = fuLimit ? Math.max(0, fuLimit - fuUsed) : 0
    const fuPct = fuLimit ? (fuUsed / fuLimit) * 100 : 0

    const aiCreditsUsed      = user?.aiCredits?.used      ?? 0
    const aiCreditsLimit     = user?.aiCredits?.limit     ?? 0
    const aiCreditsRemaining = user?.aiCredits?.remaining ?? Math.max(0, aiCreditsLimit - aiCreditsUsed)
    const aiCreditsPct       = aiCreditsLimit ? (aiCreditsUsed / aiCreditsLimit) * 100 : 0

    // Reset hint: Pro = "Apr 15" (dia do billing); Free = "the 1st"
    const resetLabel = (() => {
      if (hasFollowups(user?.plan) && user?.quotaResetAt) {
        return new Date(user.quotaResetAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
      }
      return "the 1st"
    })()

    return {
      emailUsed, emailLimit, emailRemaining, emailPct,
      fuUsed, fuLimit, fuRemaining, fuPct,
      aiCreditsUsed, aiCreditsLimit, aiCreditsRemaining, aiCreditsPct,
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

      {/* ===== Header — greeting + unread + upgrade CTA ===== */}
      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-[#2f2b54]">
            {greeting}{user?.firstName ? `, ${user.firstName}` : ""} 👋
          </h1>
          <p className="text-sm text-[#64748b] mt-1">{subtitle}</p>
        </div>
        {user && !hasFollowups(user.plan) && (
          <button
            onClick={() => setShowUpgrade(true)}
            className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 sm:gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-3 sm:px-5 h-9 sm:h-[40px] text-white text-xs sm:text-sm font-bold hover:opacity-90 transition shadow-sm"
          >
            <Crown size={13} />
            <span className="hidden sm:inline">Upgrade to Plus</span>
            <span className="sm:hidden">Upgrade</span>
          </button>
        )}
      </div>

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
                  className="py-3 lg:py-0 lg:flex-1 lg:min-h-0 flex items-center gap-3 px-5 hover:bg-[#f8f9fb] transition"
                >
                  <div
                    className={`w-9 h-9 rounded-full shrink-0 overflow-hidden flex items-center justify-center ${
                      c.brandImageUrl
                        ? "bg-gray-200"
                        : `bg-gradient-to-br ${gradientFromString(c.brandName)}`
                    }`}
                  >
                    {c.brandImageUrl ? (
                      <img src={toPublicUrl(c.brandImageUrl)} alt={c.brandName} loading="lazy" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-white text-xs font-bold">{initialOf(c.brandName)}</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-sm truncate ${c.unreadCount > 0 ? "font-bold text-[#2f2b54]" : "font-semibold text-[#2f2b54]"}`}>
                        {c.brandName}
                      </span>
                      <span className="text-[11px] text-[#64748b] shrink-0">{formatRelative(c.lastMessageAt)}</span>
                    </div>
                    <div className="text-xs text-[#64748b] truncate mt-0.5">
                      {c.lastDirection === "outbound" ? "You: " : ""}{c.lastPreview || c.subject}
                    </div>
                  </div>
                  {c.unreadCount > 0 && (
                    <span className="w-2 h-2 rounded-full bg-[#2f2b54] shrink-0" />
                  )}
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Featured Brand */}
        <section className="lg:col-span-1 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-[#2f2b54]">Featured for you</h2>
            <Link to="/brands" className="text-xs font-semibold text-[#6f6aa1] hover:underline flex items-center gap-1">
              More <ArrowRight size={12} />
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

      {/* ===== Platform email card — reforça que ESSE é o email que o creator
            usa pra mandar e onde brand replies chegam ===== */}
      {user && <PlatformEmailCard username={user.username} />}

      {/* ===== Stats strip (4 KPIs compactos) ===== */}
      {user && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile
            icon={<Mail size={14} />}
            label="Contacts this month"
            value={emailLimit ? `${emailUsed} / ${emailLimit}` : String(emailUsed)}
            pct={emailLimit ? emailPct : null}
            warn={emailLimit ? (emailPct >= 95 ? "danger" : emailPct >= 80 ? "warn" : null) : null}
          />
          <StatTile
            icon={<Sparkles size={14} />}
            label="AI credits left"
            value={aiCreditsLimit ? `${aiCreditsRemaining} / ${aiCreditsLimit}` : String(aiCreditsRemaining)}
            /* Fuel-gauge style: barra começa cheia (100%) e esvazia conforme gasta */
            pct={aiCreditsLimit ? Math.max(0, 100 - aiCreditsPct) : null}
            warn={aiCreditsLimit ? (aiCreditsPct >= 95 ? "danger" : aiCreditsPct >= 80 ? "warn" : null) : null}
          />
          <StatTile
            icon={<Repeat size={14} />}
            label="Follow-ups this month"
            value={fuLimit !== null ? `${fuUsed} / ${fuLimit}` : String(fuUsed)}
            pct={fuLimit !== null ? fuPct : null}
            hint={fuLimit === null ? "No separate cap" : `${fuRemaining} remaining`}
          />
          <StatTile
            icon={<Send size={14} />}
            label="Total contacts"
            value={String(user.totalEmailsSent)}
            hint="lifetime"
          />
        </div>
      )}

      {/* Nota explicativa sobre o ciclo de reset (varia por plano) */}
      {user && (
        <p className="text-[11px] text-[#98a2b3] -mt-3">
          {user.plan !== "free"
            ? <>Your monthly contacts &amp; AI credits renew on <span className="font-bold text-[#6f6aa1]">{resetLabel}</span> — anchored to your billing date so you always get exactly one cycle per payment.</>
            : <>Your monthly contacts &amp; AI credits renew on the <span className="font-bold text-[#6f6aa1]">1st of each month</span>. Paid plans get a renewal aligned to their billing date.</>
          }
        </p>
      )}

      {/* ===== Suggest brand banner (compacto) ===== */}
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

      {/* ===== Achievements (mantém) ===== */}
      {user && (
        <AchievementBadges
          plan={user.plan}
          stats={{
            totalEmailsSent: user.totalEmailsSent,
            monthEmailsSent: user.monthEmailsSent,
            emailsPerMonthLimit: user.emailsPerMonthLimit,
            totalFollowupEmailsSent: user.totalFollowupEmailsSent,
            monthFollowupsSent: user.monthFollowupsSent,
          }}
        />
      )}

      <UpgradePlan
        open={showUpgrade}
        onClose={() => setShowUpgrade(false)}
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
  icon, label, value, pct, hint, warn,
}: {
  icon: React.ReactNode
  label: string
  value: string
  pct?: number | null
  hint?: string
  warn?: "warn" | "danger" | null
}) {
  return (
    <div className="rounded-2xl border border-[#e6e8ec] bg-white p-4 flex flex-col gap-2">
      <div className="flex items-center gap-2 text-[#64748b]">
        {icon}
        <span className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">{label}</span>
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
      {hint && <div className="text-[11px] text-[#98a2b3]">{hint}</div>}
    </div>
  )
}

// ===== Platform email card =====
// Mostra <username>@wecollably.com bem visível na home — esse é o endereço que
// o creator USA pra mandar (from) e onde brand replies chegam (inbox).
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
      <div className="rounded-2xl border border-dashed border-[#cbd5e1] bg-[#fafbfc] px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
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
    )
  }

  return (
    <div className="rounded-2xl border border-[#e9e3ff] bg-gradient-to-r from-[#f7f3ff] via-white to-[#fff1f8] px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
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
  )
}
