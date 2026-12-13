import type { ReactNode } from "react"
import { useEffect, useState } from "react"
import { useLocation } from "react-router-dom"
import Menu from "./Menu"
import EmailVerificationGate from "../EmailVerificationGate"
import ProductTour from "../ProductTour"
import FirstPitchGuide from "../FirstPitchGuide"
import PlanWelcomePopup from "../PlanWelcomePopup"
import GlobalLoadingOverlay from "../GlobalLoadingOverlay"
import { PwaInstallProvider } from "../PwaInstallProvider"
import CreatorManagerChat from "../CreatorManagerChat"
import { fetchCurrentUser, updateUserTimezone, type PendingPlanWelcome } from "../../lib/api"

type LayoutProps = { children: ReactNode }

export default function Layout({ children }: LayoutProps) {
  const location = useLocation()
  const showManagerChat = !location.pathname.startsWith("/adm")
  const isAdminInboxRoute = location.pathname === "/adm/inbox"
  // Popup de welcome quando user sobe de tier (admin ou Stripe). Carrega o
  // user no mount; se vier com pendingPlanWelcome, mostra popup. Dismiss
  // limpa no backend.
  const [planNotice, setPlanNotice] = useState<PendingPlanWelcome | null>(null)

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
    <main className="app-canvas relative flex h-dvh text-[#0f172a] overflow-hidden">
      <Menu />
      <div className={`${isAdminInboxRoute ? "min-h-0 overflow-hidden pb-[60px] lg:pb-0" : "overflow-auto pb-[60px] lg:pb-0"} relative z-10 flex-1`}>
        <PwaInstallProvider>{children}</PwaInstallProvider>
      </div>
      {showManagerChat && <CreatorManagerChat />}
      <GlobalLoadingOverlay />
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
