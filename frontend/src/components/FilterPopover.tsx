import { useEffect, useRef, useState } from "react"
import { Check, Search as SearchIcon } from "lucide-react"
import Portal from "./Portal"
import type { BrandTagCount } from "../lib/api"

/**
 * Popover de filtro por tags — ancorado ao botão que o abre.
 *
 * Vive em components/ porque os dois modais de campanha ("Pick contacts" e
 * "Swap replied contacts") filtram o mesmo diretório de brands. Manter duas
 * cópias garantiria que uma divergisse da outra.
 */
export default function FilterPopover({
  anchorRef, availableTags, selectedTags, onChange, onClose,
}: {
  anchorRef: React.RefObject<HTMLButtonElement | null>
  availableTags: BrandTagCount[]
  selectedTags: Set<string>
  onChange: (tags: Set<string>) => void
  onClose: () => void
}) {
  const popRef = useRef<HTMLDivElement>(null)
  const [rect, setRect] = useState<{ top: number; right: number } | null>(null)
  const [search, setSearch] = useState("")

  useEffect(() => {
    function update() {
      const el = anchorRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      setRect({ top: r.bottom + 6, right: window.innerWidth - r.right })
    }
    update()
    // Atualiza posição em scroll externo (fora do popover) — não fecha mais,
    // pra permitir scroll interno da lista de tags. Click fora cuida do close.
    function onScroll(e: Event) {
      if (popRef.current?.contains(e.target as Node)) return
      update()
    }
    window.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", update)
    return () => {
      window.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", update)
    }
  }, [anchorRef])

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (popRef.current?.contains(e.target as Node)) return
      if (anchorRef.current?.contains(e.target as Node)) return
      onClose()
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [onClose, anchorRef])

  function toggleTag(t: string) {
    const next = new Set(selectedTags)
    if (next.has(t)) next.delete(t)
    else next.add(t)
    onChange(next)
  }

  const q = search.trim().toLowerCase()
  const filtered = q
    ? availableTags.filter((t) => t.id.toLowerCase().includes(q))
    : availableTags

  if (!rect) return null

  return (
    <Portal>
      <div
        ref={popRef}
        className="fixed z-[1100] rounded-2xl border border-[#e6e8ec] bg-white shadow-2xl overflow-hidden flex flex-col"
        style={{ top: rect.top, right: rect.right, width: 280, maxHeight: 380 }}
      >
        <div className="px-3 py-2.5 border-b border-[#e6e8ec]">
          <div className="text-xs font-bold text-[#2f2b54] mb-2">Filter by tag</div>
          <div className="relative">
            <SearchIcon size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
            <input
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tags…"
              className="w-full h-8 pl-7 pr-2 rounded-lg border border-[#e6e8ec] bg-white text-xs text-[#2f2b54] focus:outline-none focus:border-[#2f2b54]/40"
            />
          </div>
        </div>

        <ul className="flex-1 min-h-0 overflow-y-auto">
          {filtered.length === 0 ? (
            <li className="px-3 py-4 text-center text-xs text-[#98a2b3]">
              {availableTags.length === 0 ? "No tags yet." : "No matches."}
            </li>
          ) : (
            filtered.map((t) => {
              const checked = selectedTags.has(t.id)
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => toggleTag(t.id)}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-left text-xs transition hover:bg-[#f8f9fb] ${
                      checked ? "bg-[#f7f3ff]" : ""
                    }`}
                  >
                    <div className={`w-4 h-4 rounded-md border-2 flex items-center justify-center shrink-0 ${
                      checked ? "border-[#5e51a8] bg-[#5e51a8] text-white" : "border-[#cbd5e1]"
                    }`}>
                      {checked && <Check size={10} strokeWidth={3} />}
                    </div>
                    <span className={`flex-1 min-w-0 truncate ${checked ? "font-bold text-[#5e51a8]" : "font-semibold text-[#2f2b54]"}`}>
                      {t.id}
                    </span>
                    <span className="text-[10px] text-[#98a2b3] tabular-nums shrink-0">{t.amount}</span>
                  </button>
                </li>
              )
            })
          )}
        </ul>

        {selectedTags.size > 0 && (
          <div className="px-3 py-2 border-t border-[#e6e8ec] flex items-center justify-between gap-2">
            <span className="text-[10px] text-[#98a2b3]">{selectedTags.size} selected</span>
            <button
              type="button"
              onClick={() => onChange(new Set())}
              className="text-[10px] font-bold text-[#bf2d99] hover:underline"
            >
              Clear all
            </button>
          </div>
        )}
      </div>
    </Portal>
  )
}
