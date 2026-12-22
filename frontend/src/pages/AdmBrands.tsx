import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Plus, Trash2, X, Upload, ImageIcon, Sparkles, ChevronLeft, ChevronRight, LayoutGrid, List, SlidersHorizontal, AlertTriangle, CircleX, HelpCircle, Loader2, RotateCcw, Send, Reply, Clock3, Check, ChevronDown, Eye, EyeOff, Search as SearchIcon, Radar } from "lucide-react"
import EmailVerifiedBadge from "../components/EmailVerifiedBadge"
import HunterEmailBadge from "../components/HunterEmailBadge"
import WeCollabVerifiedBadge from "../components/WeCollabVerifiedBadge"
import InputText from "../components/InputText"
import BrandsSearch from "../components/Search"
import BrandsFilter from "../components/BrandsFilter"
import Portal from "../components/Portal"
import Toast from "../components/Toast"
import { BRAND_DESCRIPTION_MAX_LENGTH } from "../lib/brandDescription"
import {
  isAdmin,
  listBrands,
  getAdminBrand,
  listBrandTags,
  type BrandTagCount,
  type Brand as ApiBrand,
  type BrandEmail,
  type BrandAiContext,
  createBrand,
  updateBrand,
  deleteBrand as apiDeleteBrand,
  uploadBrandImage,
  getBrandAiResearch,
  refreshBrandAiContext,
  previewBrandAiContext,
  adminClearBrandEmailBounce,
  getAdminBrandEmailActivity,
  getAdminBrandEmailActivitySummaries,
  toPublicUrl,
  type AdminBrandEmailActivityResponse,
  type AdminBrandEmailActivitySummary,
  type AdminHunterCompany,
  type AdminHunterCatalogCategory,
  type AdminHunterContact,
  type AdminHunterReview,
  type AdminHunterStatus,
  getAdminHunterStatus,
  getAdminHunterCatalog,
  getAdminHunterDomainCache,
  discoverAdminHunterBrands,
  searchAdminHunterDomain,
  listAdminHunterReviews,
  decideAdminHunterReview,
} from "../lib/api"

type ViewMode = "grid" | "list"
const PER_PAGE_OPTIONS = [12, 24, 48]
const LS_VIEW = "admBrandsView"
const LS_PER_PAGE = "admBrandsPerPage"
function isPlatformMailboxAddress(email: unknown) {
  return String(email || "").trim().toLowerCase().endsWith("@wecollably.com")
}

function normalizeBrandTagKey(value: unknown) {
  return String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase()
}

function hunterQuotaLabel(status: AdminHunterStatus | null) {
  if (!status?.provider) return status?.providerError ? "usage unavailable" : "not connected"
  const requests = status.provider.requests
  if (requests?.credits) return `${requests.credits.remaining ?? "?"} credits left`
  if (requests?.searches) return `${requests.searches.remaining ?? "?"} searches left`
  return status.provider.planName || "connected"
}

function hunterEmailStatus(emails: Array<BrandEmail | string>) {
  const rows = emails.filter((email): email is BrandEmail => typeof email !== "string" && email.source === "hunter")
  if (!rows.length) return null
  const dates = rows.map(row => row.hunterExpiresAt ? new Date(row.hunterExpiresAt) : null).filter((date): date is Date => !!date && Number.isFinite(date.getTime())).sort((a, b) => a.getTime() - b.getTime())
  const fetchedAt = rows.map(row => row.hunterFetchedAt ? new Date(row.hunterFetchedAt) : null).filter((date): date is Date => !!date && Number.isFinite(date.getTime())).sort((a, b) => b.getTime() - a.getTime())[0]
  const expiresAt = dates[0]
  const daysLeft = expiresAt ? Math.ceil((expiresAt.getTime() - Date.now()) / 86_400_000) : null
  const fetchedLabel = fetchedAt ? fetchedAt.toLocaleDateString() : "date unavailable"
  const expiryLabel = expiresAt ? expiresAt.toLocaleDateString() : "date unavailable"
  return {
    count: rows.length,
    title: `Hunter source · ${rows.length} contact${rows.length === 1 ? "" : "s"}. Last searched ${fetchedLabel}. Earliest expiry ${expiryLabel}${daysLeft == null ? "" : daysLeft < 0 ? " (expired)" : ` (${daysLeft} day${daysLeft === 1 ? "" : "s"} left)`}. Expired Hunter contacts are removed automatically; run Domain Search to refresh them.`,
  }
}

function canonicalBrandTagOptions(rows: BrandTagCount[]) {
  const byKey = new Map<string, BrandTagCount>()
  for (const row of rows) {
    const label = String(row.id || "").trim().replace(/\s+/g, " ")
    const key = normalizeBrandTagKey(label)
    if (!key) continue
    const current = byKey.get(key)
    if (!current || row.amount > current.amount || (row.amount === current.amount && label.localeCompare(current.id) < 0)) {
      byKey.set(key, { ...row, id: label })
    }
  }
  return [...byKey.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { sensitivity: "base" }))
}

