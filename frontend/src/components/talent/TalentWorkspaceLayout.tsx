import { useEffect, useState } from "react"
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom"
import { Building2, FileText, Inbox, LayoutDashboard, PackageCheck, UserRound, UsersRound } from "lucide-react"
import { getMyTalentWorkspace, type TalentWorkspaceOverview } from "../../lib/api"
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

  const isTalentCreator = Boolean(workspace?.platformRole !== "Adm" && workspace?.creatorViews.some((view) => view.status === "active"))
  const canSeeManager = !isTalentCreator && workspace?.talentRoles.includes("manager")
  const canSeeCreator = isTalentCreator
  const unreadTalentThreads = workspace?.manager?.creators.reduce((sum, row) => sum + row.activity.unreadConversations, 0) || 0
  const pendingOffersCount = isTalentCreator ? Number(workspace?.pendingOffersCount || 0) : 0
  const isInbox = location.pathname.endsWith("/inbox")

  if (workspace && isTalentCreator && !location.pathname.endsWith("/overview") && !location.pathname.endsWith("/profile") && !location.pathname.endsWith("/offers")) {
    return <Navigate to="/talent/overview" replace />
  }

  return <div className="fixed inset-0 z-[100] flex bg-[#f7f6fa] text-[#201c35]">
    <TalentPeerChat workspace={workspace} />
    <aside className="hidden w-[72px] shrink-0 flex-col items-center bg-gradient-to-b from-[#4c4493] via-[#6c55aa] to-[#c33c9a] px-2.5 py-4 text-white shadow-lg lg:flex">
      <Link to={workspace && !isTalentCreator ? "/HomeCreator" : "/talent/overview"} aria-label={workspace && !isTalentCreator ? "Return to WeCollably" : "Talent overview"} className="mb-5"><BrandLogoMark src="/wecollably-white.svg" imageClassName="h-7 w-auto" trademarkClassName="text-white" /></Link>
      <div className="flex w-full flex-1 flex-col items-center gap-0.5">
        {canSeeManager && <NavLink end to="/talent" title="Roster" className={({ isActive }) => `grid h-10 w-10 place-items-center rounded-xl transition ${isActive ? "bg-white/20" : "hover:bg-white/10"}`}><UsersRound size={20} /></NavLink>}
        {canSeeManager && <NavLink to="/talent/inbox" title={`Creator inboxes${unreadTalentThreads ? ` · ${unreadTalentThreads} unread` : ""}`} className={({ isActive }) => `relative grid h-10 w-10 place-items-center rounded-xl transition ${isActive ? "bg-white/20" : "hover:bg-white/10"}`}><Inbox size={20} />{unreadTalentThreads > 0 && <span aria-label={`${unreadTalentThreads} unread messages`} className="absolute left-0.5 top-0.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{unreadTalentThreads > 99 ? "99+" : unreadTalentThreads}</span>}</NavLink>}
        {canSeeManager && <NavLink to="/talent/brands" title="Brands" className={({ isActive }) => `grid h-10 w-10 place-items-center rounded-xl transition ${isActive ? "bg-white/20" : "hover:bg-white/10"}`}><Building2 size={20} /></NavLink>}
        {canSeeManager && <NavLink to="/talent/templates" title="Email templates" className={({ isActive }) => `grid h-10 w-10 place-items-center rounded-xl transition ${isActive ? "bg-white/20" : "hover:bg-white/10"}`}><FileText size={20} /></NavLink>}
        {(canSeeManager || canSeeCreator) && <NavLink to="/talent/offers" title="Campaigns and PRs" className={({ isActive }) => `relative grid h-10 w-10 place-items-center rounded-xl transition ${isActive ? "bg-white/20" : "hover:bg-white/10"}`}><PackageCheck size={20} />{pendingOffersCount > 0 && <span className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-gradient-to-r from-[#f3bf3f] to-[#d4419d] px-1 text-center text-[8px] font-extrabold leading-4 text-white">{pendingOffersCount > 99 ? "99+" : pendingOffersCount}</span>}</NavLink>}
        {canSeeCreator && <NavLink to="/talent/overview" title="My talent overview" className={({ isActive }) => `grid h-10 w-10 place-items-center rounded-xl transition ${isActive ? "bg-white/20" : "hover:bg-white/10"}`}><LayoutDashboard size={20} /></NavLink>}
      </div>
      {canSeeManager && <NavLink to="/talent/profiles" title="Creator profiles" className={({ isActive }) => `grid h-10 w-10 shrink-0 place-items-center rounded-xl transition ${isActive ? "bg-white/20" : "text-white/90 hover:bg-white/10"}`}><UserRound size={20} /></NavLink>}
      {isTalentCreator && <NavLink to="/talent/profile" title="Profile and settings" className={({ isActive }) => `grid h-10 w-10 place-items-center rounded-xl transition ${isActive ? "bg-white/20" : "text-white/90 hover:bg-white/10"}`}><UserRound size={20} /></NavLink>}
    </aside>

    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <main className={isInbox ? "min-h-0 flex-1 overflow-hidden px-0 pb-[60px] lg:pb-0" : "min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-6 sm:px-8 sm:pt-8 lg:pb-8"}>
        <div className={isInbox ? "h-full min-h-0" : "mx-auto max-w-6xl"}>
          {!isTalentCreator && <div className="-mx-4 mb-4 flex h-12 items-center border-b border-[#e9e6ef] bg-white px-4 lg:hidden"><Link to="/HomeCreator" aria-label="Return to Creator workspace" title="Creator workspace" className="inline-flex items-center gap-2"><BrandLogoMark src="/wecollably.svg" imageClassName="h-7 w-auto" /><span className="text-[10px] font-bold text-[#807991]">Talent Manager</span></Link></div>}
          {error ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-semibold text-rose-700">{error}</div> : !workspace ? <div className="animate-pulse rounded-3xl border border-[#ebe7f1] bg-white p-8 text-sm text-[#8b849e]">Loading Talent workspace…</div> : <Outlet context={{ workspace }} />}
        </div>
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-around border-t border-[#e9e6ef] bg-white px-3 py-2.5 lg:hidden">
        {canSeeManager && <NavLink end to="/talent" className={({ isActive }) => `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-bold ${isActive ? "text-[#6553a3]" : "text-[#8b849e]"}`}><UsersRound size={19} />Roster</NavLink>}
        {canSeeManager && <NavLink to="/talent/inbox" className={({ isActive }) => `relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-bold ${isActive ? "text-[#6553a3]" : "text-[#8b849e]"}`}><Inbox size={19} />Inbox{unreadTalentThreads > 0 && <span aria-label={`${unreadTalentThreads} unread messages`} className="absolute left-1/2 top-0 inline-flex h-3.5 min-w-3.5 -translate-x-1/2 -translate-y-0.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{unreadTalentThreads > 99 ? "99+" : unreadTalentThreads}</span>}</NavLink>}
        {canSeeManager && <NavLink to="/talent/brands" className={({ isActive }) => `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-bold ${isActive ? "text-[#6553a3]" : "text-[#8b849e]"}`}><Building2 size={19} />Brands</NavLink>}
        {canSeeManager && <NavLink to="/talent/templates" className={({ isActive }) => `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-bold ${isActive ? "text-[#6553a3]" : "text-[#8b849e]"}`}><FileText size={19} />Templates</NavLink>}
        {(canSeeManager || canSeeCreator) && <NavLink to="/talent/offers" className={({ isActive }) => `relative flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-bold ${isActive ? "text-[#6553a3]" : "text-[#8b849e]"}`}><PackageCheck size={19} />Offers{pendingOffersCount > 0 && <span className="absolute right-1/4 top-0 min-w-4 rounded-full bg-gradient-to-r from-[#f3bf3f] to-[#d4419d] px-1 text-center text-[8px] font-extrabold leading-4 text-white">{pendingOffersCount > 99 ? "99+" : pendingOffersCount}</span>}</NavLink>}
        {canSeeManager && <NavLink to="/talent/profiles" className={({ isActive }) => `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-bold ${isActive ? "text-[#6553a3]" : "text-[#8b849e]"}`}><UserRound size={19} />Profiles</NavLink>}
        {canSeeCreator && <NavLink to="/talent/overview" className={({ isActive }) => `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-bold ${isActive ? "text-[#6553a3]" : "text-[#8b849e]"}`}><LayoutDashboard size={19} />My overview</NavLink>}
        {isTalentCreator && <NavLink to="/talent/profile" className={({ isActive }) => `flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-bold ${isActive ? "text-[#6553a3]" : "text-[#8b849e]"}`}><UserRound size={19} />Profile</NavLink>}
      </nav>
    </div>
  </div>
}
