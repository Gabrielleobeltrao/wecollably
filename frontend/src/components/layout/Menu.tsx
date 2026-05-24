import { useEffect, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { Home, Tag, FileText, User, TagsIcon, LayoutGrid, Inbox, LogOut } from "lucide-react"
import IconButton from "../IconButton"

const ICON_PROPS = { size: 24, strokeWidth: 2.25, absoluteStrokeWidth: true } as const

type MenuProps = {
  mobileMoreOpen: boolean
  toggleMobileMore: () => void
  closeMobileMore: () => void
}

export default function Menu({
  mobileMoreOpen,
  toggleMobileMore,
  closeMobileMore,
}: MenuProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const [role, setRole] = useState<string | null>(null)

  function handleLogout() {
    localStorage.removeItem("accessToken")
    localStorage.removeItem("user")
    navigate("/login", { replace: true })
  }

  useEffect(() => {
    const raw = localStorage.getItem("user")
    if (raw) {
      try {
        const user = JSON.parse(raw)
        setRole(user?.role ?? null)
      } catch {
        setRole(null)
      }
    }
  }, [])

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

  const pageProfile = {
    key: "profile",
    path: "/profile-influencer",
    icon: <User {...ICON_PROPS} />,
  }

  const pageAdmManageBrands = {
    key: "manageBrands",
    path: "/adm/brands",
    icon: <TagsIcon {...ICON_PROPS} />,
  }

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
      <aside className="hidden lg:block w-fit h-full flex-shrink-0 p-3 lg:p-6 z-30">
        <div className="flex flex-col justify-between items-center w-[64px] h-full pt-[20px] pb-[24px] gradient-brand rounded-[24px]">
          <div className="flex flex-col items-center w-full">
            <img src="/wecollably-white.svg" className="h-[40px] w-auto" />
            <div className="flex flex-col w-full mt-[28px] gap-[4px]">
              {(role === "Creator" || role === "Adm") && (
                <>
                  {[pageHome, pageInbox, pageBrands, pageTemplate].map(page => (
                    <Link key={page.key} to={page.path} className="flex w-full h-[44px] justify-center items-center">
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
                  {/* Antes: [pageAdmManageBrands, pageAdmSearchEmail] */}
                  {[pageAdmManageBrands].map(page => (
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
              <button
                onClick={handleLogout}
                title="Logout"
                className="flex w-full h-[44px] justify-center items-center"
              >
                <IconButton icon={<LogOut {...ICON_PROPS} />} className="text-white ml-[20px] [&_svg]:w-6 [&_svg]:h-6" />
                <div className="h-full w-[5px] rounded-l-[3px] ml-auto bg-opacity-0" />
              </button>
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

    const firstRow = [
      {
        key: "logo",
        render: (
          <Link to={pageHome.path} onClick={closeMobileMore} className="flex items-center justify-center w-[40px] h-[40px]">
            <img src="/wecollably-white.svg" className="h-[28px] w-auto" />
          </Link>
        ),
      },
      {
        key: pageBrands.key,
        render: (
          <Link
            to={pageBrands.path}
            onClick={closeMobileMore}
            className="flex items-center justify-center w-[40px] h-[40px] text-white"
          >
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageBrands.icon}</div>
          </Link>
        ),
      },
      {
        key: pageTemplate.key,
        render: (
          <Link
            to={pageTemplate.path}
            onClick={closeMobileMore}
            className="flex items-center justify-center w-[40px] h-[40px] text-white"
          >
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageTemplate.icon}</div>
          </Link>
        ),
      },
      {
        key: pageInbox.key,
        render: (
          <Link
            to={pageInbox.path}
            onClick={closeMobileMore}
            className="flex items-center justify-center w-[40px] h-[40px] text-white"
          >
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageInbox.icon}</div>
          </Link>
        ),
      },
      isAdm
        ? {
            key: "more",
            render: (
              <button
                onClick={toggleMobileMore}
                className="flex items-center justify-center w-[40px] h-[40px] text-white"
              >
                <LayoutGrid {...ICON_PROPS} />
              </button>
            ),
          }
        : { key: "empty-slot", render: <div className="w-[40px] h-[40px]" /> },
      {
        key: pageProfile.key,
        render: (
          <Link
            to={pageProfile.path}
            onClick={closeMobileMore}
            className="flex items-center justify-center w-[40px] h-[40px] text-white"
          >
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageProfile.icon}</div>
          </Link>
        ),
      },
    ]

    const secondRow = [
      {
        key: pageAdmManageBrands.key,
        render: (
          <Link
            to={pageAdmManageBrands.path}
            onClick={closeMobileMore}
            className="flex items-center justify-center w-[40px] h-[40px] text-white"
          >
            <div className="[&_svg]:w-6 [&_svg]:h-6">{pageAdmManageBrands.icon}</div>
          </Link>
        ),
      },
      // Slot onde estava o botão para /adm/searchemail (removido)
      // {
      //   key: pageAdmSearchEmail.key,
      //   render: (
      //     <Link
      //       to={pageAdmSearchEmail.path}
      //       onClick={closeMobileMore}
      //       className={`flex items-center justify-center w-[40px] h-[40px] ${
      //         location.pathname === pageAdmSearchEmail.path ? "text-white" : "text-white/85"
      //       }`}
      //     >
      //       <div className="[&_svg]:w-6 [&_svg]:h-6">{pageAdmSearchEmail.icon}</div>
      //     </Link>
      //   ),
      // },
      { key: "spacer-3", render: <div className="w-[40px] h-[40px]" /> },
      { key: "spacer-4", render: <div className="w-[40px] h-[40px]" /> },
      { key: "spacer-5", render: <div className="w-[40px] h-[40px]" /> },
    ]

    return (
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-[200]">
        <div className="mx-auto max-w-[420px] px-3 pt-[8px] pb-[8px]">
          <div className="rounded-[18px] gradient-brand text-white shadow-xl flex flex-col items-stretch px-3 py-1.5 transition-all duration-200">
            <div className="flex w-full items-center justify-between">
              <div className="flex items-center gap-3">
                {firstRow.slice(0, -1).map(col => (
                  <div key={col.key} className="flex items-center justify-center">
                    {col.render}
                  </div>
                ))}
              </div>
              {firstRow.length > 0 && (
                <div className="flex items-center justify-center">
                  {firstRow[firstRow.length - 1].render}
                </div>
              )}
            </div>

            {isAdm && (
              <div
                className={`w-full overflow-hidden transition-all duration-200 ${
                  mobileMoreOpen ? "opacity-100 max-h-[52px] mt-2" : "opacity-0 max-h-0"
                }`}
              >
                <div className="grid grid-cols-5 w-full">
                  {secondRow.map(col => (
                    <div key={col.key} className="flex items-center justify-center">
                      {col.render}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </nav>
    )
  }

  return (
    <>
      <SidebarDesktop />
      <BottomNavMobile />
    </>
  )
}