import { useEffect, useRef, useState } from "react"
import { Search, X } from "lucide-react"
import Portal from "../Portal"
import { listAdminUsers, type AdminUserRow } from "../../lib/api"

type PopupRect = { top?: number; bottom?: number; left: number; width: number; maxHeight: number }

export default function AccountMultiSelect({
  selectedEmails,
  onChange,
  disabled = false,
  maxSelected = 100,
  placeholder = "Search by name or email…",
}: {
  selectedEmails: string[]
  onChange: (emails: string[]) => void
  disabled?: boolean
  maxSelected?: number
  placeholder?: string
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<AdminUserRow[]>([])
  const [labels, setLabels] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [popupRect, setPopupRect] = useState<PopupRect | null>(null)

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setOptions([])
      setLoading(false)
      return
    }
    let active = true
    const timer = window.setTimeout(async () => {
      setLoading(true)
      try {
        const result = await listAdminUsers({ q: query.trim(), limit: 20, globalLoading: false })
        if (!active) return
        setOptions(result.data)
        setLabels(current => {
          const next = { ...current }
          for (const user of result.data) next[user.email.toLowerCase()] = user.name
          return next
        })
      } catch {
        if (active) setOptions([])
      } finally {
        if (active) setLoading(false)
      }
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [open, query])

  useEffect(() => {
    if (!open) return
    const updatePosition = () => {
      const anchor = rootRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const margin = 10
      const width = Math.min(Math.max(rect.width, 300), window.innerWidth - margin * 2)
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
      const roomBelow = window.innerHeight - rect.bottom - margin
      const roomAbove = rect.top - margin
      const openAbove = roomBelow < 260 && roomAbove > roomBelow
      const maxHeight = Math.max(150, Math.min(330, openAbove ? roomAbove : roomBelow))
      setPopupRect(openAbove
        ? { bottom: window.innerHeight - rect.top + 6, left, width, maxHeight }
        : { top: rect.bottom + 6, left, width, maxHeight })
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!rootRef.current?.contains(target) && !popupRef.current?.contains(target)) setOpen(false)
    }
    updatePosition()
    document.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("resize", updatePosition)
    window.addEventListener("scroll", updatePosition, true)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("resize", updatePosition)
      window.removeEventListener("scroll", updatePosition, true)
    }
  }, [open, selectedEmails.length])

  function addAccount(user: AdminUserRow) {
    const email = user.email.trim().toLowerCase()
    setLabels(current => ({ ...current, [email]: user.name }))
    if (!selectedEmails.some(item => item.toLowerCase() === email)) onChange([...selectedEmails, email])
    setQuery("")
    setOpen(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  function removeAccount(email: string) {
    onChange(selectedEmails.filter(item => item.toLowerCase() !== email.toLowerCase()))
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const selectedLookup = new Set(selectedEmails.map(email => email.toLowerCase()))
  const filteredOptions = options.filter(user => !selectedLookup.has(user.email.toLowerCase()))
  const atLimit = selectedEmails.length >= maxSelected

  return <div ref={rootRef} className={`rounded-xl border border-[#e6e8ec] bg-white p-2.5 transition focus-within:border-[#8b7bd1] ${disabled ? "opacity-60" : ""}`}>
    {selectedEmails.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">
      {selectedEmails.map(email => <span key={email} title={email} className="inline-flex max-w-full items-center gap-1 rounded-full border border-violet-100 bg-violet-50 px-2.5 py-1 text-[10px] font-semibold text-[#4b3d91]">
        <span className="max-w-[220px] truncate">{labels[email.toLowerCase()] ? `${labels[email.toLowerCase()]} · ` : ""}{email}</span>
        {!disabled && <button type="button" onClick={() => removeAccount(email)} aria-label={`Remove ${email}`} className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[#6f5bc4] hover:bg-white"><X size={11} /></button>}
      </span>)}
    </div>}
    <div className="flex items-center gap-2">
      <Search size={14} className="shrink-0 text-[#98a2b3]" />
      <input
        ref={inputRef}
        value={query}
        disabled={disabled || atLimit}
        onFocus={() => { setOpen(true) }}
        onChange={event => { setQuery(event.target.value); setOpen(true) }}
        placeholder={atLimit ? `Maximum ${maxSelected} accounts selected` : placeholder}
        className="h-8 min-w-0 flex-1 bg-transparent text-xs text-[#2f2b54] outline-none placeholder:text-[#aab2bf] disabled:cursor-not-allowed"
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {selectedEmails.length > 0 && !disabled && <button type="button" onClick={() => onChange([])} className="shrink-0 text-[9px] font-bold text-[#98a2b3] hover:text-[#5e51a8]">Clear all</button>}
    </div>
    {open && popupRect && <Portal><div
      ref={popupRef}
      className="fixed z-[1201] flex flex-col overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white shadow-2xl"
      style={{ top: popupRect.top, bottom: popupRect.bottom, left: popupRect.left, width: popupRect.width, maxHeight: popupRect.maxHeight }}
      role="listbox"
      aria-multiselectable="true"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#f0f2f6] px-3 py-2 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">
        <span>Select accounts</span><span>{selectedEmails.length}/{maxSelected} selected</span>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto py-1">
        {query.trim().length < 2 ? <li className="px-3 py-4 text-center text-[11px] text-[#98a2b3]">Type at least 2 characters to search by name or email.</li>
          : loading ? <li className="px-3 py-4 text-center text-[11px] text-[#64748b]">Searching accounts…</li>
            : filteredOptions.length ? filteredOptions.map(user => <li key={user.id}>
              <button type="button" role="option" aria-selected={false} onClick={() => addAccount(user)} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition hover:bg-[#f8f9fb]">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-[11px] font-bold text-white">{user.name.charAt(0).toUpperCase()}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-[#2f2b54]">{user.name}</span><span className="block truncate text-[10px] text-[#64748b]">{user.email}</span></span>
                <span className="shrink-0 rounded-full bg-[#f7f3ff] px-2 py-1 text-[9px] font-bold uppercase text-[#5e51a8]">{user.plan}</span>
              </button>
            </li>)
            : <li className="px-3 py-4 text-center text-[11px] text-[#98a2b3]">No matching accounts.</li>}
      </ul>
      <div className="shrink-0 border-t border-[#f0f2f6] px-3 py-2 text-[9px] text-[#98a2b3]">Only existing accounts can be selected.</div>
    </div></Portal>}
  </div>
}
