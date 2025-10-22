import type { ReactNode } from "react"
import Menu from "./Menu"
type LayoutProps = { children: ReactNode }

export default function Layout({ children }: LayoutProps) {

  return (
    <main className="flex h-dvh bg-[#f6f7f9] text-[#0f172a]">
      <div className="w-fit h-full flex-shrink-0 p-4 lg:p-10">
        <Menu />
      </div>
      <div className="flex-1 overflow-auto">{children}</div>
    </main>
  )
}
