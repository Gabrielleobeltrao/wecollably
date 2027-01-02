import { useEffect } from "react"
import { AlertTriangle, Check, Info, X } from "lucide-react"
import Portal from "./Portal"

type ToastType = "success" | "error" | "info"

type Props = {
  open: boolean
  message: string
  type?: ToastType
  durationMs?: number
  onClose: () => void
}

export default function Toast({
  open,
  message,
  type = "info",
  durationMs = 3500,
  onClose,
}: Props) {
  useEffect(() => {
    if (!open) return
    const id = setTimeout(onClose, durationMs)
    return () => clearTimeout(id)
  }, [open, durationMs, onClose])

  if (!open) return null

  const Icon = type === "success" ? Check : type === "error" ? AlertTriangle : Info
  const iconTone = type === "success"
    ? "bg-[#effaf1] text-[#37864d] ring-[#d9f0df]"
    : type === "error"
      ? "bg-[#fff1f2] text-[#b84a62] ring-[#f8dce2]"
      : "bg-[#f2effa] text-[#69569b] ring-[#e7e0f4]"
  const liveRole = type === "error" ? "alert" : "status"

  return (
    <Portal>
      <div className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),16px)] z-[1000] flex justify-center px-4 sm:justify-end sm:px-6">
        <div
          role={liveRole}
          aria-live={type === "error" ? "assertive" : "polite"}
          aria-atomic="true"
          className="pointer-events-auto w-full max-w-[430px] overflow-hidden rounded-2xl border border-[#e9e4f0] bg-white shadow-[0_18px_55px_rgba(48,37,79,0.18)] ring-1 ring-[#342c5c]/[0.04]"
        >
          <div className="h-[3px] bg-gradient-to-r from-[#f2bd42] via-[#e8754d] to-[#6954a2]" />
          <div className="flex items-start gap-3 px-3.5 py-3 sm:px-4">
            <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ring-1 ${iconTone}`}>
              <Icon size={17} strokeWidth={2.3} aria-hidden="true" />
            </span>
            <p className="min-w-0 flex-1 pt-1 text-[13px] font-semibold leading-5 text-[#342d50]">{message}</p>
            <button
              type="button"
              onClick={onClose}
              aria-label="Dismiss notification"
              className="-mr-1 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[#918a9e] transition hover:bg-[#f5f2f8] hover:text-[#51456f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8c70c2]"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
