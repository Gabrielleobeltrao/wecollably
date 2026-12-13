import { createContext, useCallback, useContext, useState } from "react"
import { Building2, UsersRound } from "lucide-react"
import { Link, Outlet, useLocation } from "react-router-dom"
import BusinessBrandHeader from "./BusinessBrandHeader"
import { useBusinessWorkspace } from "./BusinessLayout"
import type { BusinessWorkspaceOverview } from "../../lib/api"

const HeaderDraftContext = createContext<((workspace: BusinessWorkspaceOverview["workspace"] | null) => void) | null>(null)

export function useBusinessBrandHeaderDraft() {
  const register = useContext(HeaderDraftContext)
  if (!register) throw new Error("Business brand header draft must be used inside BusinessBrandWorkspaceLayout")
  return register
}

export default function BusinessBrandSections() {
  const { overview } = useBusinessWorkspace()
  const location = useLocation()
  const isAdmin = ["owner", "admin"].includes(overview.membership.role)
  const canManageTeam = isAdmin || overview.membership.permissions.canManageTeam || overview.membership.permissions.canManageRoles
  const activePath = location.pathname.startsWith("/business/manage") ? "/business/manage" : "/business/profile"

  return <nav aria-label="Brand workspace sections" className="mt-4 mb-5 flex w-full items-center overflow-x-auto rounded-2xl border border-[#e6e8ec] bg-white p-1 sm:w-fit">
    <Link to="/business/profile" aria-current={activePath === "/business/profile" ? "page" : undefined} className={`flex min-h-10 flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-bold transition sm:flex-none ${activePath === "/business/profile" ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"}`}><Building2 size={14} />Business Profile</Link>
    {canManageTeam && <Link to="/business/manage" aria-current={activePath === "/business/manage" ? "page" : undefined} className={`flex min-h-10 flex-1 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-bold transition sm:flex-none ${activePath === "/business/manage" ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white shadow-sm" : "text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"}`}><UsersRound size={14} />Team Manage</Link>}
  </nav>
}

export function BusinessBrandWorkspaceLayout() {
  const { overview } = useBusinessWorkspace()
  const [headerDraft, setHeaderDraft] = useState<BusinessWorkspaceOverview["workspace"] | null>(null)
  const registerHeaderDraft = useCallback((workspace: BusinessWorkspaceOverview["workspace"] | null) => setHeaderDraft(workspace), [])

  return <HeaderDraftContext.Provider value={registerHeaderDraft}>
    <main className="mx-auto min-h-full max-w-7xl px-4 py-5 sm:px-7 sm:py-8 lg:px-10">
      <BusinessBrandHeader workspace={headerDraft || overview.workspace} platformEmail={overview.platformEmail} />
      <BusinessBrandSections />
      <Outlet />
    </main>
  </HeaderDraftContext.Provider>
}
