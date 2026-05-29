import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  X, Search as SearchIcon, ChevronLeft, ChevronRight, Send, Inbox as InboxIcon,
  Filter as FilterIcon, RefreshCw, ArrowDownLeft, ArrowUpRight, AlertCircle, Eye, Calendar,
  User as UserIcon, Building2,
} from "lucide-react"
import Portal from "../components/Portal"
import Toast from "../components/Toast"
import {
  isAdmin,
  listAdminEmails, getAdminEmail, listAdminUsers, listBrands, toPublicUrl,
  type AdminEmailRow, type AdminEmailDetail, type AdminUserRow, type Brand,
} from "../lib/api"

type DirectionFilter = "" | "outbound" | "inbound"
const STATUSES = ["sent", "delivered", "received", "queued", "failed", "bounced"] as const

function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

function fmtDateTime(iso?: string | null) {
  if (!iso) return "—"
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  })
}

function getPageWindow(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const out: (number | "…")[] = [1]
  const start = Math.max(2, current - 1)
  const end   = Math.min(total - 1, current + 1)
  if (start > 2) out.push("…")
  for (let i = start; i <= end; i++) out.push(i)
  if (end < total - 1) out.push("…")
  out.push(total)
  return out
}

export default function AdmEmails() {
  const navigate = useNavigate()
  const listRef = useRef<HTMLDivElement>(null)

  // Filter state
  const [q, setQ]               = useState("")
  const debouncedQ              = useDebounced(q, 300)
  const [direction, setDirection] = useState<DirectionFilter>("")
  const [status, setStatus]     = useState<string>("")
  const [from, setFrom]         = useState<string>("")
  const [to, setTo]             = useState<string>("")
  const [selectedUser, setSelectedUser]   = useState<{ id: string; label: string } | null>(null)
  const [selectedBrand, setSelectedBrand] = useState<{ id: string; label: string } | null>(null)
  const [showFilters, setShowFilters] = useState(false)

  const [page, setPage]    = useState(1)
  const [perPage, setPerPage] = useState<number>(() => {
    const saved = Number(localStorage.getItem("admEmails.perPage"))
    return [10, 20, 50, 100].includes(saved) ? saved : 20
  })

  // List state
  const [rows, setRows]       = useState<AdminEmailRow[]>([])
  const [total, setTotal]     = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [err, setErr]         = useState<string | null>(null)

  // Detail modal
  const [openId, setOpenId]   = useState<string | null>(null)
  const [detail, setDetail]   = useState<AdminEmailDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [showHtml, setShowHtml] = useState(true)
  const [toast, setToast]     = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  // Gate admin
  useEffect(() => {
    let alive = true
    ;(async () => {
      const ok = await isAdmin().catch(() => false)
      if (!ok && alive) navigate("/HomeCreator", { replace: true })
    })()
    return () => { alive = false }
  }, [navigate])

  useEffect(() => { setPage(1) }, [debouncedQ, direction, status, from, to, selectedUser?.id, selectedBrand?.id, perPage])
  useEffect(() => { localStorage.setItem("admEmails.perPage", String(perPage)) }, [perPage])

  // Load list
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setLoading(true)
        const resp = await listAdminEmails({
          q: debouncedQ, direction, status, from, to,
          userId:  selectedUser?.id  || "",
          brandId: selectedBrand?.id || "",
          page, limit: perPage,
        })
        if (!alive) return
        setRows(resp.data)
        setTotal(resp.total)
        setTotalPages(resp.totalPages)
        listRef.current?.scrollTo({ top: 0, behavior: "smooth" })
      } catch (e: any) {
        if (alive) setErr(e?.message || "Failed to load")
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [debouncedQ, direction, status, from, to, selectedUser?.id, selectedBrand?.id, page, perPage])

  // Load detail
  useEffect(() => {
    if (!openId) { setDetail(null); return }
    let alive = true
    ;(async () => {
      try {
        setDetailLoading(true)
        const d = await getAdminEmail(openId)
        if (alive) { setDetail(d); setShowHtml(true) }
      } catch (e: any) {
        if (alive) setToast({ type: "error", message: e?.message || "Failed to load email" })
      } finally {
        if (alive) setDetailLoading(false)
      }
    })()
    return () => { alive = false }
  }, [openId])

  const activeFilters = [
    direction && `direction: ${direction}`,
    status    && `status: ${status}`,
    from      && `from: ${from}`,
    to        && `to: ${to}`,
    selectedUser  && `user: ${selectedUser.label}`,
    selectedBrand && `brand: ${selectedBrand.label}`,
  ].filter(Boolean) as string[]

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      {/* Header */}
      <div className="mt-10 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-[#2f2b54]">Email logs</h1>
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#f0f2f6] text-[#2f2b54]">
            {total} total
          </span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 min-w-0">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search subject, from, to…"
            className="w-full h-[40px] pl-10 pr-4 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40"
          />
          <SearchIcon size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#98a2b3] pointer-events-none" />
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Direction quick-pills */}
          <div className="inline-flex items-center rounded-full bg-[#f0f2f6] p-1 border border-[#e6e8ec]">
            {([
              { k: "",         label: "All" },
              { k: "outbound", label: "Sent" },
              { k: "inbound",  label: "Received" },
            ] as Array<{ k: DirectionFilter; label: string }>).map(({ k, label }) => (
              <button
                key={k || "all"}
                onClick={() => setDirection(k)}
                className={`text-xs font-bold px-3 h-7 rounded-full transition ${
                  direction === k
                    ? "bg-white text-[#2f2b54] shadow-sm"
                    : "text-[#64748b] hover:text-[#2f2b54]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowFilters(true)}
            className="relative flex items-center gap-1.5 h-[40px] px-4 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold hover:border-[#2f2b54]/40"
          >
            <FilterIcon size={14} /> Filters
            {activeFilters.length > 0 && (
              <span className="absolute -top-1.5 -right-1.5 text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-[#2f2b54] text-white">
                {activeFilters.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Active filters chips */}
      {activeFilters.length > 0 && (
        <div className="mt-3 flex items-center flex-wrap gap-2 text-[11px]">
          {activeFilters.map((f) => (
            <span key={f} className="inline-flex items-center gap-1 bg-[#f0f2f6] text-[#2f2b54] font-semibold px-2 py-1 rounded-full">{f}</span>
          ))}
          <button
            onClick={() => { setStatus(""); setFrom(""); setTo(""); setDirection(""); setSelectedUser(null); setSelectedBrand(null) }}
            className="text-[#6f6aa1] hover:underline font-semibold"
          >
            Clear all
          </button>
        </div>
      )}

      {/* Table-list */}
      <div ref={listRef} className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="p-8 text-sm text-[#64748b] text-center">Loading…</div>
        ) : err ? (
          <div className="p-8 text-sm text-red-500 text-center">{err}</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-sm text-[#64748b] text-center">No emails found.</div>
        ) : (
          <ul className="divide-y divide-[#e6e8ec]">
            {rows.map((m) => (
              <li key={m.id}>
                <button
                  onClick={() => setOpenId(m.id)}
                  className="w-full flex items-center gap-3 px-4 sm:px-5 py-3 text-left hover:bg-[#f8f9fb] transition"
                >
                  {/* Direction icon */}
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    m.direction === "outbound" ? "bg-[#eaeaf6] text-[#2f2b54]" : "bg-emerald-50 text-emerald-600"
                  }`}>
                    {m.direction === "outbound" ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}
                  </div>
                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#2f2b54] truncate">{m.subject || "(no subject)"}</span>
                      <StatusBadge status={m.status} />
                      {m.openCount > 0 && (
                        <span className="text-[10px] font-bold rounded px-1.5 py-0.5 bg-blue-50 text-blue-600 inline-flex items-center gap-1">
                          <Eye size={10} /> {m.openCount}
                        </span>
                      )}
                      {m.error && <span className="text-[10px] font-bold rounded px-1.5 py-0.5 bg-red-50 text-red-600 inline-flex items-center gap-1"><AlertCircle size={10} /> err</span>}
                    </div>
                    <div className="text-xs text-[#64748b] truncate mt-0.5">
                      {m.direction === "outbound"
                        ? <>To <b>{m.toAddress}</b>{m.brand?.name && <> · <span className="text-[#2f2b54] font-semibold">{m.brand.name}</span></>}</>
                        : <>From <b>{m.fromAddress}</b>{m.brand?.name && <> · <span className="text-[#2f2b54] font-semibold">{m.brand.name}</span></>}</>
                      }
                    </div>
                    {m.user && (
                      <div className="text-[11px] text-[#98a2b3] truncate mt-0.5">
                        owner: {m.user.name} ({m.user.email})
                      </div>
                    )}
                  </div>
                  {/* Date */}
                  <div className="hidden sm:flex flex-col items-end gap-0.5 shrink-0 text-xs">
                    <span className="text-[#64748b]">{fmtDateTime(m.createdAt)}</span>
                    {m.provider && <span className="text-[#98a2b3] capitalize">{m.provider}</span>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Pagination */}
      {rows.length > 0 && (
        <div className="mt-4 mb-10 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#64748b]">
            <span>
              Showing <span className="font-bold text-[#2f2b54]">{(page - 1) * perPage + 1}</span>
              {" – "}
              <span className="font-bold text-[#2f2b54]">{Math.min(page * perPage, total)}</span>
              {" of "}
              <span className="font-bold text-[#2f2b54]">{total}</span>
            </span>
            <span className="text-[#e6e8ec]">|</span>
            <label className="flex items-center gap-1.5">
              <span>Per page</span>
              <select
                value={perPage}
                onChange={(e) => setPerPage(Number(e.target.value))}
                className="appearance-none h-8 pl-3 pr-7 rounded-full border border-[#e6e8ec] bg-white text-xs font-bold text-[#2f2b54] cursor-pointer focus:outline-none"
              >
                {[10, 20, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                disabled={page <= 1 || loading}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="w-8 h-8 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft size={14} />
              </button>
              {getPageWindow(page, totalPages).map((p, i) =>
                p === "…" ? (
                  <span key={`dots-${i}`} className="px-1 text-xs text-[#98a2b3]">…</span>
                ) : (
                  <button
                    key={p}
                    onClick={() => setPage(p as number)}
                    disabled={loading}
                    className={`min-w-8 h-8 px-2.5 rounded-full text-xs font-bold transition ${
                      p === page
                        ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white"
                        : "border border-[#e6e8ec] text-[#2f2b54] hover:bg-[#f0f2f6]"
                    }`}
                  >
                    {p}
                  </button>
                ),
              )}
              <button
                disabled={page >= totalPages || loading}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="w-8 h-8 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===== Filters modal ===== */}
      {showFilters && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setShowFilters(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-md sm:max-w-2xl lg:max-w-3xl max-h-[calc(100svh-1rem)] sm:max-h-[90vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-[#e6e8ec] shrink-0">
                <h3 className="text-base font-bold text-[#2f2b54]">Filters</h3>
                <button
                  onClick={() => setShowFilters(false)}
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-6 flex flex-col gap-5">
                {/* Row 1: User + Brand */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2 flex items-center gap-1.5">
                      <UserIcon size={12} /> User (owner)
                    </div>
                    <UserPicker selected={selectedUser} onChange={setSelectedUser} />
                  </div>

                  <div>
                    <div className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2 flex items-center gap-1.5">
                      <Building2 size={12} /> Brand
                    </div>
                    <BrandPicker selected={selectedBrand} onChange={setSelectedBrand} />
                  </div>
                </div>

                {/* Status pills (full width) */}
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2">Status</div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setStatus("")}
                      className={`text-xs font-bold px-4 h-9 rounded-full border transition ${
                        status === "" ? "bg-[#2f2b54] text-white border-[#2f2b54]" : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
                      }`}
                    >
                      Any
                    </button>
                    {STATUSES.map((s) => (
                      <button
                        key={s}
                        onClick={() => setStatus(s)}
                        className={`text-xs font-bold px-4 h-9 rounded-full border transition capitalize ${
                          status === s ? "bg-[#2f2b54] text-white border-[#2f2b54]" : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Date range */}
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2 flex items-center gap-1.5">
                    <Calendar size={12} /> Date range
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#64748b] font-semibold">From</span>
                      <input
                        type="date"
                        value={from}
                        max={to || undefined}
                        onChange={(e) => setFrom(e.target.value)}
                        className="h-10 px-4 rounded-full border border-[#e6e8ec] text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#64748b] font-semibold">To</span>
                      <input
                        type="date"
                        value={to}
                        min={from || undefined}
                        onChange={(e) => setTo(e.target.value)}
                        className="h-10 px-4 rounded-full border border-[#e6e8ec] text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                      />
                    </label>
                  </div>
                </div>
              </div>
              <div className="border-t border-[#e6e8ec] px-6 py-3 flex justify-between gap-2 shrink-0">
                <button
                  onClick={() => { setStatus(""); setFrom(""); setTo(""); setSelectedUser(null); setSelectedBrand(null) }}
                  className="text-xs font-bold px-4 h-10 rounded-full text-[#64748b] hover:bg-[#f0f2f6]"
                >
                  Clear
                </button>
                <button
                  onClick={() => setShowFilters(false)}
                  className="text-sm font-bold px-6 h-10 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white hover:opacity-90"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ===== Detail modal ===== */}
      {openId && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setOpenId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-3xl max-h-[calc(100svh-1rem)] sm:max-h-[92vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    detail?.direction === "outbound" ? "bg-[#eaeaf6] text-[#2f2b54]" : "bg-emerald-50 text-emerald-600"
                  }`}>
                    {detail?.direction === "outbound" ? <Send size={16} /> : <InboxIcon size={16} />}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-[#2f2b54] truncate">
                      {detail?.subject || "(no subject)"}
                    </h2>
                    <p className="text-xs text-[#64748b] truncate">
                      {detail ? `${detail.direction === "outbound" ? "Sent" : "Received"} · ${fmtDateTime(detail.createdAt)}` : "Loading…"}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setOpenId(null)}
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              {detailLoading || !detail ? (
                <p className="p-8 text-sm text-[#64748b] text-center">Loading…</p>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto">
                  {/* Meta strip */}
                  <div className="px-5 py-4 bg-[#f8f9fb] border-b border-[#e6e8ec] grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                    <MetaRow label="From" value={`${detail.fromName ? detail.fromName + " " : ""}<${detail.fromAddress}>`} />
                    <MetaRow label="To"   value={detail.toAddress} />
                    <MetaRow label="Status" value={<StatusBadge status={detail.status} />} />
                    <MetaRow label="Provider" value={detail.provider ? <span className="capitalize">{detail.provider}</span> : "—"} />
                    {detail.brand && (
                      <MetaRow
                        label="Brand"
                        value={
                          <span className="inline-flex items-center gap-1.5">
                            {detail.brand.imageUrl && (
                              <img src={toPublicUrl(detail.brand.imageUrl)} alt="" className="w-4 h-4 rounded-full object-cover" />
                            )}
                            {detail.brand.name}
                          </span>
                        }
                      />
                    )}
                    {detail.user && (
                      <MetaRow label="Owner" value={`${detail.user.name} (${detail.user.email})`} />
                    )}
                    {detail.openCount > 0 && (
                      <MetaRow label="Opens" value={`${detail.openCount} (first ${fmtDateTime(detail.firstOpenAt)})`} />
                    )}
                    {detail.providerMsgId && (
                      <MetaRow label="Provider ID" value={<code className="font-mono text-[11px]">{detail.providerMsgId}</code>} />
                    )}
                    {detail.error && (
                      <div className="col-span-full text-red-600 bg-red-50 border border-red-100 rounded-xl p-2.5 text-xs">
                        <b>Error:</b> {detail.error}
                      </div>
                    )}
                  </div>

                  {/* Body switch */}
                  <div className="px-5 pt-4 flex items-center gap-2 text-xs">
                    <span className="text-[#98a2b3] uppercase tracking-wider font-bold mr-2">View as</span>
                    <button
                      onClick={() => setShowHtml(true)}
                      className={`px-3 h-7 rounded-full font-bold ${showHtml ? "bg-[#2f2b54] text-white" : "text-[#64748b] hover:bg-[#f0f2f6]"}`}
                    >
                      HTML
                    </button>
                    <button
                      onClick={() => setShowHtml(false)}
                      className={`px-3 h-7 rounded-full font-bold ${!showHtml ? "bg-[#2f2b54] text-white" : "text-[#64748b] hover:bg-[#f0f2f6]"}`}
                    >
                      Plain text
                    </button>
                  </div>

                  <div className="p-5">
                    {showHtml ? (
                      detail.html ? (
                        <div
                          className="prose prose-sm max-w-none border border-[#e6e8ec] rounded-2xl p-4 bg-white"
                          dangerouslySetInnerHTML={{ __html: detail.html }}
                        />
                      ) : (
                        <p className="text-xs text-[#98a2b3] text-center py-6">No HTML body.</p>
                      )
                    ) : (
                      detail.text ? (
                        <pre className="whitespace-pre-wrap text-xs text-[#2f2b54] border border-[#e6e8ec] rounded-2xl p-4 bg-[#f8f9fb] font-mono">{detail.text}</pre>
                      ) : (
                        <p className="text-xs text-[#98a2b3] text-center py-6">No plain text.</p>
                      )
                    )}

                    {/* Provider events timeline */}
                    {detail.providerEvents.length > 0 && (
                      <section className="mt-5">
                        <h3 className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide mb-2">Provider events</h3>
                        <ul className="rounded-2xl border border-[#e6e8ec] divide-y divide-[#e6e8ec]">
                          {detail.providerEvents.map((e, i) => (
                            <li key={i} className="flex items-center gap-3 px-4 py-2 text-xs">
                              <span className="w-2 h-2 rounded-full bg-[#6f6aa1]" />
                              <span className="font-semibold text-[#2f2b54] capitalize flex-1">{e.type}</span>
                              <span className="text-[#98a2b3]">{fmtDateTime(e.at)}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {/* Open events */}
                    {detail.openEvents.length > 0 && (
                      <section className="mt-5">
                        <h3 className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide mb-2">Open events</h3>
                        <ul className="rounded-2xl border border-[#e6e8ec] divide-y divide-[#e6e8ec]">
                          {detail.openEvents.map((e, i) => (
                            <li key={i} className="flex items-center gap-3 px-4 py-2 text-xs">
                              <Eye size={12} className="text-blue-500" />
                              <span className="text-[#64748b] flex-1 truncate">{e.ua || "—"}</span>
                              <span className="text-[#98a2b3]">{fmtDateTime(e.at)}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                </div>
              )}

              {/* Footer */}
              <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex items-center justify-between">
                <button
                  onClick={() => openId && getAdminEmail(openId).then(setDetail)}
                  className="flex items-center gap-1 h-9 px-3 text-xs font-semibold text-[#64748b] hover:text-[#2f2b54]"
                >
                  <RefreshCw size={14} /> Refresh
                </button>
                <button
                  onClick={() => setOpenId(null)}
                  className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6]"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

// ====== Sub-components ======

function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase()
  const cls =
    s === "sent" || s === "delivered" || s === "received"
      ? "bg-emerald-100 text-emerald-700"
      : s === "failed" || s === "bounced"
        ? "bg-red-100 text-red-700"
        : s === "queued"
          ? "bg-amber-100 text-amber-700"
          : "bg-[#f0f2f6] text-[#64748b]"
  return <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 uppercase ${cls}`}>{s}</span>
}

function MetaRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3] w-20 shrink-0">{label}</span>
      <span className="text-[#2f2b54] font-semibold truncate flex-1">{value}</span>
    </div>
  )
}

// ===== Generic combobox shell =====
type ComboItem = { id: string; label: string; sublabel?: string; avatar?: React.ReactNode; badge?: React.ReactNode }

function Combobox({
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

  // Reset query when closing
  useEffect(() => {
    if (!open) onQChange("")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Compute portal position on open + on resize/scroll
  useEffect(() => {
    if (!open) return
    function update() {
      const el = btnRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const spaceBelow = window.innerHeight - r.bottom
      const desired = 360 // approx popup height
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

// ===== User picker =====
function UserPicker({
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

// ===== Brand picker =====
function BrandPicker({
  selected, onChange,
}: {
  selected: { id: string; label: string } | null
  onChange: (v: { id: string; label: string } | null) => void
}) {
  const [q, setQ] = useState("")
  const debouncedQ = useDebounced(q, 250)
  const [opts, setOpts] = useState<Brand[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setLoading(true)
        const r = await listBrands({ q: debouncedQ, limit: 100 })
        if (alive) { setOpts(r.data); setTotal(r.total) }
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [debouncedQ])

  const items: ComboItem[] = opts.map((b) => ({
    id: b._id,
    label: b.name,
    sublabel: b.tags?.length ? b.tags.slice(0, 3).join(" · ") : undefined,
    avatar: (
      <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] overflow-hidden flex items-center justify-center shrink-0">
        {b.imageUrl ? (
          <img src={toPublicUrl(b.imageUrl)} alt="" className="w-full h-full object-cover" loading="lazy" />
        ) : (
          <span className="text-white text-[10px] font-bold">{b.name.charAt(0).toUpperCase()}</span>
        )}
      </div>
    ),
  }))

  return (
    <Combobox
      selected={selected}
      onChange={onChange}
      placeholder="Any brand"
      icon={<Building2 size={14} />}
      items={items}
      loading={loading}
      total={total}
      q={q}
      onQChange={setQ}
    />
  )
}

