import type { ReactNode } from "react"
import Menu from "./Menu"

type LayoutProps = { children: ReactNode }

export default function Layout({ children }: LayoutProps) {
  return (
    <main className="relative flex h-dvh bg-[#f6f7f9] text-[#0f172a] overflow-hidden">
      <Menu />
      <div className="flex-1 overflow-auto relative lg:ml-0 ml-4 z-10 pb-[60px] lg:pb-0">
        {children}
      </div>
    </main>
  )
}