import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom"
import { Building2, Home, Inbox, UsersRound } from "lucide-react"
import BrandLoadingLogo from "../BrandLoadingLogo"
import GlobalLoadingOverlay from "../GlobalLoadingOverlay"
import { getMyBusinessWorkspace, type BusinessWorkspaceOverview } from "../../lib/api"

type BusinessContextValue = {
  overview: BusinessWorkspaceOverview
  refresh: () => Promise<BusinessWorkspaceOverview>
  setOverview: (overview: BusinessWorkspaceOverview) => void
}

const BusinessContext = createContext<BusinessContextValue | null>(null)

export function useBusinessWorkspace() {
  const context = useContext(BusinessContext)
  if (!context) throw new Error("useBusinessWorkspace must be used inside BusinessLayout")
  return context
}

const NAV_ITEMS = [
  { path: "/business/home", label: "Home", icon: Home },
  { path: "/business/inbox", label: "Inbox", icon: Inbox },
  { path: "/business/creators", label: "Creators", icon: UsersRound },
] as const
const NAV_ICON_PROPS = { size: 24, strokeWidth: 2.25, absoluteStrokeWidth: true } as const

function BusinessNav({ role, name }: { role: string; name: string }) {
  const location = useLocation()
  const navItem = (item: typeof NAV_ITEMS[number], mobile = false) => {
    const Icon = item.icon
    const active = location.pathname === item.path
    if (mobile) return <Link key={item.path} to={item.path} aria-label={item.label} title={item.label} className={`flex h-10 min-w-0 flex-1 flex-col items-center justify-center gap-px text-white ${active ? "rounded-[12px] bg-white/15" : ""}`}>
      <div className="[&_svg]:h-5 [&_svg]:w-5"><Icon {...NAV_ICON_PROPS} /></div>
      <span className="max-w-full truncate text-center text-[8px] font-semibold leading-[9px] tracking-[-.01em] text-white/90">{item.label}</span>
    </Link>
    return <Link key={item.path} to={item.path} aria-label={item.label} title={item.label} className="relative flex h-[54px] w-full flex-col items-center justify-center gap-[3px] px-[5px] text-white">
      <span className="flex h-6 items-center justify-center [&_svg]:h-5 [&_svg]:w-5"><Icon {...NAV_ICON_PROPS} /></span>
      <span className="max-w-[54px] truncate text-[9px] font-semibold leading-[10px] tracking-[.01em] text-white/90">{item.label}</span>
      <span className={`absolute right-0 top-0 h-full w-[5px] rounded-l-[3px] ${active ? "bg-white" : "bg-opacity-0"}`} />
    </Link>
  }
  const profileActive = location.pathname === "/business/profile"

  return <>
    <aside className="hidden h-full shrink-0 p-3 pl-6 lg:block lg:py-6 lg:pr-0">
      <div className="flex h-full w-16 flex-col items-center justify-between rounded-[24px] gradient-brand pb-[24px] pt-[20px]">
        <div className="flex w-full flex-col items-center">
          <Link to="/business/home" aria-label="Business home" className="flex h-10 items-center justify-center">
            <img src="/wecollably-white.svg" alt="WeCollably" className="h-9 w-auto" />
          </Link>
          <nav aria-label="Business navigation" className="mt-7 flex w-full flex-col gap-1">
            {NAV_ITEMS.map((item) => navItem(item))}
          </nav>
        </div>
        <Link to="/business/profile" aria-label="Business profile and settings" title={`${name} · ${role}`} className="relative flex h-[54px] w-full flex-col items-center justify-center gap-[3px] px-[5px] text-white">
          <span className="flex h-6 items-center justify-center [&_svg]:h-5 [&_svg]:w-5"><Building2 {...NAV_ICON_PROPS} /></span>
          <span className="max-w-[54px] truncate text-[9px] font-semibold leading-[10px] tracking-[.01em] text-white/90">Profile</span>
          <span className={`absolute right-0 top-0 h-full w-[5px] rounded-l-[3px] ${profileActive ? "bg-white" : "bg-opacity-0"}`} />
        </Link>
      </div>
    </aside>
    <nav aria-label="Business navigation" className="fixed bottom-0 left-0 right-0 z-[200] lg:hidden">
      <div className="mx-auto max-w-[420px] px-3 pb-2 pt-2">
        <div className="flex items-center justify-around rounded-[18px] gradient-brand px-3 py-1.5 text-white shadow-xl">
          {NAV_ITEMS.map((item) => navItem(item, true))}
          <Link to="/business/profile" aria-label="Business profile and settings" title="Profile" className="flex h-10 min-w-0 flex-1 flex-col items-center justify-center gap-px text-white"><div className="[&_svg]:h-5 [&_svg]:w-5"><Building2 {...NAV_ICON_PROPS} /></div><span className="max-w-full truncate text-center text-[8px] font-semibold leading-[9px] tracking-[-.01em] text-white/90">Profile</span></Link>
        </div>
      </div>
    </nav>
  </>
}

export default function BusinessLayout({ children }: { children?: ReactNode }) {
  const navigate = useNavigate()
  const [overview, setOverview] = useState<BusinessWorkspaceOverview | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)

  async function refresh() {
    const fresh = await getMyBusinessWorkspace()
    setOverview(fresh)
    setError("")
    return fresh
  }

  useEffect(() => {
    let active = true
    getMyBusinessWorkspace()
      .then((fresh) => { if (active) setOverview(fresh) })
      .catch((cause: any) => {
        if (!active) return
        const message = String(cause?.message || "")
        if (message === "business_workspace_not_found") {
          navigate("/business/register", { replace: true })
          return
        }
        setError(message || "Could not load the business workspace.")
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [navigate])

  if (loading) return <main role="status" aria-label="Loading business workspace" className="app-canvas fixed inset-0 z-[20000] flex items-center justify-center"><BrandLoadingLogo className="h-16 w-16" /></main>
  if (error) return <main className="app-canvas flex min-h-dvh items-center justify-center px-5"><div className="max-w-md rounded-3xl border border-[#e8e4f0] bg-white p-7 text-center shadow-sm"><div className="text-sm font-bold text-[#2f2b54]">Could not open your workspace</div><p className="mt-2 text-xs leading-5 text-[#77718f]">{error}</p><button type="button" onClick={() => { setLoading(true); setError(""); void refresh().catch((cause: any) => setError(cause?.message || "Could not load the business workspace.")).finally(() => setLoading(false)) }} className="mt-4 h-9 rounded-full gradient-brand px-4 text-xs font-bold text-white">Try again</button></div></main>
  if (!overview) return null

  return <BusinessContext.Provider value={{ overview, refresh, setOverview }}>
    <main className="app-canvas relative flex h-dvh overflow-hidden text-[#0f172a]">
      <BusinessNav role={overview.membership.role} name={overview.workspace.name} />
      <div className="relative z-10 min-w-0 flex-1 overflow-auto pb-[68px] lg:pb-0">{children ?? <Outlet />}</div>
      <GlobalLoadingOverlay />
    </main>
  </BusinessContext.Provider>
}
