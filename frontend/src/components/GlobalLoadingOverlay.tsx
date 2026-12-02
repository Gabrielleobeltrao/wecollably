import { useEffect, useState } from "react"
import { useLocation } from "react-router-dom"
import BrandLoadingLogo from "./BrandLoadingLogo"
import {
  getPendingGlobalRequests,
  isGlobalLoadingForced,
  releaseGlobalRequestsForOtherRoutes,
  subscribeGlobalRequests,
} from "../lib/api"

export default function GlobalLoadingOverlay() {
  const location = useLocation()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    releaseGlobalRequestsForOtherRoutes(`${location.pathname}${location.search}${location.hash}`)
  }, [location.pathname, location.search, location.hash])

  useEffect(() => {
    let showTimer: ReturnType<typeof setTimeout> | undefined
    let hideTimer: ReturnType<typeof setTimeout> | undefined
    let watchdogTimer: ReturnType<typeof setTimeout> | undefined
    let shown = false
    let suppressedUntilIdle = false

    const clearWatchdog = () => {
      if (watchdogTimer) clearTimeout(watchdogTimer)
      watchdogTimer = undefined
    }

    const showWithWatchdog = () => {
      shown = true
      setVisible(true)
      if (!watchdogTimer) {
        watchdogTimer = setTimeout(() => {
          watchdogTimer = undefined
          shown = false
          suppressedUntilIdle = true
          setVisible(false)
          console.warn(`[globalLoading] overlay released after 20s; ${getPendingGlobalRequests()} request(s) are still pending`)
        }, 20_000)
      }
    }

    const syncLoading = (pending: number, forceShow = false) => {
      if (pending > 0) {
        if (hideTimer) clearTimeout(hideTimer)
        hideTimer = undefined
        if (suppressedUntilIdle) return
        if (forceShow) {
          if (showTimer) clearTimeout(showTimer)
          showTimer = undefined
          showWithWatchdog()
        } else if (!shown && !showTimer) {
          showTimer = setTimeout(() => {
            showTimer = undefined
            showWithWatchdog()
          }, 420)
        }
        return
      }

      suppressedUntilIdle = false
      clearWatchdog()
      if (showTimer) {
        clearTimeout(showTimer)
        showTimer = undefined
      }
      if (shown && !hideTimer) {
        hideTimer = setTimeout(() => {
          hideTimer = undefined
          shown = false
          setVisible(false)
        }, 160)
      }
    }

    const unsubscribe = subscribeGlobalRequests(syncLoading)
    syncLoading(getPendingGlobalRequests(), isGlobalLoadingForced())
    return () => {
      unsubscribe()
      if (showTimer) clearTimeout(showTimer)
      if (hideTimer) clearTimeout(hideTimer)
      clearWatchdog()
    }
  }, [])

  if (!visible) return null
  return <div role="status" aria-label="Loading" aria-live="polite" className="fixed inset-0 z-[900] flex items-center justify-center bg-white/65 px-5 backdrop-blur-[2px]">
    <BrandLoadingLogo className="h-16 w-16" />
  </div>
}
