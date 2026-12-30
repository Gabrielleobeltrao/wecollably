import { useEffect, useState } from "react"
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom"
import { Building2, FileText, Inbox, LayoutDashboard, PackageCheck, Tag, UserRound, UsersRound } from "lucide-react"
import { getMyTalentWorkspace, type TalentWorkspaceOverview } from "../../lib/api"
import GlobalLoadingOverlay from "../GlobalLoadingOverlay"
import { BrandLogoMark } from "../BrandIdentity"
import TalentPeerChat from "./TalentPeerChat"

export default function TalentWorkspaceLayout() {
  const [workspace, setWorkspace] = useState<TalentWorkspaceOverview | null>(null)
  const [error, setError] = useState("")
  const location = useLocation()

  useEffect(() => {
    let live = true
    getMyTalentWorkspace().then((data) => { if (live) setWorkspace(data) }).catch((reason) => {
      if (!live) return
      setError(reason instanceof Error ? reason.message : "Could not load your Talent workspace")
    })
    return () => { live = false }
  }, [location.pathname])

  useEffect(() => {
    const refreshWorkspace = () => {
      getMyTalentWorkspace().then(setWorkspace).catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load your Talent workspace"))
    }
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") refreshWorkspace()
    }
    // Keep Lifetime activity counters fresh while another Talent account
    // records delegated sends. No realtime transport is configured here.
    const interval = window.setInterval(refreshIfVisible, 10_000)
    window.addEventListener("talent:offers-updated", refreshWorkspace)
    window.addEventListener("talent:activity-updated", refreshWorkspace)
    window.addEventListener("focus", refreshIfVisible)
    document.addEventListener("visibilitychange", refreshIfVisible)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener("talent:offers-updated", refreshWorkspace)
      window.removeEventListener("talent:activity-updated", refreshWorkspace)
      window.removeEventListener("focus", refreshIfVisible)
      document.removeEventListener("visibilitychange", refreshIfVisible)
    }
  }, [])

  const isTalentCreator = Boolean(workspace?.platformRole !== "Adm" && workspace?.creatorViews.some((view) => view.status === "active"))
  const canSeeManager = !isTalentCreator && workspace?.talentRoles.includes("manager")
  const canSeeCreator = isTalentCreator
  const unreadTalentThreads = workspace?.manager?.creators.reduce((sum, row) => sum + row.activity.unreadConversations, 0) || 0
  const offersNotificationCount = canSeeManager ? Number(workspace?.managerOfferNotificationsCount || 0) : isTalentCreator ? Number(workspace?.pendingOffersCount || 0) : 0
  const isInbox = location.pathname.endsWith("/inbox")

  if (workspace && isTalentCreator && !location.pathname.endsWith("/overview") && !location.pathname.endsWith("/brand-contacts") && !location.pathname.endsWith("/profile") && !location.pathname.endsWith("/offers")) {
    return <Navigate to="/talent/overview" replace />
  }

  return <div className="fixed inset-0 z-[100] flex bg-[#f7f6fa] text-[#201c35]">
    <GlobalLoadingOverlay />
    <TalentPeerChat workspace={workspace} />
    <aside className="hidden w-[72px] shrink-0 flex-col items-center bg-gradient-to-b from-[#4c4493] via-[#6c55aa] to-[#c33c9a] px-2.5 py-4 text-white shadow-lg lg:flex">
      <Link to={workspace && !isTalentCreator ? "/HomeCreator" : "/talent/overview"} aria-label={workspace && !isTalentCreator ? "Return to WeCollably" : "Talent overview"} className="mb-5"><BrandLogoMark src="/wecollably-white.svg" imageClassName="h-7 w-auto" trademarkClassName="text-white" /></Link>
      <div className="flex w-full flex-1 flex-col items-center gap-0.5">
        {canSeeManager && <NavLink end to="/talent" title="Roster" className={({ isActive }) => `flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "hover:bg-white/10"}`}><span className="flex h-5 items-center justify-center"><UsersRound size={19} /></span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Roster</span></NavLink>}
        {canSeeManager && <NavLink to="/talent/inbox" title={`Creator inboxes${unreadTalentThreads ? ` · ${unreadTalentThreads} unread` : ""}`} className={({ isActive }) => `relative flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "hover:bg-white/10"}`}><span className="relative flex h-5 items-center justify-center"><Inbox size={19} />{unreadTalentThreads > 0 && <span aria-label={`${unreadTalentThreads} unread messages`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{unreadTalentThreads > 99 ? "99+" : unreadTalentThreads}</span>}</span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Inbox</span></NavLink>}
        {canSeeManager && <NavLink to="/talent/brands" title="Brands" className={({ isActive }) => `flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "hover:bg-white/10"}`}><span className="flex h-5 items-center justify-center"><Building2 size={19} /></span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Brands</span></NavLink>}
        {canSeeManager && <NavLink to="/talent/templates" title="Email templates" className={({ isActive }) => `flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "hover:bg-white/10"}`}><span className="flex h-5 items-center justify-center"><FileText size={19} /></span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Templates</span></NavLink>}
        {canSeeCreator && <NavLink to="/talent/overview" title="My talent overview" className={({ isActive }) => `flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "hover:bg-white/10"}`}><span className="flex h-5 items-center justify-center"><LayoutDashboard size={19} /></span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Overview</span></NavLink>}
        {canSeeCreator && <NavLink to="/talent/brand-contacts" title="Brand contacts" className={({ isActive }) => `flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "hover:bg-white/10"}`}><span className="flex h-5 items-center justify-center"><Tag size={19} strokeWidth={2.25} /></span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Brands</span></NavLink>}
        {(canSeeManager || canSeeCreator) && <NavLink to="/talent/offers" title={`Campaigns and PRs${offersNotificationCount ? ` · ${offersNotificationCount} ${canSeeManager ? "new creator decisions" : "waiting for review"}` : ""}`} className={({ isActive }) => `relative flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "hover:bg-white/10"}`}><span className="relative flex h-5 items-center justify-center"><PackageCheck size={19} />{offersNotificationCount > 0 && <span aria-label={`${offersNotificationCount} offer notifications`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{offersNotificationCount > 99 ? "99+" : offersNotificationCount}</span>}</span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Offers</span></NavLink>}
      </div>
      {canSeeManager && <NavLink to="/talent/profiles" title="Creator profiles" className={({ isActive }) => `flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "text-white/90 hover:bg-white/10"}`}><span className="flex h-5 items-center justify-center"><UserRound size={19} /></span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Profile</span></NavLink>}
      {isTalentCreator && <NavLink to="/talent/profile" title="Profile and settings" className={({ isActive }) => `flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] rounded-xl px-0.5 text-white transition ${isActive ? "bg-white/15" : "text-white/90 hover:bg-white/10"}`}><span className="flex h-5 items-center justify-center"><UserRound size={19} /></span><span className="max-w-full truncate text-[8px] font-semibold leading-[10px] text-white/90">Profile</span></NavLink>}
    </aside>

    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <main className={isInbox ? "min-h-0 flex-1 overflow-hidden px-0 pb-[60px] lg:pb-0" : "min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-6 sm:px-8 sm:pt-8 lg:pb-8"}>
        <div className={isInbox ? "h-full min-h-0" : "mx-auto max-w-6xl"}>
          {error ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-semibold text-rose-700">{error}</div> : !workspace ? <div className="animate-pulse rounded-3xl border border-[#ebe7f1] bg-white p-8 text-sm text-[#8b849e]">Loading Talent workspace…</div> : <Outlet context={{ workspace }} />}
        </div>
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between bg-gradient-to-r from-[#4c4493] via-[#6c55aa] to-[#c33c9a] px-3 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] text-white shadow-[0_-8px_24px_rgba(58,42,94,.16)] lg:hidden">
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Link to={workspace && !isTalentCreator ? "/HomeCreator" : "/talent/overview"} aria-label={workspace && !isTalentCreator ? "Return to WeCollably" : "Talent overview"} title={workspace && !isTalentCreator ? "Return to WeCollably" : "Talent overview"} className="flex h-9 w-9 shrink-0 items-center justify-center text-white"><BrandLogoMark src="/wecollably-white.svg" imageClassName="h-6 w-auto" trademarkClassName="text-white" /></Link>
              {canSeeManager && <NavLink end to="/talent" aria-label="Roster" title="Roster" className={({ isActive }) => `grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><UsersRound size={22} /></NavLink>}
              {canSeeManager && <NavLink to="/talent/inbox" aria-label="Creator inboxes" title="Creator inboxes" className={({ isActive }) => `grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><span className="relative grid h-6 w-6 place-items-center"><Inbox size={22} />{unreadTalentThreads > 0 && <span aria-label={`${unreadTalentThreads} unread messages`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{unreadTalentThreads > 99 ? "99+" : unreadTalentThreads}</span>}</span></NavLink>}
              {canSeeManager && <NavLink to="/talent/brands" aria-label="Brands" title="Brands" className={({ isActive }) => `grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><Building2 size={22} /></NavLink>}
              {canSeeManager && <NavLink to="/talent/templates" aria-label="Email templates" title="Email templates" className={({ isActive }) => `grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><FileText size={22} /></NavLink>}
              {canSeeCreator && <NavLink to="/talent/overview" aria-label="Talent overview" title="Talent overview" className={({ isActive }) => `grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><LayoutDashboard size={22} /></NavLink>}
              {canSeeCreator && <NavLink to="/talent/brand-contacts" aria-label="Brand contacts" title="Brand contacts" className={({ isActive }) => `grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><Tag size={22} strokeWidth={2.25} /></NavLink>}
              {(canSeeManager || canSeeCreator) && <NavLink to="/talent/offers" aria-label="Campaigns and PRs" title="Campaigns and PRs" className={({ isActive }) => `grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><span className="relative grid h-6 w-6 place-items-center"><PackageCheck size={22} />{offersNotificationCount > 0 && <span aria-label={`${offersNotificationCount} offer notifications`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{offersNotificationCount > 99 ? "99+" : offersNotificationCount}</span>}</span></NavLink>}
            </div>
            <div className="flex shrink-0 items-center">
              {canSeeManager && <NavLink to="/talent/profiles" aria-label="Creator profiles" title="Creator profiles" className={({ isActive }) => `grid h-9 w-9 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><UserRound size={22} /></NavLink>}
              {isTalentCreator && <NavLink to="/talent/profile" aria-label="Profile and settings" title="Profile and settings" className={({ isActive }) => `grid h-9 w-9 place-items-center rounded-full transition ${isActive ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10"}`}><UserRound size={22} /></NavLink>}
            </div>
          </div>
      </nav>
    </div>
  </div>
}
