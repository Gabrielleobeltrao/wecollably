// User picker compartilhado entre páginas admin (AdmEmails, AdmAiLogs).
// Internamente usa um Combobox genérico com portal + debounced search.

import { useEffect, useRef, useState } from "react"
import { Search as SearchIcon, X, User as UserIcon } from "lucide-react"
import Portal from "../Portal"
import { listAdminUsers, type AdminUserRow } from "../../lib/api"

function useDebounced<T>(value: T, delay = 250): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

export type ComboItem = {
  id: string
  label: string
  sublabel?: string
  avatar?: React.ReactNode
  badge?: React.ReactNode
}

export function Combobox({
  selected, onChange, placeholder, icon, items, loading, total, q, onQChange,
}: {
  selected: { id: string; label: string } | null
  onChange: (v: { id: string; label: string } | null) => void
  placeholder: string
  icon: React.ReactNode
  items: ComboItem[]
  loading: boolean
  total: number
  q: string
  onQChange: (v: string) => void
}) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const [rect, setRect] = useState<{ top: number; left: number; width: number; openUp: boolean } | null>(null)

  useEffect(() => {
    if (!open) onQChange("")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    function update() {
      const el = btnRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const spaceBelow = window.innerHeight - r.bottom
      const desired = 360
      const openUp = spaceBelow < desired && r.top > spaceBelow
      setRect({
        top:  openUp ? r.top - 4 : r.bottom + 4,
        left: r.left,
        width: r.width,
        openUp,
      })
    }
    update()
    window.addEventListener("resize", update)
    window.addEventListener("scroll", update, true)
    return () => {
      window.removeEventListener("resize", update)
      window.removeEventListener("scroll", update, true)
    }
  }, [open])

  const hasMore = total > items.length

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen(v => !v)}
        className={`w-full h-10 pl-3 pr-2 rounded-full border bg-white text-sm flex items-center gap-2 transition ${
          open ? "border-[#2f2b54]/40 ring-2 ring-[#2f2b54]/20" : "border-[#e6e8ec] hover:border-[#2f2b54]/30"
        }`}
      >
        <span className="text-[#6f6aa1] shrink-0">{icon}</span>
        {selected ? (
          <span className="flex-1 text-left text-[#2f2b54] font-semibold truncate">{selected.label}</span>
        ) : (
          <span className="flex-1 text-left text-[#98a2b3]">{placeholder}</span>
        )}
        {selected ? (
          <span
            role="button"
            onClick={(e) => { e.stopPropagation(); onChange(null) }}
            className="w-7 h-7 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
            aria-label="Clear"
          >
            <X size={14} />
          </span>
        ) : (
          <span className="text-[#98a2b3] pr-2 text-xs">▾</span>
        )}
      </button>

      {open && rect && (
        <Portal>
          <div className="fixed inset-0 z-[1200]" onClick={() => setOpen(false)} />
          <div
            className="fixed z-[1201] bg-white border border-[#e6e8ec] rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            style={{
              top: rect.openUp ? undefined : rect.top,
              bottom: rect.openUp ? window.innerHeight - rect.top : undefined,
              left: rect.left,
              width: Math.max(rect.width, 320),
              maxHeight: 360,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative border-b border-[#f0f2f6] shrink-0">
              <SearchIcon size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
              <input
                autoFocus
                value={q}
                onChange={(e) => onQChange(e.target.value)}
                placeholder="Type to search…"
                className="w-full h-11 pl-9 pr-3 text-sm text-[#2f2b54] focus:outline-none"
              />
            </div>
            <ul className="flex-1 min-h-0 overflow-y-auto">
              {loading ? (
                <li className="px-3 py-4 text-xs text-[#64748b] text-center">Loading…</li>
              ) : items.length === 0 ? (
                <li className="px-3 py-4 text-xs text-[#64748b] text-center">No matches</li>
              ) : items.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => { onChange({ id: it.id, label: it.label }); setOpen(false) }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-[#f8f9fb] transition ${
                      selected?.id === it.id ? "bg-[#f0f2f6]" : ""
                    }`}
                  >
                    {it.avatar}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-[#2f2b54] truncate">{it.label}</div>
                      {it.sublabel && <div className="text-[11px] text-[#98a2b3] truncate">{it.sublabel}</div>}
                    </div>
                    {it.badge}
                  </button>
                </li>
              ))}
            </ul>
            <div className="px-3 py-2 border-t border-[#f0f2f6] text-[10px] text-[#98a2b3] flex items-center justify-between shrink-0">
              <span>{loading ? "…" : `${items.length} of ${total}`}</span>
              {hasMore && <span className="font-semibold">Type to narrow</span>}
            </div>
          </div>
        </Portal>
      )}
    </>
  )
}

export function UserPicker({
  selected, onChange,
}: {
  selected: { id: string; label: string } | null
  onChange: (v: { id: string; label: string } | null) => void
}) {
  const [q, setQ] = useState("")
  const debouncedQ = useDebounced(q, 250)
  const [opts, setOpts] = useState<AdminUserRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setLoading(true)
        const r = await listAdminUsers({ q: debouncedQ, limit: 100 })
        if (alive) { setOpts(r.data); setTotal(r.total) }
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [debouncedQ])

  const items: ComboItem[] = opts.map((u) => ({
    id: u.id,
    label: `${u.name} (${u.email})`,
    sublabel: u.email,
    avatar: (
      <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
        {u.name.charAt(0).toUpperCase()}
      </div>
    ),
    badge: u.role === "Adm" ? <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#2f2b54] text-white shrink-0">ADM</span> : null,
  }))

  return (
    <Combobox
      selected={selected}
      onChange={onChange}
      placeholder="Any user"
      icon={<UserIcon size={14} />}
      items={items}
      loading={loading}
      total={total}
      q={q}
      onQChange={setQ}
    />
  )
}
