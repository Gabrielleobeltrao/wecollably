import type { ReactNode } from "react"
import { useEffect, useState } from "react"
import { useLocation } from "react-router-dom"
import Menu from "./Menu"
import EmailVerificationGate from "../EmailVerificationGate"
import ProductTour from "../ProductTour"
import FirstPitchGuide from "../FirstPitchGuide"
import PlanWelcomePopup from "../PlanWelcomePopup"
import EmailAddonWelcomePopup from "../EmailAddonWelcomePopup"
import GlobalLoadingOverlay from "../GlobalLoadingOverlay"
import { PwaInstallProvider } from "../PwaInstallProvider"
import CreatorManagerChat from "../CreatorManagerChat"
import { fetchCurrentUser, updateUserTimezone, type PendingEmailAddonNotice, type PendingPlanWelcome } from "../../lib/api"

type LayoutProps = { children: ReactNode }

export default function Layout({ children }: LayoutProps) {
  const location = useLocation()
  const isAdminRoute = location.pathname.startsWith("/adm")
  const isTalentRoute = location.pathname.startsWith("/talent")
  const showManagerChat = !isAdminRoute && !isTalentRoute
  const isAdminInboxRoute = location.pathname === "/adm/inbox"
  // Popup de welcome quando user sobe de tier (admin ou Stripe). Carrega o
  // user no mount; se vier com pendingPlanWelcome, mostra popup. Dismiss
  // limpa no backend.
  const [planNotice, setPlanNotice] = useState<PendingPlanWelcome | null>(null)
  const [emailAddonNotice, setEmailAddonNotice] = useState<PendingEmailAddonNotice | null>(null)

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
        if (user.pendingEmailAddonNotice?.emailsAdded) {
          setEmailAddonNotice(user.pendingEmailAddonNotice as PendingEmailAddonNotice)
        }

        const checkoutParams = new URLSearchParams(location.search)
        const awaitingPlanWelcome = checkoutParams.get("fromCheckout") === "1" && !user.pendingPlanWelcome?.toPlan
        const awaitingEmailAddon = checkoutParams.get("emailAddon") === "1" && !user.pendingEmailAddonNotice?.emailsAdded
        if (awaitingPlanWelcome || awaitingEmailAddon) {
          // Stripe webhook can arrive just after checkout redirects. Recheck
          // briefly so either confirmation appears without a manual refresh.
          for (let attempt = 0; attempt < 8 && !canceled; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 900))
            const refreshed: any = await fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 }).catch(() => null)
            if (refreshed?.pendingPlanWelcome?.toPlan) {
              setPlanNotice(refreshed.pendingPlanWelcome as PendingPlanWelcome)
              if (!awaitingEmailAddon) break
            }
            if (refreshed?.pendingEmailAddonNotice?.emailsAdded) {
              setEmailAddonNotice(refreshed.pendingEmailAddonNotice as PendingEmailAddonNotice)
              if (!awaitingPlanWelcome) break
            }
          }
        }
      } catch { /* silent — não bloqueia o app */ }
    })()
    return () => { canceled = true }
  }, [location.search])

  return (
    <main className="app-canvas relative flex h-dvh text-[#0f172a] overflow-hidden">
      <Menu />
      <div className={`${isAdminInboxRoute ? "min-h-0 overflow-hidden pb-[60px] lg:pb-0" : "overflow-auto pb-[60px] lg:pb-0"} relative flex-1`}>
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
        <PlanWelcomePopup notice={planNotice} onClose={() => {
          setPlanNotice(null)
          if (emailAddonNotice) return
          void fetchCurrentUser({ globalLoading: false }).then((user: any) => {
            if (user?.pendingEmailAddonNotice?.emailsAdded) setEmailAddonNotice(user.pendingEmailAddonNotice as PendingEmailAddonNotice)
          })
        }} />
      )}
      {!planNotice && emailAddonNotice && <EmailAddonWelcomePopup notice={emailAddonNotice} onClose={() => setEmailAddonNotice(null)} />}
    </main>
  )
}
