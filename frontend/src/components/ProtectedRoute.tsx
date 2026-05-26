import { Navigate, Outlet, useLocation } from "react-router-dom"
import { useSession } from "../lib/authClient"

export default function ProtectedRoute() {
  const { data: session, isPending } = useSession()
  const location = useLocation()

  if (isPending) return null
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />
  return <Outlet />
}
