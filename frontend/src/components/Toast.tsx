import { useEffect } from "react"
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

  const tone =
    type === "success"
      ? "bg-[#dcfce7] text-[#14532d] border-[#86efac]"
      : type === "error"
      ? "bg-[#fee2e2] text-[#7f1d1d] border-[#fca5a5]"
      : "bg-[#e2e8f0] text-[#0f172a] border-[#cbd5e1]"

  return (
    <Portal>
      <div className="fixed top-6 left-1/2 z-[1000] -translate-x-1/2">
        <div
          className={`flex items-start gap-3 max-w-md rounded-xl border px-4 py-3 shadow-lg ${tone}`}
        >
          <div className="mt-0.5 text-lg leading-none">
            {type === "success" ? "✓" : type === "error" ? "!" : "i"}
          </div>
          <div className="text-sm font-semibold">{message}</div>
        </div>
      </div>
    </Portal>
  )
}
