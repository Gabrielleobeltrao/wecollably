import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { Home, Tag, FileText, User, TagsIcon, Inbox, LayoutDashboard, Megaphone, MailCheck, Bell } from "lucide-react"
import { useSession } from "../../lib/authClient"

const ICON_PROPS = { size: 24, strokeWidth: 2.25, absoluteStrokeWidth: true } as const

export default function Menu() {
  const location = useLocation()
  const isAdminRoute = location.pathname.startsWith("/adm")
  // Role vem do session do BA (additionalFields incluem role/firstName/etc).
  // Fallback pro localStorage cobre o tick antes da session resolver.
  const { data: session } = useSession()
  const [role, setRole] = useState<string | null>(null)

  useEffect(() => {
    const sessionRole = (session?.user as { role?: string } | undefined)?.role
    if (sessionRole) {
      setRole(sessionRole)
      return
    }
    const raw = localStorage.getItem("user")
    if (raw) {
      try { setRole(JSON.parse(raw)?.role ?? null) } catch { setRole(null) }
    }
  }, [session])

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

  const pageCampaigns = {
    key: "campaigns",
    label: "Campaigns",
    path: "/campaigns",
    icon: <Megaphone {...ICON_PROPS} />,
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

  // Users, Email logs, AI logs movidos pra botões DENTRO do Admin Overview.
  // Mantidos como rotas (/adm/users, /adm/emails, /adm/ai-logs) — só não
  // aparecem mais na navegação primária.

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
    const pages = isAdminRoute
      ? [pageAdmDashboard, pageAdmManageBrands, pageAdmMarketing, pageAdmNotifications]
      : [pageHome, pageInbox, pageBrands, pageTemplate, pageCampaigns]

    return (
      <aside className="hidden lg:block w-fit h-full flex-shrink-0 p-3 lg:py-6 lg:pl-6 lg:pr-0 z-30">
        <div className="flex flex-col justify-between items-center w-[64px] h-full pt-[20px] pb-[24px] gradient-brand rounded-[24px]">
          <div className="flex flex-col items-center w-full">
            <Link to={pageHome.path} aria-label="Back to creator home" className="flex items-center justify-center">
              <img src="/wecollably-white.svg" className="h-[40px] w-auto" />
            </Link>
            <div className="flex flex-col w-full mt-[28px] gap-[4px]">
              {(role === "Creator" || role === "Adm") && (
                pages.map(page => (
                  <Link
                    key={page.key}
                    to={page.path}
                    data-tour-desktop={!isAdminRoute ? `nav-${page.key}` : undefined}
                    aria-label={page.label}
                    title={page.label}
                    className="relative flex w-full h-[54px] flex-col items-center justify-center gap-[3px] px-[5px] text-white"
                  >
                    <span className="flex h-6 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">{page.icon}</span>
                    <span className="max-w-[54px] truncate text-[9px] font-semibold leading-[10px] tracking-[.01em] text-white/90">{page.label}</span>
                    <span
                      className={`absolute right-0 top-0 h-full w-[5px] rounded-l-[3px] ${
                        location.pathname === page.path ? "bg-white" : "bg-opacity-0"
                      }`}
                    />
                  </Link>
                ))
              )}
            </div>
          </div>

          {(role === "Creator" || role === "Adm") && (
            <div className="flex flex-col w-full">
              <Link to={pageProfile.path} aria-label={pageProfile.label} title={pageProfile.label} className="relative flex w-full h-[54px] flex-col items-center justify-center gap-[3px] px-[5px] text-white">
                <span className="flex h-6 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">{pageProfile.icon}</span>
                <span className="max-w-[54px] truncate text-[9px] font-semibold leading-[10px] tracking-[.01em] text-white/90">{pageProfile.label}</span>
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
    const navPages = adminMode
      ? [pageAdmDashboard, pageAdmManageBrands, pageAdmMarketing, pageAdmNotifications]
      : [pageInbox, pageBrands, pageTemplate, pageCampaigns]

    // O logo sempre volta ao espaço do creator; os quatro itens ao lado mudam
    // conforme a área atual (creator ou administração).
    const leftGroup: Array<{ key: string; render: React.ReactNode }> = [
      {
        key: "logo",
        render: (
          <Link to={pageHome.path} aria-label="Back to creator home" title={pageHome.label} className="flex h-[40px] w-full min-w-0 flex-col items-center justify-center gap-px text-white">
            <img src="/wecollably-white.svg" className="h-[20px] w-auto" />
            <span className="max-w-full truncate text-center text-[8px] font-semibold leading-[9px] tracking-[-.01em] text-white/90">{pageHome.label}</span>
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
          className={`flex h-[40px] w-full min-w-0 flex-col items-center justify-center gap-px text-white ${location.pathname === page.path ? "rounded-[12px] bg-white/15" : ""}`}
        >
          <div className="[&_svg]:h-5 [&_svg]:w-5">{page.icon}</div>
          <span className="max-w-full truncate text-center text-[8px] font-semibold leading-[9px] tracking-[-.01em] text-white/90">{"mobileLabel" in page ? String(page.mobileLabel || page.label) : page.label}</span>
        </Link>
      ),
    }))

    // Direita: só Profile (logout vive no Profile page)
    const rightGroup: Array<{ key: string; render: React.ReactNode }> = [
      {
        key: pageProfile.key,
        render: (
          <Link to={pageProfile.path} aria-label={pageProfile.label} title={pageProfile.label} className="flex h-[40px] w-full min-w-0 flex-col items-center justify-center gap-px text-white">
            <div className="[&_svg]:h-5 [&_svg]:w-5">{pageProfile.icon}</div>
            <span className="max-w-full truncate text-center text-[8px] font-semibold leading-[9px] tracking-[-.01em] text-white/90">{pageProfile.label}</span>
          </Link>
        ),
      },
    ]

    return (
      <>
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-[200]">
          <div className="mx-auto max-w-[420px] px-3 pt-[8px] pb-[8px]">
            <div className="rounded-[18px] gradient-brand text-white shadow-xl flex items-center justify-between px-1.5 py-1.5">
              <div className="flex min-w-0 flex-1 items-center">
                {leftGroup.map(col => (
                  <div key={col.key} className="flex min-w-0 flex-1 items-center justify-center">{col.render}</div>
                ))}
              </div>
              <div className="ml-1 flex w-10 shrink-0 items-center justify-center">
                {rightGroup.map(col => (
                  <div key={col.key} className="flex w-full items-center justify-center">{col.render}</div>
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
