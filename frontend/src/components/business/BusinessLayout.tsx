import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom"
import { Building2, ContactRound, Home, Inbox, UserRound, UsersRound } from "lucide-react"
import BrandLoadingLogo from "../BrandLoadingLogo"
import { BrandLogoMark } from "../BrandIdentity"
import GlobalLoadingOverlay from "../GlobalLoadingOverlay"
import InAppInboxToasts from "../InAppInboxToasts"
import { PwaInstallProvider } from "../PwaInstallProvider"
import { fetchCurrentUser, getMyBusinessWorkspace, toPublicUrl, type BusinessWorkspaceOverview } from "../../lib/api"
import { canOpenBusinessInbox, canOpenBusinessPath, getBusinessLandingPath } from "../../lib/businessAccess"

type BusinessContextValue = {
  overview: BusinessWorkspaceOverview
  refresh: () => Promise<BusinessWorkspaceOverview>
  setOverview: (overview: BusinessWorkspaceOverview) => void
  accountPhotoUrl: string | null
  setAccountPhotoUrl: (url: string | null) => void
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
  { path: "/business/manage", label: "Team", icon: ContactRound },
  { path: "/business/profile", label: "Brand", icon: Building2 },
  { path: "/business/account", label: "Account", icon: UserRound },
] as const
const NAV_ICON_PROPS = { size: 24, strokeWidth: 2.25, absoluteStrokeWidth: true } as const

function BusinessNav({ overview, accountPhotoUrl }: { overview: BusinessWorkspaceOverview; accountPhotoUrl: string | null }) {
  const location = useLocation()
  const accountPhoto = accountPhotoUrl ? toPublicUrl(accountPhotoUrl) : ""
  const isManager = ["owner", "admin"].includes(overview.membership.role)
    || overview.membership.permissions.canManageTeam
    || overview.membership.permissions.canManageRoles
  const navItems = NAV_ITEMS.filter((item) => {
    if (item.path === "/business/account") return false
    if (item.path === "/business/inbox") return canOpenBusinessInbox(overview)
    if (item.path === "/business/creators") return overview.membership.permissions.canSearchCreators
    if (item.path === "/business/manage") return isManager
    if (item.path === "/business/profile") return overview.membership.permissions.canEditBusinessProfile
    return true
  })
  const accountItem = NAV_ITEMS.find((item) => item.path === "/business/account")!
  const navItem = (item: typeof NAV_ITEMS[number], mobile = false) => {
    const Icon = item.icon
    const active = location.pathname === item.path
    const isAccount = item.path === "/business/account"
    if (mobile) return <Link key={item.path} to={item.path} aria-label={item.label} title={item.label} className={`flex h-10 w-10 items-center justify-center overflow-hidden text-white ${active ? "rounded-full bg-white/15" : ""}`}>
      {isAccount && accountPhoto ? <img src={accountPhoto} alt="" className="h-6 w-6 rounded-full border border-white/70 object-cover" /> : <div className="[&_svg]:h-6 [&_svg]:w-6"><Icon {...NAV_ICON_PROPS} /></div>}
    </Link>
    return <Link key={item.path} to={item.path} aria-label={item.label} title={item.label} className="relative flex h-[48px] w-full flex-col items-center justify-center gap-[2px] px-[5px] text-white">
      <span className="flex h-6 items-center justify-center overflow-hidden rounded-full [&_svg]:h-5 [&_svg]:w-5">{isAccount && accountPhoto ? <img src={accountPhoto} alt="" className="h-5 w-5 rounded-full border border-white/70 object-cover" /> : <Icon {...NAV_ICON_PROPS} />}</span>
      <span className="flex h-[10px] items-center justify-center max-w-[54px] truncate text-[9px] font-semibold leading-[10px] tracking-[.01em] text-white/90">{item.label}</span>
      <span className={`absolute right-0 top-0 h-full w-[5px] rounded-l-[3px] ${active ? "bg-white" : "bg-opacity-0"}`} />
    </Link>
  }

  return <>
    <aside className="hidden h-full shrink-0 p-3 pl-6 lg:block lg:py-6 lg:pr-0">
      <div className="flex h-full w-16 flex-col items-center justify-between rounded-[24px] gradient-brand pb-[24px] pt-[20px]">
        <div className="flex w-full flex-col items-center">
          <Link to="/business/home" aria-label="Business home" className="flex h-10 items-center justify-center">
            <BrandLogoMark src="/wecollably-white.svg" imageClassName="h-9 w-auto" trademarkClassName="text-white" />
          </Link>
          <nav aria-label="Business navigation" className="mt-6 flex w-full flex-col gap-0.5">
            {navItems.map((item) => navItem(item))}
          </nav>
        </div>
        <div className="w-full">
          {navItem(accountItem)}
        </div>
      </div>
    </aside>
    <nav aria-label="Business navigation" className="fixed bottom-0 left-0 right-0 z-[200] lg:hidden">
      <div className="mx-auto max-w-[420px] px-3 pb-2 pt-2">
        <div className="flex items-center justify-around rounded-[18px] gradient-brand px-3 py-1.5 text-white shadow-xl">
          {navItems.map((item) => navItem(item, true))}
          {navItem(accountItem, true)}
        </div>
      </div>
    </nav>
  </>
}

