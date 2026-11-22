import type { ReactNode } from "react"
import { useEffect, useState } from "react"
import { useLocation } from "react-router-dom"
import Menu from "./Menu"
import EmailVerificationGate from "../EmailVerificationGate"
import ProductTour from "../ProductTour"
import FirstPitchGuide from "../FirstPitchGuide"
import PlanWelcomePopup from "../PlanWelcomePopup"
import BrandLoadingLogo from "../BrandLoadingLogo"
import { PwaInstallProvider } from "../PwaInstallProvider"
import { fetchCurrentUser, updateUserTimezone, getPendingGlobalRequests, isGlobalLoadingForced, releaseGlobalRequestsForOtherRoutes, subscribeGlobalRequests, type PendingPlanWelcome } from "../../lib/api"

type LayoutProps = { children: ReactNode }

export default function Layout({ children }: LayoutProps) {
  const location = useLocation()
  // Popup de welcome quando user sobe de tier (admin ou Stripe). Carrega o
  // user no mount; se vier com pendingPlanWelcome, mostra popup. Dismiss
  // limpa no backend.
  const [planNotice, setPlanNotice] = useState<PendingPlanWelcome | null>(null)
  const [globalLoading, setGlobalLoading] = useState(false)

  // A request started by a page that has already been left should never keep
  // the full-screen loader over the destination page.
  useEffect(() => {
    releaseGlobalRequestsForOtherRoutes(`${location.pathname}${location.search}${location.hash}`)
  }, [location.pathname, location.search, location.hash])

  useEffect(() => {
    let showTimer: ReturnType<typeof setTimeout> | undefined
    let hideTimer: ReturnType<typeof setTimeout> | undefined
    let watchdogTimer: ReturnType<typeof setTimeout> | undefined
    let visible = false
    let suppressedUntilIdle = false

    const clearWatchdog = () => {
      if (watchdogTimer) clearTimeout(watchdogTimer)
      watchdogTimer = undefined
    }

    const showWithWatchdog = () => {
      visible = true
      setGlobalLoading(true)
      if (!watchdogTimer) {
        watchdogTimer = setTimeout(() => {
          watchdogTimer = undefined
          visible = false
          suppressedUntilIdle = true
          setGlobalLoading(false)
          console.warn(`[globalLoading] overlay released after 20s; ${getPendingGlobalRequests()} request(s) are still pending`)
        }, 20_000)
      }
    }

    const syncLoading = (pending: number, forceShow = false) => {
      if (pending > 0) {
        if (hideTimer) clearTimeout(hideTimer)
        hideTimer = undefined
        if (suppressedUntilIdle) return
        if (forceShow) {
          if (showTimer) clearTimeout(showTimer)
          showTimer = undefined
          showWithWatchdog()
        } else if (!visible && !showTimer) {
          showTimer = setTimeout(() => {
            showTimer = undefined
            showWithWatchdog()
          }, 420)
        }
        return
      }

      suppressedUntilIdle = false
      clearWatchdog()
      if (showTimer) {
        clearTimeout(showTimer)
        showTimer = undefined
      }
      if (visible && !hideTimer) {
        hideTimer = setTimeout(() => {
          hideTimer = undefined
          visible = false
          setGlobalLoading(false)
        }, 160)
      }
    }

    const unsubscribe = subscribeGlobalRequests(syncLoading)
    syncLoading(getPendingGlobalRequests(), isGlobalLoadingForced())
    return () => {
      unsubscribe()
      if (showTimer) clearTimeout(showTimer)
      if (hideTimer) clearTimeout(hideTimer)
      clearWatchdog()
    }
  }, [])

  // Auto-detect timezone + load planNotice — 1 request unificada no boot.
  useEffect(() => {
    let canceled = false
    ;(async () => {
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
        const user: any = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
        if (canceled || !user) return
        // Auto-detect TZ: PATCH se diferente do salvo
        if (tz && user.timezone !== tz) {
          updateUserTimezone(tz).catch(() => {/* silent */})
        }
        if (user.pendingPlanWelcome?.toPlan) {
          setPlanNotice(user.pendingPlanWelcome as PendingPlanWelcome)
        }
      } catch { /* silent — não bloqueia o app */ }
    })()
    return () => { canceled = true }
  }, [])

  return (
    <main className="relative flex h-dvh bg-[#f6f7f9] text-[#0f172a] overflow-hidden">
      <Menu />
      <div className="flex-1 overflow-auto relative z-10 pb-[60px] lg:pb-0">
        <PwaInstallProvider>{children}</PwaInstallProvider>
      </div>
      {globalLoading && <div role="status" aria-label="Loading" aria-live="polite" className="fixed inset-0 z-[900] flex items-center justify-center bg-white/65 px-5 backdrop-blur-[2px]">
        <BrandLoadingLogo className="h-16 w-16" />
      </div>}
      {/* Bloqueia interação até verificar email (popup sem botão de fechar) */}
      <EmailVerificationGate />
      {/* Onboarding tour — auto-dispara 1x por user no /HomeCreator após verify */}
      <ProductTour />
      <FirstPitchGuide />
      {/* Welcome popup pós-upgrade — auto-dispara se backend marcou
          pendingPlanWelcome (admin grant ou Stripe webhook). */}
      {planNotice && (
        <PlanWelcomePopup notice={planNotice} onClose={() => setPlanNotice(null)} />
      )}
    </main>
  )
}
