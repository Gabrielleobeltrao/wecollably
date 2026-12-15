import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { Home, Tag, FileText, User, TagsIcon, Inbox, LayoutDashboard, MailCheck, Bell, BrainCircuit, Sparkles } from "lucide-react"
import { useSession } from "../../lib/authClient"
import { fetchCurrentUser, getInboxSummary, listAdminEmailMailboxes } from "../../lib/api"
import { BrandLogoMark } from "../BrandIdentity"

const ICON_PROPS = { size: 24, strokeWidth: 2.25, absoluteStrokeWidth: true } as const

export default function Menu() {
  const location = useLocation()
  const isAdminRoute = location.pathname.startsWith("/adm")
  // Role vem do session do BA (additionalFields incluem role/firstName/etc).
  // Fallback pro localStorage cobre o tick antes da session resolver.
  const { data: session } = useSession()
  const [role, setRole] = useState<string | null>(null)
  const [creatorPlan, setCreatorPlan] = useState<string | null>(null)
  const [creatorPlanActive, setCreatorPlanActive] = useState(false)
  const [adminUnreadInboxCount, setAdminUnreadInboxCount] = useState(0)
  const [creatorUnreadInboxCount, setCreatorUnreadInboxCount] = useState(0)

  useEffect(() => {
    let active = true
    const sessionRole = (session?.user as { role?: string } | undefined)?.role
    // Keep navigation in sync with the account currently authenticated by the
    // backend. BetterAuth/localStorage can briefly retain a previous role when
    // switching between Creator, Business, and Admin accounts.
    if (sessionRole) setRole(sessionRole)
    setCreatorPlan(null)
    setCreatorPlanActive(false)
    fetchCurrentUser({ globalLoading: false, timeoutMs: 12_000 })
      .then((user) => {
        if (!active) return
        setRole(user?.role ? String(user.role) : null)
        setCreatorPlan(String(user?.plan || "").toLowerCase())
        const expiresAt = user?.planExpiresAt ? new Date(user.planExpiresAt).getTime() : null
        const periodEnd = user?.stripe?.cancelAtPeriodEnd === true && user?.stripe?.currentPeriodEnd
          ? new Date(user.stripe.currentPeriodEnd).getTime()
          : null
        setCreatorPlanActive((expiresAt == null || (Number.isFinite(expiresAt) && expiresAt > Date.now()))
          && (periodEnd == null || (Number.isFinite(periodEnd) && periodEnd > Date.now())))
      })
      .catch(() => { if (active && !sessionRole) setRole(null) })
    return () => { active = false }
  }, [session?.user?.id, (session?.user as { role?: string } | undefined)?.role])

  useEffect(() => {
    const canLoadAdminInbox = role === "Adm" && isAdminRoute
    if (!canLoadAdminInbox) {
      setAdminUnreadInboxCount(0)
      return
    }

    let active = true
    const refreshUnreadCount = () => {
      void listAdminEmailMailboxes()
        .then(({ mailboxes }) => {
          if (active) setAdminUnreadInboxCount(mailboxes.reduce((total, mailbox) => total + (mailbox.unreadCount || 0), 0))
        })
        .catch(() => {/* Keep the last known count when the inbox is briefly unavailable. */})
    }

    refreshUnreadCount()
    const syncUnreadCount = (event: Event) => {
      const count = (event as CustomEvent<number>).detail
      if (Number.isFinite(count)) setAdminUnreadInboxCount(Math.max(0, count))
    }
    const timer = window.setInterval(refreshUnreadCount, 30_000)
    window.addEventListener("focus", refreshUnreadCount)
    window.addEventListener("admin-inbox-unread-count", syncUnreadCount)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener("focus", refreshUnreadCount)
      window.removeEventListener("admin-inbox-unread-count", syncUnreadCount)
    }
  }, [isAdminRoute, role])

  useEffect(() => {
    const canLoadCreatorInbox = !isAdminRoute && (role === "Creator" || role === "Adm")
    if (!canLoadCreatorInbox) {
      setCreatorUnreadInboxCount(0)
      return
    }

    let active = true
    let polling = false
    const refreshUnreadCount = async () => {
      if (polling) return
      polling = true
      try {
        let result = await getInboxSummary("active", false, { globalLoading: false })
        if (active && result.summary) setCreatorUnreadInboxCount(result.summary.unread)
        for (let attempt = 0; result.stale && attempt < 12 && active; attempt += 1) {
          await new Promise(resolve => window.setTimeout(resolve, 500))
          result = await getInboxSummary("active", false, { globalLoading: false })
          if (active && result.summary) setCreatorUnreadInboxCount(result.summary.unread)
        }
      } catch {
        // Keep the last known unread count through temporary network errors.
      } finally {
        polling = false
      }
    }

    refreshUnreadCount()
    const syncUnreadCount = (event: Event) => {
      const count = (event as CustomEvent<number>).detail
      if (Number.isFinite(count)) setCreatorUnreadInboxCount(Math.max(0, count))
    }
    const timer = window.setInterval(refreshUnreadCount, 30_000)
    window.addEventListener("focus", refreshUnreadCount)
    window.addEventListener("creator-inbox-unread-count", syncUnreadCount)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener("focus", refreshUnreadCount)
      window.removeEventListener("creator-inbox-unread-count", syncUnreadCount)
    }
  }, [isAdminRoute, role])

  // ====== DEFINIÇÃO DAS PÁGINAS ======
  const pageHome = {
    key: "home",
    label: "Home",
    path: "/HomeCreator",
    icon: <Home {...ICON_PROPS} />,
  }

  const pageBrands = {
    key: "brands",
    label: "Brands",
    path: "/brands",
    icon: <Tag {...ICON_PROPS} />,
  }

  const pageTemplate = {
    key: "template",
    label: "Templates",
    path: "/template",
    icon: <FileText {...ICON_PROPS} />,
  }

  const pageInbox = {
    key: "inbox",
    label: "Inbox",
    path: "/inbox",
    icon: <Inbox {...ICON_PROPS} />,
  }

  const pageCollabs = {
    key: "collabs",
    label: "Collabs",
    path: "/collabs",
    icon: <Sparkles {...ICON_PROPS} />,
  }

  const pageProfile = {
    key: "profile",
    label: "Profile",
    path: "/profile-influencer",
    icon: <User {...ICON_PROPS} />,
  }

  const pageAdmDashboard = {
    key: "admDashboard",
    label: "Overview",
    path: "/adm",
    icon: <LayoutDashboard {...ICON_PROPS} />,
  }

  const pageAdmManageBrands = {
    key: "manageBrands",
    label: "Brands",
    path: "/adm/brands",
    icon: <TagsIcon {...ICON_PROPS} />,
  }

  const pageAdmInbox = {
    key: "admInbox",
    label: "Inbox",
    path: "/adm/inbox",
    icon: <Inbox {...ICON_PROPS} />,
  }

  const pageAdmMarketing = {
    key: "admMarketing",
    label: "Marketing",
    path: "/adm/marketing",
    icon: <MailCheck {...ICON_PROPS} />,
  }

  const pageAdmNotifications = {
    key: "admNotifications",
    label: "Notifications",
    mobileLabel: "Alerts",
    path: "/adm/notifications",
    icon: <Bell {...ICON_PROPS} />,
  }

  const pageAdmAITeam = {
    key: "aiTeam",
    label: "AI Team",
    path: "/adm/ai-team",
    icon: <BrainCircuit {...ICON_PROPS} />,
  }

  // Users e Email logs são acessados pelos atalhos do Admin Overview.
  // O histórico detalhado de IA fica em AI Team → Execution Logs e Usage & Costs.

  // 🔒 Página de busca de e-mails (desativada)
  // const pageAdmSearchEmail = {
  //   key: "searchEmail",
  //   path: "/adm/searchemail",
  //   icon: (
  //     <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24">
  //       <path
  //         fill="currentColor"
  //         d="M13 19c0-.34.04-.67.09-1H4V8l8 5l8-5v5.09c.72.12 1.39.37 2 .72V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h9.09c-.05-.33-.09-.66-.09-1m7-13l-8 5l-8-5zm0 9v3h3v2h-3v3h-2v-3h-3v-2h3v-3z"
  //       />
  //     </svg>
  //   ),
  // }

  // =========================================================
  // DESKTOP
  // =========================================================
  function SidebarDesktop() {
    const canSeeCollabs = role === "Creator" && creatorPlan === "max" && creatorPlanActive
    const pages = isAdminRoute
      ? [pageAdmDashboard, pageAdmManageBrands, pageAdmInbox, pageAdmMarketing, pageAdmNotifications, pageAdmAITeam]
      : [pageHome, pageInbox, pageBrands, pageTemplate, ...(canSeeCollabs ? [pageCollabs] : [])]

    return (
      <aside className="hidden lg:block w-fit h-full flex-shrink-0 p-3 lg:py-6 lg:pl-6 lg:pr-0 z-30">
        <div className="flex flex-col justify-between items-center w-[64px] h-full pt-[20px] pb-[24px] gradient-brand rounded-[24px]">
          <div className="flex shrink-0 flex-col items-center w-full">
            <Link to={pageHome.path} aria-label="Back to creator home" className="flex shrink-0 items-center justify-center">
              <BrandLogoMark src="/wecollably-white.svg" imageClassName="h-[40px] w-auto" trademarkClassName="text-white" />
            </Link>
            <div className="mt-[24px] flex shrink-0 flex-col w-full gap-[2px]">
              {(role === "Creator" || role === "Adm") && (
                pages.map(page => (
                  <Link
                    key={page.key}
                    to={page.path}
                    data-tour-desktop={!isAdminRoute ? `nav-${page.key}` : undefined}
                    aria-label={page.label}
                    title={page.label}
                    className="relative flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] px-[5px] text-white"
                  >
                    <span className="relative flex h-6 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">
                      {page.icon}
                      {page.key === "admInbox" && adminUnreadInboxCount > 0 && <span aria-label={`${adminUnreadInboxCount} unread emails`} title={`${adminUnreadInboxCount} unread emails`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{adminUnreadInboxCount > 99 ? "99+" : adminUnreadInboxCount}</span>}
                      {page.key === "inbox" && creatorUnreadInboxCount > 0 && <span aria-label={`${creatorUnreadInboxCount} unread messages`} title={`${creatorUnreadInboxCount} unread messages`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{creatorUnreadInboxCount > 99 ? "99+" : creatorUnreadInboxCount}</span>}
                    </span>
                    <span className="flex h-[10px] items-center justify-center max-w-[54px] truncate text-[9px] font-semibold leading-[10px] tracking-[.01em] text-white/90">{page.label}</span>
                    <span
                      className={`absolute right-0 top-0 h-full w-[5px] rounded-l-[3px] ${
                        location.pathname === page.path || (page.key === "aiTeam" && location.pathname.startsWith(`${page.path}/`)) ? "bg-white" : "bg-opacity-0"
                      }`}
                    />
                  </Link>
                ))
              )}
            </div>
          </div>

          {(role === "Creator" || role === "Adm") && (
            <div className="flex flex-col w-full">
              <Link to={pageProfile.path} aria-label={pageProfile.label} title={pageProfile.label} className="relative flex h-[48px] w-full shrink-0 flex-col items-center justify-center gap-[2px] px-[5px] text-white">
                <span className="flex h-6 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">{pageProfile.icon}</span>
                <span className="flex h-[10px] items-center justify-center max-w-[54px] truncate text-[9px] font-semibold leading-[10px] tracking-[.01em] text-white/90">{pageProfile.label}</span>
                <span
                  className={`absolute right-0 top-0 h-full w-[5px] rounded-l-[3px] ${
                    location.pathname === pageProfile.path ? "bg-white" : "bg-opacity-0"
                  }`}
                />
              </Link>
            </div>
          )}
        </div>
      </aside>
    )
  }

  // =========================================================
  // MOBILE NAV
  // =========================================================
  function BottomNavMobile() {
    const isAdm = role === "Adm"
    const adminMode = isAdm && isAdminRoute
    const canSeeCollabs = role === "Creator" && creatorPlan === "max" && creatorPlanActive
    const navPages = adminMode
      ? [pageAdmDashboard, pageAdmManageBrands, pageAdmInbox, pageAdmMarketing, pageAdmNotifications, pageAdmAITeam]
      : [pageInbox, pageBrands, pageTemplate, ...(canSeeCollabs ? [pageCollabs] : [])]
    const navItemSize = adminMode ? "h-[34px] w-[34px]" : "h-[40px] w-[40px]"
    const navIconClass = adminMode ? "[&_svg]:h-5 [&_svg]:w-5" : "[&_svg]:h-6 [&_svg]:w-6"

    // O logo sempre volta ao espaço do creator; os quatro itens ao lado mudam
    // conforme a área atual (creator ou administração).
    const leftGroup: Array<{ key: string; render: React.ReactNode }> = [
      {
        key: "logo",
        render: (
          <Link to={pageHome.path} aria-label="Back to creator home" title={pageHome.label} className="flex h-[40px] w-[40px] items-center justify-center text-white">
            <BrandLogoMark src="/wecollably-white.svg" imageClassName="h-[28px] w-auto" trademarkClassName="text-white" />
          </Link>
        ),
      },
    ]
    navPages.forEach(page => leftGroup.push({
      key: page.key,
      render: (
        <Link
          to={page.path}
          data-tour-mobile={!adminMode && page.key !== "home" ? `nav-${page.key}` : undefined}
          aria-label={page.label}
          title={page.label}
          className={`flex ${navItemSize} items-center justify-center text-white ${location.pathname === page.path || (page.key === "aiTeam" && location.pathname.startsWith(`${page.path}/`)) ? "rounded-full bg-white/15" : ""}`}
        >
          <div className={`relative ${navIconClass}`}>
            {page.icon}
            {page.key === "admInbox" && adminUnreadInboxCount > 0 && <span aria-label={`${adminUnreadInboxCount} unread emails`} title={`${adminUnreadInboxCount} unread emails`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{adminUnreadInboxCount > 99 ? "99+" : adminUnreadInboxCount}</span>}
            {page.key === "inbox" && creatorUnreadInboxCount > 0 && <span aria-label={`${creatorUnreadInboxCount} unread messages`} title={`${creatorUnreadInboxCount} unread messages`} className="absolute -left-1 -top-1.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-white bg-white px-0.5 text-[8px] font-extrabold leading-none tabular-nums text-[#5e51a8] shadow-sm">{creatorUnreadInboxCount > 99 ? "99+" : creatorUnreadInboxCount}</span>}
          </div>
        </Link>
      ),
    }))

    // Direita: só Profile (logout vive no Profile page)
    const rightGroup: Array<{ key: string; render: React.ReactNode }> = [
      {
        key: pageProfile.key,
        render: (
          <Link to={pageProfile.path} aria-label={pageProfile.label} title={pageProfile.label} className={`flex ${adminMode ? "h-[34px] w-[34px]" : "h-[40px] w-[40px]"} items-center justify-center text-white`}>
            <div className={navIconClass}>{pageProfile.icon}</div>
          </Link>
        ),
      },
    ]

    return (
      <>
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-[200]">
          <div className="mx-auto max-w-[420px] px-3 pt-[8px] pb-[8px]">
            <div className={`rounded-[18px] gradient-brand text-white shadow-xl flex items-center justify-between ${adminMode ? "gap-1 px-2 py-1.5" : "px-3 py-1.5"}`}>
              <div className={`flex items-center ${adminMode ? "gap-1" : "gap-2"}`}>
                {leftGroup.map(col => (
                  <div key={col.key} className="flex items-center justify-center">{col.render}</div>
                ))}
              </div>
              <div className={`flex items-center ${adminMode ? "gap-1" : "gap-2"}`}>
                {rightGroup.map(col => (
                  <div key={col.key} className="flex items-center justify-center">{col.render}</div>
                ))}
              </div>
            </div>
          </div>
        </nav>

      </>
    )
  }

  return (
    <>
      <SidebarDesktop />
      <BottomNavMobile />
    </>
  )
}
