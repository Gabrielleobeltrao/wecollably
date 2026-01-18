// components/BrandsFilter.tsx
import { useEffect, useState } from "react"

export type BrandsFilterProps = {
  selectedTags: string[]
  onToggleTag: (id: string) => void
  onClear?: () => void
  q?: string          // busca atual (opcional)
}

type FilterType = { id: string; amount: number }

const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080"

export default function BrandsFilter({ selectedTags, onToggleTag, onClear, q }: BrandsFilterProps) {
  const [items, setItems] = useState<FilterType[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setLoading(true)
        setErr(null)
        const qs = new URLSearchParams()
        if (q && q.trim()) qs.set("q", q.trim())
        // se quiser limitar ao top N, passe ?top=50
        // qs.set("top", "50")
        const res = await fetch(`${BASE_URL}/brands/tags?${qs.toString()}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data?.error || "Erro ao carregar tags")
        if (!alive) return
        setItems(Array.isArray(data?.data) ? data.data : [])
      } catch (e: any) {
        if (alive) setErr(e?.message || "Erro ao carregar tags")
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [q])

  return (
    <section className="flex h-full min-h-0 flex-col">
      <div className="shrink-0">
        <h2 className="text-base font-bold text-[#2f2b54]">Filters</h2>
        <div className="bg-[#e6e8ec] w-full h-[6px] mt-[15px] mb-[20px]" />

        {loading && <p className="text-sm text-[#2f2b54] mb-2">Carregando tags…</p>}
        {err && <p className="text-sm text-red-500 mb-2">{err}</p>}
      </div>

      <div className="flex-1 min-h-0 mb-10 overflow-y-auto">
        {items
          .filter((f) => (f.id || "").trim() !== "")
          .map((f) => {
          const active = selectedTags.includes(f.id)
          return (
            <div
              key={f.id}
              className="mb-[10px] cursor-pointer"
              onClick={() => onToggleTag(f.id)}
            >
              <h3 className={`text-sm mb-[10px] text-[#64748b] ${active ? "font-bold text-[#2f2b54]" : "font-normal"}`}>
                {f.id} ({f.amount})
              </h3>
              <div className={`w-4/5 h-[3px] ${active ? "bg-[#2f2b54]" : "bg-[#e6e8ec]"}`} />
            </div>
          )
        })}

        {items.length === 0 && !loading && !err && (
          <p className="text-sm text-gray-500">Nenhuma tag encontrada.</p>
        )}

        {onClear && (
          <button className="text-sm text-gray-600 mt-2" onClick={onClear}>
            Clear tags
          </button>
        )}
      </div>
    </section>
  )
}
