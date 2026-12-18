import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom"
import { Building2, FileText, Home, Inbox, Megaphone, UserRound, UsersRound } from "lucide-react"
import BrandLoadingLogo from "../BrandLoadingLogo"
import { BrandLogoMark } from "../BrandIdentity"
import GlobalLoadingOverlay from "../GlobalLoadingOverlay"
import InAppInboxToasts from "../InAppInboxToasts"
import { PwaInstallProvider } from "../PwaInstallProvider"
import { fetchCurrentUser, getBusinessInboxUnreadSummary, getMyBusinessWorkspace, listBusinessCampaigns, toPublicUrl, type BusinessWorkspaceOverview } from "../../lib/api"
import { canOpenBusinessInbox, canOpenBusinessPath, getBusinessLandingPath } from "../../lib/businessAccess"

type BusinessContextValue = {
  overview: BusinessWorkspaceOverview
  refresh: () => Promise<BusinessWorkspaceOverview>
  setOverview: (overview: BusinessWorkspaceOverview) => void
  accountPhotoUrl: string | null
  setAccountPhotoUrl: (url: string | null) => void
  inboxUnreadByMailbox: Record<string, number>
  businessInboxUnreadBadgeScope: "all" | "primary"
  setBusinessInboxUnreadBadgeScope: (scope: "all" | "primary") => void
  selectedInboxMailboxId: string
  setSelectedInboxMailboxId: (mailboxId: string) => void
  refreshInboxUnreadCounts: () => Promise<void>
}

export const ALL_BUSINESS_MAILBOXES = "__all_mailboxes__"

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
  { path: "/business/campaigns", label: "Campaigns", icon: Megaphone },
  { path: "/business/forms", label: "Forms", icon: FileText },
  { path: "/business/profile", label: "Brand", icon: Building2 },
  { path: "/business/account", label: "Account", icon: UserRound },
] as const
type BusinessNavItem = (typeof NAV_ITEMS)[number]
const NAV_ICON_PROPS = { size: 24, strokeWidth: 2.25, absoluteStrokeWidth: true } as const

