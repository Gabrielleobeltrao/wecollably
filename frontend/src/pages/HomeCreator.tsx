import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import UpgradePlan from "../components/UpgradePlan"
import WelcomeMessage, { type WelcomeUser } from "../components/WelcomeMessage"
import { fetchCurrentUser } from "../lib/api"
import AchievementBadges from "../components/AchievementBadges"
import CompactActivity from "../components/CompactActivity"
import BrandPreview from "../components/BrandPreview"
import BrandPopup from "../components/BrandPopup"
import SuggestBrandModal from "../components/SuggestBrandModal"

import type { Brand as ApiBrand } from "../lib/api"
import { recommendFeaturedBrand } from "../lib/brand-reco"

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
  firstName?: string
  plan: "free" | "pro"
  totalEmailsSent: number
  monthEmailsSent: number
  emailsPerMonthLimit: number
  totalFollowupEmailsSent: number
  monthFollowupsSent: number
  followupSettings?: { monthlyLimit: number | null }
}

async function refreshMeToLocal() {
  const token = localStorage.getItem("accessToken")
  if (!token) return
  const res = await fetch(`${import.meta.env.VITE_API_URL}/user/me`, {
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok && data?.user) {
    localStorage.setItem("user", JSON.stringify(data.user))
  }
}

function clampPct(n: number) {
  return Math.max(0, Math.min(100, n))
}

function Progress({ pct }: { pct: number }) {
  return (
    <div className="h-2 w-full bg-white/30 rounded-full overflow-hidden">
      <div className="h-2 bg-[#2f2b54]" style={{ width: `${clampPct(pct)}%` }} />
    </div>
  )
}

export default function Home() {
  const [user, setUser] = useState<UserInfo | null>(null)
  const [showUpgrade, setShowUpgrade] = useState(false)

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

  const navigate = useNavigate()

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
      const raw = localStorage.getItem("user")
      if (!raw) return
      const u = JSON.parse(raw)
      const normalized: UserInfo = {
        id: u.id,
        firstName: u.firstName,
        plan: (u.plan === "pro" ? "pro" : "free") as "free" | "pro",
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
      }
      setUser(normalized)
    }
    load()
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
    setSelectedBrand(brand)
    if (isDesktop) {
      // Desktop: mantém detalhes e abre contato ao lado
      setDetailsOpen(true)
      setContactOpen(true)
    } else {
      // Mobile: fecha detalhes e abre só contato
      setDetailsOpen(false)
      setContactOpen(true)
    }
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
    emailRemaining,
    emailPct,
    fuUsed,
    fuLimit,
    fuRemaining,
    fuPct,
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

    return { emailUsed, emailLimit, emailRemaining, emailPct, fuUsed, fuLimit, fuRemaining, fuPct }
  }, [user])

  const welcomeUser: WelcomeUser | null = user
    ? {
        firstName: user.firstName,
        plan: user.plan,
        monthEmailsSent: user.monthEmailsSent,
        emailsPerMonthLimit: user.emailsPerMonthLimit,
        monthFollowupsSent: user.monthFollowupsSent,
      }
    : null

  return (
    <div className="flex flex-col gap-7 my-10 mr-4 lg:mr-10">
      {/* POPUP global */}
      <BrandPopup
        brand={selectedBrand}
        detailsOpen={detailsOpen}
        contactOpen={contactOpen}
        onCloseDetails={closeDetails}
        onCloseContact={closeContact}
        onOpenContact={() => {
          setContactOpen(true)
          if (!isDesktop) setDetailsOpen(false) // mobile: fecha detalhes
        }}
        onDismissAll={closeAll}
      />
      <SuggestBrandModal open={suggestOpen} onClose={() => setSuggestOpen(false)} />

      {/* Header + CTA */}
      <div className="flex flex-col sm:flex-row sm:justify-center sm:items-center gap-4 text-center sm:text-left">
        <div className="sm:flex-1">
          <WelcomeMessage user={welcomeUser} />
        </div>

        {user && user.plan !== "pro" && (
          <div className="sm:flex sm:items-center sm:justify-center w-full sm:w-auto">
            <button
              onClick={() => setShowUpgrade(true)}
              className="whitespace-nowrap mx-auto sm:mx-0 rounded-xl gradient-brand px-10 py-2 text-white font-medium hover:opacity-90 transition"
            >
              Upgrade to Pro
            </button>
          </div>
        )}
      </div>

      {/* Main stats */}
      <div className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] w-full rounded-[30px] p-6 text-white">
        {user ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Emails */}
            <div className="rounded-[20px] p-5 bg-white/10 backdrop-blur-sm ring-1 ring-white/15">
              {/* Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {/* ícone */}
                  <div className="h-9 w-9 grid place-items-center rounded-xl bg-white/15">
                    <svg viewBox="0 0 24 24" className="h-5 w-5 opacity-90">
                      <path fill="currentColor" d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2m0 2v.01L12 11L4 6.01V6zm0 12H4V8l8 5l8-5z"/>
                    </svg>
                  </div>
                  <h3 className="text-lg font-semibold">Emails</h3>
                </div>

                {/* Plano */}
                <span className="text-xs px-2.5 py-1.5 rounded-full bg-white/20 uppercase tracking-wide">
                  Plan: <b>{user.plan}</b>
                </span>
              </div>

              {/* Números principais */}
              <div className="mt-4 grid grid-cols-2 gap-4">
                <div className="rounded-2xl bg-white/8 p-4 ring-1 ring-white/10">
                  <div className="text-xs opacity-80">Total sent</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">{user.totalEmailsSent}</div>
                </div>

                <div className="rounded-2xl bg-white/8 p-4 ring-1 ring-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs opacity-80">This month</span>
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">
                    {emailUsed} <span className="opacity-70 text-sm">/ {emailLimit || "—"}</span>
                  </div>
                </div>
              </div>

              {/* Barra + detalhes */}
              <div className="mt-4">
                <div className="mt-1">
                  {/* mantém seu componente de barra */}
                  <Progress pct={emailPct} />
                </div>

                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="opacity-80">
                    {emailLimit ? (
                      <>
                        <span className="font-medium">{emailRemaining}</span> remaining
                      </>
                    ) : (
                      "No monthly limit configured"
                    )}
                  </span>

                  {/* alerta suave próximo do limite */}
                  {emailLimit && emailPct >= 80 && (
                    <span className={`px-2 py-1 rounded-full ${
                      emailPct >= 95 ? "bg-red-500/15 text-red-200" : "bg-amber-500/15 text-amber-100"
                    }`}>
                      {emailPct >= 95 ? "Near hard limit" : "High usage"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Follow-ups */}
            <div className="bg-white/10 backdrop-blur-sm rounded-[20px] p-5">
              <h3 className="text-lg font-semibold">Follow-ups</h3>

              <div className="mt-3 text-sm">
                <div className="flex items-center justify-between">
                  <span>Total follow-ups sent</span>
                  <span className="font-semibold">{user.totalFollowupEmailsSent}</span>
                </div>

                <div className="mt-3">
                  <div className="flex items-center justify-between">
                    <span>Follow-ups this month</span>
                    <span className="font-semibold">
                      {fuUsed}
                      {fuLimit !== null ? ` / ${fuLimit}` : ""}
                    </span>
                  </div>

                  {fuLimit !== null ? (
                    <>
                      <div className="mt-2">
                        <Progress pct={fuPct} />
                        <div className="mt-1 text-xs opacity-80">{fuRemaining} remaining</div>
                      </div>
                      <div className="mt-2 text-xs opacity-90">
                        * Follow-ups also count as regular emails and consume your monthly email limit.
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 text-xs opacity-90">
                      * Follow-ups don’t have a separate cap and <b>count toward the email monthly limit</b>.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p>Loading user data...</p>
        )}
      </div>

      {/* Banner: brand suggestions */}
      <div className="w-full rounded-[24px] border bg-white p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#2f2b54]">Suggest a brand</h2>
            <p className="text-sm text-[#64748b]">
              Know a brand we should add? Send your suggestion and we’ll review it.
            </p>
          </div>
          <button
            onClick={() => setSuggestOpen(true)}
            className="inline-flex items-center justify-center rounded-full bg-[#2f2b54] px-5 py-2 text-sm font-semibold text-white hover:opacity-90 transition"
          >
            Send suggestion
          </button>
        </div>
      </div>

      {/* Linha: Recent activity (2/3) + BrandPreview (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        {/* Coluna esquerda: Recent Activity */}
        <div className="lg:col-span-2 flex flex-col">
          <CompactActivity />
        </div>

        {/* Coluna direita: Featured Brand */}
        <div className="lg:col-span-1 flex flex-col h-full">
          {brandErr && (
            <div className="rounded-[20px] border bg-white p-4 text-sm text-red-600 flex-1">
              {brandErr}
            </div>
          )}

          {brandLoading && !brandErr && !featuredBrand && (
            <div className="rounded-[20px] border bg-white p-4 flex-1">
              <div className="h-4 bg-gray-100 rounded animate-pulse mb-2" />
              <div className="h-4 bg-gray-100 rounded animate-pulse mb-2" />
              <div className="h-4 bg-gray-100 rounded animate-pulse" />
            </div>
          )}

          {featuredBrand && (
            <div className="flex flex-col flex-1">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-semibold text-[#2f2b54]">Featured Brand</h2>
                <button
                  onClick={() => navigate("/brands")}
                  className="text-sm text-[#6f6aa1] font-medium hover:underline"
                >
                  All brands
                </button>
              </div>

              <div className="flex-1 flex flex-col">
                <BrandPreview
                  brand={featuredBrand}
                  onReadMore={() => handleReadMore(featuredBrand)}
                  onContact={() => handleContact(featuredBrand)}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Achievements */}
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
        ctaLabel="Upgrade to Pro"
      />
    </div>
  )
}
