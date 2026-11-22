import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { Home, Tag, FileText, User, TagsIcon, Inbox, LayoutDashboard, MoreHorizontal, Megaphone, MailCheck } from "lucide-react"
import Portal from "../Portal"
import IconButton from "../IconButton"
import { useSession } from "../../lib/authClient"

const ICON_PROPS = { size: 24, strokeWidth: 2.25, absoluteStrokeWidth: true } as const

export default function Menu() {
  const location = useLocation()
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
    path: "/HomeCreator",
    icon: <Home {...ICON_PROPS} />,
  }

  const pageBrands = {
    key: "brands",
    path: "/brands",
    icon: <Tag {...ICON_PROPS} />,
  }

  const pageTemplate = {
    key: "template",
    path: "/template",
    icon: <FileText {...ICON_PROPS} />,
  }

  const pageInbox = {
    key: "inbox",
    path: "/inbox",
    icon: <Inbox {...ICON_PROPS} />,
  }

  const pageCampaigns = {
    key: "campaigns",
    path: "/campaigns",
    icon: <Megaphone {...ICON_PROPS} />,
  }

  const pageProfile = {
    key: "profile",
    path: "/profile-influencer",
    icon: <User {...ICON_PROPS} />,
  }

  const pageAdmDashboard = {
    key: "admDashboard",
    path: "/adm",
    icon: <LayoutDashboard {...ICON_PROPS} />,
  }

  const pageAdmManageBrands = {
    key: "manageBrands",
    path: "/adm/brands",
    icon: <TagsIcon {...ICON_PROPS} />,
  }

  const pageAdmMarketing = {
    key: "admMarketing",
    path: "/adm/marketing",
    icon: <MailCheck {...ICON_PROPS} />,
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
    return (
      <aside className="hidden lg:block w-fit h-full flex-shrink-0 p-3 lg:py-6 lg:pl-6 lg:pr-0 z-30">
        <div className="flex flex-col justify-between items-center w-[64px] h-full pt-[20px] pb-[24px] gradient-brand rounded-[24px]">
          <div className="flex flex-col items-center w-full">
            <img src="/wecollably-white.svg" className="h-[40px] w-auto" />
            <div className="flex flex-col w-full mt-[28px] gap-[4px]">
              {(role === "Creator" || role === "Adm") && (
                <>
                  {[pageHome, pageInbox, pageBrands, pageTemplate, pageCampaigns].map(page => (
                    <Link
                      key={page.key}
                      to={page.path}
                      data-tour-desktop={`nav-${page.key}`}
                      className="flex w-full h-[44px] justify-center items-center"
                    >
                      <IconButton icon={page.icon} className="text-white ml-[20px] [&_svg]:w-6 [&_svg]:h-6" />
                      <div
                        className={`h-full w-[5px] rounded-l-[3px] ml-auto ${
                          location.pathname === page.path ? "bg-white" : "bg-opacity-0"
                        }`}
                      />
                    </Link>
                  ))}
                </>
              )}
              {role === "Adm" && (
                <>
                  <div className="h-[1px] bg-white/20 w-3/4 self-center my-3" />
                  {/* Sidebar mostra só Dashboard + Manage Brands. Users / Email logs /
                      AI logs movidos pra botões DENTRO do Admin Overview (menos clutter). */}
                  {[pageAdmDashboard, pageAdmManageBrands, pageAdmMarketing].map(page => (
                    <Link key={page.key} to={page.path} className="flex w-full h-[44px] justify-center items-center">
                      <IconButton icon={page.icon} className="text-white ml-[20px] [&_svg]:w-6 [&_svg]:h-6" />
                      <div
                        className={`h-full w-[5px] rounded-l-[3px] ml-auto ${
                          location.pathname === page.path ? "bg-white" : "bg-opacity-0"
                        }`}
                      />
                    </Link>
                  ))}
                  {/* Link para página de busca de e-mails removido */}
                </>
              )}
            </div>
          </div>

          {(role === "Creator" || role === "Adm") && (
            <div className="flex flex-col w-full">
              <Link to={pageProfile.path} className="flex w-full h-[44px] justify-center items-center">
                <IconButton icon={pageProfile.icon} className="text-white ml-[20px] [&_svg]:w-6 [&_svg]:h-6" />
                <div
                  className={`h-full w-[5px] rounded-l-[3px] ml-auto ${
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

    // Esquerda: logo + main nav (mesma ordem do desktop: Home → Inbox → Brands → Templates).
    const leftGroup: Array<{ key: string; render: React.ReactNode }> = [
      {
        key: "logo",
        render: (
          <Link to={pageHome.path} className="flex items-center justify-center w-[40px] h-[40px]">
            <img src="/wecollably-white.svg" className="h-[28px] w-auto" />
          </Link>
        ),
      },
      {
        key: pageInbox.key,
        render: (
          <Link to={pageInbox.path} data-tour-mobile="nav-inbox" className="flex items-center justify-center w-[40px] h-[40px] text-white">
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageInbox.icon}</div>
          </Link>
        ),
      },
      {
        key: pageBrands.key,
        render: (
          <Link to={pageBrands.path} data-tour-mobile="nav-brands" className="flex items-center justify-center w-[40px] h-[40px] text-white">
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageBrands.icon}</div>
          </Link>
        ),
      },
      {
        key: pageTemplate.key,
        render: (
          <Link to={pageTemplate.path} data-tour-mobile="nav-template" className="flex items-center justify-center w-[40px] h-[40px] text-white">
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageTemplate.icon}</div>
          </Link>
        ),
      },
      {
        key: pageCampaigns.key,
        render: (
          <Link to={pageCampaigns.path} className="flex items-center justify-center w-[40px] h-[40px] text-white">
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageCampaigns.icon}</div>
          </Link>
        ),
      },
    ]
    const [moreOpen, setMoreOpen] = useState(false)
    // Mobile mais-menu replica a sidebar desktop: só Overview + Manage Brands.
    // Users / Email logs / AI logs ficam acessíveis pelos botões DENTRO do
    // Admin Overview (consistente entre desktop + mobile).
    const admPages = [pageAdmDashboard, pageAdmManageBrands, pageAdmMarketing]
    const admLabels: Record<string, string> = {
      [pageAdmDashboard.key]:    "Overview",
      [pageAdmManageBrands.key]: "Manage brands",
      [pageAdmMarketing.key]:    "Email Center",
    }

    if (isAdm) {
      leftGroup.push({
        key: "more-adm",
        render: (
          <button
            type="button"
            onClick={() => setMoreOpen(v => !v)}
            aria-label="More admin pages"
            className="relative flex items-center justify-center w-[40px] h-[40px] text-white"
          >
            <MoreHorizontal {...ICON_PROPS} />
            {moreOpen && <span className="absolute inset-0 rounded-full bg-white/15" />}
          </button>
        ),
      })
    }

    // Direita: só Profile (logout vive no Profile page)
    const rightGroup: Array<{ key: string; render: React.ReactNode }> = [
      {
        key: pageProfile.key,
        render: (
          <Link to={pageProfile.path} className="flex items-center justify-center w-[40px] h-[40px] text-white">
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageProfile.icon}</div>
          </Link>
        ),
      },
    ]

    return (
      <>
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-[200]">
          <div className="mx-auto max-w-[420px] px-3 pt-[8px] pb-[8px]">
            <div className="rounded-[18px] gradient-brand text-white shadow-xl flex items-center justify-between px-3 py-1.5">
              <div className="flex items-center gap-2">
                {leftGroup.map(col => (
                  <div key={col.key} className="flex items-center justify-center">{col.render}</div>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {rightGroup.map(col => (
                  <div key={col.key} className="flex items-center justify-center">{col.render}</div>
                ))}
              </div>
            </div>
          </div>
        </nav>

        {/* Admin "More" popover — slides up above the bottom bar */}
        {moreOpen && isAdm && (
          <Portal>
            <div
              className="lg:hidden fixed inset-0 z-[199] bg-black/30"
              onClick={() => setMoreOpen(false)}
            />
            <div className="lg:hidden fixed bottom-[64px] left-0 right-0 z-[201] px-3 pb-2">
              <div className="mx-auto max-w-[420px] rounded-[18px] bg-white border border-[#e6e8ec] shadow-2xl overflow-hidden">
                <div className="px-4 pt-3 pb-2 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
                  Admin
                </div>
                <ul>
                  {admPages.map(p => {
                    const isActive = location.pathname === p.path
                    return (
                      <li key={p.key}>
                        <Link
                          to={p.path}
                          onClick={() => setMoreOpen(false)}
                          className={`flex items-center gap-3 px-4 py-3 text-sm font-semibold transition ${
                            isActive
                              ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
                              : "text-[#2f2b54] hover:bg-[#f0f2f6]"
                          }`}
                        >
                          <div className={`[&_svg]:w-5 [&_svg]:h-5 ${isActive ? "text-white" : "text-[#6f6aa1]"}`}>
                            {p.icon}
                          </div>
                          {admLabels[p.key] || p.key}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            </div>
          </Portal>
        )}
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
