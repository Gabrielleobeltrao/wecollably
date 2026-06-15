import type { ReactNode } from "react"
import Menu from "./Menu"
import EmailVerificationGate from "../EmailVerificationGate"
import ProductTour from "../ProductTour"

type LayoutProps = { children: ReactNode }

export default function Layout({ children }: LayoutProps) {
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