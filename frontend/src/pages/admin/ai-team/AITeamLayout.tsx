import { useEffect, useState } from "react"
import { BrainCircuit, Activity, BarChart3, Bot, CircleAlert, LayoutDashboard, Network, Workflow, Wrench } from "lucide-react"
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"
import { isAdmin } from "../../../lib/api"

const AI_TEAM_NAV = [
  { label: "Overview", path: "/adm/ai-team", icon: LayoutDashboard, match: (path: string) => path === "/adm/ai-team" },
  { label: "Organization", path: "/adm/ai-team/organization", icon: Network, match: (path: string) => path === "/adm/ai-team/organization" || path.startsWith("/adm/ai-team/organization/") },
  { label: "Agents", path: "/adm/ai-team/agents", icon: Bot, match: (path: string) => path.includes("/agents") },
  { label: "Tools", path: "/adm/ai-team/tools", icon: Wrench, match: (path: string) => path.endsWith("/tools") },
  { label: "Automations", path: "/adm/ai-team/automations", icon: Workflow, match: (path: string) => path.includes("/automations") },
  { label: "Execution Logs", path: "/adm/ai-team/executions", icon: Activity, match: (path: string) => path.includes("/executions") },
  { label: "Usage & Costs", path: "/adm/ai-team/usage", icon: BarChart3, match: (path: string) => path.endsWith("/usage") },
]

export default function AITeamLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [accessChecked, setAccessChecked] = useState(false)

  useEffect(() => {
    let active = true
    isAdmin()
      .then((allowed) => {
        if (!active) return
        if (!allowed) navigate("/HomeCreator", { replace: true })
        setAccessChecked(true)
      })
      .catch(() => {
        if (active) {
          navigate("/HomeCreator", { replace: true })
          setAccessChecked(true)
        }
      })
    return () => { active = false }
  }, [navigate])

  if (!accessChecked) {
    return <div role="status" className="flex min-h-[60vh] items-center justify-center text-sm text-[#77718f]">Verifying admin access…</div>
  }

  return (
    <div className="min-h-full bg-white px-3 pb-10 pt-4 text-[#2f2b54] sm:px-5 sm:pt-6 lg:px-8">
      <div className="mx-auto w-full max-w-[1600px]">
        <header className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2f2b54] via-[#5e51a8] to-[#bf2d99] text-white shadow-md shadow-[#5e51a8]/20">
              <BrainCircuit size={23} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">AI Team</h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#e5dff0] bg-white px-2 py-1 text-[9px] font-extrabold uppercase tracking-wide text-[#6b5da5]"><CircleAlert size={11} /> Monitor only</span>
              </div>
              <p className="mt-0.5 text-xs text-[#77718f] sm:text-sm">A read-only view of the planned WeCollably™ agent organization.</p>
            </div>
          </div>
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[#e9e3f3] bg-white px-3 py-2 text-[10px] font-semibold text-[#77718f]">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> OpenAI · preview data
          </div>
        </header>

        <div role="status" className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#ebdff4] bg-gradient-to-r from-white to-[#fbf7ff] px-3.5 py-3 shadow-sm sm:items-center sm:px-4">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#f1edf8] text-[#5e51a8] sm:mt-0"><CircleAlert size={15} /></span>
          <p className="text-[11px] leading-relaxed text-[#665d7e] sm:text-xs"><strong className="font-extrabold text-[#514786]">Preview Mode</strong> — AI infrastructure and live execution data are not connected yet.</p>
        </div>

        <nav aria-label="AI Team pages" className="mb-5 -mx-1 flex gap-1 overflow-x-auto rounded-2xl border border-[#ebe7f2] bg-white p-1.5 shadow-sm [scrollbar-width:thin]">
          {AI_TEAM_NAV.map(({ label, path, icon: Icon, match }) => {
            const selected = match(location.pathname)
            return <NavLink
              key={path}
              to={path}
              end={path === "/adm/ai-team"}
              aria-current={selected ? "page" : undefined}
              className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-3 text-[10px] font-bold transition sm:px-4 sm:text-xs ${selected ? "bg-[#f1edf8] text-[#514786] shadow-sm" : "text-[#77718f] hover:bg-[#faf9fc] hover:text-[#2f2b54]"}`}
            >
              <Icon size={14} />{label}
            </NavLink>
          })}
        </nav>

        <Outlet />
      </div>
    </div>
  )
}
