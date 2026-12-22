import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Radar } from "lucide-react"
import Portal from "./Portal"

type Props = {
  fetchedAt?: string | null
  expiresAt?: string | null
  refreshError?: string | null
  refreshFailedAt?: string | null
  size?: number
}

function formatDate(value?: string | null) {
  if (!value) return "date unavailable"
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "date unavailable"
}

/** Hunter provenance/retention state with the same white portal tooltip as the delivery badge. */
export default function HunterEmailBadge({ fetchedAt, expiresAt, refreshError, refreshFailedAt, size = 28 }: Props) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const triggerRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const expiresMs = expiresAt ? new Date(expiresAt).getTime() : NaN
  const expired = Number.isFinite(expiresMs) && expiresMs <= Date.now()
  const state = expired ? "expired" : refreshError ? "failed" : "active"

  useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    function place() {
      const trigger = triggerRef.current
      if (!trigger) return
      const rect = trigger.getBoundingClientRect()
      const width = 280
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2))
      const below = rect.bottom + 8
      const height = popoverRef.current?.offsetHeight || 96
      const top = below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 8) : below
      setPos({ top, left })
    }
    place()
    window.addEventListener("scroll", place, true)
    window.addEventListener("resize", place)
    return () => {
      window.removeEventListener("scroll", place, true)
      window.removeEventListener("resize", place)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function onOutside(event: Event) {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener("mousedown", onOutside)
    document.addEventListener("touchstart", onOutside)
    return () => {
      document.removeEventListener("mousedown", onOutside)
      document.removeEventListener("touchstart", onOutside)
    }
  }, [open])

  const appearance = state === "failed"
    ? { wrap: "bg-rose-50 text-rose-700 ring-rose-200 hover:bg-rose-100", title: "Hunter refresh failed" }
    : state === "expired"
      ? { wrap: "bg-amber-50 text-amber-700 ring-amber-200 hover:bg-amber-100", title: "Hunter contact expired" }
      : { wrap: "bg-[#f1eef9] text-[#62558e] ring-[#e5def2] hover:bg-[#e9e4f4]", title: "Hunter sourced" }

  const detail = state === "failed"
    ? `${refreshError}${refreshFailedAt ? ` · Attempted ${formatDate(refreshFailedAt)}` : ""}${expired ? ` · This contact’s 90-day retention ended ${formatDate(expiresAt)}.` : ""}`
    : state === "expired"
      ? `The 90-day Hunter retention ended ${formatDate(expiresAt)}. This address is no longer available to creators and is awaiting cleanup.${refreshError ? ` The brand refresh also failed: ${refreshError}` : ""}`
      : `Fetched ${formatDate(fetchedAt)}. Hunter retention ends ${formatDate(expiresAt)}.`

  function keepOpen() {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = null
    setOpen(true)
  }

  function closeSoon() {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setOpen(false), 140)
  }

  return <>
    <span
      ref={triggerRef}
      role="button"
      tabIndex={0}
      aria-label={appearance.title}
      onMouseEnter={keepOpen}
      onMouseLeave={closeSoon}
      onClick={(event) => { event.stopPropagation(); event.preventDefault(); setOpen(value => !value) }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.stopPropagation()
          event.preventDefault()
          setOpen(value => !value)
        }
      }}
      className={`ml-1 inline-flex shrink-0 cursor-help select-none items-center justify-center rounded-full ring-2 transition-all ${appearance.wrap}`}
      style={{ width: size, height: size }}
    ><Radar size={size * 0.52} /></span>
    {open && pos && <Portal>
      <div
        ref={popoverRef}
        role="tooltip"
        onMouseEnter={keepOpen}
        onMouseLeave={closeSoon}
        className="fixed z-[10000] w-[280px] rounded-xl border border-[#e6e8ec] bg-white px-3 py-2 shadow-2xl shadow-black/10"
        style={{ top: pos.top, left: pos.left }}
      >
        <div className={`mb-0.5 text-[11px] font-bold ${state === "failed" ? "text-rose-700" : state === "expired" ? "text-amber-700" : "text-[#62558e]"}`}>{appearance.title}</div>
        <div className="text-[11px] leading-relaxed text-[#64748b]">{detail}</div>
        {state === "failed" && <div className="mt-1 text-[10px] leading-relaxed text-[#98a2b3]">This is a Hunter search/API failure, not a bounce or a rejected contact.</div>}
      </div>
    </Portal>}
  </>
}
