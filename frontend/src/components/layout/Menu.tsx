import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import IconButton from "../IconButton"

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
  const [role, setRole] = useState<string | null>(null)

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
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="36" height="41" viewBox="0 0 24 24">
        <path
          fill="currentColor"
          d="M6 19h3v-5q0-.425.288-.712T10 13h4q.425 0 .713.288T15 14v5h3v-9l-6-4.5L6 10zm-2 0v-9q0-.475.213-.9t.587-.7l6-4.5q.525-.4 1.2-.4t1.2.4l6 4.5q.375.275.588.7T20 10v9q0 .825-.588 1.413T18 21h-4q-.425 0-.712-.288T13 20v-5h-2v5q0 .425-.288.713T10 21H6q-.825 0-1.412-.587T4 19m8-6.75"
        />
      </svg>
    ),
  }

  const pageBrands = {
    key: "brands",
    path: "/brands",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24">
        <g
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        >
          <path d="M6.5 7.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0" />
          <path d="M3 6v5.172a2 2 0 0 0 .586 1.414l7.71 7.71a2.41 2.41 0 0 0 3.408 0l5.592-5.592a2.41 2.41 0 0 0 0-3.408l-7.71-7.71A2 2 0 0 0 11.172 3H6a3 3 0 0 0-3 3" />
        </g>
      </svg>
    ),
  }

  const pageTemplate = {
    key: "template",
    path: "/template",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 256 256">
        <g fill="currentColor">
          <path d="m216 160l-56 56v-56Z" />
          <path d="M88 96a8 8 0 0 1 8-8h64a8 8 0 0 1 0 16H96a8 8 0 0 1-8-8m8 40h64a8 8 0 0 0 0-16H96a8 8 0 0 0 0 16m32 16H96a8 8 0 0 0 0 16h32a8 8 0 0 0 0-16m96-104v108.69a15.86 15.86 0 0 1-4.69 11.31L168 219.31a15.86 15.86 0 0 1-11.31 4.69H48a16 16 0 0 1-16-16V48a16 16 0 0 1 16-16h160a16 16 0 0 1 16 16M48 208h104v-48a8 8 0 0 1 8-8h48V48H48Zm120-40v28.7l28.69-28.7Z" />
        </g>
      </svg>
    ),
  }

  const pageActivity = {
    key: "activity",
    path: "/activity",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24">
        <g
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        >
          <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0" />
          <path d="M12 7v5l3 3" />
        </g>
      </svg>
    ),
  }

  const pageProfile = {
    key: "profile",
    path: "/profile-influencer",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24">
        <g fill="none" stroke="currentColor" strokeWidth="2.5">
          <path
            strokeLinejoin="round"
            d="M4 18a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"
          />
          <circle cx="12" cy="7" r="3" />
        </g>
      </svg>
    ),
  }

  const pageAdmManageBrands = {
    key: "manageBrands",
    path: "/adm/brands",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24">
        <g
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        >
          <path d="M6.5 7.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0" />
          <path d="M21.002 13a2.4 2.4 0 0 0-.706-1.704l-7.71-7.71A2 2 0 0 0 11.172 3H6a3 3 0 0 0-3 3v5.172a2 2 0 0 0 .586 1.414l7.71 7.71c.471.47 1.087.706 1.704.706M16 19h6m-3-3v6" />
        </g>
      </svg>
    ),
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
      <aside className="hidden lg:block w-fit h-full flex-shrink-0 p-4 lg:p-10 z-30">
        <div className="flex flex-col justify-between items-center w-[80px] h-full pt-[30px] pb-[40px] gradient-brand rounded-[30px]">
          <img src="/wecollably-white.svg" className="h-[64px] w-[55px]" />
          <div className="flex flex-col w-full h-full mt-[60px] gap-[10px]">
            {(role === "Creator" || role === "Adm") && (
              <>
                {[pageHome, pageBrands, pageTemplate, pageActivity, pageProfile].map(page => (
                  <Link key={page.key} to={page.path} className="flex w-full h-[60px] justify-center">
                    <IconButton icon={page.icon} className="text-white ml-[12px] lg:ml-[24px]" />
                    <div
                      className={`h-full w-[10px] rounded-l-[5px] ml-auto ${
                        location.pathname === page.path ? "bg-white" : "bg-opacity-0"
                      }`}
                    />
                  </Link>
                ))}
              </>
            )}
            {role === "Adm" && (
              <>
                <div className="h-[1px] bg-white/20 w-3/4 self-center my-4" />
                {/* Antes: [pageAdmManageBrands, pageAdmSearchEmail] */}
                {[pageAdmManageBrands].map(page => (
                  <Link key={page.key} to={page.path} className="flex w-full h-[60px] justify-center">
                    <IconButton icon={page.icon} className="text-white ml-[12px] lg:ml-[24px]" />
                    <div
                      className={`h-full w-[10px] rounded-l-[5px] ml-auto ${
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
          <Link to={pageHome.path} onClick={closeMobileMore} className="flex items-center justify-center w-[48px] h-[48px]">
            <img src="/wecollably-white.svg" className="h-[40px] w-auto" />
          </Link>
        ),
      },
      {
        key: pageBrands.key,
        render: (
          <Link
            to={pageBrands.path}
            onClick={closeMobileMore}
            className={`flex items-center justify-center w-[48px] h-[48px] ${
              location.pathname === pageBrands.path ? "text-white" : "text-white/70"
            }`}
          >
            <div className="scale-[1.05]">{pageBrands.icon}</div>
          </Link>
        ),
      },
      {
        key: pageTemplate.key,
        render: (
          <Link
            to={pageTemplate.path}
            onClick={closeMobileMore}
            className={`flex items-center justify-center w-[48px] h-[48px] ${
              location.pathname === pageTemplate.path ? "text-white" : "text-white/70"
            }`}
          >
            <div className="scale-[1.05]">{pageTemplate.icon}</div>
          </Link>
        ),
      },
      {
        key: pageProfile.key,
        render: (
          <Link
            to={pageProfile.path}
            onClick={closeMobileMore}
            className={`flex items-center justify-center w-[48px] h-[48px] ${
              location.pathname === pageProfile.path ? "text-white" : "text-white/70"
            }`}
          >
            <div className="scale-[1.05]">{pageProfile.icon}</div>
          </Link>
        ),
      },
      isAdm
        ? {
            key: "more",
            render: (
              <button
                onClick={toggleMobileMore}
                className={`flex items-center justify-center w-[48px] h-[48px] ${
                  mobileMoreOpen ? "text-white" : "text-white/70"
                }`}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="32"
                  height="32"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="scale-[1.05]"
                >
                  <path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z" />
                </svg>
              </button>
            ),
          }
        : { key: "empty-slot", render: <div className="w-[48px] h-[48px]" /> },
    ]

    const secondRow = [
      {
        key: pageActivity.key,
        render: (
          <Link
            to={pageActivity.path}
            onClick={closeMobileMore}
            className={`flex items-center justify-center w-[48px] h-[48px] ${
              location.pathname === pageActivity.path ? "text-white" : "text-white/70"
            }`}
          >
            <div className="scale-[1.05]">{pageActivity.icon}</div>
          </Link>
        ),
      },
      {
        key: pageAdmManageBrands.key,
        render: (
          <Link
            to={pageAdmManageBrands.path}
            onClick={closeMobileMore}
            className={`flex items-center justify-center w-[48px] h-[48px] ${
              location.pathname === pageAdmManageBrands.path ? "text-white" : "text-white/70"
            }`}
          >
            <div className="scale-[1.05]">{pageAdmManageBrands.icon}</div>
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
      //       className={`flex items-center justify-center w-[48px] h-[48px] ${
      //         location.pathname === pageAdmSearchEmail.path ? "text-white" : "text-white/70"
      //       }`}
      //     >
      //       <div className="scale-[1.05]">{pageAdmSearchEmail.icon}</div>
      //     </Link>
      //   ),
      // },
      { key: "spacer-3", render: <div className="w-[48px] h-[48px]" /> },
      { key: "spacer-4", render: <div className="w-[48px] h-[48px]" /> },
      { key: "spacer-5", render: <div className="w-[48px] h-[48px]" /> },
    ]

    return (
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-[200]">
        <div className="mx-auto max-w-[500px] px-4 pt-[10px] pb-[10px]">
          <div className="rounded-[20px] gradient-brand text-white shadow-xl flex flex-col items-stretch px-4 py-2 transition-all duration-200">
            <div className="grid grid-cols-5 w-full">
              {firstRow.map(col => (
                <div key={col.key} className="flex items-center justify-center">
                  {col.render}
                </div>
              ))}
            </div>

            {isAdm && (
              <div
                className={`w-full overflow-hidden transition-all duration-200 ${
                  mobileMoreOpen ? "opacity-100 max-h-[64px] mt-2" : "opacity-0 max-h-0"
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