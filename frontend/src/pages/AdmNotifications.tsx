import { useEffect, useState } from "react"
import { Bell } from "lucide-react"
import Toast from "../components/Toast"
import { AdminNotificationsTab } from "./AdmMarketing"
import { isAdmin } from "../lib/api"
import { useNavigate } from "react-router-dom"

export default function AdmNotifications() {
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const [authorized, setAuthorized] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    let active = true
    void isAdmin().then(ok => {
      if (!active) return
      if (!ok) navigate("/HomeCreator", { replace: true })
      else setAuthorized(true)
    }).catch(() => {
      if (active) navigate("/HomeCreator", { replace: true })
    })
    return () => { active = false }
  }, [navigate])

  if (!authorized) return <main className="flex w-full items-center justify-center px-4 py-16 text-xs font-medium text-[#98a2b3]">Loading notification center…</main>
  return (
    <main className="flex w-full flex-col px-4 pb-10 lg:px-10">
      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
      <div className="w-full py-8">
        <header className="mb-6 flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#f7f3ff] text-[#5e51a8]"><Bell size={22} /></span>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-[#2f2b54] sm:text-2xl">Notification Center</h1>
            <p className="mt-1 text-xs text-[#64748b]">Manage app pushes, automatic alerts, custom scheduled messages, and in-app reminders.</p>
          </div>
        </header>
        <AdminNotificationsTab
          onError={(message) => setToast({ type: "error", message })}
          onSuccess={(message) => setToast({ type: "success", message })}
        />
      </div>
    </main>
  )
}
