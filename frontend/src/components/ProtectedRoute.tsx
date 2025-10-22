import { useEffect, useState } from "react"
import { Navigate, Outlet, useLocation } from "react-router-dom"
import { validateToken } from "../lib/api"

export default function ProtectedRoute() {
  const [ok, setOk] = useState<null | boolean>(null)
  const location = useLocation()

  useEffect(() => {
    let mounted = true;
    validateToken().then(isValid => mounted && setOk(isValid))
    return () => { mounted = false }
  }, [])

  if (ok === null) return null
  if (!ok) return <Navigate to="/login" replace state={{ from: location }} />
  return <Outlet />
}