export default function BusinessLayout({ children }: { children?: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [overview, setOverview] = useState<BusinessWorkspaceOverview | null>(null)
  const [accountPhotoUrl, setAccountPhotoUrl] = useState<string | null>(null)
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
        if (cause?.code === "business_first_access_required") {
          navigate("/business/login?firstAccess=1", { replace: true })
          return
        }
        if (message === "business_workspace_not_found") {
          navigate("/business/register", { replace: true })
          return
        }
        setError(message || "Could not load the business workspace.")
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [navigate])

  useEffect(() => {
    let active = true
    fetchCurrentUser({ globalLoading: false, timeoutMs: 15_000 })
      .then((user) => { if (active) setAccountPhotoUrl(user?.profilePhotoUrl || null) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  if (loading) return <main role="status" aria-label="Loading business workspace" className="app-canvas fixed inset-0 z-[20000] flex items-center justify-center"><BrandLoadingLogo className="h-16 w-16" /></main>
  if (error) return <main className="app-canvas flex min-h-dvh items-center justify-center px-5"><div className="max-w-md rounded-3xl border border-[#e8e4f0] bg-white p-7 text-center shadow-sm"><div className="text-sm font-bold text-[#2f2b54]">Could not open your workspace</div><p className="mt-2 text-xs leading-5 text-[#77718f]">{error}</p><button type="button" onClick={() => { setLoading(true); setError(""); void refresh().catch((cause: any) => setError(cause?.message || "Could not load the business workspace.")).finally(() => setLoading(false)) }} className="mt-4 h-9 rounded-full gradient-brand px-4 text-xs font-bold text-white">Try again</button></div></main>
  if (!overview) return null
  if (!canOpenBusinessPath(location.pathname, overview)) return <Navigate to={getBusinessLandingPath(overview)} replace />

  return <BusinessContext.Provider value={{ overview, refresh, setOverview, accountPhotoUrl, setAccountPhotoUrl }}>
    <PwaInstallProvider>
    <main className="app-canvas relative flex h-dvh overflow-hidden text-[#0f172a]">
      <BusinessNav overview={overview} accountPhotoUrl={accountPhotoUrl} />
      <div className="relative z-10 min-w-0 flex-1 overflow-auto pb-[68px] lg:pb-0">{children ?? <Outlet />}</div>
      <GlobalLoadingOverlay />
    </main>
    </PwaInstallProvider>
    <InAppInboxToasts mode="business" />
  </BusinessContext.Provider>
}
