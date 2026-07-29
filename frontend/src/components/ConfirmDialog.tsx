import { AlertCircle } from "lucide-react"
import Portal from "./Portal"

/**
 * Modal de confirmação — substitui o confirm() nativo, que quebra o visual
 * da app e não permite explicar a consequência da ação.
 *
 * Renderiza via Portal pelo mesmo motivo dos outros modais full-screen: escapar
 * do stacking context do Layout (wrapper z-10 prendia o modal abaixo do sidebar).
 */
export default function ConfirmDialog({
  open,
  title,
  description,
  note,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  description: React.ReactNode
  note?: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: "danger" | "brand"
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  if (!open) return null

  const confirmCls = tone === "danger"
    ? "bg-red-600 hover:bg-red-700"
    : "gradient-brand hover:opacity-90"
  const iconCls = tone === "danger"
    ? "bg-red-50 text-red-600"
    : "bg-[#f0eaff] text-[#5e51a8]"

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1000] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
        onClick={(e) => { if (e.target === e.currentTarget && !busy) onCancel() }}
        role="dialog"
        aria-modal="true"
      >
        <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden">
          <div className="px-6 pt-6 pb-4">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center mb-3 ${iconCls}`}>
              <AlertCircle size={18} />
            </div>
            <h2 className="text-base font-bold text-[#2f2b54]">{title}</h2>
            <div className="text-xs text-[#64748b] mt-2 leading-relaxed">{description}</div>
            {note && <div className="text-[11px] text-[#98a2b3] mt-2">{note}</div>}
          </div>
          <div className="px-6 py-4 bg-[#fafbfc] border-t border-[#f0f2f6] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="h-9 px-4 rounded-full border border-[#e6e8ec] bg-white text-xs font-bold text-[#64748b] hover:text-[#2f2b54] disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={busy}
              className={`h-9 px-4 rounded-full text-white text-xs font-bold disabled:opacity-50 ${confirmCls}`}
            >
              {busy ? "Working…" : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}
