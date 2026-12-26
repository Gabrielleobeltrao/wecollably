import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowUpRight, Mail, MessageCircle, X } from "lucide-react"
import { useNavigate } from "react-router-dom"
import {
  getAdminInAppInboxNotifications,
  getBusinessInAppInboxNotifications,
  getInAppInboxNotifications,
  type InAppInboxNotification,
} from "../lib/api"

type InboxMode = "creator" | "business" | "admin" | null

function InboxToastCard({
  notification,
  onDismiss,
  onOpen,
}: {
  notification: InAppInboxNotification
  onDismiss: () => void
  onOpen: () => void
}) {
  const touchStartY = useRef<number | null>(null)
  const dismissRef = useRef(onDismiss)
  const isChat = notification.url.includes("chatConversationId") || notification.url.includes("openTalentChat")

  useEffect(() => { dismissRef.current = onDismiss }, [onDismiss])

  useEffect(() => {
    const timer = window.setTimeout(() => dismissRef.current(), 7_000)
    return () => window.clearTimeout(timer)
  }, [notification.id])

  return (
    <article
      role="status"
      aria-live="polite"
      onTouchStart={(event) => { touchStartY.current = event.touches[0]?.clientY ?? null }}
      onTouchEnd={(event) => {
        const startY = touchStartY.current
        const endY = event.changedTouches[0]?.clientY
        touchStartY.current = null
        if (startY != null && endY != null && startY - endY > 48) onDismiss()
      }}
      className="wecollably-in-app-toast pointer-events-auto overflow-hidden rounded-[20px] border border-white/70 bg-white/95 shadow-[0_18px_55px_rgba(37,31,66,0.20)] ring-1 ring-[#342c5c]/[0.06] backdrop-blur-xl"
      style={{ animation: "wecollably-in-app-toast-in 280ms cubic-bezier(.2,.8,.2,1) both" }}
    >
      <div className="flex items-start gap-3 p-3.5 sm:p-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] gradient-brand text-white shadow-sm">
          {isChat ? <MessageCircle size={18} strokeWidth={2.2} /> : <Mail size={18} strokeWidth={2.2} />}
        </div>
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[13px] font-bold text-[#2f2b54]">{notification.title}</span>
            <span className="shrink-0 text-[9px] font-medium uppercase tracking-[.08em] text-[#aaa5b8]">Now</span>
          </span>
          <span className="mt-1 block text-[11px] leading-[1.45] text-[#6c687a]">{notification.body}</span>
          <span className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-[#6554ad]">
            {isChat ? "Open chat" : "Open inbox"} <ArrowUpRight size={12} />
          </span>
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#918ba0] transition hover:bg-[#f3f1f7] hover:text-[#40395c]"
        >
          <X size={14} />
        </button>
      </div>
      <div className="wecollably-in-app-toast-progress h-[2px] origin-left bg-gradient-to-r from-[#f3bf3f] via-[#bf2d99] to-[#5e51a8]" style={{ animation: "wecollably-in-app-toast-progress 7s linear both" }} />
    </article>
  )
}

/**
 * Polls only while an authenticated Creator, Business, or Admin workspace is
 * open and visible. The payload is intentionally limited to a safe title and
 * inbox link; message contents and addresses stay in the inbox.
 */
export default function InAppInboxToasts({ mode }: { mode: InboxMode }) {
  const navigate = useNavigate()
  const [notifications, setNotifications] = useState<InAppInboxNotification[]>([])
  const activeManagerConversationId = useRef<string | null>(null)
  const seenIds = useRef(new Set<string>())
  const seenOrder = useRef<string[]>([])
  const dismissNotification = useCallback((id: string) => {
    setNotifications((current) => current.filter((item) => item.id !== id))
  }, [])
  const openNotification = useCallback((notification: InAppInboxNotification) => {
    dismissNotification(notification.id)
    const safeUrl = notification.url.startsWith("/")
      ? notification.url
      : mode === "business" ? "/business/inbox" : mode === "admin" ? "/adm/inbox" : "/inbox"
    navigate(safeUrl)
  }, [dismissNotification, mode, navigate])

  useEffect(() => {
    setNotifications([])
    seenIds.current.clear()
    seenOrder.current = []
    activeManagerConversationId.current = null
  }, [mode])

  useEffect(() => {
    const onManagerChatVisibility = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean; conversationId?: string | null }>).detail
      activeManagerConversationId.current = detail?.open && detail.conversationId
        ? String(detail.conversationId)
        : null

      if (!activeManagerConversationId.current) return
      const activeId = activeManagerConversationId.current
      setNotifications((current) => current.filter((item) => {
        const url = new URL(item.url, window.location.origin)
        return url.searchParams.get("chatConversationId") !== activeId
      }))
    }

    window.addEventListener("wecollably:manager-chat-visibility", onManagerChatVisibility)
    return () => window.removeEventListener("wecollably:manager-chat-visibility", onManagerChatVisibility)
  }, [])

  useEffect(() => {
    if (!mode) return

    let active = true
    let polling = false
    let hasCompletedFirstPoll = false
    let cursor = Date.now()

    const poll = async () => {
      if (!active || polling) return
      if (document.visibilityState !== "visible") {
        cursor = Date.now()
        return
      }

      polling = true
      const checkedAt = Date.now()
      // Small overlap protects messages written while a previous poll was in flight.
      const after = new Date(Math.max(0, cursor - (hasCompletedFirstPoll ? 1_500 : 0))).toISOString()
      try {
        const response = mode === "business"
          ? await getBusinessInAppInboxNotifications(after)
          : mode === "admin"
            ? await getAdminInAppInboxNotifications(after)
            : await getInAppInboxNotifications(after)
        if (!active) return
        cursor = checkedAt
        hasCompletedFirstPoll = true

        const fresh = (response.notifications || []).filter((item) => {
          if (!item?.id || seenIds.current.has(item.id)) return false
          seenIds.current.add(item.id)
          seenOrder.current.push(item.id)
          if (seenOrder.current.length > 500) {
            const expiredId = seenOrder.current.shift()
            if (expiredId) seenIds.current.delete(expiredId)
          }
          const url = new URL(item.url, window.location.origin)
          const conversationId = url.searchParams.get("chatConversationId")
          return !conversationId || conversationId !== activeManagerConversationId.current
        })

        if (fresh.length) {
          setNotifications((current) => [...fresh.slice().reverse(), ...current].slice(0, 4))
        }
      } catch {
        // Poll failures are silent; inbox loading and the rest of the app remain unaffected.
      } finally {
        polling = false
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        // Do not replay alerts received while the app was in the background.
        cursor = Date.now()
        hasCompletedFirstPoll = true
        void poll()
      } else {
        cursor = Date.now()
      }
    }

    const interval = window.setInterval(() => { void poll() }, 12_000)
    document.addEventListener("visibilitychange", onVisibilityChange)
    void poll()

    return () => {
      active = false
      window.clearInterval(interval)
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [mode])

  if (!mode || !notifications.length) return null

  return (
    <div
      role="region"
      aria-label="New inbox notifications"
      className="pointer-events-none fixed left-3 right-3 top-3 z-[800] flex max-h-[calc(100dvh-24px)] flex-col gap-2.5 overflow-hidden sm:left-auto sm:right-5 sm:top-5 sm:w-[min(390px,calc(100vw-40px))] lg:right-6 lg:top-6"
      style={{ top: "max(env(safe-area-inset-top), 12px)" }}
    >
      {notifications.map((notification) => (
        <InboxToastCard
          key={notification.id}
          notification={notification}
          onDismiss={() => dismissNotification(notification.id)}
          onOpen={() => openNotification(notification)}
        />
      ))}
    </div>
  )
}
