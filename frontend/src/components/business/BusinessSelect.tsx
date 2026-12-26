import { Children, isValidElement, useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type ChangeEvent, type ChangeEventHandler, type ReactNode } from "react"
import { Check, ChevronDown } from "lucide-react"
import Portal from "../Portal"

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value" | "onChange"> & {
  value: string
  onChange: ChangeEventHandler<HTMLSelectElement>
  children: ReactNode
  required?: boolean
}

/** Select menu shared by Business pages. It avoids browser-native Safari menus. */
export default function BusinessSelect({ value, onChange, children, className = "", disabled, required, ...buttonProps }: Props) {
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState<{ top: number; bottom: number; left: number; width: number; openUp: boolean } | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const options = useMemo(() => Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child) || child.type !== "option") return []
    const props = child.props as { value?: string; children?: ReactNode; disabled?: boolean }
    return [{ value: String(props.value ?? ""), label: String(props.children ?? ""), disabled: Boolean(props.disabled) }]
  }), [children])
  const selected = options.find((option) => option.value === value) || options[0]

  useEffect(() => {
    if (!open) return
    const updatePosition = () => {
      const element = triggerRef.current
      if (!element) return
      const bounds = element.getBoundingClientRect()
      const roomBelow = window.innerHeight - bounds.bottom
      const openUp = roomBelow < 230 && bounds.top > roomBelow
      setRect({ top: bounds.bottom + 5, bottom: window.innerHeight - bounds.top + 5, left: bounds.left, width: bounds.width, openUp })
    }
    updatePosition()
    window.addEventListener("resize", updatePosition)
    window.addEventListener("scroll", updatePosition, true)
    return () => {
      window.removeEventListener("resize", updatePosition)
      window.removeEventListener("scroll", updatePosition, true)
    }
  }, [open])

  return <>
    <button
      {...buttonProps}
      ref={triggerRef}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-required={required || undefined}
      disabled={disabled}
      onClick={() => setOpen((current) => !current)}
      onKeyDown={(event) => {
        buttonProps.onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(true) }
        if (event.key === "Escape") setOpen(false)
      }}
      className={`inline-flex items-center justify-between gap-2 text-left transition focus-visible:ring-2 focus-visible:ring-[#8e80bf]/20 ${open ? "border-[#8e80bf]" : ""} ${className}`}
    >
      <span className={`min-w-0 flex-1 truncate ${selected?.value === "" ? "text-[#a49db1]" : ""}`}>{selected?.label || "Choose an option"}</span>
      <ChevronDown size={14} className={`shrink-0 text-[#8f879d] transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
    {open && rect && <Portal>
      <div className="fixed inset-0 z-[1800]" aria-hidden="true" onMouseDown={() => setOpen(false)} />
      <div
        role="listbox"
        aria-label={buttonProps["aria-label"] || "Options"}
        className="fixed z-[1801] max-h-[min(280px,calc(100dvh-24px))] overflow-y-auto rounded-xl border border-[#e8e3ef] bg-white p-1.5 shadow-[0_16px_44px_-18px_rgba(47,43,84,.35)]"
        style={{ top: rect.openUp ? undefined : rect.top, bottom: rect.openUp ? rect.bottom : undefined, left: rect.left, width: rect.width }}
      >
        {options.map((option, index) => {
          const isSelected = option.value === value
          return <button
            key={`${option.value}-${index}`}
            type="button"
            role="option"
            aria-selected={isSelected}
            disabled={option.disabled}
            onClick={() => { onChange({ target: { value: option.value } } as ChangeEvent<HTMLSelectElement>); setOpen(false); triggerRef.current?.focus() }}
            className={`flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${isSelected ? "bg-[#f3effa] font-bold text-[#5e51a8]" : "font-medium text-[#4f4961] hover:bg-[#faf8fd]"}`}
          >
            <span className="min-w-0 flex-1">{option.label}</span>
            {isSelected && <Check size={13} className="shrink-0 text-[#5e51a8]" />}
          </button>
        })}
      </div>
    </Portal>}
  </>
}
