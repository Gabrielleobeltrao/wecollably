import { useState } from "react"
import type { ReactNode } from "react"
import Menu from "./Menu"

type LayoutProps = { children: ReactNode }

export default function Layout({ children }: LayoutProps) {
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)

  function toggleMobileMore() {
    setMobileMoreOpen(o => !o)
  }

  function closeMobileMore() {
    setMobileMoreOpen(false)
  }

  return (
    <main className="relative flex h-dvh bg-[#f6f7f9] text-[#0f172a] overflow-hidden">
      {/* Sidebar desktop */}
      <Menu
        mobileMoreOpen={mobileMoreOpen}
        toggleMobileMore={toggleMobileMore}
        closeMobileMore={closeMobileMore}
      />

      {/* Conteúdo scrollável.
         pb extra no mobile precisa aumentar um pouco porque a barra pode ficar mais alta quando expandida.
      */}
      <div
        className={`flex-1 overflow-auto relative lg:ml-0 ml-4 z-10 ${
          mobileMoreOpen ? "pb-[130px] lg:pb-0" : "pb-[70px] lg:pb-0"
        }`}
      >
        {children}
      </div>
    </main>
  )
}