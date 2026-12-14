import { useEffect, useState } from "react"
import { Search as SearchIcon, X, Tag, Megaphone } from "lucide-react"
import { apiFetch, type ListBrandsParams } from "../lib/api"

type BrandSortBy = NonNullable<ListBrandsParams["sortBy"]>

export type BrandsFilterProps = {
  selectedTags: string[]
  onToggleTag: (id: string) => void
  onClear?: () => void
  q?: string
  sortBy?: BrandSortBy
  onSortByChange?: (sortBy: BrandSortBy) => void
  openCampaignsOnly?: boolean
  onOpenCampaignsOnlyChange?: (enabled: boolean) => void
}

type FilterType = { id: string; amount: number }

const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080"

export default function BrandsFilter({ selectedTags, onToggleTag, q, sortBy, onSortByChange, openCampaignsOnly = false, onOpenCampaignsOnlyChange }: BrandsFilterProps) {
  const [items, setItems] = useState<FilterType[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [tagFilter, setTagFilter] = useState("")

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setLoading(true)
        setErr(null)
        const qs = new URLSearchParams()
        if (q && q.trim()) qs.set("q", q.trim())
        const res = await apiFetch(`${BASE_URL}/brands/tags?${qs.toString()}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data?.error || "Failed to load tags")
        if (!alive) return
        setItems(Array.isArray(data?.data) ? data.data : [])
      } catch (e: any) {
        if (alive) setErr(e?.message || "Failed to load tags")
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [q])

  const norm = (s: string) => s.toLowerCase().trim()
  const filter = norm(tagFilter)

  const visible = items
    .filter(f => (f.id || "").trim() !== "")
    .filter(f => !filter || norm(f.id).includes(filter))

  const selectedItems  = visible.filter(f => selectedTags.includes(f.id))
  const availableItems = visible.filter(f => !selectedTags.includes(f.id))

  return (
    <div className="flex flex-col gap-4">
      {onOpenCampaignsOnlyChange && (
        <button
          type="button"
          aria-pressed={openCampaignsOnly}
          onClick={() => onOpenCampaignsOnlyChange(!openCampaignsOnly)}
          className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${openCampaignsOnly ? "border-[#8d80bc] bg-[#f6f2fc] text-[#51418d]" : "border-[#e6e8ec] bg-white text-[#5e5870] hover:border-[#c9c1dd]"}`}
        >
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${openCampaignsOnly ? "bg-white text-[#6b5ca5]" : "bg-[#f7f5fa] text-[#8b849c]"}`}><Megaphone size={16} /></span>
          <span className="min-w-0 flex-1"><span className="block text-xs font-bold">Open campaigns</span><span className="mt-0.5 block text-[10px] text-[#8b849c]">Show brands currently recruiting creators.</span></span>
          <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${openCampaignsOnly ? "bg-[#6b5ca5]" : "bg-[#d5d2dc]"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-all ${openCampaignsOnly ? "left-[18px]" : "left-0.5"}`} /></span>
        </button>
      )}
      {sortBy && onSortByChange && (
        <label className="flex flex-col gap-2">
          <span className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3]">Sort brands</span>
          <select
            value={sortBy}
            onChange={(event) => onSortByChange(event.target.value as BrandSortBy)}
            className="w-full h-11 px-3 rounded-xl border border-[#e6e8ec] bg-white text-sm font-semibold text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/15"
          >
            <option value="popular">Recommended</option>
            <option value="replyRate">Highest reply rate (3+ sends)</option>
            <option value="contacts">Most contacts</option>
            <option value="newest">Recently added</option>
            <option value="name">Name (A–Z)</option>
          </select>
          {sortBy === "replyRate" && (
            <span className="text-[11px] text-[#98a2b3]">Brands with fewer than 3 conversations appear after rated brands.</span>
          )}
        </label>
      )}

      {/* Search dentro dos filtros */}
      <div className="relative">
        <input
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          placeholder="Search categories…"
          className="w-full h-9 pl-9 pr-3 rounded-full bg-[#f0f2f6] text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20 placeholder:text-[#98a2b3]"
        />
        <SearchIcon
          size={14}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none"
        />
        {tagFilter && (
          <button
            type="button"
            onClick={() => setTagFilter("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#e6e8ec] flex items-center justify-center text-[#64748b]"
            aria-label="Clear search"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {/* Loading skeleton */}
      {loading && (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 10 }).map((_, i) => (
            <div
              key={i}
              className="h-8 rounded-full bg-gray-100 animate-pulse"
              style={{ width: `${50 + Math.random() * 60}px` }}
            />
          ))}
        </div>
      )}

      {err && <p className="text-sm text-red-500">{err}</p>}

      {!loading && !err && (
        <>
          {/* Selected (sticky-feel section no topo) */}
          {selectedItems.length > 0 && (
            <div>
              <h3 className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2">
                Selected ({selectedItems.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {selectedItems.map(f => (
                  <button
                    key={f.id}
                    onClick={() => onToggleTag(f.id)}
                    className="group flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-semibold hover:opacity-90 transition"
                  >
                    {f.id}
                    <X size={12} strokeWidth={3} className="opacity-70 group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Available */}
          {availableItems.length > 0 && (
            <div>
              {selectedItems.length > 0 && (
                <h3 className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2">
                  Available
                </h3>
              )}
              <div className="flex flex-wrap gap-2">
                {availableItems.map(f => (
                  <button
                    key={f.id}
                    onClick={() => onToggleTag(f.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#e6e8ec] text-[#2f2b54] text-sm font-medium hover:border-[#2f2b54]/40 hover:bg-[#f8f9fb] transition"
                  >
                    {f.id}
                    <span className="text-[11px] text-[#98a2b3] font-semibold tabular-nums">
                      {f.amount}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Empty state */}
          {visible.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-10 text-[#98a2b3]">
              <Tag size={28} className="opacity-50" />
              <p className="text-sm text-center">
                {tagFilter ? <>No categories match "<span className="font-semibold">{tagFilter}</span>"</> : "No categories available"}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
