import type { ReactNode } from "react"
import { useEffect } from "react"
import Menu from "./Menu"
import EmailVerificationGate from "../EmailVerificationGate"
import ProductTour from "../ProductTour"
import { fetchCurrentUser, updateUserTimezone } from "../../lib/api"

type LayoutProps = { children: ReactNode }

export default function Layout({ children }: LayoutProps) {
  // Auto-detect timezone: lê do browser via Intl, busca o salvo no user
  // (silent — sem bloqueio), e dá PATCH se diferente. Roda 1x por mount
  // do Layout. Captura legacy users sem TZ e atualiza quando o user viaja.
  useEffect(() => {
    let canceled = false
    ;(async () => {
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
        if (!tz) return
        const user: any = await fetchCurrentUser()
        if (canceled || !user) return
        if (user.timezone === tz) return
        await updateUserTimezone(tz)
      } catch { /* silent — não bloqueia o app */ }
    })()
    return () => { canceled = true }
  }, [])

  return (
    <main className="relative flex h-dvh bg-[#f6f7f9] text-[#0f172a] overflow-hidden">
      <Menu />
      <div className="flex-1 overflow-auto relative z-10 pb-[60px] lg:pb-0">
        {children}
      </div>
      {/* Bloqueia interação até verificar email (popup sem botão de fechar) */}
      <EmailVerificationGate />
      {/* Onboarding tour — auto-dispara 1x por user no /HomeCreator após verify */}
      <ProductTour />
    </main>
  )
}