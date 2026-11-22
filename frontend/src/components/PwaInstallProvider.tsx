import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { recordPwaInstallation } from "../lib/api"

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>
}

type PwaInstallContextValue = {
  isInstalled: boolean
  installAvailable: boolean
  install: () => Promise<"accepted" | "dismissed" | "unavailable">
}

function installationId() {
  const key = "wecollably.pwa.installation-id"
  try {
    const stored = localStorage.getItem(key)
    if (stored) return stored
    const value = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `wc-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`
    localStorage.setItem(key, value)
    return value
  } catch {
    return `wc-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`
  }
}

function platform() {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios"
  if (/Android/i.test(ua)) return "android"
  if (/Mac|Win|Linux/i.test(ua)) return "desktop"
  return "other"
}

function reportInstalled(source: "appinstalled" | "standalone_launch") {
  void recordPwaInstallation({ installationId: installationId(), source, platform: platform() }).catch(() => undefined)
}

const PwaInstallContext = createContext<PwaInstallContextValue>({
  isInstalled: false,
  installAvailable: false,
  install: async () => "unavailable",
})

export function PwaInstallProvider({ children }: { children: ReactNode }) {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState(false)

  useEffect(() => {
    const standalone = () => window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
    const launchedAsInstalledApp = standalone()
    setIsInstalled(launchedAsInstalledApp)
    if (launchedAsInstalledApp) reportInstalled("standalone_launch")

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/service-worker.js", { updateViaCache: "none" }).catch(error => {
        console.warn("[pwa] service worker registration failed", error)
      })
    }

    const onBeforeInstall = (event: Event) => {
      event.preventDefault()
      setPromptEvent(event as InstallPromptEvent)
    }
    const onInstalled = () => {
      setIsInstalled(true)
      setPromptEvent(null)
      reportInstalled("appinstalled")
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstall)
    window.addEventListener("appinstalled", onInstalled)
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall)
      window.removeEventListener("appinstalled", onInstalled)
    }
  }, [])

  const value = useMemo<PwaInstallContextValue>(() => ({
    isInstalled,
    installAvailable: !!promptEvent,
    install: async () => {
      if (!promptEvent) return "unavailable"
      await promptEvent.prompt()
      const result = await promptEvent.userChoice
      setPromptEvent(null)
      if (result.outcome === "accepted") {
        setIsInstalled(true)
        reportInstalled("appinstalled")
      }
      return result.outcome
    },
  }), [isInstalled, promptEvent])

  return <PwaInstallContext.Provider value={value}>{children}</PwaInstallContext.Provider>
}

export function usePwaInstall() {
  return useContext(PwaInstallContext)
}
