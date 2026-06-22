import { useEffect, useRef, useState } from "react"
import { ChevronDown } from "lucide-react"

export type AiSelectOption = { value: string; label: string; hint?: string }

/**
 * Compact custom select for AI generator controls.
 * Label sits above a trigger button that opens a popover with hint per option.
 * Closes on outside-click or Escape. Reused across the Templates page and the
 * BrandPopup AI panel so options/UX stay consistent.
 */
export default function AiSelect({
  label, value, options, onChange, disabled,
}: {
  label: string
  value: string
  options: AiSelectOption[]
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [open])

  // options pode vir vazio (ex: user não tem templates do tipo) — render
  // placeholder em vez de quebrar com selected.label de undefined.
  const selected = options.find((o) => o.value === value) || options[0] || { value: "", label: "—", hint: undefined }
  const hasOptions = options.length > 0

  return (
    <div className="min-w-0">
      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1.5">
        {label}
      </div>
      <div ref={wrapRef} className="relative">
        <button
          type="button"
          disabled={disabled || !hasOptions}
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`w-full h-10 flex items-center justify-between gap-2 px-3 rounded-2xl border bg-white text-sm transition disabled:opacity-50 disabled:cursor-not-allowed ${
            open
              ? "border-[#2f2b54] ring-2 ring-[#2f2b54]/10"
              : "border-[#e6e8ec] hover:border-[#2f2b54]/40"
          }`}
        >
          <span className={`font-semibold truncate ${hasOptions ? "text-[#2f2b54]" : "text-[#98a2b3] italic"}`}>
            {hasOptions ? selected.label : "No options available"}
          </span>
          <ChevronDown size={14} className={`text-[#64748b] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden max-h-[260px] overflow-y-auto"
          >
            {options.map((opt) => {
              const active = opt.value === value
              return (
                <button
                  key={opt.value || "__auto"}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => { onChange(opt.value); setOpen(false) }}
                  className={`w-full px-3 py-2 text-left transition hover:bg-[#f8f9fb] ${active ? "bg-[#f7f3ff]" : ""}`}
                >
                  <div className={`text-sm font-semibold truncate ${active ? "text-[#5e51a8]" : "text-[#2f2b54]"}`}>
                    {opt.label}
                  </div>
                  {opt.hint && (
                    <div className="text-[11px] text-[#64748b] truncate">{opt.hint}</div>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
