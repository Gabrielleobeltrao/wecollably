import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { ChevronLeft, ChevronRight, LoaderCircle, X } from "lucide-react"
import { listAdminTopCreators, listAdminUsers, listBrands, toPublicUrl, type AdminTopCreatorsResponse, type AdminUsersResponse, type ListBrandsResponse } from "../../lib/api"

type ListKind = "signups" | "brands" | "topCreators"
const PAGE_SIZE = 25

export default function AdminOverviewListsModal({ initialKind, onClose }: { initialKind: ListKind; onClose: () => void }) {
  const [kind, setKind] = useState<ListKind>(initialKind)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [users, setUsers] = useState<AdminUsersResponse | null>(null)
  const [brands, setBrands] = useState<ListBrandsResponse | null>(null)
  const [creators, setCreators] = useState<AdminTopCreatorsResponse | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError("")
    const request = kind === "signups"
      ? listAdminUsers({ role: "Creator", page, limit: PAGE_SIZE, globalLoading: false }).then(value => { if (alive) setUsers(value) })
      : kind === "brands"
        ? listBrands({ page, limit: PAGE_SIZE, sortBy: "newest", adminVisibility: "all", globalLoading: false }).then(value => { if (alive) setBrands(value) })
        : listAdminTopCreators({ page, limit: PAGE_SIZE }).then(value => { if (alive) setCreators(value) })
    request.catch(() => { if (alive) setError("Não foi possível carregar esta lista.") }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [kind, page])

  const changeKind = (next: ListKind) => { setKind(next); setPage(1); setError("") }
  const totalPages = kind === "signups" ? users?.totalPages || 1 : kind === "brands" ? brands?.totalPages || 1 : creators?.totalPages || 1
  const total = kind === "signups" ? users?.total || 0 : kind === "brands" ? brands?.total || 0 : creators?.total || 0

  return createPortal(
    <div className="fixed inset-0 z-[1800] flex items-center justify-center bg-[#211d36]/55 p-3 backdrop-blur-sm sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <section role="dialog" aria-modal="true" aria-labelledby="overview-lists-title" className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#e8e2f0] bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[#eceaf1] px-5 py-4 sm:px-6">
          <div>
            <h2 id="overview-lists-title" className="text-lg font-bold text-[#2f2b54]">Admin Overview lists</h2>
            <p className="mt-1 text-sm text-[#7b7890]">Ordenadas por data de cadastro ou volume de atividade.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-[#77748a] hover:bg-[#f4f2f8] hover:text-[#2f2b54]"><X size={18} /></button>
        </header>
        <nav className="flex gap-2 overflow-x-auto border-b border-[#eceaf1] px-5 py-3 sm:px-6">
          {([ ["signups", "Recent signups"], ["brands", "Recent brands"], ["topCreators", "Top creators"] ] as const).map(([id, label]) => (
            <button key={id} onClick={() => changeKind(id)} className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold transition ${kind === id ? "bg-[#2f2b54] text-white" : "bg-[#f4f2f8] text-[#69667b] hover:bg-[#ece9f3]"}`}>{label}</button>
          ))}
        </nav>
        <div className="flex-1 overflow-y-auto">
          <div className="flex items-center justify-between px-5 py-3 text-xs text-[#858297] sm:px-6"><span>{total.toLocaleString()} registros</span><span>{kind === "topCreators" ? "E-mails enviados · maior primeiro" : "Mais recentes primeiro"}</span></div>
          {loading ? <div className="flex min-h-56 items-center justify-center text-[#77748a]"><LoaderCircle className="animate-spin" size={22} /></div>
            : error ? <div className="px-6 py-16 text-center text-sm text-rose-600">{error}</div>
            : kind === "signups" ? <ul className="divide-y divide-[#efedf3] px-5 sm:px-6">{(users?.data || []).map(user => <li key={user.id} className="flex items-center gap-3 py-3"><Avatar label={user.name || user.email} /><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className="truncate text-sm font-semibold text-[#2f2b54]">{user.name || user.email}</span><PlanBadge plan={user.plan} /></div><p className="truncate text-xs text-[#88859a]">{user.email}</p></div><time className="shrink-0 text-xs text-[#88859a]">{formatDate(user.createdAt)}</time></li>)}</ul>
            : kind === "brands" ? <ul className="divide-y divide-[#efedf3] px-5 sm:px-6">{(brands?.data || []).map((brand: any) => <li key={brand.id} className="flex items-center gap-3 py-3"><Avatar label={brand.name} imageUrl={brand.imageUrl} /><div className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#2f2b54]">{brand.name}</span><p className="truncate text-xs text-[#88859a]">{(brand.tags || []).slice(0, 3).join(" · ") || "No categories"}</p></div><time className="shrink-0 text-xs text-[#88859a]">{formatDate(brand.createdAt)}</time></li>)}</ul>
            : <ul className="divide-y divide-[#efedf3] px-5 sm:px-6">{(creators?.data || []).map((creator, index) => <li key={creator.userId} className="flex items-center gap-3 py-3"><span className="w-7 shrink-0 text-center text-xs font-bold text-[#9b97aa]">{(page - 1) * PAGE_SIZE + index + 1}</span><Avatar label={creator.name || creator.email} /><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className="truncate text-sm font-semibold text-[#2f2b54]">{creator.name}</span><PlanBadge plan={creator.plan} /></div><p className="truncate text-xs text-[#88859a]">{creator.email}</p></div><span className="shrink-0 text-sm font-bold tabular-nums text-[#2f2b54]">{creator.sent.toLocaleString()} <span className="text-[10px] font-medium text-[#88859a]">sent</span></span></li>)}</ul>}
        </div>
        <footer className="flex items-center justify-between border-t border-[#eceaf1] px-5 py-3 sm:px-6">
          <span className="text-xs text-[#88859a]">Page {page} of {totalPages}</span>
          <div className="flex gap-2"><button disabled={page <= 1 || loading} onClick={() => setPage(current => current - 1)} className="rounded-lg border border-[#e8e5ee] p-2 text-[#57536d] disabled:opacity-40" aria-label="Previous page"><ChevronLeft size={16} /></button><button disabled={page >= totalPages || loading} onClick={() => setPage(current => current + 1)} className="rounded-lg border border-[#e8e5ee] p-2 text-[#57536d] disabled:opacity-40" aria-label="Next page"><ChevronRight size={16} /></button></div>
        </footer>
      </section>
    </div>, document.body,
  )
}

function Avatar({ label, imageUrl }: { label: string; imageUrl?: string | null }) {
  return <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-xs font-bold text-white">{imageUrl ? <img src={toPublicUrl(imageUrl)} alt="" className="h-full w-full object-cover" /> : label.charAt(0).toUpperCase()}</div>
}
function PlanBadge({ plan }: { plan: string }) { return plan === "free" ? null : <span className="rounded bg-gradient-to-r from-amber-400 to-pink-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">{plan}</span> }
function formatDate(value?: string) { return value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—" }