function BusinessNav({ overview, accountPhotoUrl, inboxUnreadByMailbox, businessInboxUnreadBadgeScope, pendingCampaignApplications }: { overview: BusinessWorkspaceOverview; accountPhotoUrl: string | null; inboxUnreadByMailbox: Record<string, number>; businessInboxUnreadBadgeScope: "all" | "primary"; pendingCampaignApplications: number }) {
  const location = useLocation()
  const accountPhoto = accountPhotoUrl ? toPublicUrl(accountPhotoUrl) : ""
  const profileItem = NAV_ITEMS.find((item) => item.path === "/business/profile")!
  const brandItem: BusinessNavItem = profileItem
  const navItems = NAV_ITEMS.filter((item) => {
    if (item.path === "/business/account" || item.path === "/business/profile") return false
    if (item.path === "/business/inbox") return canOpenBusinessInbox(overview)
    if (item.path === "/business/creators") return overview.membership.permissions.canSearchCreators
    if (item.path === "/business/campaigns") return overview.membership.permissions.canViewCampaigns
    if (item.path === "/business/forms") return canOpenBusinessInbox(overview)
    return true
  })
  const accountItem = NAV_ITEMS.find((item) => item.path === "/business/account")!
  const mobileMainItems = navItems.filter((item) => item.path !== "/business/home")
  const navItem = (item: BusinessNavItem, mobile = false) => {
    const Icon = item.icon
    const active = location.pathname === item.path || (item.label === "Brand" && ["/business/profile", "/business/manage"].includes(location.pathname))
    const isAccount = item.path === "/business/account"
    const primaryMailboxId = overview.membership.ownMailboxId || overview.mailboxes.find((mailbox) => mailbox.isPrimary)?.id || ""
    const unreadCount = item.path !== "/business/inbox"
      ? 0
      : businessInboxUnreadBadgeScope === "all"
        ? Object.values(inboxUnreadByMailbox).reduce((total, count) => total + (Number(count) || 0), 0)
        : inboxUnreadByMailbox[primaryMailboxId] || 0
    const unreadBadge = unreadCount > 0 && <span aria-label={`${unreadCount} unread messages`} title={`${unreadCount} unread messages`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{unreadCount > 99 ? "99+" : unreadCount}</span>
    const pendingCampaignBadge = item.path === "/business/campaigns" && pendingCampaignApplications > 0 && <span aria-label={`${pendingCampaignApplications} campaign applications pending review`} title={`${pendingCampaignApplications} campaign applications pending review`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{pendingCampaignApplications > 99 ? "99+" : pendingCampaignApplications}</span>
    if (mobile) return <Link key={item.path} to={item.path} aria-label={item.label} title={item.label} className={`flex h-10 w-10 items-center justify-center overflow-visible text-white ${active ? "rounded-full bg-white/15" : ""}`}>
      <span className="relative flex items-center justify-center">{isAccount && accountPhoto ? <img src={accountPhoto} alt="" className="h-6 w-6 rounded-full border border-white/70 object-cover" /> : <span className="[&_svg]:h-6 [&_svg]:w-6"><Icon {...NAV_ICON_PROPS} /></span>}{unreadBadge}{pendingCampaignBadge}</span>
    </Link>
    return <Link key={item.path} to={item.path} aria-label={item.label} title={item.label} className="relative flex h-[48px] w-full flex-col items-center justify-center gap-[2px] px-[5px] text-white">
      <span className="relative flex h-6 items-center justify-center overflow-visible rounded-full [&_svg]:h-5 [&_svg]:w-5">{isAccount && accountPhoto ? <img src={accountPhoto} alt="" className="h-5 w-5 rounded-full border border-white/70 object-cover" /> : <Icon {...NAV_ICON_PROPS} />}{unreadBadge}{pendingCampaignBadge}</span>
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
        <div className="flex w-full flex-col gap-1">
          {navItem(brandItem)}
          {navItem(accountItem)}
        </div>
      </div>
    </aside>
    <nav aria-label="Business navigation" className="fixed bottom-0 left-0 right-0 z-[200] lg:hidden">
      <div className="mx-auto max-w-[420px] px-3 pb-2 pt-2">
        <div className="flex items-center justify-between rounded-[18px] gradient-brand px-3 py-1.5 text-white shadow-xl">
          <div className="flex items-center gap-2">
            <Link to="/business/home" aria-label="Business home" title="Home" className="flex h-10 w-10 items-center justify-center text-white">
              <BrandLogoMark src="/wecollably-white.svg" imageClassName="h-7 w-auto" trademarkClassName="text-white" />
            </Link>
            {mobileMainItems.map((item) => <div key={item.path} className="flex items-center justify-center">{navItem(item, true)}</div>)}
          </div>
          <div className="flex items-center gap-2">
            {navItem(brandItem, true)}
            {navItem(accountItem, true)}
          </div>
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
  const [inboxUnreadByMailbox, setInboxUnreadByMailbox] = useState<Record<string, number>>({})
  const [pendingCampaignApplications, setPendingCampaignApplications] = useState(0)
  const [businessInboxUnreadBadgeScope, setBusinessInboxUnreadBadgeScope] = useState<"all" | "primary">("all")
  const [selectedInboxMailboxId, setSelectedInboxMailboxId] = useState(ALL_BUSINESS_MAILBOXES)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)

  const refreshInboxUnreadCounts = useCallback(async () => {
    try {
      const summary = await getBusinessInboxUnreadSummary()
      setInboxUnreadByMailbox(summary.unreadByMailbox || {})
    } catch {
      // Keep the last known counts when the inbox is temporarily unavailable.
    }
  }, [])

  async function refresh() {
    const fresh = await getMyBusinessWorkspace()
    setOverview(fresh)
    setSelectedInboxMailboxId((current) => current === ALL_BUSINESS_MAILBOXES ? current : fresh.mailboxes.some((mailbox) => mailbox.id === current)
      ? current
      : fresh.membership.ownMailboxId || fresh.mailboxes[0]?.id || "")
    setError("")
    return fresh
  }

  useEffect(() => {
    let active = true
    getMyBusinessWorkspace()
      .then((fresh) => {
        if (!active) return
        setOverview(fresh)
        setSelectedInboxMailboxId((current) => current === ALL_BUSINESS_MAILBOXES ? current : fresh.membership.ownMailboxId || fresh.mailboxes[0]?.id || "")
      })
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
      .then((user) => {
        if (!active) return
        setAccountPhotoUrl(user?.profilePhotoUrl || null)
        setBusinessInboxUnreadBadgeScope(user?.businessInboxUnreadBadgeScope === "primary" ? "primary" : "all")
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!overview || !canOpenBusinessInbox(overview)) {
      setInboxUnreadByMailbox({})
      return
    }
    const refresh = () => { void refreshInboxUnreadCounts() }
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener("focus", refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [overview, refreshInboxUnreadCounts])

  useEffect(() => {
    if (!overview?.membership.permissions.canViewCampaigns) {
      setPendingCampaignApplications(0)
      return
    }
    let active = true
    let polling = false
    const refreshPendingCampaigns = async () => {
      if (polling) return
      polling = true
      try {
        const result = await listBusinessCampaigns("all")
        if (active) setPendingCampaignApplications(result.campaigns.reduce((total, campaign) => total + (campaign.pendingApplicationCount || 0), 0))
      } catch {
        // Keep the last known pending count during temporary network errors.
      } finally {
        polling = false
      }
    }
    const refresh = () => { void refreshPendingCampaigns() }
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener("focus", refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [overview])

  if (loading) return <main role="status" aria-label="Loading business workspace" className="app-canvas fixed inset-0 z-[20000] flex items-center justify-center"><BrandLoadingLogo className="h-16 w-16" /></main>
  if (error) return <main className="app-canvas flex min-h-dvh items-center justify-center px-5"><div className="max-w-md rounded-3xl border border-[#e8e4f0] bg-white p-7 text-center shadow-sm"><div className="text-sm font-bold text-[#2f2b54]">Could not open your workspace</div><p className="mt-2 text-xs leading-5 text-[#77718f]">{error}</p><button type="button" onClick={() => { setLoading(true); setError(""); void refresh().catch((cause: any) => setError(cause?.message || "Could not load the business workspace.")).finally(() => setLoading(false)) }} className="mt-4 h-9 rounded-full gradient-brand px-4 text-xs font-bold text-white">Try again</button></div></main>
  if (!overview) return null
  if (!canOpenBusinessPath(location.pathname, overview)) return <Navigate to={getBusinessLandingPath(overview)} replace />

  return <BusinessContext.Provider value={{ overview, refresh, setOverview, accountPhotoUrl, setAccountPhotoUrl, inboxUnreadByMailbox, businessInboxUnreadBadgeScope, setBusinessInboxUnreadBadgeScope, selectedInboxMailboxId, setSelectedInboxMailboxId, refreshInboxUnreadCounts }}>
    <PwaInstallProvider>
    <main className="app-canvas relative flex h-dvh overflow-hidden text-[#0f172a]">
      <BusinessNav overview={overview} accountPhotoUrl={accountPhotoUrl} inboxUnreadByMailbox={inboxUnreadByMailbox} businessInboxUnreadBadgeScope={businessInboxUnreadBadgeScope} pendingCampaignApplications={pendingCampaignApplications} />
      <div className="relative z-10 min-w-0 flex-1 overflow-auto pb-[68px] lg:pb-0">{children ?? <Outlet />}</div>
      <GlobalLoadingOverlay />
    </main>
    </PwaInstallProvider>
    <InAppInboxToasts mode="business" />
  </BusinessContext.Provider>
}
