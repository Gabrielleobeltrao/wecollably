import { useEffect, useState } from "react"
import { Navigate, Outlet, useLocation } from "react-router-dom"
import { useSession } from "../lib/authClient"
import BrandLoadingLogo from "./BrandLoadingLogo"

export default function ProtectedRoute() {
  const { data: session, isPending } = useSession()
  const location = useLocation()
  const [sessionCheckTimedOut, setSessionCheckTimedOut] = useState(false)

  useEffect(() => {
    if (!isPending) {
      setSessionCheckTimedOut(false)
      return
    }
    const timer = window.setTimeout(() => setSessionCheckTimedOut(true), 12_000)
    return () => window.clearTimeout(timer)
  }, [isPending])

  if (isPending) return <main role="status" aria-live="polite" className="fixed inset-0 z-[20000] flex flex-col items-center justify-center gap-5 bg-white px-6 text-center">
    <BrandLoadingLogo className="h-16 w-16" />
    {sessionCheckTimedOut && <div className="max-w-sm">
      <p className="text-sm font-semibold text-[#2f2b54]">Still checking your session</p>
      <p className="mt-1 text-xs leading-relaxed text-[#64748b]">The connection is taking longer than usual. Try loading the app again.</p>
      <button type="button" onClick={() => window.location.reload()} className="mt-4 h-9 rounded-full bg-gradient-to-r from-[#f6c744] via-[#ed8d38] to-[#c449a7] px-5 text-xs font-bold text-white">Reload WeCollably™</button>
    </div>}
  </main>
  if (!session) return <Navigate to={location.pathname.startsWith("/business") ? "/business/login" : "/login"} replace state={{ from: location }} />
  return <Outlet />
}
