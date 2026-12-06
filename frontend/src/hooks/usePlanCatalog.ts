import { useEffect, useState } from "react"
import { getPublicPlanCatalog, type PublicPlanCatalog } from "../lib/api"

export function usePlanCatalog({ enabled = true }: { enabled?: boolean } = {}) {
  const [catalog, setCatalog] = useState<PublicPlanCatalog | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let active = true
    setError(false)
    getPublicPlanCatalog()
      .then((value) => {
        if (active) setCatalog(value)
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => { active = false }
  }, [enabled])

  return { catalog, error }
}