function BrandTagSelect({
  value, options, disabled, onChange, onCreateTag,
}: {
  value: string
  options: BrandTagCount[]
  disabled?: boolean
  onChange: (value: string) => void
  onCreateTag: () => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [position, setPosition] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    function updatePosition() {
      const anchor = triggerRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const width = Math.min(viewportWidth - 24, Math.max(Math.min(280, viewportWidth - 24), Math.min(360, rect.width)))
      const left = Math.max(12, Math.min(rect.left, viewportWidth - width - 12))
      const belowRoom = viewportHeight - rect.bottom - 20
      const aboveRoom = rect.top - 20
      const openAbove = belowRoom < 250 && aboveRoom > belowRoom
      const room = openAbove ? aboveRoom : belowRoom
      const maxHeight = Math.max(140, Math.min(360, room))
      const top = openAbove
        ? Math.max(10, rect.top - maxHeight - 8)
        : Math.max(10, Math.min(rect.bottom + 8, viewportHeight - maxHeight - 10))
      setPosition({ top, left, width, maxHeight })
    }
    updatePosition()
    window.addEventListener("resize", updatePosition)
    window.addEventListener("scroll", updatePosition, true)
    const frame = requestAnimationFrame(() => searchRef.current?.focus())
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", updatePosition)
      window.removeEventListener("scroll", updatePosition, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function closeOnOutside(event: MouseEvent) {
      const target = event.target as Node
      if (popupRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      setOpen(false)
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", closeOnOutside)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.removeEventListener("mousedown", closeOnOutside)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [open])

  const query = search.trim().toLocaleLowerCase()
  const filteredOptions = options.filter((option) => !query || option.id.toLocaleLowerCase().includes(query))

  return <>
    <button
      ref={triggerRef}
      type="button"
      disabled={disabled}
      aria-haspopup="listbox"
      aria-expanded={open}
      onClick={() => { setSearch(""); setOpen((current) => !current) }}
      className={`flex h-10 w-full items-center justify-between gap-2 rounded-xl border bg-white px-3 text-left text-xs font-semibold outline-none transition disabled:cursor-not-allowed disabled:opacity-50 ${open ? "border-[#5e51a8] ring-2 ring-[#5e51a8]/10" : "border-[#e6e8ec] hover:border-[#5e51a8]/45"}`}
    >
      <span className={`min-w-0 flex-1 truncate ${value ? "text-[#2f2b54]" : "text-[#9690a4]"}`}>{value || "Choose a tag…"}</span>
      <ChevronDown size={14} className={`shrink-0 text-[#77718f] transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
    {open && position && <Portal>
      <div
        ref={popupRef}
        style={{ top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight }}
        className="fixed z-[1101] flex flex-col overflow-hidden rounded-2xl border border-[#e6e1ed] bg-white shadow-[0_18px_55px_rgba(47,43,84,.24)]"
        onKeyDown={(event) => { if (event.key === "Escape") setOpen(false) }}
      >
        <div className="shrink-0 border-b border-[#f0edf5] p-3">
          <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[.12em] text-[#77718f]">Choose a brand tag</p>
          <div className="relative">
            <SearchIcon size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9690a4]" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tags…"
              className="h-10 w-full rounded-xl border border-[#e8e3ef] bg-[#fbfaff] pl-9 pr-3 text-sm text-[#2f2b54] outline-none placeholder:text-[#a7a1b4] focus:border-[#7668bb] focus:bg-white"
            />
          </div>
        </div>
        <ul role="listbox" aria-label="Brand tags" className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {filteredOptions.length ? filteredOptions.map((option) => {
            const selected = normalizeBrandTagKey(option.id) === normalizeBrandTagKey(value)
            return <li key={option.id}>
              <button
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => { onChange(option.id); setOpen(false) }}
                className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${selected ? "bg-[#f2effa]" : "hover:bg-[#f8f6fb]"}`}
              >
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${selected ? "border-[#5e51a8] bg-[#5e51a8] text-white" : "border-[#d8d2e3] bg-white text-transparent"}`}><Check size={12} strokeWidth={3} /></span>
                <span className={`min-w-0 flex-1 truncate text-sm ${selected ? "font-bold text-[#514786]" : "font-medium text-[#403a52]"}`}>{option.id}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-[#9690a4]">{option.amount} {option.amount === 1 ? "brand" : "brands"}</span>
              </button>
            </li>
          }) : <li className="px-3 py-5 text-center text-xs text-[#89839a]">No tags match “{search}”.</li>}
        </ul>
        <div className="shrink-0 border-t border-[#f0edf5] p-2">
          <button type="button" onClick={() => { setOpen(false); onCreateTag() }} className="flex h-10 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-bold text-[#5e51a8] transition hover:bg-[#f5f2fa]">
            <Plus size={15} /> Create a new tag
          </button>
        </div>
      </div>
    </Portal>}
  </>
}

// debounce simples para o search
function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

// Formata data ISO como "5 days ago" / "2 hours ago" — fallback pra data crua.
function formatRelative(iso: string): string {
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return iso
  const diff = (Date.now() - then) / 1000
  if (diff < 60)         return "just now"
  if (diff < 3600)       return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400)      return `${Math.floor(diff / 3600)}h ago`
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`
  return new Date(iso).toLocaleDateString()
}

type BrandForm = {
  _id?: string
  name: string
  description: string
  visibleToCreators: boolean
  tags: [string, string] | string[]
  emailList: BrandEmail[]
  imageUrl?: string
  hunterDomain?: string | null
  hunterRefreshError?: string | null
  hunterRefreshFailedAt?: string | null
  // Mostrado/atualizado só no detalhe (não vai no PUT — backend gerencia).
  aiContext?: BrandAiContext
}

export default function AdmBrands() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  // paginação da lista (coluna esquerda)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [listLoading, setListLoading] = useState(false)

  const [pageBrands, setPageBrands] = useState<ApiBrand[]>([])
  const [brandTagOptions, setBrandTagOptions] = useState<BrandTagCount[]>([])
  const [newTagTarget, setNewTagTarget] = useState<0 | 1 | null>(null)
  const [newTagInput, setNewTagInput] = useState("")
  const [selectedBrand, setSelectedBrand] = useState<BrandForm | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [visibilityBusyId, setVisibilityBusyId] = useState<string | null>(null)
  const [emailActivityByBrand, setEmailActivityByBrand] = useState<Record<string, AdminBrandEmailActivitySummary>>({})
  const [emailActivityLoading, setEmailActivityLoading] = useState(false)
  const [emailActivityError, setEmailActivityError] = useState<string | null>(null)
  const [activityFilter, setActivityFilter] = useState<"all" | "sent" | "replies">("all")
  const [editorTab, setEditorTab] = useState<"details" | "activity">("details")
  const [activityPage, setActivityPage] = useState(1)
  const [brandActivity, setBrandActivity] = useState<AdminBrandEmailActivityResponse | null>(null)
  const [brandActivityLoading, setBrandActivityLoading] = useState(false)
  const [brandActivityError, setBrandActivityError] = useState<string | null>(null)
  const [hunterStatus, setHunterStatus] = useState<AdminHunterStatus | null>(null)
  const [hunterOpen, setHunterOpen] = useState(false)
  const [hunterQuery, setHunterQuery] = useState("")
  const [hunterCompanies, setHunterCompanies] = useState<AdminHunterCompany[]>([])
  const [hunterCatalogCategories, setHunterCatalogCategories] = useState<AdminHunterCatalogCategory[]>([])
  const [hunterCatalogCategory, setHunterCatalogCategory] = useState("all")
  const [hunterCatalogLoading, setHunterCatalogLoading] = useState(false)
  const [hunterCatalogAvailable, setHunterCatalogAvailable] = useState(false)
  const [hunterCatalogUpdatedAt, setHunterCatalogUpdatedAt] = useState<string | null>(null)
  const [hunterCatalogMode, setHunterCatalogMode] = useState(true)
  const [hunterCatalogShowAll, setHunterCatalogShowAll] = useState(false)
  const [hunterSelected, setHunterSelected] = useState<AdminHunterCompany | null>(null)
  const [hunterContacts, setHunterContacts] = useState<AdminHunterContact[]>([])
  const [brandHunterReviews, setBrandHunterReviews] = useState<AdminHunterReview[]>([])
  const [hunterPendingByBrand, setHunterPendingByBrand] = useState<Record<string, number>>({})
  const [hunterRejectedByBrand, setHunterRejectedByBrand] = useState<Record<string, number>>({})
  const [hunterDecisionBusyId, setHunterDecisionBusyId] = useState<string | null>(null)
  const [hunterBusy, setHunterBusy] = useState(false)

  useEffect(() => { getAdminHunterStatus().then(setHunterStatus).catch(() => undefined) }, [])

  useEffect(() => {
    let alive = true
    listAdminHunterReviews(undefined, "all").then(result => {
      if (!alive) return
      const pendingCounts: Record<string, number> = {}
      const rejectedCounts: Record<string, number> = {}
      for (const row of result.data) if (row.brandId) {
        const counts = row.state === "rejected" ? rejectedCounts : pendingCounts
        counts[row.brandId] = (counts[row.brandId] || 0) + 1
      }
      setHunterPendingByBrand(pendingCounts)
      setHunterRejectedByBrand(rejectedCounts)
    }).catch(() => undefined)
    return () => { alive = false }
  }, [refreshKey])

  useEffect(() => {
    const brandId = selectedBrand?._id
    if (!brandId) { setBrandHunterReviews([]); return }
    let alive = true
    listAdminHunterReviews(brandId, "all").then(result => { if (alive) setBrandHunterReviews(result.data) }).catch(() => { if (alive) setBrandHunterReviews([]) })
    return () => { alive = false }
  }, [selectedBrand?._id, refreshKey])

  useEffect(() => {
    const id = selectedBrand?._id
    if (!id || selectedBrand?.aiContext?.summary) return
    let alive = true
    getBrandAiResearch(id).then((aiContext) => {
      if (alive && aiContext) {
        setSelectedBrand((current) => current?._id === id ? { ...current, aiContext } : current)
      }
    }).catch(() => undefined)
    return () => { alive = false }
  }, [selectedBrand?._id, selectedBrand?.aiContext?.summary])

  // upload de imagem
  const fileRef = useRef<HTMLInputElement>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  // search + filtros + view/perPage
  const [q, setQ] = useState("")
  const debouncedQ = useDebounced(q, 300)
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [visibilityFilter, setVisibilityFilter] = useState<"all" | "visible" | "hidden">("all")
  const [emailStatusFilter, setEmailStatusFilter] = useState<"all" | "hunter_pending" | "hunter_approved" | "verified" | "bounced" | "unverified" | "hunter_error">("all")
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem(LS_VIEW)
    return saved === "list" ? "list" : "grid"
  })
  const [perPage, setPerPage] = useState<number>(() => {
    const saved = Number(localStorage.getItem(LS_PER_PAGE))
    return PER_PAGE_OPTIONS.includes(saved) ? saved : 12
  })
  useEffect(() => { localStorage.setItem(LS_VIEW, viewMode) }, [viewMode])
  useEffect(() => { localStorage.setItem(LS_PER_PAGE, String(perPage)) }, [perPage])
  useEffect(() => { setPage(1) }, [perPage, selectedTags, visibilityFilter, emailStatusFilter])

  // The tag list is derived from saved brands. New tags are added to the
  // current form immediately and become globally available after that brand is saved.
  useEffect(() => {
    let alive = true
    listBrandTags()
      .then((rows) => { if (alive) setBrandTagOptions(canonicalBrandTagOptions(rows)) })
      .catch(() => undefined)
    return () => { alive = false }
  }, [refreshKey])

  // ref para rolar topo da lista ao paginar
  const listRef = useRef<HTMLDivElement>(null)

  // cleanup do preview URL
  useEffect(() => {
    return () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }
  }, [previewUrl])

  // gate admin
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const ok = await isAdmin()
        if (!ok) {
          // Não desloga o user — só redireciona pra home (acesso negado).
          navigate("/HomeCreator", { replace: true })
          return
        }
      } catch (e: any) {
        if (alive) setErr(e?.message || "Erro ao validar admin")
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [navigate])

  // quando o search muda, volta para página 1
  useEffect(() => { setPage(1) }, [debouncedQ])

  // carregar brands para a página atual
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        setListLoading(true)
        // includeBounced=true → admin vê emails marcados como inválidos
        // (bouncedAt) pra poder corrigir/remover
        const resp = await listBrands({ page, q: debouncedQ, tags: selectedTags, limit: perPage, includeBounced: true, adminVisibility: visibilityFilter, emailStatus: emailStatusFilter })
        if (!alive) return
        setPageBrands(resp.data)
        setTotalPages(resp.totalPages)
        setTotal(resp.total)
      } catch (e: any) {
        if (alive) setErr(e?.message || "Erro ao carregar brands")
      } finally {
        if (alive) setListLoading(false)
      }
    })()
    return () => { alive = false }
  }, [page, debouncedQ, selectedTags, visibilityFilter, emailStatusFilter, perPage, refreshKey])

  // Totais reais (mensagens enviadas e respostas) para as brands da página atual.
  useEffect(() => {
    let alive = true
    const ids = pageBrands.map((brand) => brand._id)
    if (!ids.length) {
      setEmailActivityByBrand({})
      setEmailActivityError(null)
      setEmailActivityLoading(false)
      return
    }
    setEmailActivityLoading(true)
    setEmailActivityError(null)
    getAdminBrandEmailActivitySummaries(ids)
      .then((data) => { if (alive) setEmailActivityByBrand(data) })
      .catch((error: any) => { if (alive) { setEmailActivityByBrand({}); setEmailActivityError(error?.message || "Unable to load brand email activity.") } })
      .finally(() => { if (alive) setEmailActivityLoading(false) })
    return () => { alive = false }
  }, [pageBrands])

  // Carrega o log completo apenas quando a aba da brand é aberta.
  useEffect(() => {
    let alive = true
    if (!selectedBrand?._id || editorTab !== "activity") return
    setBrandActivityLoading(true)
    setBrandActivityError(null)
    getAdminBrandEmailActivity(selectedBrand._id, { page: activityPage, limit: 10 })
      .then((data) => { if (alive) setBrandActivity(data) })
      .catch((error: any) => { if (alive) setBrandActivityError(error?.message || "Unable to load this brand's email activity.") })
      .finally(() => { if (alive) setBrandActivityLoading(false) })
    return () => { alive = false }
  }, [selectedBrand?._id, editorTab, activityPage])

  // rolar lista para o topo quando paginar
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTo({ top: 0, behavior: "smooth" })
    }
  }, [page, pageBrands.length])

  // Selecionar brand (normaliza string[] -> objetos e preserva pro)
  function pickBrand(b: ApiBrand) {
    const rows: BrandEmail[] = (b.emailList ?? []).map((e: any) =>
      typeof e === "string"
        ? { email: e, firstname: "", pro: false }
        : {
            email: e.email ?? "",
            firstname: e.firstname ?? "",
            pro: !!e.pro,
            // PRESERVA campos de bounce/delivery pra UI mostrar os badges
            bouncedAt:       e.bouncedAt       ?? null,
            bounceCount:     e.bounceCount     ?? 0,
            bounceReason:    e.bounceReason    ?? null,
            lastDeliveredAt: e.lastDeliveredAt ?? null,
            source: e.source === "hunter" ? "hunter" : "manual",
            hunterFetchedAt: e.hunterFetchedAt ?? null,
            hunterExpiresAt: e.hunterExpiresAt ?? null,
            hunterPosition: e.hunterPosition ?? "",
            hunterDepartment: e.hunterDepartment ?? "",
            hunterVerificationStatus: e.hunterVerificationStatus ?? "",
            hunterConfidence: e.hunterConfidence ?? null,
          }
    )
    setSelectedBrand({
      _id: b._id,
      name: b.name,
      description: b.description,
      visibleToCreators: b.visibleToCreators !== false,
      tags: [b.tags?.[0] || "", b.tags?.[1] || ""],
      emailList: rows.length ? rows : [{ email: "", firstname: "", pro: false }],
      imageUrl: b.imageUrl,
      hunterDomain: b.hunterDomain || null,
      hunterRefreshError: b.hunterRefreshError || null,
      hunterRefreshFailedAt: b.hunterRefreshFailedAt || null,
      aiContext: b.aiContext,
    })
    setNewTagTarget(null)
    setNewTagInput("")
    setEditorTab("details")
    setActivityPage(1)
    setBrandActivity(null)
    setBrandActivityError(null)
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPreviewUrl(null)
    if (fileRef.current) fileRef.current.value = ""
  }

  // Nova brand
  function newEmptyBrand(): BrandForm {
    return {
      name: "",
      description: "",
      visibleToCreators: true,
      tags: ["", ""],
      emailList: [{ email: "", firstname: "", pro: false }],
      imageUrl: undefined,
    }
  }

  function openNewBrand() {
    setSelectedBrand(newEmptyBrand())
    setNewTagTarget(null)
    setNewTagInput("")
    setEditorTab("details")
    setActivityPage(1)
    setBrandActivity(null)
  }

  async function refreshHunterStatus() {
    try { setHunterStatus(await getAdminHunterStatus()) } catch { /* server may not have a Hunter key yet */ }
  }

  async function runHunterDiscover() {
    if (!hunterQuery.trim()) return
    setHunterBusy(true)
    try {
      const result = await discoverAdminHunterBrands(hunterQuery.trim())
      setHunterCompanies(result.data)
      setHunterCatalogMode(false)
      setHunterSelected(null)
      setHunterContacts([])
      await refreshHunterStatus()
      if (!result.data.length) setToast({ type: "info", message: "Hunter did not find matching companies." })
    } catch (error: any) { setToast({ type: "error", message: error?.message || "Hunter Discover failed." }) }
    finally { setHunterBusy(false) }
  }

  async function loadHunterCatalog(category = "all") {
    setHunterCatalogLoading(true)
    setHunterCatalogCategory(category)
    setHunterCatalogMode(true)
    setHunterCatalogShowAll(false)
    setHunterSelected(null)
    setHunterContacts([])
    try {
      const result = await getAdminHunterCatalog(category)
      setHunterCompanies(result.data)
      setHunterCatalogCategories(result.categories)
      setHunterCatalogAvailable(result.available)
      setHunterCatalogUpdatedAt(result.updatedAt)
    } catch (error: any) {
      setHunterCompanies([])
      setToast({ type: "error", message: error?.message || "Could not load Hunter suggestions." })
    } finally { setHunterCatalogLoading(false) }
  }

  async function runHunterContactSearch(company: AdminHunterCompany) {
    let cache: Awaited<ReturnType<typeof getAdminHunterDomainCache>>
    try { cache = await getAdminHunterDomainCache(company.domain) }
    catch (error: any) { setToast({ type: "error", message: error?.message || "Could not check the Hunter cache." }); return }
    const confirmed = window.confirm(cache.cached
      ? `WeCollab has a recent U.S.-filtered Hunter result for ${company.domain}. Reuse it without another Hunter lookup? The cached data expires ${cache.expiresAt ? new Date(cache.expiresAt).toLocaleDateString() : "within 90 days"}.`
      : `Hunter will run a paid Domain Search for U.S.-located contacts at ${company.domain}. Hunter credits may be used depending on your account plan. Role-based addresses without U.S. location data may not appear. Continue?`)
    if (!confirmed) return
    setHunterBusy(true)
    try {
      const matchedBrand = pageBrands.find(brand => brand.hunterDomain === company.domain || brand.name.trim().toLowerCase() === company.name.trim().toLowerCase() || (Array.isArray(brand.emailList) && brand.emailList.some((row: any) => String(typeof row === "string" ? row : row.email).toLowerCase().endsWith(`@${company.domain}`))))
      const result = await searchAdminHunterDomain({ domain: company.domain, brandName: company.name, ...(matchedBrand ? { brandId: matchedBrand._id } : {}), confirmCredits: true })
      if (result.approvalRequired) {
        let targetBrand: ApiBrand | undefined
        if (result.brandId) {
          try { targetBrand = await getAdminBrand(result.brandId, { globalLoading: false }) }
          catch {
            const matches = await listBrands({ q: company.name, page: 1, limit: 100, includeBounced: true, adminVisibility: "all", globalLoading: false })
            targetBrand = matches.data.find(brand => brand._id === result.brandId)
          }
        }
        if (!targetBrand) {
          setToast({ type: "error", message: `Hunter found pending contacts for ${result.brandName}, but the existing brand card could not be opened. Search for the brand in the list and review its Hunter contacts there.` })
          await refreshHunterStatus()
          setRefreshKey(value => value + 1)
          return
        }
        pickBrand(targetBrand)
        setHunterOpen(false)
        setHunterSelected(company)
        setHunterContacts([])
        setRefreshKey(value => value + 1)
        setToast({ type: "success", message: `${result.pendingCreated} new contact(s) found for ${result.brandName}. Review them in the brand card that opened.` })
        await refreshHunterStatus()
        return
      }
      const expiry = result.expiresAt
      setHunterContacts(result.contacts.map(contact => ({ ...contact, source: "hunter", hunterFetchedAt: new Date().toISOString(), hunterExpiresAt: expiry })))
      setToast({ type: "success", message: `Found ${result.contacts.length} relevant contact(s). ${result.cached ? "Reused the 90-day cache · 0 Hunter credits used." : `${result.creditsUsed ?? "Hunter-reported"} credit unit(s) used.`}` })
      await refreshHunterStatus()
    } catch (error: any) { setToast({ type: "error", message: error?.message || "Hunter Domain Search failed." }) }
    finally { setHunterBusy(false) }
  }

  function openHunterPrefilledBrand() {
    if (!hunterSelected || !hunterContacts.length) return
    const next = newEmptyBrand()
    next.name = hunterSelected.name
    next.hunterDomain = hunterSelected.domain
    next.emailList = hunterContacts.map(contact => ({ ...contact, pro: false, source: "hunter" }))
    setSelectedBrand(next)
    setHunterOpen(false)
    setEditorTab("details")
    setToast({ type: "info", message: "Hunter contacts added to the brand draft. Fill the remaining required brand fields, then save to approve them." })
  }

  async function decideBrandHunterCandidate(candidate: AdminHunterReview, action: "approve" | "reject" | "restore") {
    setHunterDecisionBusyId(candidate._id)
    try {
      await decideAdminHunterReview(candidate._id, action)
      setBrandHunterReviews(rows => action === "reject"
        ? rows.map(row => row._id === candidate._id ? { ...row, state: "rejected" } : row)
        : rows.filter(row => row._id !== candidate._id))
      if (action !== "reject") {
        setSelectedBrand(current => {
          if (!current || current._id !== candidate.brandId) return current
          return {
          ...current,
          emailList: current.emailList.some(row => row.email.trim().toLowerCase() === candidate.email.toLowerCase()) ? current.emailList : [...current.emailList, {
            email: candidate.email,
            firstname: candidate.firstname || "",
            pro: false,
            source: "hunter",
            hunterFetchedAt: candidate.fetchedAt,
            hunterExpiresAt: candidate.expiresAt,
            hunterPosition: candidate.position || "",
            hunterDepartment: candidate.department || "",
            hunterVerificationStatus: candidate.verificationStatus || "",
            hunterConfidence: candidate.confidence ?? null,
          }],
        }})
      }
      setRefreshKey(value => value + 1)
      await refreshHunterStatus()
      setToast({ type: "success", message: action === "reject" ? `${candidate.email} marked as rejected.` : `${candidate.email} restored and added as unverified.` })
    } catch (error: any) { setToast({ type: "error", message: error?.message || "Could not update Hunter contact." }) }
    finally { setHunterDecisionBusyId(null) }
  }

  // Setters
  function setField<K extends keyof BrandForm>(key: K, value: BrandForm[K]) {
    setSelectedBrand(prev => (prev ? { ...prev, [key]: value } : prev))
  }
  async function toggleSelectedBrandVisibility() {
    if (!selectedBrand) return
    const nextVisible = !selectedBrand.visibleToCreators
    if (!selectedBrand._id) {
      setField("visibleToCreators", nextVisible)
      return
    }
    if (visibilityBusyId) return
    const id = selectedBrand._id
    setVisibilityBusyId(id)
    try {
      const updated = await updateBrand(id, { visibleToCreators: nextVisible })
      setSelectedBrand((current) => current?._id === id
        ? { ...current, visibleToCreators: updated.visibleToCreators !== false }
        : current)
      setPageBrands((current) => current.map((item) => item._id === id ? { ...item, ...updated } : item))
      setToast({
        type: "success",
        message: nextVisible ? `${selectedBrand.name} is visible to creators.` : `${selectedBrand.name} is hidden from creators.`,
      })
      if (visibilityFilter !== "all") setPage(1)
      setRefreshKey((key) => key + 1)
    } catch (error: any) {
      setToast({ type: "error", message: error?.message || "Could not update brand visibility." })
    } finally {
      setVisibilityBusyId(null)
    }
  }
  function setTag(idx: 0 | 1, value: string) {
    setSelectedBrand(prev => {
      if (!prev) return prev
      const arr = Array.isArray(prev.tags) ? [...prev.tags] : ["",""]
      if (!arr[0]) arr[0] = ""
      if (!arr[1]) arr[1] = ""
      arr[idx] = value
      return { ...prev, tags: [arr[0], arr[1]] }
    })
  }
  function canonicalTagValue(value: unknown) {
    const key = normalizeBrandTagKey(value)
    return brandTagOptions.find((option) => normalizeBrandTagKey(option.id) === key)?.id || String(value || "").trim().replace(/\s+/g, " ")
  }
  function createTagForBrand() {
    if (newTagTarget == null || !selectedBrand) return
    const label = newTagInput.trim().replace(/\s+/g, " ")
    if (!label) return
    const key = normalizeBrandTagKey(label)
    const otherIndex = newTagTarget === 0 ? 1 : 0
    if (normalizeBrandTagKey(selectedBrand.tags?.[otherIndex]) === key) {
      setToast({ type: "error", message: "Choose two different tags for this brand." })
      return
    }
    const existing = brandTagOptions.find((option) => normalizeBrandTagKey(option.id) === key)
    const tag = existing?.id || label
    setTag(newTagTarget, tag)
    setNewTagTarget(null)
    setNewTagInput("")
  }
  function addEmailRow() {
    setSelectedBrand(prev =>
      prev ? { ...prev, emailList: [...prev.emailList, { email: "", firstname: "", pro: false }] } : prev
    )
  }
  function removeEmailRow(i: number) {
    setSelectedBrand(prev => {
      if (!prev) return prev
      const next = prev.emailList.filter((_, idx) => idx !== i)
      return { ...prev, emailList: next.length ? next : [{ email: "", firstname: "", pro: false }] }
    })
  }
  function setEmailField(i: number, key: keyof BrandEmail, value: string | boolean) {
    setSelectedBrand(prev => {
      if (!prev) return prev
      const list = [...prev.emailList]
      list[i] = { ...list[i], [key]: value }
      return { ...prev, emailList: list }
    })
  }

  const visiblePageBrands = pageBrands.filter((brand) => {
    if (activityFilter === "all") return true
    const stats = emailActivityByBrand[brand._id]
    // Keep the list stable while counts are being fetched.
    if ((!stats && emailActivityLoading) || emailActivityError) return true
    return activityFilter === "sent" ? (stats?.sentCount || 0) > 0 : (stats?.replyCount || 0) > 0
  })
  const activeFilterCount = selectedTags.length
    + (activityFilter !== "all" ? 1 : 0)
    + (visibilityFilter !== "all" ? 1 : 0)
    + (emailStatusFilter !== "all" ? 1 : 0)

  // Map de índice da row → "unbouncing" pra mostrar loader só naquela linha
  const [unbouncing, setUnbouncing] = useState<number | null>(null)
  async function handleUnbounce(i: number) {
    if (!selectedBrand?._id) {
      setToast({ type: "info", message: "Save the brand first." })
      return
    }
    const row: any = selectedBrand.emailList[i]
    if (!row?.email) return
    setUnbouncing(i)
    try {
      await adminClearBrandEmailBounce(selectedBrand._id, row.email)
      // Zera local pra UI virar branca/verde imediatamente sem refetch
      setSelectedBrand(prev => {
        if (!prev) return prev
        const list = [...prev.emailList]
        list[i] = { ...list[i], bouncedAt: null, bounceReason: null } as any
        return { ...prev, emailList: list }
      })
      setToast({ type: "success", message: "Email marked as active." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to clear bounce." })
    } finally {
      setUnbouncing(null)
    }
  }

  // Upload da imagem
  async function handleUpload() {
    if (!selectedBrand?._id) {
      setToast({ type: "info", message: "Save the brand before uploading an image." })
      return
    }
    const file = fileRef.current?.files?.[0]
    if (!file) {
      setToast({ type: "info", message: "Select a file first." })
      return
    }
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) {
      setToast({ type: "error", message: "Invalid image. Use PNG/JPG/WEBP/GIF." })
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setToast({ type: "error", message: "Image must be 5 MB or smaller." })
      return
    }
    try {
      setUploading(true)
      const updated = await uploadBrandImage(selectedBrand._id, file)
      setSelectedBrand(prev => prev ? { ...prev, imageUrl: updated.imageUrl } : prev)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Image uploaded." })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to upload image." })
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setPreviewUrl(null)
    }
  }

  // Validação
  function validate(b: BrandForm): string | null {
    if (!b.name.trim()) return "Name is required."
    if (!b.description.trim()) return "Description is required."
    if (b.description.trim().length > BRAND_DESCRIPTION_MAX_LENGTH) {
      return `Description must be ${BRAND_DESCRIPTION_MAX_LENGTH} characters or fewer.`
    }
    const tagValues = [0, 1].map((index) => String(b.tags?.[index] || "").trim()).filter(Boolean)
    if (tagValues.length === 0) return "Please choose at least 1 tag."
    if (tagValues.length === 2 && normalizeBrandTagKey(tagValues[0]) === normalizeBrandTagKey(tagValues[1])) return "Choose two different tags."
    for (const { email } of b.emailList) {
      if (!email.trim()) return "There are empty emails in the list."
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return `Invalid email: ${email}`
    }
    return null
  }

  // Salvar (criar/atualizar)
  async function handleSave() {
    if (!selectedBrand) return
    if (saving || uploading) return
    const errMsg = validate(selectedBrand)
    if (errMsg) {
      setToast({ type: "error", message: errMsg })
      return
    }

    const selectedImage = fileRef.current?.files?.[0]
    if (selectedImage && !/^image\/(png|jpe?g|webp|gif)$/.test(selectedImage.type)) {
      setToast({ type: "error", message: "Invalid image. Use PNG/JPG/WEBP/GIF." })
      return
    }
    if (selectedImage && selectedImage.size > 5 * 1024 * 1024) {
      setToast({ type: "error", message: "Image must be 5 MB or smaller." })
      return
    }

    setSaving(true)
    let detailsSaved = false
    try {
      const payload = {
        name: selectedBrand.name,
        hunterDomain: selectedBrand.hunterDomain || undefined,
        description: selectedBrand.description,
        visibleToCreators: selectedBrand.visibleToCreators,
        tags: [canonicalTagValue(selectedBrand.tags[0]), canonicalTagValue(selectedBrand.tags[1])].filter(Boolean),
        emailList: selectedBrand.emailList.map(r => ({
          email: r.email.trim(),
          firstname: r.firstname?.trim() || undefined,
          pro: !!r.pro,
          source: r.source,
          hunterFetchedAt: r.hunterFetchedAt,
          hunterExpiresAt: r.hunterExpiresAt,
          hunterPosition: r.hunterPosition,
          hunterDepartment: r.hunterDepartment,
          hunterVerificationStatus: r.hunterVerificationStatus,
          hunterConfidence: r.hunterConfidence,
        })),
        // Saving the reviewed form is the admin's explicit approval of its
        // description, even when the suggested copy matches the old text.
        descriptionReviewed: true,
      }

      let saved: ApiBrand
      if (selectedBrand._id) {
        saved = await updateBrand(selectedBrand._id, payload)
      } else {
        saved = await createBrand(payload)
      }
      detailsSaved = true

      if (selectedImage) {
        // Keep the saved brand ID in the editor if image upload fails, so the
        // user can retry without recreating the brand or losing the selection.
        setSelectedBrand((current) => current ? { ...current, _id: saved._id, imageUrl: saved.imageUrl } : current)
        saved = await uploadBrandImage(saved._id, selectedImage)
      }

      pickBrand(saved)

      setRefreshKey(k => k + 1)
      setToast({
        type: "success",
        message: selectedImage
          ? "Brand and image saved successfully."
          : "Brand saved successfully.",
      })
    } catch (e: any) {
      setToast({
        type: "error",
        message: `${detailsSaved ? "Brand details saved, but the image could not be uploaded" : "Failed to save brand"}: ${e?.message || e}`,
      })
    } finally {
      setSaving(false)
    }
  }

  // Deletar
  async function handleDelete() {
    if (!selectedBrand?._id) { setSelectedBrand(null); return }
    if (!confirm("Tem certeza que deseja deletar esta Brand?")) return
    try {
      await apiDeleteBrand(selectedBrand._id)
      setSelectedBrand(null)
      setRefreshKey(k => k + 1)
      setToast({ type: "success", message: "Brand deleted successfully." })
    } catch (e: any) {
      setToast({ type: "error", message: "Failed to delete brand: " + (e?.message || e) })
    }
  }

  // AI research fills the editable description and tag fields as a draft. The
  // admin reviews those fields and explicitly saves them with the normal form.
  const [refreshingAi, setRefreshingAi] = useState(false)
  async function handleFetchAiDescription() {
    if (!selectedBrand) return
    const name = selectedBrand.name?.trim()
    if (!name || name.length < 2) {
      setToast({ type: "error", message: "Type the brand name first." })
      return
    }
    setRefreshingAi(true)
    try {
      let aiContext: BrandAiContext | null = null
      let suggestedTags: string[] = []
      if (selectedBrand._id) {
        const refreshed = await refreshBrandAiContext(selectedBrand._id)
        aiContext = refreshed.aiContext
        suggestedTags = refreshed.suggestedTags
      } else {
        const tags = (selectedBrand.tags || []).filter((t): t is string => !!t && t.trim() !== "")
        const research = await previewBrandAiContext({ name, tags })
        aiContext = { ...research, descriptionNeedsReview: true, descriptionHiddenFromCreators: true }
        suggestedTags = research.suggestedTags || []
      }
      const tagSlots = [...new Set(suggestedTags.map((tag) => canonicalTagValue(tag)).filter(Boolean))].slice(0, 2)
      setSelectedBrand(prev => {
        if (!prev) return prev
        const currentTags = [
          canonicalTagValue(prev.tags?.[0] || ""),
          canonicalTagValue(prev.tags?.[1] || ""),
        ]
        const nextTags = [...currentTags]
        if (tagSlots.length > 0) nextTags[0] = tagSlots[0]
        if (tagSlots.length > 1) nextTags[1] = tagSlots[1]
        if (tagSlots.length === 1 && normalizeBrandTagKey(nextTags[0]) === normalizeBrandTagKey(nextTags[1])) nextTags[1] = ""

        const generatedDescription = String(aiContext?.summary || "").trim()
        return {
          ...prev,
          ...(generatedDescription ? { description: generatedDescription } : {}),
          tags: nextTags,
          aiContext: generatedDescription && aiContext
            ? { ...aiContext, descriptionNeedsReview: true, descriptionHiddenFromCreators: true }
            : aiContext || prev.aiContext,
        }
      })
      const tagSummary = tagSlots.length ? ` Filled ${tagSlots.length} existing tag suggestion${tagSlots.length === 1 ? "" : "s"};` : " No existing tag fit was found;"
      setToast({
        type: "success",
        message: selectedBrand._id
          ? `Brand research refreshed.${tagSummary} the description and suggested tags are in the form; review and save to apply them.`
          : `AI research filled the description and tag fields.${tagSummary} review the fields and save the brand.`,
      })
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to fetch AI description" })
    } finally {
      setRefreshingAi(false)
    }
  }

  if (loading) return <p className="p-6 text-sm text-[#64748b]">Loading…</p>
  if (err)     return <p className="p-6 text-sm text-red-500">{err}</p>

  return (
    <main className="flex flex-col w-full h-full overflow-y-auto px-4 lg:px-10">
      {/* ===== Header ===== */}
      <div className="mt-10 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-[#2f2b54]">Manage Brands</h1>
          <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#f0f2f6] text-[#2f2b54]">
            {total} total
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hunterStatus && <span className="hidden xl:inline-flex items-center gap-2 rounded-full bg-[#f5f3ff] px-3 py-2 text-xs font-semibold text-[#51458c]">
            <Radar size={14} /> Hunter · {hunterQuotaLabel(hunterStatus)}
          </span>}
          <button onClick={() => { setHunterOpen(true); void refreshHunterStatus(); void loadHunterCatalog("all") }} className="flex items-center gap-2 h-[40px] px-4 rounded-full border border-[#d8d4ec] bg-white text-[#2f2b54] text-sm font-bold hover:bg-[#f7f6fb] transition">
            <Radar size={16} /> Find with Hunter
          </button>
          <button onClick={openNewBrand} className="flex items-center gap-2 h-[40px] px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition">
            <Plus size={16} strokeWidth={2.5} /> New brand
          </button>
        </div>
      </div>

      {/* ===== Toolbar: search + per-page + view toggle + filters ===== */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1 min-w-0">
          <BrandsSearch value={q} onChange={setQ} />
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {/* Per-page */}
          <div className="shrink-0 relative flex-1 sm:flex-none">
            <select
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value))}
              className="appearance-none w-full h-[40px] pl-4 pr-9 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold cursor-pointer hover:border-[#2f2b54]/40 transition focus:outline-none"
              aria-label="Brands per page"
            >
              {PER_PAGE_OPTIONS.map(n => (
                <option key={n} value={n}>{n} / page</option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#64748b] text-xs">▾</span>
          </div>

          {/* View toggle */}
          <div className="shrink-0 inline-flex h-[40px] rounded-2xl border-2 border-[#e6e8ec] bg-white overflow-hidden">
            <button
              onClick={() => setViewMode("grid")}
              aria-label="Grid view"
              aria-pressed={viewMode === "grid"}
              className={`px-3 flex items-center transition ${
                viewMode === "grid"
                  ? "bg-[#2f2b54] text-white"
                  : "text-[#64748b] hover:text-[#2f2b54] hover:bg-[#f0f2f6]"
              }`}
            >
              <LayoutGrid size={16} />
            </button>
            <button
              onClick={() => setViewMode("list")}
              aria-label="List view"
              aria-pressed={viewMode === "list"}
              className={`px-3 flex items-center transition border-l-2 border-[#e6e8ec] ${
                viewMode === "list"
                  ? "bg-[#2f2b54] text-white"
                  : "text-[#64748b] hover:text-[#2f2b54] hover:bg-[#f0f2f6]"
              }`}
            >
              <List size={16} />
            </button>
          </div>

          {/* Filters */}
          <button
            onClick={() => setFiltersOpen(true)}
            aria-label="Filters"
            className="shrink-0 flex items-center justify-center gap-2 h-[40px] w-[40px] sm:w-auto sm:px-4 rounded-2xl border-2 border-[#e6e8ec] bg-white text-[#2f2b54] text-sm font-bold hover:border-[#2f2b54]/40 transition relative"
          >
            <SlidersHorizontal size={16} />
            <span className="hidden sm:inline">Filters</span>
            {activeFilterCount > 0 && (
              <span className="absolute -top-1 -right-1 sm:static text-[10px] sm:text-xs min-w-[18px] h-[18px] sm:h-auto px-1 sm:px-2 sm:py-0.5 rounded-full bg-[#2f2b54] text-white font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ===== Filters modal ===== */}
      {filtersOpen && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => setFiltersOpen(false)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:h-auto max-w-md sm:max-h-[80vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal size={18} className="text-[#2f2b54]" />
                  <h2 className="text-base font-bold text-[#2f2b54]">Filters</h2>
                  {activeFilterCount > 0 && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-[#2f2b54] text-white font-bold">
                      {activeFilterCount}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setFiltersOpen(false)}
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
                <BrandsFilter
                  q={debouncedQ}
                  selectedTags={selectedTags}
                  onToggleTag={(tag) =>
                    setSelectedTags(prev =>
                      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
                    )
                  }
                  onClear={() => setSelectedTags([])}
                />
                <div className="mt-6 border-t border-[#e6e8ec] pt-5">
                  <h3 className="text-sm font-bold text-[#2f2b54]">Creator visibility</h3>
                  <p className="mb-3 mt-1 text-xs text-[#64748b]">Show brands that are visible or hidden from the Creator directory.</p>
                  <div className="flex flex-col gap-2">
                    {([
                      ["all", "All brands"],
                      ["visible", "Visible to creators"],
                      ["hidden", "Hidden from creators"],
                    ] as const).map(([value, label]) => (
                      <label key={value} className="flex cursor-pointer items-center gap-2.5 text-sm text-[#2f2b54]">
                        <input
                          type="radio"
                          name="brand-visibility-filter"
                          checked={visibilityFilter === value}
                          onChange={() => setVisibilityFilter(value)}
                          className="h-4 w-4 accent-[#2f2b54]"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="mt-6 pt-5 border-t border-[#e6e8ec]">
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <h3 className="text-sm font-bold text-[#2f2b54]">Email activity</h3>
                    {emailActivityLoading && <Loader2 size={14} className="animate-spin text-[#64748b]" />}
                  </div>
                  <p className="text-xs text-[#64748b] mb-3">Filter brands on this page by all-time message activity.</p>
                  {emailActivityError && <p className="text-xs text-red-600 mb-3">{emailActivityError}</p>}
                  <div className="flex flex-col gap-2">
                    {([
                      ["all", "All brands"],
                      ["sent", "At least one email sent"],
                      ["replies", "At least one reply"],
                    ] as const).map(([value, label]) => (
                      <label key={value} className="flex items-center gap-2.5 text-sm text-[#2f2b54] cursor-pointer">
                        <input
                          type="radio"
                          name="brand-email-activity-filter"
                          checked={activityFilter === value}
                          onChange={() => setActivityFilter(value)}
                          className="h-4 w-4 accent-[#2f2b54]"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="mt-6 border-t border-[#e6e8ec] pt-5">
                  <h3 className="text-sm font-bold text-[#2f2b54]">Contact email status</h3>
                  <p className="mb-3 mt-1 text-xs text-[#64748b]">Show brands with at least one email in this state.</p>
                  <div className="flex flex-col gap-2">
                    {([
                      ["all", "Any email status"],
                      ["hunter_pending", "Hunter email needs approval"],
                      ["hunter_approved", "Hunter email approved"],
                      ["verified", "Delivery confirmed"],
                      ["bounced", "Bounced"],
                      ["unverified", "Not yet delivery confirmed"],
                      ["hunter_error", "Hunter refresh failed"],
                    ] as const).map(([value, label]) => (
                      <label key={value} className="flex cursor-pointer items-center gap-2.5 text-sm text-[#2f2b54]">
                        <input
                          type="radio"
                          name="brand-email-status-filter"
                          checked={emailStatusFilter === value}
                          onChange={() => setEmailStatusFilter(value)}
                          className="h-4 w-4 accent-[#2f2b54]"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <div className="border-t border-[#e6e8ec] px-5 py-3 flex justify-end gap-2">
                {activeFilterCount > 0 && (
                  <button
                    onClick={() => { setSelectedTags([]); setActivityFilter("all"); setVisibilityFilter("all"); setEmailStatusFilter("all") }}
                    className="px-4 py-2 text-sm font-semibold text-[#64748b] hover:text-[#2f2b54] transition"
                  >
                    Clear all
                  </button>
                )}
                <button
                  onClick={() => setFiltersOpen(false)}
                  className="bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full px-5 py-2 text-sm font-bold hover:opacity-90 transition"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ===== Grid OU List ===== */}
      <div ref={listRef} className="mt-6">
        {listLoading && pageBrands.length === 0 && (
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-[#e6e8ec] bg-white p-4 h-[160px] animate-pulse">
                <div className="w-full h-full bg-gray-100 rounded" />
              </div>
            ))}
          </div>
        )}

        {!listLoading && pageBrands.length === 0 && (
          <div className="col-span-full flex flex-col items-center justify-center text-center py-16 gap-3">
            <div className="w-16 h-16 rounded-full bg-[#f0f2f6] flex items-center justify-center text-[#64748b]">
              <Sparkles size={28} />
            </div>
            <h2 className="text-base font-bold text-[#2f2b54]">No brands found</h2>
            <p className="text-sm text-[#64748b]">
              {q || selectedTags.length > 0 || visibilityFilter !== "all"
                ? "Nothing matches the current search/filters."
                : "Create your first brand to get started."}
            </p>
          </div>
        )}

        {visiblePageBrands.length === 0 && pageBrands.length > 0 && (
          <div className="rounded-2xl border border-[#e6e8ec] bg-white py-12 px-5 text-center">
            <h2 className="text-base font-bold text-[#2f2b54]">No email activity matches this filter</h2>
            <p className="text-sm text-[#64748b] mt-1">Try another activity filter or move to a different brand page.</p>
          </div>
        )}

        {visiblePageBrands.length > 0 && viewMode === "grid" && (
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {visiblePageBrands.map((brand) => {
              const tags = Array.isArray(brand.tags) ? brand.tags.filter(t => t && t.trim()) : []
              const allEmails = Array.isArray(brand.emailList) ? brand.emailList : []
              const activity = emailActivityByBrand[brand._id]
              const verifiedCount = allEmails.filter((e: any) => e?.lastDeliveredAt && !e?.bouncedAt).length
              const bouncedCount  = allEmails.filter((e: any) => e?.bouncedAt).length
              const unknownCount  = allEmails.length - verifiedCount - bouncedCount
              const hunterStatus = hunterEmailStatus(allEmails)
              const pendingHunterCount = hunterPendingByBrand[brand._id] || 0
              const rejectedHunterCount = hunterRejectedByBrand[brand._id] || 0
              const brandVisible = brand.visibleToCreators !== false
              return (
                <div
                  key={brand._id}
                  className="relative rounded-2xl border border-[#e6e8ec] bg-white transition hover:border-[#2f2b54]/40 hover:shadow-md"
                >
                  <button type="button" onClick={() => pickBrand(brand)} className="flex w-full items-start gap-3 p-4 pr-14 text-left">
                  <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] shrink-0 overflow-hidden flex items-center justify-center">
                    {brand.imageUrl ? (
                      <img src={toPublicUrl(brand.imageUrl)} alt={brand.name} loading="lazy" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-white text-xl font-bold">{brand.name.charAt(0)}</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="min-w-0 text-sm font-bold text-[#2f2b54] truncate">{brand.name}</div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {tags.slice(0, 2).map(t => (
                        <span key={t} className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#f0f2f6] text-[#64748b]">
                          {t}
                        </span>
                      ))}
                    </div>
                    <div className="text-[11px] mt-1.5 flex items-center gap-1.5 flex-wrap">
                      {verifiedCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[#5e51a8]" title={`${verifiedCount} verified`}>
                          <WeCollabVerifiedBadge iconOnly size={11} title="Email verified by WeCollab" /> {verifiedCount}
                        </span>
                      )}
                      {unknownCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[#98a2b3]" title={`${unknownCount} not yet verified`}>
                          <HelpCircle size={11} /> {unknownCount}
                        </span>
                      )}
                      {bouncedCount > 0 && (
                        <span
                          className="inline-flex items-center gap-1 text-red-600"
                          title={`${bouncedCount} bounced — escondido da UI normal`}
                        >
                          <AlertTriangle size={11} /> {bouncedCount}
                        </span>
                      )}
                      {hunterStatus && <span className="inline-flex items-center gap-1 text-[#62558e]" title={`${hunterStatus.title} Hunter-sourced count can overlap with verified, unverified, and bounced counts.`}><Radar size={11} /> {hunterStatus.count}</span>}
                      {pendingHunterCount > 0 && <span className="inline-flex items-center gap-1 text-[#62558e]" title={`${pendingHunterCount} Hunter contact(s) waiting for approval`}><Clock3 size={11} /> {pendingHunterCount}</span>}
                      {brand.hunterRefreshError && <span className="inline-flex items-center text-rose-700" title={`${brand.hunterRefreshError}${brand.hunterRefreshFailedAt ? ` · ${new Date(brand.hunterRefreshFailedAt).toLocaleString()}` : ""}`}><CircleX size={12} /></span>}
                      {rejectedHunterCount > 0 && <span className="inline-flex items-center gap-1 text-red-700" title={`${rejectedHunterCount} Hunter contact(s) rejected`}><X size={11} /> {rejectedHunterCount}</span>}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-[#64748b]">
                      <span className="inline-flex items-center gap-1" title="All-time emails sent to this brand">
                        <Send size={11} className="text-[#6f6aa1]" /> {emailActivityLoading && !activity ? "…" : activity?.sentCount ?? 0} sent
                      </span>
                      <span className="inline-flex items-center gap-1" title="All-time replies received from this brand">
                        <Reply size={11} className="text-emerald-700" /> {emailActivityLoading && !activity ? "…" : activity?.replyCount ?? 0} replies
                      </span>
                    </div>
                  </div>
                  </button>
                  <span
                    role="img"
                    aria-label={brandVisible ? `${brand.name} is visible to creators` : `${brand.name} is hidden from creators`}
                    title={brandVisible ? "Visible to creators" : "Hidden from creators"}
                    className={`absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border shadow-sm ${brandVisible ? "border-[#e5def2] bg-white text-[#6f5aa5]" : "border-[#e8e4ee] bg-[#f5f3f8] text-[#9a93a8]"}`}
                  >
                    {brandVisible ? <Eye size={15} /> : <EyeOff size={15} />}
                  </span>
                </div>
              )
            })}
          </div>
        )}

        {visiblePageBrands.length > 0 && viewMode === "list" && (
          <div className="flex flex-col gap-2">
            {visiblePageBrands.map((brand) => {
              const tags = Array.isArray(brand.tags) ? brand.tags.filter(t => t && t.trim()) : []
              const allEmails = Array.isArray(brand.emailList) ? brand.emailList : []
              const activity = emailActivityByBrand[brand._id]
              const verifiedCount = allEmails.filter((e: any) => e?.lastDeliveredAt && !e?.bouncedAt).length
              const bouncedCount  = allEmails.filter((e: any) => e?.bouncedAt).length
              const unknownCount  = allEmails.length - verifiedCount - bouncedCount
              const hunterStatus = hunterEmailStatus(allEmails)
              const pendingHunterCount = hunterPendingByBrand[brand._id] || 0
              const rejectedHunterCount = hunterRejectedByBrand[brand._id] || 0
              const brandVisible = brand.visibleToCreators !== false
              return (
                <div
                  key={brand._id}
                  className="group relative rounded-2xl border border-[#e6e8ec] bg-white transition hover:border-[#2f2b54]/40 hover:bg-[#f8f9fb]"
                >
                  <button type="button" onClick={() => pickBrand(brand)} className="flex w-full items-center gap-4 px-4 py-3 pr-14 text-left">
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center shrink-0 overflow-hidden">
                    {brand.imageUrl ? (
                      <img src={toPublicUrl(brand.imageUrl)} alt={brand.name} loading="lazy" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-white text-base font-bold">{brand.name.charAt(0)}</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="min-w-0 flex-1 text-sm font-bold text-[#2f2b54] truncate">{brand.name}</span>
                      {tags.slice(0, 2).map(t => (
                        <span key={t} className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#f0f2f6] text-[#64748b]">{t}</span>
                      ))}
                    </div>
                    <div className="text-xs text-[#64748b] truncate mt-0.5">{brand.description}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#64748b]">
                    {verifiedCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-[#5e51a8]" title={`${verifiedCount} verified`}>
                        <WeCollabVerifiedBadge iconOnly size={11} title="Email verified by WeCollab" /> {verifiedCount}
                      </span>
                    )}
                    {unknownCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-[#98a2b3]" title={`${unknownCount} not yet verified`}>
                        <HelpCircle size={11} /> {unknownCount}
                      </span>
                    )}
                    {bouncedCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-red-600" title={`${bouncedCount} bounced`}>
                        <AlertTriangle size={11} /> {bouncedCount}
                      </span>
                    )}
                    {hunterStatus && <span className="inline-flex items-center gap-1 text-[#62558e]" title={`${hunterStatus.title} Hunter-sourced count can overlap with verified, unverified, and bounced counts.`}><Radar size={11} /> {hunterStatus.count}</span>}
                    {pendingHunterCount > 0 && <span className="inline-flex items-center gap-1 text-[#62558e]" title={`${pendingHunterCount} Hunter contact(s) waiting for approval`}><Clock3 size={11} /> {pendingHunterCount}</span>}
                    {brand.hunterRefreshError && <span className="inline-flex items-center text-rose-700" title={`${brand.hunterRefreshError}${brand.hunterRefreshFailedAt ? ` · ${new Date(brand.hunterRefreshFailedAt).toLocaleString()}` : ""}`}><CircleX size={12} /></span>}
                    {rejectedHunterCount > 0 && <span className="inline-flex items-center gap-1 text-red-700" title={`${rejectedHunterCount} Hunter contact(s) rejected`}><X size={11} /> {rejectedHunterCount}</span>}
                    <span className="inline-flex items-center gap-1" title="All-time emails sent to this brand"><Send size={11} className="text-[#6f6aa1]" /> {emailActivityLoading && !activity ? "…" : activity?.sentCount ?? 0} sent</span>
                    <span className="inline-flex items-center gap-1" title="All-time replies received from this brand"><Reply size={11} className="text-emerald-700" /> {emailActivityLoading && !activity ? "…" : activity?.replyCount ?? 0} replies</span>
                    </div>
                  </div>
                  </button>
                  <span
                    role="img"
                    aria-label={brandVisible ? `${brand.name} is visible to creators` : `${brand.name} is hidden from creators`}
                    title={brandVisible ? "Visible to creators" : "Hidden from creators"}
                    className={`absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border shadow-sm ${brandVisible ? "border-[#e5def2] bg-white text-[#6f5aa5]" : "border-[#e8e4ee] bg-[#f5f3f8] text-[#9a93a8]"}`}
                  >
                    {brandVisible ? <Eye size={15} /> : <EyeOff size={15} />}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ===== Paginação ===== */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6 mb-10">
          <button
            disabled={page <= 1 || listLoading}
            onClick={() => setPage(p => Math.max(1, p - 1))}
            className="w-9 h-9 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="text-sm text-[#64748b]">
            Page <span className="font-bold text-[#2f2b54]">{page}</span> / {totalPages}
          </span>
          <button
            disabled={page >= totalPages || listLoading}
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            className="w-9 h-9 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      {hunterOpen && (
        <Portal>
          <div className="fixed inset-0 z-[1100] bg-black/50 flex items-center justify-center p-3 sm:p-6" onClick={() => setHunterOpen(false)}>
            <section className="w-full max-w-4xl max-h-[92vh] overflow-hidden rounded-3xl bg-white shadow-2xl flex flex-col" onClick={event => event.stopPropagation()}>
              <header className="flex items-center justify-between gap-4 border-b border-[#eceaf3] px-5 py-4">
                <div><h2 className="text-base font-bold text-[#2f2b54] flex items-center gap-2"><Radar size={18} /> Explore brands with Hunter</h2><p className="mt-1 text-xs text-[#64748b]">Browse cached daily suggestions or search a category. Finding email contacts is a separate step.</p></div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full border border-[#e6e1f2] bg-[#faf9fd] px-2.5 py-1.5 text-[10px] font-semibold text-[#62558e]">{hunterQuotaLabel(hunterStatus)}</span>
                  <button onClick={() => setHunterOpen(false)} className="w-9 h-9 rounded-full hover:bg-[#f1f0f5] grid place-items-center" aria-label="Close"><X size={18} /></button>
                </div>
              </header>
              <div className="p-5 border-b border-[#eceaf3]">
                <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void runHunterDiscover() }}>
                  <input value={hunterQuery} onChange={event => setHunterQuery(event.target.value)} placeholder="Search brands, e.g. skincare brands in the US" className="min-w-0 flex-1 h-11 rounded-xl border border-[#dedce8] px-3 text-sm text-[#2f2b54] outline-none focus:border-[#8176b8]" />
                  <button disabled={hunterBusy || !hunterStatus?.configured} className="h-11 rounded-xl px-4 bg-[#2f2b54] text-white text-sm font-bold disabled:opacity-50">{hunterBusy ? "Searching…" : "Search"}</button>
                </form>
                <p className="mt-2 text-[11px] text-[#7b7890]">Category suggestions refresh daily using structured filters. Free-text searches use Hunter’s monthly AI Discover allowance. Contact searches only return people located in the U.S.</p>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-5">
                {hunterCatalogMode && <div className="mb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#76718a]">Browse categories</p>
                    <span className="text-[10px] text-[#918ca0]">{hunterCatalogUpdatedAt ? `Catalog updated ${new Date(hunterCatalogUpdatedAt).toLocaleDateString()}` : "Daily catalog"}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={() => void loadHunterCatalog("all")} className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${hunterCatalogCategory === "all" ? "border-[#6d5da6] bg-[#f1eef8] text-[#51458c]" : "border-[#e6e2ed] text-[#716c80] hover:bg-[#faf9fd]"}`}>All suggestions</button>
                    {hunterCatalogCategories.map(category => <button type="button" key={category.id} onClick={() => void loadHunterCatalog(category.id)} className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${hunterCatalogCategory === category.id ? "border-[#6d5da6] bg-[#f1eef8] text-[#51458c]" : "border-[#e6e2ed] text-[#716c80] hover:bg-[#faf9fd]"}`}>{category.label}</button>)}
                  </div>
                  <p className="mt-2 text-[10px] text-[#918ca0]">Opening the catalog reads saved suggestions. Category browsing does not use the AI prompt allowance.</p>
                </div>}
                {hunterContacts.length > 0 && hunterSelected ? <div className="mb-4 rounded-2xl border border-[#dcd8ef] bg-[#faf9fd] p-4">
                  <div className="flex items-start justify-between gap-3"><div><h3 className="font-bold text-[#2f2b54]">{hunterSelected.name} · {hunterSelected.domain}</h3><p className="mt-1 text-xs text-[#6b6880]">{hunterContacts.length} filtered contacts · Hunter data expires in 90 days</p></div><button onClick={openHunterPrefilledBrand} className="shrink-0 rounded-full bg-[#51458c] px-4 py-2 text-xs font-bold text-white">Use in new brand</button></div>
                  <div className="mt-3 space-y-1">{hunterContacts.slice(0, 12).map(contact => <div key={contact.email} className="flex flex-wrap justify-between gap-x-4 border-t border-[#e7e4f1] py-2 text-xs"><span className="font-semibold text-[#332d54]">{contact.email}</span><span className="text-[#747087]">{[contact.firstname, contact.position, contact.department].filter(Boolean).join(" · ")}</span></div>)}</div>
                </div> : null}
                {hunterCatalogLoading || hunterBusy ? <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#858197]"><Loader2 size={16} className="animate-spin" /> {hunterCatalogLoading ? "Loading daily suggestions…" : "Searching Hunter…"}</div> : !hunterCompanies.length ? <div className="py-10 text-center text-sm text-[#858197]">{hunterCatalogMode ? hunterCatalogAvailable ? "No companies in this category yet. Try another category or search above." : "The daily catalog is preparing. Try a category search above in a moment." : "Hunter did not find matching companies."}</div> : <>
                  {hunterCatalogMode && hunterCatalogCategory === "all" && !hunterCatalogShowAll && <p className="mb-2 text-[11px] font-semibold text-[#777489]">Today’s suggestions</p>}
                  <div className="grid gap-2 sm:grid-cols-2">{(hunterCatalogMode && hunterCatalogCategory === "all" && !hunterCatalogShowAll ? hunterCompanies.slice(0, 6) : hunterCompanies).map(company => <button key={company.domain} onClick={() => { setHunterSelected(company); setHunterContacts([]) }} className={`rounded-2xl border p-3 text-left transition ${hunterSelected?.domain === company.domain ? "border-[#7a6bb3] bg-[#f7f5fc]" : "border-[#e8e6ee] hover:border-[#bbb4d9]"}`}><div className="font-bold text-sm text-[#302b4f]">{company.name}</div><div className="mt-1 text-xs text-[#79758c]">{company.domain}{company.industry ? ` · ${company.industry}` : ""}</div>{company.description && <p className="mt-2 line-clamp-2 text-xs text-[#777489]">{company.description}</p>}<div className="mt-3"><span onClick={event => { event.stopPropagation(); setHunterSelected(company); void runHunterContactSearch(company) }} className="inline-flex rounded-full border border-[#d8d4e9] px-3 py-1.5 text-[11px] font-bold text-[#51458c]">Find relevant contacts · paid</span></div></button>)}</div>
                  {hunterCatalogMode && hunterCatalogCategory === "all" && hunterCompanies.length > 6 && !hunterCatalogShowAll && <button type="button" onClick={() => setHunterCatalogShowAll(true)} className="mt-3 w-full rounded-xl border border-[#e8e6ee] py-2 text-xs font-bold text-[#51458c] hover:bg-[#faf9fd]">See all {hunterCompanies.length} suggestions</button>}
                </>}
              </div>
              <footer className="border-t border-[#eceaf3] px-5 py-3 text-[11px] text-[#777489]">Only verified marketing, communications, PR, partnerships, creator and relevant public media contacts located in the U.S. are kept. Role-based addresses without location data may not appear. New contacts for existing brands go to approval first.</footer>
            </section>
          </div>
        </Portal>
      )}

      {/* ===== EDIT MODAL ===== */}
      {selectedBrand && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 sm:backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedBrand(null)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full h-full sm:h-auto max-w-2xl lg:max-w-5xl xl:max-w-6xl sm:max-h-[92vh] bg-white rounded-none sm:rounded-[24px] overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] shrink-0">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[#2f2b54] truncate">
                    {selectedBrand._id ? `Edit "${selectedBrand.name || "untitled"}"` : "New brand"}
                  </h2>
                  <p className="text-xs text-[#64748b] mt-0.5">All fields marked with * are required</p>
                </div>
                <button
                  onClick={() => setSelectedBrand(null)}
                  aria-label="Close"
                  className="w-9 h-9 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b] shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {selectedBrand._id && (
                <div className="shrink-0 px-5 pt-3 border-b border-[#e6e8ec] flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditorTab("details")}
                    className={`px-4 py-2.5 text-sm font-bold border-b-2 transition ${editorTab === "details" ? "text-[#2f2b54] border-[#2f2b54]" : "text-[#64748b] border-transparent hover:text-[#2f2b54]"}`}
                  >
                    Brand details
                  </button>
                  <button
                    type="button"
                    onClick={() => { setEditorTab("activity"); setActivityPage(1) }}
                    className={`px-4 py-2.5 text-sm font-bold border-b-2 transition ${editorTab === "activity" ? "text-[#2f2b54] border-[#2f2b54]" : "text-[#64748b] border-transparent hover:text-[#2f2b54]"}`}
                  >
                    Email activity
                    <span className="ml-2 text-[10px] font-bold text-[#64748b]">
                      {emailActivityByBrand[selectedBrand._id]?.sentCount ?? brandActivity?.sentCount ?? 0} sent · {emailActivityByBrand[selectedBrand._id]?.replyCount ?? brandActivity?.replyCount ?? 0} replies
                    </span>
                  </button>
                </div>
              )}

              {/* Form body */}
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 flex flex-col gap-5">
                {editorTab === "activity" && selectedBrand._id ? (
                  <BrandEmailActivityPanel
                    activity={brandActivity}
                    loading={brandActivityLoading}
                    error={brandActivityError}
                    page={activityPage}
                    onPageChange={setActivityPage}
                  />
                ) : (
                  <>
                {/* Name */}
                <div>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <label className="text-xs font-bold text-[#2f2b54] block uppercase tracking-wide">Brand name *</label>
                    <span className={`text-[10px] font-semibold ${selectedBrand.visibleToCreators ? "text-emerald-700" : "text-amber-700"}`}>
                      {selectedBrand.visibleToCreators ? "Visible to creators" : "Hidden from creators"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <InputText
                        placeholder="e.g. Glow Recipe"
                        className="w-full"
                        value={selectedBrand.name}
                        onChange={(e) => setField("name", e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!!selectedBrand._id && visibilityBusyId === selectedBrand._id}
                      aria-label={selectedBrand.visibleToCreators ? "Hide brand from creators" : "Show brand to creators"}
                      aria-pressed={selectedBrand.visibleToCreators}
                      title={selectedBrand.visibleToCreators ? "Visible to creators · click to hide" : "Hidden from creators · click to show"}
                      onClick={() => void toggleSelectedBrandVisibility()}
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-50 ${selectedBrand.visibleToCreators ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"}`}
                    >
                      {selectedBrand._id && visibilityBusyId === selectedBrand._id
                        ? <Loader2 size={16} className="animate-spin" />
                        : selectedBrand.visibleToCreators ? <Eye size={17} /> : <EyeOff size={17} />}
                    </button>
                  </div>
                  <p className="mt-1.5 text-[10px] leading-4 text-[#89839a]">Hidden brands stay saved in admin and can be made visible again at any time.</p>
                </div>

                {/* Image — drop-zone style */}
                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-2 block uppercase tracking-wide">Brand image</label>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="w-full sm:w-[180px] aspect-[16/10] rounded-2xl bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] overflow-hidden shrink-0 flex items-center justify-center">
                      {previewUrl ? (
                        <img src={previewUrl} alt="preview" className="w-full h-full object-cover" />
                      ) : selectedBrand.imageUrl ? (
                        <img
                          src={toPublicUrl(selectedBrand.imageUrl)}
                          alt="brand"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon size={28} className="text-white/40" />
                      )}
                    </div>
                    <div className="flex flex-col gap-2 flex-1">
                      <label className="cursor-pointer flex items-center justify-center gap-2 h-[40px] px-4 rounded-full border-2 border-dashed border-[#cbd5e1] text-[#64748b] text-sm font-semibold hover:border-[#2f2b54] hover:text-[#2f2b54] transition">
                        <Upload size={14} />
                        Choose file
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          disabled={uploading || saving}
                          className="hidden"
                          onChange={(e) => {
                            if (previewUrl) URL.revokeObjectURL(previewUrl)
                            const f = e.target.files?.[0]
                            setPreviewUrl(f ? URL.createObjectURL(f) : null)
                          }}
                        />
                      </label>
                      <button
                        onClick={handleUpload}
                        disabled={!previewUrl || uploading || saving || !selectedBrand?._id}
                        className="h-[40px] px-4 rounded-full bg-[#2f2b54] text-white text-sm font-bold hover:opacity-90 transition disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {uploading ? "Uploading…" : "Upload"}
                      </button>
                      {!selectedBrand._id && (
                        <p className="text-[11px] text-[#98a2b3]">Save the brand to upload its selected image.</p>
                      )}
                      <p className="text-[11px] text-[#98a2b3]">PNG / JPG / WebP / GIF · auto-converted to WebP</p>
                    </div>
                  </div>
                </div>

                {/* Curated description remains independent of sourced research. */}
                <div>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <label className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Description *</label>
                    <div className="flex items-center gap-2">
                      {selectedBrand.aiContext?.fetchedAt && (
                        <span className="text-[10px] text-[#98a2b3]">
                          Last fetched {formatRelative(selectedBrand.aiContext.fetchedAt)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={handleFetchAiDescription}
                        disabled={refreshingAi || !selectedBrand.name?.trim()}
                        title={selectedBrand._id ? "Refresh research and suggest existing tags" : "Research the brand and suggest existing tags"}
                        className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[11px] font-bold gradient-brand text-white shadow-sm disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 transition"
                      >
                        {refreshingAi
                          ? <Loader2 size={12} className="animate-spin" />
                          : <Sparkles size={12} />}
                        {refreshingAi
                          ? "Fetching…"
                          : selectedBrand._id ? "Refresh + tags" : "AI fetch + tags"}
                      </button>
                    </div>
                  </div>
                  {selectedBrand.aiContext?.descriptionNeedsReview && (
                    <div className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                      {selectedBrand.aiContext.descriptionHiddenFromCreators
                        ? "Review this AI draft, then save the form to publish it to creators and use it in Manager recommendations."
                        : "This legacy description remains visible to creators, but Manager excludes it from recommendations until you review and save the form."}
                    </div>
                  )}
                  <textarea
                    className="w-full min-h-[120px] rounded-2xl border border-[#e6e8ec] bg-white p-4 text-sm text-[#2f2b54] placeholder:text-[#98a2b3] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20 resize-y"
                    maxLength={BRAND_DESCRIPTION_MAX_LENGTH}
                    placeholder="Keep it concise: about two short paragraphs on the brand, its tone, and ideal collaborations."
                    value={selectedBrand.description}
                    onChange={(e) => setSelectedBrand(prev => prev ? {
                      ...prev,
                      description: e.target.value,
                      aiContext: prev.aiContext?.descriptionNeedsReview
                        ? { ...prev.aiContext, descriptionNeedsReview: false }
                        : prev.aiContext,
                    } : prev)}
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-[#89839a]">
                    <span>Maximum {BRAND_DESCRIPTION_MAX_LENGTH} characters · about two short paragraphs.</span>
                    <span className={`shrink-0 font-semibold ${selectedBrand.description.length >= BRAND_DESCRIPTION_MAX_LENGTH ? "text-amber-700" : ""}`}>
                      {selectedBrand.description.length}/{BRAND_DESCRIPTION_MAX_LENGTH}
                    </span>
                  </div>
                  {selectedBrand.aiContext?.summary && (
                    <section className="mt-3 rounded-2xl border border-[#e7e2f0] bg-[#faf9fd] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-extrabold text-[#2f2b54]">
                          <Sparkles size={14} className="text-[#7867b5]" />
                          Sourced brand research
                        </div>
                        <span className="text-[10px] font-semibold text-[#89839a]">
                          {selectedBrand.aiContext.fetchedAt ? `Updated ${formatRelative(selectedBrand.aiContext.fetchedAt)}` : "Preview · not saved yet"}
                          {selectedBrand.aiContext.model ? ` · ${selectedBrand.aiContext.model}` : ""}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[#5f5a70]">{selectedBrand.aiContext.summary}</p>
                      {selectedBrand.aiContext.recentItems?.length ? (
                        <div className="mt-3 space-y-2">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-[#6d6590]">Date-checked updates</p>
                          {selectedBrand.aiContext.recentItems.map((item, index) => (
                            <div key={`${item.eventDate}-${item.sourceUrl}-${index}`} className="rounded-xl border border-[#ece8f2] bg-white px-3 py-2.5">
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                <strong className="text-xs text-[#2f2b54]">{item.title}</strong>
                                <time className="text-[10px] font-semibold text-[#7b7296]" dateTime={item.eventDate}>
                                  {new Date(item.eventDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                </time>
                              </div>
                              <p className="mt-1 text-[11px] leading-relaxed text-[#68748a]">{item.summary}</p>
                              <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-block text-[10px] font-semibold text-[#6555a1] underline underline-offset-2">
                                Source: {item.sourceTitle || "Open source"}
                              </a>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-3 rounded-xl border border-[#ece8f2] bg-white px-3 py-2.5 text-[11px] leading-relaxed text-[#77718f]">
                          No launches or campaigns with an exact, source-linked date in the last {selectedBrand.aiContext.recencyWindowMonths || 6} months passed validation. Older or undated mentions stay out of the current-updates list.
                        </p>
                      )}
                      {!!selectedBrand.aiContext.sources?.length && (
                        <details className="mt-3">
                          <summary className="cursor-pointer text-[10px] font-bold text-[#6555a1]">View {selectedBrand.aiContext.sources.length} research sources</summary>
                          <ul className="mt-2 space-y-1.5">
                            {selectedBrand.aiContext.sources.map((source, index) => (
                              <li key={`${source.url}-${index}`} className="truncate text-[10px] text-[#747087]">
                                <a href={source.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#514786]">{source.title || source.url}</a>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </section>
                  )}
                </div>

                {/* Tags */}
                <div>
                  <label className="text-xs font-bold text-[#2f2b54] mb-1 block uppercase tracking-wide">Brand tags (choose 1 or 2) *</label>
                  <p className="mb-2 text-[10px] leading-4 text-[#7b7890]">Choose at least one tag. A second tag is optional.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {([0, 1] as const).map((idx) => {
                      const currentValue = canonicalTagValue(selectedBrand.tags?.[idx] ?? "")
                      const otherValue = canonicalTagValue(selectedBrand.tags?.[idx === 0 ? 1 : 0] ?? "")
                      const otherKey = normalizeBrandTagKey(otherValue)
                      const currentFormTags = (selectedBrand.tags || []).map((tag) => ({ id: String(tag || ""), amount: 0 }))
                      const options = canonicalBrandTagOptions([...brandTagOptions, ...currentFormTags]).filter((option) => {
                        const key = normalizeBrandTagKey(option.id)
                        return key !== otherKey || key === normalizeBrandTagKey(currentValue)
                      })
                      return (
                        <label key={idx} className="flex min-w-0 flex-col gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-[#7b7890]">Tag {idx + 1} · {idx === 0 ? "required" : "optional"}</span>
                          <BrandTagSelect
                            value={currentValue}
                            options={options}
                            disabled={saving}
                            onChange={(value) => {
                              setNewTagTarget((target) => target === idx ? null : target)
                              setTag(idx, value)
                            }}
                            onCreateTag={() => {
                              setNewTagTarget(idx)
                              setNewTagInput("")
                            }}
                          />
                        </label>
                      )
                    })}
                  </div>
                  {newTagTarget != null && (
                    <div className="mt-3 rounded-xl border border-[#e7e1f0] bg-[#faf8fd] p-3">
                      <div className="flex items-center justify-between gap-3">
                        <label htmlFor="new-brand-tag" className="text-[10px] font-bold uppercase tracking-wide text-[#514786]">Create tag for slot {newTagTarget + 1}</label>
                        <button type="button" onClick={() => { setNewTagTarget(null); setNewTagInput("") }} className="rounded-full p-1 text-[#807895] hover:bg-white hover:text-[#514786]" aria-label="Cancel new tag"><X size={13} /></button>
                      </div>
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                        <input
                          id="new-brand-tag"
                          autoFocus
                          value={newTagInput}
                          onChange={(event) => setNewTagInput(event.target.value)}
                          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); createTagForBrand() } }}
                          placeholder="e.g. Beauty & Skincare"
                          maxLength={40}
                          className="h-10 min-w-0 flex-1 rounded-lg border border-[#e6e8ec] bg-white px-3 text-xs text-[#2f2b54] outline-none focus:border-[#5e51a8]/50"
                        />
                        <button type="button" onClick={createTagForBrand} disabled={!newTagInput.trim()} className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#5e51a8] px-3 text-xs font-bold text-white transition hover:bg-[#4f438f] disabled:cursor-not-allowed disabled:opacity-45">
                          <Check size={13} /> Use tag
                        </button>
                      </div>
                      <p className="mt-2 text-[10px] leading-4 text-[#7b7890]">If this name already exists with different capitalization, the existing tag will be reused. Save the brand to add a new tag to the shared list.</p>
                    </div>
                  )}
                </div>

                {/* Email list */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-[#2f2b54] uppercase tracking-wide">Email list</label>
                    <button
                      onClick={addEmailRow}
                      className="flex items-center gap-1 text-xs font-bold text-[#2f2b54] hover:underline"
                    >
                      <Plus size={12} strokeWidth={2.5} /> Add email
                    </button>
                  </div>
                  <div className="flex flex-col gap-2">
                    {selectedBrand.emailList.map((row, i) => {
                      const internal = isPlatformMailboxAddress(row.email)
                      const isBounced = !internal && !!(row as any).bouncedAt
                      return (
                      <div
                        key={i}
                        className={`flex flex-col sm:flex-row gap-2 items-stretch sm:items-center p-3 rounded-2xl border ${
                          isBounced
                            ? "bg-red-50/50 border-red-200"
                            : "bg-[#f8f9fb] border-[#e6e8ec]"
                        }`}
                      >
                        {/* Status badge — verde verified / vermelho bounced / cinza não-verificado */}
                        <div className="shrink-0 self-start sm:self-center">
                          {internal
                            ? <WeCollabVerifiedBadge iconOnly size={20} title="Internal WeCollab inbox. Provider delivery verification does not apply." />
                            : <EmailVerifiedBadge
                                lastDeliveredAt={(row as any).lastDeliveredAt}
                                bouncedAt={(row as any).bouncedAt}
                                bounceReason={(row as any).bounceReason}
                                size={26}
                              />}
                          {row.source === "hunter" && <HunterEmailBadge fetchedAt={row.hunterFetchedAt} expiresAt={row.hunterExpiresAt} refreshError={selectedBrand.hunterRefreshError} refreshFailedAt={selectedBrand.hunterRefreshFailedAt} size={28} />}
                        </div>
                        <input
                          type="email"
                          placeholder="email@domain.com"
                          value={row.email}
                          onChange={(e) => setEmailField(i, "email", e.target.value)}
                          className="flex-1 min-w-0 h-9 px-3 rounded-full bg-white border border-[#e6e8ec] text-sm focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                        />
                        <input
                          type="text"
                          placeholder="First name (optional)"
                          value={row.firstname ?? ""}
                          onChange={(e) => setEmailField(i, "firstname", e.target.value)}
                          className="sm:w-44 h-9 px-3 rounded-full bg-white border border-[#e6e8ec] text-sm focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                        />
                        <label className="flex items-center gap-2 px-3 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={!!row.pro}
                            onChange={(e) => setEmailField(i, "pro", e.target.checked)}
                            className="h-4 w-4 accent-[#2f2b54]"
                          />
                          <span className="text-xs font-bold text-[#2f2b54]">PRO</span>
                        </label>
                        {isBounced && (
                          <button
                            type="button"
                            onClick={() => handleUnbounce(i)}
                            disabled={unbouncing === i || !selectedBrand._id}
                            title={selectedBrand._id ? "Clear bounce — reactivate this email" : "Save brand first"}
                            className="inline-flex items-center gap-1.5 h-9 px-3 shrink-0 rounded-full bg-white border border-[#e6e8ec] text-[#2f2b54] text-xs font-bold hover:bg-[#f0f2f6] disabled:opacity-50 disabled:cursor-not-allowed transition self-end sm:self-center"
                          >
                            {unbouncing === i ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                            {unbouncing === i ? "Clearing…" : "Mark as active"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeEmailRow(i)}
                          aria-label="Remove"
                          className="w-9 h-9 shrink-0 rounded-full text-red-500 hover:bg-red-50 flex items-center justify-center self-end sm:self-center transition"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      )
                    })}
                  </div>
                  {!!selectedBrand._id && selectedBrand.hunterRefreshError && <section role="alert" className="mt-4 rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 gap-2.5">
                        <CircleX size={16} className="mt-0.5 shrink-0 text-rose-700" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-rose-800">Hunter refresh failed</div>
                          <p className="mt-1 break-words text-[10px] leading-relaxed text-rose-800" title={selectedBrand.hunterRefreshError}>{selectedBrand.hunterRefreshError}</p>
                          {selectedBrand.hunterRefreshFailedAt && <div className="mt-1 text-[9px] text-rose-700">Attempted {new Date(selectedBrand.hunterRefreshFailedAt).toLocaleString()}</div>}
                        </div>
                      </div>
                      <button type="button" disabled={hunterBusy || !selectedBrand.hunterDomain} onClick={() => void runHunterContactSearch({ name: selectedBrand.name, domain: selectedBrand.hunterDomain || "" })} className="h-8 shrink-0 rounded-full bg-[#51458c] px-3 text-[10px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{hunterBusy ? "Searching…" : "Retry Hunter search"}</button>
                    </div>
                    <p className="mt-2 text-[9px] leading-relaxed text-rose-800/80">Expired Hunter addresses are removed from creator access. A retry may use Hunter credits; any new contacts for this brand will need approval.</p>
                  </section>}
                  {!!selectedBrand._id && (brandHunterReviews.length > 0 || hunterPendingByBrand[selectedBrand._id] || hunterRejectedByBrand[selectedBrand._id]) && <section className="mt-4 rounded-2xl border border-violet-200 bg-violet-50/60 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#514786]"><Radar size={14} /> Hunter contact review</div>
                      <div className="flex gap-1.5"><span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-bold text-[#62558e]">{brandHunterReviews.filter(row => row.state !== "rejected").length} pending</span>{brandHunterReviews.some(row => row.state === "rejected") && <span className="rounded-full bg-red-50 px-2.5 py-1 text-[9px] font-bold text-red-700">{brandHunterReviews.filter(row => row.state === "rejected").length} rejected</span>}</div>
                    </div>
                    {brandHunterReviews.length ? <div className="mt-2 space-y-2">{brandHunterReviews.map(candidate => {
                      const rejected = candidate.state === "rejected"
                      const daysLeft = Math.max(0, Math.ceil((new Date(candidate.expiresAt).getTime() - Date.now()) / 86_400_000))
                      return <div key={candidate._id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-2.5 ${rejected ? "border-red-100" : "border-violet-100"}`}>
                      <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><div className="break-all text-[11px] font-bold text-[#2f2b54]">{candidate.email}</div>{rejected && <span className="inline-flex items-center gap-0.5 rounded-full bg-red-50 px-1.5 py-0.5 text-[8px] font-extrabold uppercase text-red-700"><X size={9} /> Rejected</span>}</div><div className="mt-0.5 text-[9px] text-[#7b7890]">{[candidate.firstname, candidate.position, candidate.department, candidate.verificationStatus].filter(Boolean).join(" · ") || "Hunter result · not yet delivered or verified by WeCollab"}</div><div className={`mt-1 text-[9px] ${rejected ? "text-red-600" : "text-[#7b7890]"}`}>{rejected ? `Suppressed · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left to restore without another search` : `Pending · expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}</div></div>
                      <div className="flex shrink-0 gap-1.5">{rejected ? <button type="button" disabled={hunterDecisionBusyId === candidate._id} onClick={() => void decideBrandHunterCandidate(candidate, "restore")} className="h-8 rounded-full bg-[#51458c] px-3 text-[10px] font-bold text-white disabled:opacity-50">{hunterDecisionBusyId === candidate._id ? "Restoring…" : "Restore"}</button> : <><button type="button" disabled={hunterDecisionBusyId === candidate._id} onClick={() => void decideBrandHunterCandidate(candidate, "reject")} className="h-8 rounded-full border border-[#ddd9e9] px-3 text-[10px] font-bold text-[#625d76] disabled:opacity-50">Reject</button><button type="button" disabled={hunterDecisionBusyId === candidate._id} onClick={() => void decideBrandHunterCandidate(candidate, "approve")} className="h-8 rounded-full bg-[#51458c] px-3 text-[10px] font-bold text-white disabled:opacity-50">{hunterDecisionBusyId === candidate._id ? "Saving…" : "Approve"}</button></>}</div>
                    </div>})}</div> : <p className="mt-2 text-[10px] text-[#7b7890]">Pending contacts are loading. Refresh the brand if they do not appear.</p>}
                    <p className="mt-2 text-[9px] leading-relaxed text-[#7b7890]">Approve adds an unverified address. Rejected addresses stay suppressed for their 90-day Hunter retention window; restoring within that window uses the stored result.</p>
                  </section>}
                </div>
                  </>
                )}
              </div>

              {/* Footer */}
              <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-4 flex items-center justify-between gap-3">
                {selectedBrand._id ? (
                  <button
                    onClick={handleDelete}
                    className="flex items-center gap-1.5 h-9 px-3 rounded-full text-xs font-bold text-red-500 hover:bg-red-50 transition"
                  >
                    <Trash2 size={14} />
                    Delete
                  </button>
                ) : <div />}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setSelectedBrand(null)}
                    className="px-4 h-10 rounded-full text-sm font-semibold text-[#64748b] hover:bg-[#f0f2f6] transition"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving || uploading}
                    className="flex items-center gap-2 h-10 px-5 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {saving ? "Saving…" : selectedBrand._id ? "Save changes" : "Create brand"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      <Toast
        open={!!toast}
        type={toast?.type}
        message={toast?.message || ""}
        onClose={() => setToast(null)}
      />
    </main>
  )
}

function BrandEmailActivityPanel({
  activity,
  loading,
  error,
  page,
  onPageChange,
}: {
  activity: AdminBrandEmailActivityResponse | null
  loading: boolean
  error: string | null
  page: number
  onPageChange: (page: number) => void
}) {
  const sentCount = activity?.sentCount ?? 0
  const replyCount = activity?.replyCount ?? 0

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#e6e8ec] bg-[#f8f9fb] p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#64748b]"><Send size={14} className="text-[#6f6aa1]" /> Emails sent</div>
          <div className="mt-2 text-2xl font-bold text-[#2f2b54]">{loading && !activity ? "—" : sentCount}</div>
          <div className="mt-1 text-[11px] text-[#98a2b3]">All time · excludes queued and failed sends</div>
        </div>
        <div className="rounded-2xl border border-[#e6e8ec] bg-[#f8f9fb] p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#64748b]"><Reply size={14} className="text-emerald-700" /> Replies received</div>
          <div className="mt-2 text-2xl font-bold text-[#2f2b54]">{loading && !activity ? "—" : replyCount}</div>
          <div className="mt-1 text-[11px] text-[#98a2b3]">All inbound messages in brand conversations</div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#2f2b54]">Email log</h3>
          <p className="text-xs text-[#64748b] mt-0.5">Shows the creator, recipient, status, and time for each message.</p>
        </div>
        {loading && <Loader2 size={16} className="animate-spin text-[#64748b] shrink-0" />}
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {!loading && !error && (!activity || activity.data.length === 0) && (
        <div className="rounded-2xl border border-dashed border-[#d9dde5] px-5 py-12 text-center">
          <div className="mx-auto w-10 h-10 rounded-full bg-[#f0f2f6] text-[#64748b] flex items-center justify-center"><Send size={17} /></div>
          <p className="mt-3 text-sm font-semibold text-[#2f2b54]">No email activity yet</p>
          <p className="mt-1 text-xs text-[#64748b]">Sent emails and replies for this brand will appear here.</p>
        </div>
      )}

      {!!activity?.data.length && (
        <div className="flex flex-col gap-2">
          {activity.data.map((event) => {
            const isSent = event.direction === "outbound"
            const date = new Date(event.createdAt)
            const validDate = Number.isFinite(date.getTime())
            const dateLabel = validDate
              ? date.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
              : event.createdAt
            return (
              <div key={event.id} className="rounded-2xl border border-[#e6e8ec] bg-white p-3 sm:p-4 flex items-start gap-3">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${isSent ? "bg-[#f0eef8] text-[#6f6aa1]" : "bg-emerald-50 text-emerald-700"}`}>
                  {isSent ? <Send size={15} /> : <Reply size={15} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#2f2b54]">{isSent ? "Email sent" : "Reply received"}</span>
                    {event.isFollowup && <span className="rounded-full bg-[#f0f2f6] px-2 py-0.5 text-[10px] font-bold text-[#64748b]">Follow-up</span>}
                    <span className="rounded-full bg-[#f8f9fb] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#64748b]">{event.status}</span>
                  </div>
                  <p className="mt-1 text-xs text-[#64748b]">
                    {isSent
                      ? <>Sent by <span className="font-semibold text-[#2f2b54]">{event.creatorName}</span>{event.creatorEmail ? ` (${event.creatorEmail})` : ""}</>
                      : <>Reply from <span className="font-semibold text-[#2f2b54]">{event.fromName || event.fromAddress}</span> · creator: {event.creatorName}</>}
                  </p>
                  <p className="mt-1 text-xs text-[#64748b] break-all">{isSent ? `To: ${event.toAddress}` : `From: ${event.fromAddress}`}</p>
                  {event.subject && <p className="mt-1 text-xs font-semibold text-[#2f2b54] truncate">Subject: {event.subject}</p>}
                </div>
                <div className="shrink-0 inline-flex items-center gap-1 text-[10px] sm:text-[11px] text-[#98a2b3]">
                  <Clock3 size={12} />
                  <span className="hidden sm:inline">{dateLabel}</span>
                  <span className="sm:hidden">{validDate ? date.toLocaleDateString() : ""}</span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {activity && activity.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-1">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            className="w-9 h-9 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed transition"
            aria-label="Previous activity page"
          ><ChevronLeft size={16} /></button>
          <span className="text-xs text-[#64748b]">Page <b className="text-[#2f2b54]">{activity.page}</b> / {activity.totalPages}</span>
          <button
            type="button"
            disabled={page >= activity.totalPages || loading}
            onClick={() => onPageChange(Math.min(activity.totalPages, page + 1))}
            className="w-9 h-9 rounded-full border border-[#e6e8ec] flex items-center justify-center hover:bg-[#f0f2f6] disabled:opacity-40 disabled:cursor-not-allowed transition"
            aria-label="Next activity page"
          ><ChevronRight size={16} /></button>
        </div>
      )}
    </div>
  )
}
