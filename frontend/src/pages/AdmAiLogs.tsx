import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  X, Search as SearchIcon, ChevronLeft, ChevronRight, Sparkles,
  RefreshCw, AlertCircle, User as UserIcon, Hash, Crown,
  Filter as FilterIcon, Calendar, ChevronDown, Check,
} from "lucide-react"
import Portal from "../components/Portal"
import Toast from "../components/Toast"
import { UserPicker } from "../components/admin/UserPicker"
import { bindEmailHtmlLinkClicks, prepareEmailHtmlForExternalLinks } from "../lib/emailHtmlLinks"
import {
  isAdmin,
  listAdminAiLogs, getAdminAiLog,
  type AdminAiUsageLogRow, type AdminAiUsageLogDetail,
} from "../lib/api"

const FEATURE_OPTIONS = [
  { value: "",                     label: "Any feature" },
  { value: "template_generate",    label: "Template generation" },
  { value: "brand_context_fetch",  label: "Brand description (web)" },
] as const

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

/** Dropdown custom no estilo do sistema (rounded-full, mesma altura/cor dos
 *  outros controles da página). Substitui o `<select>` nativo que não combinava. */
function PerPageDropdown({
  value, onChange, options,
}: {
  value: number
  onChange: (v: number) => void
  options: number[]
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onDoc(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDoc)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`h-10 px-4 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition ${
          open
            ? "border-[#2f2b54] bg-white text-[#2f2b54]"
            : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
        }`}
      >
        <Hash size={14} />
        <span className="tabular-nums">{value} / page</span>
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute right-0 top-[calc(100%+6px)] z-30 min-w-[140px] bg-white border border-[#e6e8ec] rounded-2xl shadow-xl overflow-hidden"
        >
          {options.map((n) => {
            const active = n === value
            return (
              <button
                key={n}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => { onChange(n); setOpen(false) }}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-xs font-semibold transition hover:bg-[#f8f9fb] ${
                  active ? "bg-[#f7f3ff] text-[#5e51a8]" : "text-[#2f2b54]"
                }`}
              >
                <span className="tabular-nums">{n} / page</span>
                {active && <Check size={12} className="text-[#5e51a8] shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function AdmAiLogs() {
  const navigate = useNavigate()

  const [q, setQ] = useState("")
  const debouncedQ = useDebounced(q, 300)

  // Filtros estruturados (modal)
  const [showFilters, setShowFilters] = useState(false)
  const [selectedUser, setSelectedUser] = useState<{ id: string; label: string } | null>(null)
  const [feature, setFeature] = useState<string>("")
  const [scope, setScope] = useState<"" | "brand" | "generic">("")
  const [from, setFrom] = useState<string>("")
  const [to, setTo]     = useState<string>("")

  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(() => {
    const saved = Number(localStorage.getItem("admAiLogs.perPage"))
    return [10, 20, 50, 100].includes(saved) ? saved : 50
  })

  const [rows, setRows] = useState<AdminAiUsageLogRow[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<AdminAiUsageLogDetail["log"] | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailView, setDetailView] = useState<"simple" | "detailed">("simple")
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  // Guard admin
  useEffect(() => {
    if (!isAdmin()) navigate("/HomeCreator", { replace: true })
  }, [navigate])

  // Persist per-page choice
  useEffect(() => {
    localStorage.setItem("admAiLogs.perPage", String(perPage))
  }, [perPage])

  // Reset to page 1 on filter change
  useEffect(() => { setPage(1) }, [debouncedQ, perPage, selectedUser?.id, feature, scope, from, to])

  // Fetch list
  useEffect(() => {
    let abort = false
    setLoading(true); setErr(null)
    listAdminAiLogs({
      search:  debouncedQ || undefined,
      userId:  selectedUser?.id || undefined,
      feature: feature || undefined,
      scope:   scope || undefined,
      from:    from || undefined,
      to:      to   || undefined,
      page, limit: perPage,
    })
      .then((res) => {
        if (abort) return
        setRows(res.items); setTotal(res.total); setTotalPages(Math.max(1, res.pages))
      })
      .catch((e) => !abort && setErr(e?.message || "Failed to load logs"))
      .finally(() => !abort && setLoading(false))
    return () => { abort = true }
  }, [debouncedQ, page, perPage, selectedUser?.id, feature, scope, from, to])

  // Chips de filtros ativos pra exibir abaixo do header
  const activeFilters = [
    selectedUser && { key: "user", label: `user: ${selectedUser.label}`, clear: () => setSelectedUser(null) },
    feature      && { key: "feature", label: `feature: ${FEATURE_OPTIONS.find(o => o.value === feature)?.label || feature}`, clear: () => setFeature("") },
    scope        && { key: "scope",   label: `scope: ${scope === "brand" ? "brand-specific" : "generic"}`, clear: () => setScope("") },
    from         && { key: "from", label: `from: ${from}`, clear: () => setFrom("") },
    to           && { key: "to",   label: `to: ${to}`,     clear: () => setTo("") },
  ].filter(Boolean) as Array<{ key: string; label: string; clear: () => void }>

  // Fetch detail
  useEffect(() => {
    if (!openId) { setDetail(null); setDetailView("simple"); return }
    let abort = false
    setDetailLoading(true)
    getAdminAiLog(openId)
      .then((res) => !abort && setDetail(res.log))
      .catch((e) => !abort && setToast({ type: "error", message: e?.message || "Failed to load log" }))
      .finally(() => !abort && setDetailLoading(false))
    return () => { abort = true }
  }, [openId])

  function clearFilters() {
    setQ("")
    setSelectedUser(null)
    setFeature("")
    setFrom("")
    setTo("")
  }

  return (
    <main className="flex flex-col w-full pl-4 lg:pl-10 pr-4 lg:pr-10 pt-4 lg:pt-10 pb-10">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#2f2b54] flex items-center gap-2">
            <Sparkles size={18} className="text-[#5e51a8]" /> AI usage logs
          </h1>
          <p className="text-xs text-[#64748b] mt-1">
            Every successful LLM call, with input, output, and credits charged.
          </p>
        </div>
        <button
          onClick={() => { setPage(1); /* re-fetch via deps change */ setQ((v) => v) }}
          className="h-9 px-3 rounded-full border border-[#e6e8ec] text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6] inline-flex items-center gap-1.5"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="mt-5 flex items-center gap-2 flex-wrap">
        <div className="flex-1 min-w-[200px] relative">
          <SearchIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search prompt, template name or subject…"
            className="w-full h-10 pl-9 pr-9 rounded-full border border-[#e6e8ec] bg-white text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:border-[#2f2b54]/40"
          />
          {q && (
            <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#98a2b3] hover:text-[#2f2b54]">
              <X size={14} />
            </button>
          )}
        </div>
        <button
          onClick={() => setShowFilters(true)}
          className="h-10 px-4 rounded-full border border-[#e6e8ec] text-xs font-bold text-[#64748b] hover:bg-[#f0f2f6] inline-flex items-center gap-1.5"
        >
          <FilterIcon size={14} /> Filters
          {activeFilters.length > 0 && (
            <span className="ml-1 text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-[#2f2b54] text-white tabular-nums">
              {activeFilters.length}
            </span>
          )}
        </button>
        <PerPageDropdown value={perPage} onChange={setPerPage} options={[10, 20, 50, 100]} />
        {(q || activeFilters.length > 0) && (
          <button onClick={clearFilters} className="text-xs font-bold text-[#5e51a8] hover:underline">
            Clear all
          </button>
        )}
      </div>

      {/* Active filter chips */}
      {activeFilters.length > 0 && (
        <div className="mt-3 flex items-center gap-2 flex-wrap">
          {activeFilters.map((f) => (
            <button
              key={f.key}
              onClick={f.clear}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold rounded-full px-3 py-1 bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff] hover:bg-[#e6dcff] transition"
            >
              {f.label}
              <X size={11} />
            </button>
          ))}
        </div>
      )}

      {/* Body */}
      {err && (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle size={16} /> {err}
        </div>
      )}

      {loading ? (
        <div className="mt-6 text-sm text-[#64748b] text-center py-12">Loading…</div>
      ) : rows.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-[#e6e8ec] bg-[#fafbfc] px-6 py-12 text-center">
          <Sparkles size={24} className="mx-auto text-[#98a2b3]" />
          <p className="mt-2 text-sm text-[#64748b]">No AI usage yet. Logs appear here after a successful template generation.</p>
        </div>
      ) : (
        <ul className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white divide-y divide-[#e6e8ec] overflow-hidden">
          {rows.map((r) => (
            <li key={r.id}>
              <button
                onClick={() => setOpenId(r.id)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-[#f8f9fb] transition"
              >
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#f0eaff] to-[#fff1f8] text-[#5e51a8] flex items-center justify-center shrink-0">
                  <Sparkles size={14} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-[#2f2b54] truncate">{r.user.name}</span>
                    {r.user.plan === "pro" && (
                      <span className="text-[9px] font-bold rounded-full px-1.5 py-0.5 bg-gradient-to-r from-amber-400 to-pink-500 text-white inline-flex items-center gap-1 uppercase tracking-wider">
                        <Crown size={9} /> Pro
                      </span>
                    )}
                    <span className="text-[10px] text-[#98a2b3] uppercase tracking-wider font-bold">{r.feature.replace(/_/g, " ")}</span>
                    {r.agentId && <span className="rounded-full bg-[#f1edf8] px-2 py-0.5 text-[9px] font-bold text-[#5e51a8]">{aiAgentLabel(r.agentId)}</span>}
                  </div>
                  <div className="text-xs text-[#64748b] truncate mt-0.5">
                    <span className="font-semibold">→</span> {r.outputPreview || "(no preview)"}
                  </div>
                  <div className="text-[11px] text-[#98a2b3] truncate mt-0.5 italic">
                    "{r.inputPreview || "—"}"
                  </div>
                </div>
                <div className="text-right shrink-0 flex flex-col items-end gap-0.5">
                  <span className="text-[11px] text-[#98a2b3] tabular-nums">{fmtDateTime(r.createdAt)}</span>
                  <span className="text-[10px] font-bold text-[#5e51a8] inline-flex items-center gap-1">
                    <Hash size={9} /> {r.tokens.total} tokens · <Sparkles size={9} /> {r.credits.cost} cr
                  </span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs text-[#64748b]">
            Showing page <span className="font-bold text-[#2f2b54]">{page}</span> of {totalPages} · {total} total
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="w-8 h-8 rounded-full border border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-40 flex items-center justify-center"
            >
              <ChevronLeft size={14} />
            </button>
            {getPageWindow(page, totalPages).map((p, i) =>
              typeof p === "number" ? (
                <button
                  key={i}
                  onClick={() => setPage(p)}
                  className={`min-w-8 h-8 px-2.5 rounded-full text-xs font-bold ${
                    p === page ? "bg-[#2f2b54] text-white" : "text-[#64748b] hover:bg-[#f0f2f6]"
                  }`}
                >{p}</button>
              ) : (
                <span key={i} className="px-1 text-xs text-[#98a2b3]">…</span>
              ),
            )}
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="w-8 h-8 rounded-full border border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6] disabled:opacity-40 flex items-center justify-center"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Filters modal */}
      {showFilters && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => setShowFilters(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:h-auto max-w-md sm:max-w-2xl sm:max-h-[90vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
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
                {/* User picker */}
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2 flex items-center gap-1.5">
                    <UserIcon size={12} /> User
                  </div>
                  <UserPicker selected={selectedUser} onChange={setSelectedUser} />
                </div>

                {/* Feature pills */}
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2 flex items-center gap-1.5">
                    <Sparkles size={12} /> Feature
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {FEATURE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value || "__any"}
                        onClick={() => setFeature(opt.value)}
                        className={`text-xs font-bold px-4 h-9 rounded-full border transition ${
                          feature === opt.value
                            ? "bg-[#2f2b54] text-white border-[#2f2b54]"
                            : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Scope pills — refina template_generate em "específico de brand" vs "genérico" */}
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-2 flex items-center gap-1.5">
                    <Sparkles size={12} /> Template scope
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {([
                      { value: "" as const,        label: "Any" },
                      { value: "brand" as const,   label: "Brand-specific" },
                      { value: "generic" as const, label: "Generic" },
                    ]).map((opt) => (
                      <button
                        key={opt.value || "__any"}
                        onClick={() => setScope(opt.value)}
                        className={`text-xs font-bold px-4 h-9 rounded-full border transition ${
                          scope === opt.value
                            ? "bg-[#2f2b54] text-white border-[#2f2b54]"
                            : "border-[#e6e8ec] text-[#64748b] hover:bg-[#f0f2f6]"
                        }`}
                      >
                        {opt.label}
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
                  onClick={() => { setSelectedUser(null); setFeature(""); setScope(""); setFrom(""); setTo("") }}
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

      {/* Detail modal */}
      {openId && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => setOpenId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:h-auto max-w-3xl sm:max-h-[92vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles size={16} className="text-[#5e51a8] shrink-0" />
                  <h2 className="text-base font-bold text-[#2f2b54] truncate">AI usage log</h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {/* Toggle Simple / Detailed */}
                  <div className="inline-flex items-center rounded-full bg-[#f0f2f6] p-1 border border-[#e6e8ec]">
                    {(["simple", "detailed"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setDetailView(v)}
                        className={`text-[10px] uppercase tracking-wider font-bold px-3 h-7 rounded-full transition ${
                          detailView === v ? "bg-white text-[#2f2b54] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <button onClick={() => setOpenId(null)} aria-label="Close"
                    className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
                    <X size={18} />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-5">
                {detailLoading || !detail ? (
                  <p className="text-sm text-[#64748b] text-center py-12">Loading…</p>
                ) : detailView === "simple" ? (
                  <>
                    {/* Meta */}
                    <section>
                      <SectionLabel>Meta</SectionLabel>
                      <div className="rounded-2xl border border-[#e6e8ec] p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                        <Row label="User"      value={<><UserIcon size={11} className="inline mr-1 text-[#98a2b3]" />{detail.user.name}</>} />
                        <Row label="Email"     value={detail.user.email} />
                        <Row label="Plan"      value={detail.user.plan} />
                        <Row label="When"      value={fmtDateTime(detail.createdAt)} />
                        <Row label="Feature"   value={detail.feature.replace(/_/g, " ")} />
                        <Row label="AI specialist" value={detail.agentId ? aiAgentLabel(detail.agentId) : "Not recorded"} />
                        <Row label="Model"     value={`${detail.provider} · ${detail.model}`} />
                      </div>
                    </section>

                    {/* Tokens + Credits */}
                    <section>
                      <SectionLabel>Tokens &amp; credits</SectionLabel>
                      <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-pink-50 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <Row label="Prompt tokens"     value={String(detail.tokens.prompt)} />
                        <Row label="Completion tokens" value={String(detail.tokens.completion)} />
                        <Row label="Total tokens"      value={String(detail.tokens.total)} />
                        <Row label="Credits charged"   value={`${detail.credits.cost} (balance: ${detail.credits.balanceAfter})`} />
                      </div>
                    </section>

                    {/* Input */}
                    <section>
                      <SectionLabel>Input</SectionLabel>
                      <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-3">
                        <div className="flex flex-wrap gap-1.5">
                          {detail.input.type && <Chip label="Type" value={detail.input.type} />}
                          {detail.input.tone && <Chip label="Tone" value={detail.input.tone} />}
                          {detail.input.length && <Chip label="Length" value={detail.input.length} />}
                          {detail.input.goal && <Chip label="Goal" value={detail.input.goal} />}
                          {detail.input.language && <Chip label="Lang" value={detail.input.language} />}
                          {detail.input.format && <Chip label="Format" value={detail.input.format} />}
                          {detail.input.emoji && <Chip label="Emoji" value={detail.input.emoji} />}
                        </div>
                        <div>
                          <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1">Prompt</div>
                          <pre className="text-xs text-[#2f2b54] whitespace-pre-wrap break-words bg-[#f8f9fb] rounded-xl p-3 border border-[#e6e8ec]">
                            {detail.input.prompt || "(empty)"}
                          </pre>
                        </div>
                      </div>
                    </section>

                    {/* Output */}
                    <section>
                      <SectionLabel>Output</SectionLabel>
                      <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-3">
                        <Row label="Name" value={detail.output.name || "—"} />
                        {detail.output.subject && <Row label="Subject" value={detail.output.subject} />}
                        <div>
                          <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-1">Body (HTML)</div>
                          <iframe
                            title="Generated email HTML body"
                            sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            srcDoc={prepareEmailHtmlForExternalLinks(detail.output.body || "(empty)")}
                            onLoad={(event) => bindEmailHtmlLinkClicks(event.currentTarget)}
                            className="block min-h-[220px] w-full rounded-xl border border-[#e6e8ec] bg-white"
                          />
                          <details className="mt-2">
                            <summary className="text-[10px] text-[#98a2b3] cursor-pointer hover:text-[#64748b]">Show raw HTML</summary>
                            <pre className="mt-2 text-[11px] text-[#64748b] whitespace-pre-wrap break-words bg-[#f8f9fb] rounded-xl p-3 border border-[#e6e8ec] font-mono">
                              {detail.output.body || "(empty)"}
                            </pre>
                          </details>
                        </div>
                      </div>
                    </section>
                  </>
                ) : (
                  // ===== DETAILED VIEW =====
                  // Snapshot exato de request/response da OpenAI. Útil pra debug
                  // de prompt engineering / verificar exatamente o que rodou.
                  <>
                    <section>
                      <SectionLabel>Provider request</SectionLabel>
                      <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-3">
                        {detail.raw ? (
                          <>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                              <Row label="Model"       value={detail.raw.request.model} />
                              <Row label="Agent"       value={detail.raw.request.agentId || detail.agentId || "Not recorded"} />
                              <Row label="Reasoning"   value={detail.raw.request.reasoningEffort || "Not recorded"} />
                              {detail.raw.request.temperature != null && <Row label="Temperature" value={String(detail.raw.request.temperature)} />}
                              <Row label="Messages"    value={String(detail.raw.request.messages.length)} />
                            </div>
                            {detail.raw.request.messages.map((m, i) => (
                              <div key={i}>
                                <div className="text-[10px] font-bold uppercase tracking-wider mb-1 flex items-center gap-1.5">
                                  <span className={`rounded-full px-2 py-0.5 ${
                                    m.role === "system"
                                      ? "bg-[#f0f2f6] text-[#2f2b54]"
                                      : "bg-[#f0eaff] text-[#5e51a8]"
                                  }`}>{m.role}</span>
                                  <span className="text-[#98a2b3] font-semibold">{m.content.length.toLocaleString()} chars</span>
                                </div>
                                <pre className="text-[11px] text-[#2f2b54] whitespace-pre-wrap break-words bg-[#f8f9fb] rounded-xl p-3 border border-[#e6e8ec] font-mono max-h-72 overflow-y-auto">
                                  {m.content}
                                </pre>
                              </div>
                            ))}
                          </>
                        ) : (
                          <p className="text-xs text-[#98a2b3] italic">
                            No raw request captured (log was created before detailed snapshots were enabled).
                          </p>
                        )}
                      </div>
                    </section>

                    <section>
                      <SectionLabel>Provider response</SectionLabel>
                      <div className="rounded-2xl border border-[#e6e8ec] p-4 flex flex-col gap-2">
                        {detail.raw ? (
                          <>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-2">
                              <span>Raw JSON content</span>
                              <span className="font-semibold normal-case">{detail.raw.responseContent.length.toLocaleString()} chars</span>
                            </div>
                            <pre className="text-[11px] text-[#2f2b54] whitespace-pre-wrap break-words bg-[#f8f9fb] rounded-xl p-3 border border-[#e6e8ec] font-mono max-h-96 overflow-y-auto">
                              {(() => {
                                try { return JSON.stringify(JSON.parse(detail.raw.responseContent), null, 2) }
                                catch { return detail.raw.responseContent }
                              })()}
                            </pre>
                          </>
                        ) : (
                          <p className="text-xs text-[#98a2b3] italic">
                            No raw response captured.
                          </p>
                        )}
                      </div>
                    </section>

                    <section>
                      <SectionLabel>Tokens &amp; credits</SectionLabel>
                      <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-pink-50 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <Row label="Prompt tokens"     value={String(detail.tokens.prompt)} />
                        <Row label="Completion tokens" value={String(detail.tokens.completion)} />
                        <Row label="Total tokens"      value={String(detail.tokens.total)} />
                        <Row label="Credits charged"   value={`${detail.credits.cost} (balance: ${detail.credits.balanceAfter})`} />
                      </div>
                    </section>
                  </>
                )}
              </div>
            </div>
          </div>
        </Portal>
      )}

      <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    </main>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-2">{children}</div>
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">{label}</div>
      <div className="text-sm font-semibold text-[#2f2b54] mt-0.5 truncate">{value}</div>
    </div>
  )
}

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-2 py-1 bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]">
      <span className="opacity-60 uppercase tracking-wider">{label}:</span> {value}
    </span>
  )
}

function aiAgentLabel(id: string) {
  const labels: Record<string, string> = {
    "pitch-writer": "Pitch Writer",
    "plus-pitch-writer": "Pitch Writer",
    "follow-up-writer": "Follow-up Writer",
    "plus-follow-up-writer": "Follow-up Writer",
  }
  return labels[id] || id.replace(/-/g, " ")
}
