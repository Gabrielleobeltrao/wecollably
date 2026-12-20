import { type FormEvent, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { SlidersHorizontal, X, LayoutGrid, List, Mail, Megaphone, Send, LoaderCircle, Check, Search as SearchIcon, Repeat, ChevronDown, Plus, History, GripVertical } from "lucide-react"
import BrandsFilter from "../components/BrandsFilter"
import Search from "../components/Search"
import BrandPreview from "../components/BrandPreview"
import BrandPopup from "../components/BrandPopup"
import WeCollabVerifiedBadge from "../components/WeCollabVerifiedBadge"
import Portal from "../components/Portal"
import TalentBrandContactHistoryModal from "../components/talent/TalentBrandContactHistoryModal"
import TalentBrandEmailHistoryPanel from "../components/talent/TalentBrandEmailHistoryPanel"
import CountdownPill from "../components/CountdownPill"
import SimpleEmailEditor from "../components/SimpleEmailEditor"
import { getBrand, getTalentBrandOutreachCooldown, listBrands, listEmailDrafts, listTalentEmailTemplateVariables, listTalentEmailTemplates, sendTalentCreatorBrandOutreach, toPublicUrl, type Brand, type EmailDraft, type ListBrandsParams, type ListBrandsResponse, type TalentWorkspaceAccount, type TalentEmailTemplate, type TalentEmailTemplateAttachment, type TalentEmailTemplateVariable, type TalentBrandOutreachCooldown } from "../lib/api"

type ViewMode = "grid" | "list"
type BrandSortBy = NonNullable<ListBrandsParams["sortBy"]>
const PER_PAGE_OPTIONS = [12, 24, 48]
const LS_VIEW = "brandsView"
const LS_PER_PAGE = "brandsPerPage"

// simple debounce for search input
function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

export default function Brands({ talentCreators }: { talentCreators?: TalentWorkspaceAccount[] }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const draftIdFromUrl = searchParams.get("draftId")
  // --- filters and pagination state ---
  const [q, setQ] = useState("")                         // search text
  const debouncedQ = useDebounced(q, 300)                // debounce to reduce API calls
  const [selectedTags, setSelectedTags] = useState<string[]>([]) // selected tags
  const [openCampaignsOnly, setOpenCampaignsOnly] = useState(false)
  const [sortBy, setSortBy] = useState<BrandSortBy>("popular")
  const [page, setPage] = useState(1)
  const [pageInput, setPageInput] = useState("1")

  // --- loaded data ---
  const [rows, setRows] = useState<Brand[]>([])
  const [totalPages, setTotalPages] = useState(1)
  const [popularThreshold, setPopularThreshold] = useState<number | undefined>(undefined)
  const [err, setErr] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [listLoading, setListLoading] = useState(true)

  // --- popup selection ---
  const [selectedBrand, setSelectedBrand] = useState<Brand | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const [resumeDraft, setResumeDraft] = useState<EmailDraft | null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [talentContactOpen, setTalentContactOpen] = useState(false)
  const [talentHistoryOpen, setTalentHistoryOpen] = useState(false)

  // --- view & per-page preferences (persisted no localStorage) ---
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
  useEffect(() => { setPage(1) }, [perPage])

  // Popup handlers
  function handleReadMore(brand: Brand) {
    setSelectedBrand(brand)
    setDetailsOpen(true)
    setContactOpen(false)
  }

  function handleContact(brand: Brand) {
    if (talentCreators) {
      setSelectedBrand(brand)
      setDetailsOpen(false)
      setContactOpen(false)
      setTalentContactOpen(true)
      return
    }
    // Vindo do card direto: abre só o contact (sem details). O popup novo renderiza
    // uma view por vez; back arrow do contact só aparece se detailsOpen foi setado
    // antes (fluxo: Read more → Contact dentro do details).
    setSelectedBrand(brand)
    setDetailsOpen(false)
    setContactOpen(true)
    window.dispatchEvent(new CustomEvent("first-pitch:contact-opened", { detail: { brandId: brand._id } }))
  }

  const firstPitchBrandId = rows.find(brand => {
    const emails = Array.isArray(brand.emailList) ? brand.emailList : []
    return emails.some((item: any) => {
      const email = typeof item === "string" ? item : item?.email
      return typeof email === "string" && email.includes("@") && (typeof item === "string" || !item.pro)
    })
  })?._id

  function closeDetails() {
    setDetailsOpen(false)
    if (!contactOpen) setSelectedBrand(null)
  }
  function closeContact() {
    setContactOpen(false)
    if (!detailsOpen) setSelectedBrand(null)
    window.dispatchEvent(new Event("first-pitch:contact-closed"))
  }
  function closeAll() {
    setTalentContactOpen(false)
    if (contactOpen) window.dispatchEvent(new Event("first-pitch:contact-closed"))
    setDetailsOpen(false)
    setContactOpen(false)
    setSelectedBrand(null)
  }

  // When filters (except page/limit) change, reset to page 1
  useEffect(() => { setPage(1) }, [debouncedQ, selectedTags, sortBy, openCampaignsOnly])
  useEffect(() => { setPageInput(String(page)) }, [page])

  // Se a pessoa recarregar a página durante o tutorial, reabre a brand que
  // estava sendo preparada para não deixá-la presa em uma etapa sem modal.
  useEffect(() => {
    const brandId = sessionStorage.getItem("wecollably.firstPitchBrand")
    if (!brandId || rows.length === 0) return
    const matchingBrand = rows.find(brand => brand._id === brandId)
    if (matchingBrand) {
      setSelectedBrand(matchingBrand)
      setDetailsOpen(false)
      setContactOpen(true)
      return
    }
    let alive = true
    getBrand(brandId).then(brand => {
      if (!alive) return
      setSelectedBrand(brand)
      setDetailsOpen(false)
      setContactOpen(true)
    }).catch(() => sessionStorage.removeItem("wecollably.firstPitchBrand"))
    return () => { alive = false }
  }, [rows])

  useEffect(() => {
    if (!draftIdFromUrl) return
    let alive = true
    ;(async () => {
      try {
        const { drafts } = await listEmailDrafts()
        const draft = drafts.find(item => item.id === draftIdFromUrl && item.kind === "brand")
        if (!draft?.brandId) throw new Error("Brand draft not found")
        const brand = await getBrand(draft.brandId)
        if (!alive) return
        setResumeDraft(draft)
        setSelectedBrand(brand)
        setDetailsOpen(false)
        setContactOpen(true)
        setSearchParams(current => {
          const next = new URLSearchParams(current)
          next.delete("draftId")
          return next
        }, { replace: true })
      } catch (error: any) {
        if (alive) setErr(error?.message || "Could not open this brand draft")
      }
    })()
    return () => { alive = false }
  }, [draftIdFromUrl, setSearchParams])

  // Load API data whenever filters/pagination change
  useEffect(() => {
    let alive = true
    ;(async () => {
      setErr(null)
      setListLoading(true)
      try {
        const resp: ListBrandsResponse = await listBrands({
          q: debouncedQ,
          tags: selectedTags,
          page,
          limit: perPage,
          sortBy,
          openCampaignsOnly,
        })
        if (!alive) return
        setRows(resp.data)
        setTotalPages(resp.totalPages)
        setPopularThreshold(resp.popularThreshold)
      } catch (e: any) {
        if (alive) setErr(e.message || "Failed to load brands")
      } finally {
        if (alive) setListLoading(false)
      }
    })()
    return () => { alive = false }
  }, [debouncedQ, selectedTags, page, perPage, sortBy, openCampaignsOnly, retryCount])

  // scroll reference
  const scrollRef = useRef<HTMLDivElement>(null)

  // scroll to top when page changes
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: 0, behavior: "auto" })
    const id = requestAnimationFrame(() => {
      el.scrollTo({ top: 0, behavior: "smooth" })
    })
    return () => cancelAnimationFrame(id)
  }, [page, rows.length])

  // Listener pro product tour. Eventos que o engine dispatcha:
  //   open-demo-details: abre Details popup com primeiro brand
  //   close-popups: fecha tudo (volta pra view de grid)
  //   open-demo-contact: abre Contact popup direto
  //   end: cleanup no fim do tour
  useEffect(() => {
    const first = rows[0]
    function openDetails() {
      if (!first) return
      setSelectedBrand(first)
      setDetailsOpen(true)
      setContactOpen(false)
    }
    function closePopups() {
      setDetailsOpen(false)
      setContactOpen(false)
    }
    function openContact() {
      if (!first) return
      setSelectedBrand(first)
      setDetailsOpen(false)
      setContactOpen(true)
    }
    function endTour() {
      setDetailsOpen(false)
      setContactOpen(false)
      setSelectedBrand(null)
    }
    window.addEventListener("product-tour:brands:open-demo-details", openDetails as any)
    window.addEventListener("product-tour:brands:close-popups", closePopups as any)
    window.addEventListener("product-tour:brands:open-demo-contact", openContact as any)
    window.addEventListener("product-tour:brands:end", endTour as any)
    return () => {
      window.removeEventListener("product-tour:brands:open-demo-details", openDetails as any)
      window.removeEventListener("product-tour:brands:close-popups", closePopups as any)
      window.removeEventListener("product-tour:brands:open-demo-contact", openContact as any)
      window.removeEventListener("product-tour:brands:end", endTour as any)
    }
  }, [rows])

  const onPrev = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur()
    setPage(p => Math.max(1, p - 1))
  }
  const onNext = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur()
    setPage(p => Math.min(totalPages, p + 1))
  }
  const onGo = () => {
    const num = Math.max(1, Math.min(totalPages, parseInt(pageInput || "1", 10) || 1))
    setPage(num)
  }

  const activeFilterCount = selectedTags.length + (sortBy !== "popular" ? 1 : 0) + (openCampaignsOnly ? 1 : 0)

  if (err && rows.length === 0) return (
    <div role="alert" className="m-4 rounded-2xl border border-red-100 bg-white p-5 text-sm text-red-600 sm:m-6">
      <p>{err}</p>
      <button
        type="button"
        onClick={() => setRetryCount(count => count + 1)}
        className="mt-3 h-9 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1] px-4 text-xs font-bold text-white"
      >
        Try again
      </button>
    </div>
  )

  return (
    <main className={talentCreators ? "flex min-h-full flex-col p-3 lg:h-full lg:min-h-0 lg:overflow-hidden" : "flex h-full flex-col"}>
      {err && rows.length > 0 && (
        <div role="alert" className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-100 bg-white px-4 py-3 text-xs text-red-600 lg:mx-10">
          <span>Could not refresh brands: {err}</span>
          <button
            type="button"
            onClick={() => setRetryCount(count => count + 1)}
            className="h-8 shrink-0 rounded-full bg-gradient-to-r from-[#2f2b54] to-[#6f6aa1] px-4 text-[11px] font-bold text-white"
          >
            Try again
          </button>
        </div>
      )}

      {/* POPUP detalhes/contact da brand */}
      <BrandPopup
        brand={selectedBrand}
        detailsOpen={detailsOpen}
        contactOpen={contactOpen}
        onCloseDetails={closeDetails}
        onCloseContact={closeContact}
        onOpenContact={() => selectedBrand && handleContact(selectedBrand)}
        onDismissAll={closeAll}
        popularThreshold={popularThreshold}
        outreachDraft={resumeDraft}
        onOutreachDraftConsumed={() => setResumeDraft(null)}
      />
      {talentCreators && selectedBrand && talentContactOpen && <TalentBrandContactModal brand={selectedBrand} creators={talentCreators} onClose={() => { setTalentContactOpen(false); setSelectedBrand(null) }} />}
      {talentCreators && talentHistoryOpen && <TalentBrandContactHistoryModal creators={talentCreators} onClose={() => setTalentHistoryOpen(false)} />}

      {/* MODAL de filtros */}
      {filtersOpen && (
        <Portal>
          <div
            className="fixed inset-0 z-[1000] bg-black/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
            onClick={() => setFiltersOpen(false)}
          >
            <div
              onClick={e => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-md max-h-[95dvh] sm:max-h-[80vh] bg-white rounded-[24px] overflow-hidden shadow-2xl"
            >
              <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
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
                  sortBy={sortBy}
                  onSortByChange={setSortBy}
                  openCampaignsOnly={openCampaignsOnly}
                  onOpenCampaignsOnlyChange={setOpenCampaignsOnly}
                  onToggleTag={(tag) =>
                    setSelectedTags(prev =>
                      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
                    )
                  }
                  onClear={() => { setSelectedTags([]); setOpenCampaignsOnly(false) }}
                />
              </div>
              <div className="shrink-0 border-t border-[#e6e8ec] px-5 py-3 flex justify-end gap-2">
                {activeFilterCount > 0 && (
                  <button
                    onClick={() => { setSelectedTags([]); setSortBy("popular"); setOpenCampaignsOnly(false) }}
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

      {/* CONTENT */}
      <section
        className={`flex w-full flex-col overflow-y-auto px-4 lg:px-10 ${talentCreators ? "h-[72vh] min-h-[440px] lg:h-full lg:min-h-0 lg:px-2" : "h-full"}`}
        ref={scrollRef}
      >
        {/* Header: Brands + search + filters */}
        <div className={`${talentCreators ? "mt-4" : "mt-10"} flex flex-col gap-4`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
            <h1 className="text-2xl font-black tracking-tight text-[#2f2b54]">Brands</h1>
            <p className="mt-1 text-sm text-[#77718f]">Discover brands, explore collaboration details, and find the right contacts for your next pitch.</p>
            </div>
            {talentCreators && <button type="button" onClick={() => setTalentHistoryOpen(true)} className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#e6e1ee] bg-white px-3 text-[10px] font-bold text-[#68569d] hover:bg-[#faf8fd]"><Mail size={13}/>Talent send history</button>}
          </div>

          {/* Mobile: search em uma linha + controls embaixo; desktop: tudo na mesma */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1 min-w-0" data-tour="brands-search">
              <Search value={q} onChange={setQ} />
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              {/* Per-page selector */}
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

              <button
                type="button"
                onClick={() => setOpenCampaignsOnly((value) => !value)}
                aria-label="Toggle open campaign filter"
                aria-pressed={openCampaignsOnly}
                title="Show brands with open campaigns"
                className={`shrink-0 inline-flex h-[40px] items-center justify-center gap-2 rounded-2xl border-2 px-3 text-sm font-bold transition ${openCampaignsOnly ? "border-[#8273b7] bg-[#f4f0fb] text-[#51418d]" : "border-[#e6e8ec] bg-white text-[#6f6880] hover:border-[#c9c1dd]"}`}
              >
                <Megaphone size={15} />
                <span className="hidden md:inline">Open campaigns</span>
              </button>

              {/* Filters: mobile = só ícone, desktop = ícone + texto */}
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
        </div>

        {/* GRID — 3 colunas no desktop */}
        {!listLoading && !err && rows.length === 0 && (
          <div role="status" className="mt-8 rounded-2xl border border-[#e6e8ec] bg-white px-5 py-8 text-center">
            <p className="text-sm font-semibold text-[#2f2b54]">No brands found</p>
            <p className="mt-1 text-xs text-[#64748b]">Try another search or adjust your filters.</p>
          </div>
        )}
        {viewMode === "grid" ? (
          <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 mt-8" data-tour="brands-grid">
            {rows.map(b => (
              <BrandPreview
                key={b._id}
                brand={b}
                onReadMore={() => handleReadMore(b)}
                onContact={() => handleContact(b)}
                popularThreshold={popularThreshold}
                firstPitchTarget={b._id === firstPitchBrandId}
              />
            ))}
          </div>
        ) : (
          /* LIST — uma linha por brand */
          <div className="flex flex-col gap-2 mt-8">
            {rows.map(b => {
              const tags = Array.isArray(b.tags) ? b.tags.filter(t => t && t.trim()) : []
              return (
                <div
                  key={b._id}
                  onClick={() => handleReadMore(b)}
                  data-first-pitch-brand-card={b._id === firstPitchBrandId ? "true" : undefined}
                  className="group flex items-center gap-4 px-4 py-3 rounded-2xl border border-[#e6e8ec] bg-white hover:border-[#2f2b54]/40 hover:bg-[#f8f9fb] transition cursor-pointer"
                >
                  {/* Avatar */}
                  <div className="relative h-12 w-12 shrink-0">
                    <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]">
                      {(b.bannerUrl || b.imageUrl) ? (
                        <img src={toPublicUrl(b.bannerUrl || b.imageUrl)} alt={b.name} loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        <span className="text-base font-bold text-white">{b.name.charAt(0)}</span>
                      )}
                    </div>
                  </div>

                  {/* Name + tags */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {b.isWeCollabBusinessBrand && <WeCollabVerifiedBadge iconOnly size={15} title="Official WeCollab Business brand" />}
                      <span className="text-sm font-bold text-[#2f2b54] truncate">{b.name}</span>
                      {tags.slice(0, 2).map(t => (
                        <span key={t} className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#f0f2f6] text-[#64748b]">{t}</span>
                      ))}
                    </div>
                    <p className="text-xs text-[#64748b] truncate mt-0.5">{b.description}</p>
                  </div>

                  {/* Contact CTA */}
                  <button
                    onClick={(e) => { e.stopPropagation(); handleContact(b) }}
                    data-first-pitch-contact={b._id === firstPitchBrandId ? "true" : undefined}
                    className="shrink-0 flex items-center gap-1.5 px-3 h-[32px] rounded-full text-xs font-bold text-white bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] hover:opacity-90 transition-opacity"
                  >
                    <Mail size={12} />
                    Contact
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {/* pagination */}
        <div className="flex flex-wrap justify-center items-center gap-2 mt-6 mb-10">
          <button
            className="px-5 py-2 rounded-full border-2 border-[#2f2b54] text-[#2f2b54] bg-white hover:bg-[#f0f2f6] transition"
            disabled={page <= 1}
            onClick={onPrev}
          >Prev</button>

          <span className="px-2 text-[#0f172a]">Page</span>

          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={totalPages}
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onGo()
              }}
              className="no-spinner w-20 h-10 rounded-full border-2 border-[#e6e8ec] bg-white px-3 text-sm text-[#0f172a] focus:outline-none"
              placeholder="Page"
            />
          </div>

          <span className="px-2 text-[#0f172a]">/ {totalPages}</span>

          <button
            className="px-5 py-2 rounded-full border-2 border-[#2f2b54] text-[#2f2b54] bg-white hover:bg-[#f0f2f6] transition"
            disabled={page >= totalPages}
            onClick={onNext}
          >Next</button>
        </div>
      </section>
    </main>
  )
}

function TalentBrandContactModal({ brand, creators, onClose }: { brand: Brand; creators: TalentWorkspaceAccount[]; onClose: () => void }) {
  const maxCreatorSenders = 50
  const contacts = Array.from(new Map((brand.emailList || []).flatMap((entry: any) => {
    const email = String(typeof entry === "string" ? entry : entry?.email || "").trim().toLowerCase()
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? [[email, { email, name: typeof entry === "object" ? String(entry?.firstname || entry?.name || "") : "", pro: Boolean(typeof entry === "object" && entry?.pro) }] as const] : []
  })).values())
  const [creatorIds, setCreatorIds] = useState<string[]>([])
  const [creatorSearch, setCreatorSearch] = useState("")
  const [creatorPickerExpanded, setCreatorPickerExpanded] = useState(false)
  const creatorPickerRef = useRef<HTMLElement | null>(null)
  const [selectedEmails, setSelectedEmails] = useState<string[]>([])
  const [creatorCooldowns, setCreatorCooldowns] = useState<Record<string, Record<string, TalentBrandOutreachCooldown>>>({})
  const [cooldownsLoading, setCooldownsLoading] = useState(true)
  const [creatorDrafts, setCreatorDrafts] = useState<Record<string, { templateId: string; subject: string; body: string; attachments: TalentEmailTemplateAttachment[] }>>({})
  const [activeCreatorId, setActiveCreatorId] = useState("")
  const [followupEnabled, setFollowupEnabled] = useState(false)
  const [followupCreatorEnabled, setFollowupCreatorEnabled] = useState<Record<string, boolean>>({})
  const [followupDelayDays, setFollowupDelayDays] = useState(7)
  const [followupDelayDaysByCreator, setFollowupDelayDaysByCreator] = useState<Record<string, number>>({})
  const [creatorFollowupDrafts, setCreatorFollowupDrafts] = useState<Record<string, Array<{ templateId: string; body: string; attachments?: TalentEmailTemplateAttachment[] }>>>({})
  const [openedNoReplyEnabled, setOpenedNoReplyEnabled] = useState(false)
  const [openedNoReplyCreatorEnabled, setOpenedNoReplyCreatorEnabled] = useState<Record<string, boolean>>({})
  const [openedNoReplyDelayDays, setOpenedNoReplyDelayDays] = useState(2)
  const [creatorOpenedDrafts, setCreatorOpenedDrafts] = useState<Record<string, { templateId: string; body: string; attachments?: TalentEmailTemplateAttachment[] }>>({})
  const [savedTalentTemplates, setSavedTalentTemplates] = useState<TalentEmailTemplate[]>([])
  const [talentTemplateVariables, setTalentTemplateVariables] = useState<TalentEmailTemplateVariable[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const [sendReport, setSendReport] = useState<{ sent: number; failures: string[] } | null>(null)
  const [confirmSend, setConfirmSend] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [followupPaneWidth, setFollowupPaneWidth] = useState(360)
  const followupResizeStart = useRef<{ pointerId: number; x: number; width: number } | null>(null)

  useEffect(() => {
    if (!creatorPickerExpanded) return
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (!creatorPickerRef.current?.contains(event.target as Node)) setCreatorPickerExpanded(false)
    }
    document.addEventListener("pointerdown", handleOutsidePointerDown)
    return () => document.removeEventListener("pointerdown", handleOutsidePointerDown)
  }, [creatorPickerExpanded])

  function startFollowupPaneResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    followupResizeStart.current = { pointerId: event.pointerId, x: event.clientX, width: followupPaneWidth }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveFollowupPaneResize(event: ReactPointerEvent<HTMLDivElement>) {
    const start = followupResizeStart.current
    if (!start || start.pointerId !== event.pointerId) return
    const rowWidth = event.currentTarget.parentElement?.getBoundingClientRect().width || window.innerWidth
    const maxWidth = Math.max(320, Math.min(680, rowWidth - 398))
    setFollowupPaneWidth(Math.max(320, Math.min(maxWidth, start.width + start.x - event.clientX)))
  }

  function stopFollowupPaneResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (followupResizeStart.current?.pointerId !== event.pointerId) return
    followupResizeStart.current = null
  }

  function handleFollowupPaneResizeKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    const rowWidth = event.currentTarget.parentElement?.getBoundingClientRect().width || window.innerWidth
    const maxWidth = Math.max(320, Math.min(680, rowWidth - 398))
    if (event.key === "ArrowLeft") { event.preventDefault(); setFollowupPaneWidth((width) => Math.min(maxWidth, width + 24)) }
    else if (event.key === "ArrowRight") { event.preventDefault(); setFollowupPaneWidth((width) => Math.max(320, width - 24)) }
    else if (event.key === "Home") { event.preventDefault(); setFollowupPaneWidth(320) }
    else if (event.key === "End") { event.preventDefault(); setFollowupPaneWidth(maxWidth) }
  }

  const cooldownCreatorKey = creators.map((creator) => creator.id).join(",")
  const cooldownEmailKey = contacts.map((contact) => contact.email).join(",")
  useEffect(() => {
    let live = true
    const creatorIdsToCheck = cooldownCreatorKey ? cooldownCreatorKey.split(",") : []
    const emailsToCheck = cooldownEmailKey ? cooldownEmailKey.split(",") : []
    if (!creatorIdsToCheck.length || !emailsToCheck.length) { setCreatorCooldowns({}); setCooldownsLoading(false); return () => { live = false } }
    setCooldownsLoading(true)
    void (async () => {
      try {
        const creatorBatches: string[][] = []
        const emailBatches: string[][] = []
        for (let index = 0; index < creatorIdsToCheck.length; index += 50) creatorBatches.push(creatorIdsToCheck.slice(index, index + 50))
        for (let index = 0; index < emailsToCheck.length; index += 50) emailBatches.push(emailsToCheck.slice(index, index + 50))
        const responses = await Promise.all(creatorBatches.flatMap((creatorBatch) => emailBatches.map((emailBatch) => getTalentBrandOutreachCooldown(creatorBatch, emailBatch))))
        if (!live) return
        const next: Record<string, Record<string, TalentBrandOutreachCooldown>> = {}
        responses.flat().forEach((status) => { (next[status.creatorId] ||= {})[status.email.toLowerCase()] = status })
        setCreatorCooldowns(next)
      } catch {
        if (live) setCreatorCooldowns({})
      } finally { if (live) setCooldownsLoading(false) }
    })()
    return () => { live = false }
  }, [cooldownCreatorKey, cooldownEmailKey])

  const cooldownStateForCreator = (creatorId: string, recipientEmails = selectedEmails.length ? selectedEmails : contacts.map((contact) => contact.email)) => {
    const statuses = recipientEmails.map((email) => creatorCooldowns[creatorId]?.[email.toLowerCase()]).filter((status): status is TalentBrandOutreachCooldown => Boolean(status))
    const blocked = statuses.filter((status) => !status.allowed)
    const nextAllowedAt = blocked.map((status) => status.nextAllowedAt).filter((value): value is string => Boolean(value)).sort((left, right) => new Date(left).getTime() - new Date(right).getTime())[0] || null
    return { blocked: statuses.length > 0 && blocked.length === statuses.length, blockedCount: blocked.length, total: statuses.length, nextAllowedAt, cooldownHours: blocked[0]?.cooldownHours || 24 }
  }
  function clearExpiredCooldown(creatorId: string) {
    const now = Date.now()
    setCreatorCooldowns((current) => {
      const rows = { ...(current[creatorId] || {}) }
      Object.entries(rows).forEach(([email, status]) => { if (!status.allowed && status.nextAllowedAt && new Date(status.nextAllowedAt).getTime() <= now) rows[email] = { ...status, allowed: true, nextAllowedAt: null, remainingMs: 0 } })
      return { ...current, [creatorId]: rows }
    })
  }

  useEffect(() => {
    Promise.all([listTalentEmailTemplates(), listTalentEmailTemplateVariables()]).then(([templates, variables]) => {
      setSavedTalentTemplates(templates)
      setTalentTemplateVariables(variables)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!creatorIds.length) { setActiveCreatorId(""); return }
    if (!creatorIds.includes(activeCreatorId)) setActiveCreatorId(creatorIds[0])
  }, [creatorIds, activeCreatorId])

  const templateAvailableForCreator = (template: TalentEmailTemplate, creatorId: string) => template.availableToAll || template.creatorIds?.includes(creatorId)
  const defaultTemplateForCreator = (creatorId: string, type: TalentEmailTemplate["type"]) => savedTalentTemplates.find((template) => template.type === type && template.defaultCreatorIds?.includes(creatorId) && templateAvailableForCreator(template, creatorId))
  const appendDefaultSignature = (creatorId: string, bodyText: string) => {
    const signature = defaultTemplateForCreator(creatorId, "signature")
    if (!signature?.signatureKey || /\{\{\s*signature_[a-z0-9_]+\s*\}\}/i.test(bodyText)) return bodyText
    return `${bodyText.trim()}<p>{{signature_${signature.signatureKey}}}</p>`
  }
  const defaultCreatorDraft = { templateId: "", subject: `Partnership opportunity for ${brand.name}`, body: "" }
  const getCreatorDraft = (creatorId: string) => {
    if (creatorDrafts[creatorId]) return creatorDrafts[creatorId]
    const template = defaultTemplateForCreator(creatorId, "initial")
    return { templateId: template?.id || "", subject: template?.subject || defaultCreatorDraft.subject, body: appendDefaultSignature(creatorId, template?.body || ""), attachments: template?.attachments || [] }
  }
  const currentCreatorDraft = activeCreatorId ? getCreatorDraft(activeCreatorId) : defaultCreatorDraft
  const subject = currentCreatorDraft.subject
  const body = currentCreatorDraft.body
  const updateCreatorDraft = (creatorId: string, patch: Partial<{ templateId: string; subject: string; body: string; attachments: TalentEmailTemplateAttachment[] }>) => setCreatorDrafts((current) => ({ ...current, [creatorId]: { ...getCreatorDraft(creatorId), ...current[creatorId], ...patch } }))
  const setSubject = (value: string) => { if (activeCreatorId) updateCreatorDraft(activeCreatorId, { subject: value }) }
  const setBody = (value: string) => { if (activeCreatorId) updateCreatorDraft(activeCreatorId, { body: value }) }
  const getFollowupSteps = (creatorId: string) => creatorFollowupDrafts[creatorId] || (() => { const template = defaultTemplateForCreator(creatorId, "followup"); return [{ templateId: template?.id || "", body: template?.body || "", attachments: template?.attachments || [] }] })()
  const getFollowupDelayDays = (creatorId: string) => followupDelayDaysByCreator[creatorId] ?? followupDelayDays
  const isFollowupEnabledFor = (creatorId: string) => followupEnabled && followupCreatorEnabled[creatorId] !== false
  const enableFollowupsForSelectedCreators = () => { setFollowupEnabled(true); setFollowupCreatorEnabled((current) => ({ ...current, ...Object.fromEntries(creatorIds.map((id) => [id, true])) })) }
  const updateFollowupSteps = (creatorId: string, update: Array<{ templateId: string; body: string; attachments?: TalentEmailTemplateAttachment[] }> | ((rows: Array<{ templateId: string; body: string; attachments?: TalentEmailTemplateAttachment[] }>) => Array<{ templateId: string; body: string; attachments?: TalentEmailTemplateAttachment[] }>)) => setCreatorFollowupDrafts((current) => { const rows = current[creatorId] || getFollowupSteps(creatorId); return { ...current, [creatorId]: typeof update === "function" ? update(rows) : update } })
  const getOpenedDraft = (creatorId: string) => creatorOpenedDrafts[creatorId] || (() => { const template = defaultTemplateForCreator(creatorId, "opened_noreply"); return { templateId: template?.id || "", body: template?.body || "", attachments: template?.attachments || [] } })()
  const isOpenedNoReplyEnabledFor = (creatorId: string) => openedNoReplyEnabled && openedNoReplyCreatorEnabled[creatorId] !== false
  const enableOpenedNoReplyForSelectedCreators = () => { setOpenedNoReplyEnabled(true); setOpenedNoReplyCreatorEnabled((current) => ({ ...current, ...Object.fromEntries(creatorIds.map((id) => [id, true])) })) }
  const creatorEmailVariableGroupsFor = (creatorId: string) => [
    ...Array.from(new Map(talentTemplateVariables.map((item) => [item.group, item])).keys()).map((group) => ({
      title: group,
      enabled: true,
      items: talentTemplateVariables.filter((item) => item.group === group).map((item) => ({ key: item.key, label: item.sensitive ? `${item.label} · sensitive` : item.label, hint: item.description })),
    })),
    { title: "Email signatures", enabled: true, items: savedTalentTemplates.filter((item) => item.type === "signature" && item.signatureKey && creatorId && templateAvailableForCreator(item, creatorId)).map((item) => ({ key: `signature_${item.signatureKey}`, label: item.name, hint: "Insert this saved email signature." })) },
  ]
  const creatorEmailVariableGroups = creatorEmailVariableGroupsFor(activeCreatorId)

  const visibleCreators = creators.filter((creator) => `${creator.name} ${creator.username}`.toLowerCase().includes(creatorSearch.trim().toLowerCase()))

  function toggleCreator(id: string) {
    setCreatorIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id)
      if (cooldownsLoading || cooldownStateForCreator(id).blocked || current.length >= maxCreatorSenders) return current
      return [...current, id]
    })
  }

  function selectVisibleCreators() {
    if (cooldownsLoading) return
    setCreatorIds((current) => Array.from(new Set([...current, ...visibleCreators.filter((creator) => !cooldownStateForCreator(creator.id).blocked).map((creator) => creator.id)])).slice(0, maxCreatorSenders))
  }

  function toggleEmail(email: string) {
    setSelectedEmails((current) => current.includes(email) ? current.filter((item) => item !== email) : [...current, email])
  }

  function requestSendReview(event: FormEvent) {
    event.preventDefault()
    if (!creatorIds.length || !selectedEmails.length) return
    const coolingCreators = creatorIds.filter((id) => cooldownStateForCreator(id, selectedEmails).blocked)
    if (coolingCreators.length) {
      setError(`Anti-spam cooldown is still active for: ${coolingCreators.map((id) => creators.find((creator) => creator.id === id)?.name || "Creator").join(", ")}. Wait for the displayed timer or choose an eligible contact.`)
      return
    }
    const incompleteCreators = creatorIds.filter((id) => !getCreatorDraft(id).subject.trim() || !getCreatorDraft(id).body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim())
    if (incompleteCreators.length) {
      setError(`Choose a template or add a subject and message for: ${incompleteCreators.map((id) => creators.find((creator) => creator.id === id)?.name || "Creator").join(", ")}.`)
      return
    }
    const followupCreatorIds = creatorIds.filter(isFollowupEnabledFor)
    if (followupCreatorIds.some((id) => !getFollowupSteps(id).length || getFollowupSteps(id).some((step) => !step.body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()))) {
      setError("Add a message to every enabled creator follow-up or turn it off for that creator.")
      return
    }
    const openedNoReplyCreatorIds = creatorIds.filter(isOpenedNoReplyEnabledFor)
    if (openedNoReplyCreatorIds.some((id) => !getOpenedDraft(id).body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim())) {
      setError("Add an opened-no-reply message for every enabled creator or turn it off for that creator.")
      return
    }
    setConfirmSend(true)
    setError("")
  }

  async function submitSend() {
    if (!creatorIds.length || !selectedEmails.length || creatorIds.some((id) => !getCreatorDraft(id).subject.trim() || !getCreatorDraft(id).body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim())) return
    if (creatorIds.some((id) => cooldownStateForCreator(id, selectedEmails).blocked)) {
      setConfirmSend(false)
      setError("The anti-spam cooldown changed before sending. Review the creator selector and choose an eligible contact.")
      return
    }
    setSending(true)
    setError("")
    try {
      let sent = 0
      const failures: string[] = []
      for (const creatorId of creatorIds) {
        const creator = creators.find((item) => item.id === creatorId)
        const creatorDraft = getCreatorDraft(creatorId)
        const creatorFollowupSteps = getFollowupSteps(creatorId)
        const creatorOpenedDraft = getOpenedDraft(creatorId)
        const selectedInitialTemplate = savedTalentTemplates.find((template) => template.id === creatorDraft.templateId)
        const bodyText = creatorDraft.body.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim()
        try {
          const result = await sendTalentCreatorBrandOutreach(creatorId, {
            brandId: brand._id, brandEmails: selectedEmails, subject: creatorDraft.subject.trim(), text: bodyText, html: creatorDraft.body, attachments: selectedInitialTemplate?.attachments || creatorDraft.attachments,
            ...(isFollowupEnabledFor(creatorId) ? { followup: { enabled: true, delayDays: getFollowupDelayDays(creatorId), templateIds: creatorFollowupSteps.map((step) => step.templateId), messages: creatorFollowupSteps.map((step) => ({ mode: step.templateId ? "template" as const : "manual" as const, templateId: step.templateId, body: step.body })) } } : {}),
            ...(isOpenedNoReplyEnabledFor(creatorId) ? { openedNoreply: { enabled: true, delayDays: openedNoReplyDelayDays, mode: creatorOpenedDraft.templateId ? "template" as const : "manual" as const, templateId: creatorOpenedDraft.templateId, body: creatorOpenedDraft.body } } : {}),
          })
          sent += result.sent
          result.failed.forEach((item) => {
            const cooldown = item.error === "manual_cooldown" && item.nextAllowedAt
              ? ` · try after ${new Date(item.nextAllowedAt).toLocaleString()}${item.cooldownHours ? ` (${item.cooldownHours}h cooldown)` : ""}`
              : ""
            failures.push(`${creator?.name || "Creator"} → ${item.email}: ${item.error.replaceAll("_", " ")}${cooldown}`)
          })
        } catch (cause) {
          failures.push(`${creator?.name || "Creator"}: ${cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not send"}`)
        }
      }
      setSendReport({ sent, failures })
      if (sent > 0) window.dispatchEvent(new Event("talent:brand-outreach-sent"))
    } catch (cause) { setError(cause instanceof Error ? cause.message.replaceAll("_", " ") : "Could not send this email") }
    finally { setSending(false) }
  }

  const selectedCreatorNames = creators.filter((creator) => creatorIds.includes(creator.id)).map((creator) => creator.name)
  const totalEmails = creatorIds.length * selectedEmails.length

  return <Portal><div className="fixed inset-0 z-[1600] flex items-center justify-center bg-[#211d36]/55 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !sending) onClose() }}><form onSubmit={requestSendReview} onPointerDownCapture={(event) => { const target = event.target; if (!(target instanceof Element) || !target.closest("[data-outreach-message-editor]")) event.currentTarget.querySelectorAll<HTMLDetailsElement>("[data-outreach-message-editor][open]").forEach((editor) => { editor.open = false }) }} className="relative flex max-h-[92dvh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
    <header className="relative z-40 flex shrink-0 items-start justify-between gap-3 border-b border-[#eeeaf3] px-5 py-4 sm:px-6"><div className="flex min-w-0 items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-[#ece8f2] bg-[#f7f5fa] text-sm font-extrabold text-[#766b91]">{brand.imageUrl ? <img src={toPublicUrl(brand.imageUrl)} alt="" className="h-full w-full object-cover"/> : brand.name.slice(0, 1).toUpperCase()}</span><div className="min-w-0"><div className="flex items-center gap-1.5"><h2 className="truncate text-sm font-extrabold text-[#302b43]">{brand.name}</h2>{brand.isWeCollabBusinessBrand && <WeCollabVerifiedBadge iconOnly size={14} title="Official WeCollab Business brand"/>}</div><p className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-[#898398]">{brand.description || "Brand contact"}</p></div></div><div className="flex shrink-0 items-center gap-1"><button type="button" aria-expanded={historyOpen} onClick={() => setHistoryOpen((value) => !value)} aria-label="Open contact history" title="Contact history" className={`grid h-8 w-8 place-items-center rounded-lg border transition ${historyOpen ? "border-[#c9bddb] bg-[#f5f1fb] text-[#5e51a8]" : "border-transparent text-[#71608f] hover:border-[#e8e4ee] hover:bg-[#faf8fd]"}`}><History size={14}/></button><button type="button" onClick={onClose} disabled={sending} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full text-[#898398] hover:bg-[#f5f2f8]">×</button></div></header>
    {sendReport ? <div className="overflow-y-auto p-5 sm:p-6"><div role="status" className={`rounded-2xl border p-4 ${sendReport.failures.length ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}><p className="text-sm font-bold">{sendReport.sent} email{sendReport.sent === 1 ? "" : "s"} sent</p><p className="mt-1 text-xs">From: {selectedCreatorNames.join(", ")}</p>{sendReport.failures.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-xs">{sendReport.failures.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>}</div></div> : <>
      {error && <p role="alert" className="mx-5 mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-700 sm:mx-6">{error}</p>}
      <div className="min-h-0 flex-1 grid grid-cols-1 gap-4 overflow-hidden px-5 pb-5 pt-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_12px_var(--followup-pane-width)]" style={{ "--followup-pane-width": `${followupPaneWidth}px` } as React.CSSProperties}>
        <div className="relative flex min-h-0 min-w-0 flex-col overflow-hidden">
          <div className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto pr-1">

        <section ref={creatorPickerRef} className="overflow-hidden rounded-xl border border-[#ece8f1] bg-white"><button type="button" aria-expanded={creatorPickerExpanded} onClick={() => setCreatorPickerExpanded((value) => !value)} disabled={confirmSend} className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-[#fcfbfe] disabled:cursor-default"><span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="text-[11px] font-extrabold text-[#403957]">Send from</span><span className="rounded-full bg-[#f4f0fa] px-2 py-0.5 text-[9px] font-bold text-[#71608f]">{creatorIds.length} selected</span></span><span className="mt-0.5 block truncate text-[9px] text-[#898398]">{creatorIds.length ? selectedCreatorNames.join(", ") : "Choose creator accounts for this outreach"}</span></span><ChevronDown size={15} className={`shrink-0 text-[#8b819d] transition-transform ${creatorPickerExpanded ? "rotate-180" : ""}`}/></button>
          {creatorPickerExpanded && <div className="border-t border-[#f0edf4] p-3"><div className="mb-2 flex items-center justify-between gap-3"><p className="text-[9px] text-[#898398]">Search and select creator accounts.</p><span className="shrink-0 text-[9px] font-medium text-[#9a93a7]">Up to {maxCreatorSenders}</span></div>
          <label className="relative block"><SearchIcon size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9891a5]"/><input value={creatorSearch} onChange={(event) => setCreatorSearch(event.target.value)} disabled={confirmSend} placeholder="Find a creator by name or username" className="h-9 w-full rounded-xl border border-[#e8e4ee] bg-[#fcfbfe] pl-9 pr-3 text-[10px] outline-none focus:border-[#9985ca] disabled:opacity-60"/></label>
          <div className="mt-2 flex items-center justify-between text-[9px]"><span className="text-[#9a93a7]">Showing {visibleCreators.length} · up to {maxCreatorSenders} senders per review</span><div className="flex gap-3"><button type="button" disabled={confirmSend || cooldownsLoading || !visibleCreators.length || creatorIds.length >= maxCreatorSenders} onClick={selectVisibleCreators} className="font-bold text-[#6c5b92] disabled:opacity-40">Select visible</button><button type="button" disabled={confirmSend || !creatorIds.length} onClick={() => setCreatorIds([])} className="font-semibold text-[#91899d] disabled:opacity-40">Clear selection</button></div></div>
          <div className="mt-1 rounded-xl border border-[#ece8f1]">{visibleCreators.map((creator) => { const active = creatorIds.includes(creator.id); const cooldown = cooldownStateForCreator(creator.id); const blocked = cooldown.blocked; return <label key={creator.id} title={blocked && cooldown.nextAllowedAt ? `Anti-spam cooldown · available in ${cooldown.cooldownHours}h` : undefined} className={`flex items-center gap-2.5 border-b border-[#f1eef5] px-3 py-2 last:border-b-0 ${blocked ? "cursor-not-allowed bg-[#f8f9fb]" : active ? "cursor-pointer bg-[#f8f5fc]" : "cursor-pointer bg-white hover:bg-[#fbfaff]"}`}><input type="checkbox" checked={active} disabled={confirmSend || (!active && (cooldownsLoading || creatorIds.length >= maxCreatorSenders || blocked))} onChange={() => toggleCreator(creator.id)} className="h-4 w-4 shrink-0 accent-[#75609f] disabled:opacity-60"/><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#f3f0f6] text-[9px] font-extrabold text-[#71608f]">{creator.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?"}</span><span className="min-w-0 flex-1"><span className={`block truncate text-[10px] font-semibold ${blocked ? "text-[#918da0]" : "text-[#514a68]"}`}>{creator.name}{creator.username ? <span className="ml-1 font-normal text-[#91899d]">@{creator.username}</span> : null}</span>{cooldownsLoading ? <span className="mt-0.5 block text-[8px] font-medium text-[#aaa4b4]">Checking anti-spam…</span> : blocked && cooldown.nextAllowedAt ? <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[8px] font-semibold text-[#8a8199]">Blocked by anti-spam · available in <CountdownPill targetISO={cooldown.nextAllowedAt} className="px-1.5 py-0 text-[8px]" onExpire={() => clearExpiredCooldown(creator.id)}/></span> : cooldown.blockedCount > 0 ? <span className="mt-0.5 block text-[8px] font-medium text-amber-700">{cooldown.blockedCount} selected contact{cooldown.blockedCount === 1 ? "" : "s"} in cooldown; eligible contacts can still be sent</span> : null}</span>{active && <Check size={13} className="shrink-0 text-[#75609f]"/>}</label>})}{!visibleCreators.length && <p className="px-3 py-5 text-center text-[10px] text-[#91899d]">No creator accounts match this search.</p>}</div>
          <p className="mt-1.5 truncate text-[9px] text-[#898398]">{selectedCreatorNames.slice(0, 4).join(", ")}{selectedCreatorNames.length > 4 ? ` + ${selectedCreatorNames.length - 4} more` : ""}</p>
          </div>}
        </section>
        <section><div className="mb-2 flex items-center justify-between gap-2"><div><h3 className="text-[11px] font-extrabold text-[#403957]">Brand contacts</h3><p className="mt-0.5 text-[9px] text-[#898398]">Choose the addresses that should receive this message.</p></div><div className="flex gap-2"><button type="button" disabled={confirmSend} onClick={() => setSelectedEmails(contacts.map((contact) => contact.email))} className="text-[9px] font-bold text-[#6c5b92] disabled:opacity-40">Select all</button><button type="button" disabled={confirmSend} onClick={() => setSelectedEmails([])} className="text-[9px] font-semibold text-[#91899d] disabled:opacity-40">Clear</button></div></div>{contacts.length ? <div className="flex flex-wrap gap-2">{contacts.map((contact) => { const active = selectedEmails.includes(contact.email); return <button key={contact.email} type="button" disabled={confirmSend} onClick={() => toggleEmail(contact.email)} className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-2 text-[10px] font-semibold transition disabled:cursor-default ${active ? "border-[#8f79bd] bg-[#f3eef9] text-[#59477d]" : "border-[#e8e4ee] bg-white text-[#706980] hover:border-[#c9bddb]"}`}><span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${active ? "border-[#75609f] bg-[#75609f] text-white" : "border-[#cfc9d8] bg-white"}`}>{active && <Check size={11} />}</span><span className="truncate">{contact.name ? `${contact.name} · ` : ""}{contact.email}</span>{contact.pro && <span className="rounded bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-1.5 py-0.5 text-[8px] font-extrabold text-white">PRO</span>}</button>})}</div> : <p className="rounded-xl border border-dashed border-[#e8e4ee] px-3 py-4 text-center text-[10px] text-[#91899d]">No email contacts are listed for this brand.</p>}<p className="mt-2 text-[9px] text-[#9a93a7]">{selectedEmails.length} recipient{selectedEmails.length === 1 ? "" : "s"} selected</p></section>
        <section className="space-y-2 rounded-xl border border-[#ece8f1] bg-white p-3"><div><h3 className="text-[11px] font-extrabold text-[#403957]">Use saved template</h3><p className="mt-0.5 text-[9px] text-[#898398]">Select a creator to review their message below. Each creator’s default is preselected.</p></div>{creatorIds.length ? <div className="space-y-2">{creatorIds.map((creatorId) => { const creator = creators.find((item) => item.id === creatorId); const draft = getCreatorDraft(creatorId); const options = savedTalentTemplates.filter((template) => template.type === "initial" && templateAvailableForCreator(template, creatorId)); const signature = defaultTemplateForCreator(creatorId, "signature"); const active = activeCreatorId === creatorId; return <div key={creatorId} className={`grid gap-1.5 rounded-lg border p-2 text-[9px] font-bold transition sm:grid-cols-[minmax(100px,.8fr)_minmax(0,1.2fr)] sm:items-center ${active ? "border-[#b9a9d3] bg-[#f6f2fb] ring-1 ring-[#b9a9d3]/20" : "border-transparent bg-[#faf9fc]"}`}><button type="button" aria-pressed={active} disabled={confirmSend || sending} onClick={() => setActiveCreatorId(creatorId)} className="min-w-0 rounded-md px-1 py-1 text-left disabled:cursor-default"><span className={`block truncate ${active ? "text-[#5e51a8]" : "text-[#655d77]"}`}>{creator?.name || "Creator"}</span>{signature && <span className="mt-0.5 block truncate font-normal text-amber-700">Signature: {signature.name}</span>}{draft.attachments.length > 0 && <span className="mt-0.5 block truncate font-normal text-[#76649c]">{draft.attachments.length} template attachment{draft.attachments.length === 1 ? "" : "s"}</span>}{active && <span className="mt-0.5 block text-[8px] font-extrabold uppercase tracking-wide text-[#78649f]">Editing message below</span>}</button><select value={draft.templateId} disabled={confirmSend || sending} onChange={(event) => { setActiveCreatorId(creatorId); const template = options.find((item) => item.id === event.target.value); updateCreatorDraft(creatorId, template ? { templateId: template.id, subject: template.subject || `Partnership opportunity for ${brand.name}`, body: appendDefaultSignature(creatorId, template.body), attachments: template.attachments || [] } : { templateId: "", subject: `Partnership opportunity for ${brand.name}`, body: appendDefaultSignature(creatorId, ""), attachments: [] }) }} className="h-9 w-full rounded-lg border border-[#e8e4ee] bg-white px-2.5 text-[10px] font-medium text-[#514a68] outline-none focus:border-[#9985ca]"><option value="">Write a custom message</option>{options.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></div>})}</div> : <p className="rounded-lg bg-[#faf9fc] p-2 text-[10px] text-[#898398]">Select at least one creator to choose a template.</p>}</section>
        <div className="mb-1 flex items-center justify-between gap-2"><div><div className="text-[10px] font-extrabold text-[#655d77]">Message preview and edit</div><div className="mt-0.5 text-[9px] text-[#898398]">{creators.find((creator) => creator.id === activeCreatorId)?.name || "Select a creator above"}</div></div><span className="rounded-full bg-[#f4f0fa] px-2.5 py-1 text-[8px] font-bold text-[#766291]">{activeCreatorId ? "Creator selected above" : "No creator selected"}</span></div>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-[10px] font-bold text-[#655d77]">Subject<input required value={subject} disabled={confirmSend || sending || !activeCreatorId} onChange={(event) => setSubject(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-[#e8e4ee] px-3 text-xs outline-none focus:border-[#9985ca] disabled:bg-[#f8f7fa]" /></label><div className="flex items-end pb-2 text-[9px] text-[#898398]">{creatorIds.length && selectedEmails.length ? `${totalEmails} possible emails · cooldown and quota checked per creator` : "Select senders and recipients to review the send count."}</div></div>
        <div className={`block text-[10px] font-bold text-[#655d77] ${confirmSend || sending || !activeCreatorId ? "pointer-events-none opacity-60" : ""}`}>Message<SimpleEmailEditor value={body} subject={subject} variableGroups={creatorEmailVariableGroups} onChange={setBody}/></div>
        {confirmSend && <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4"><h3 className="text-[11px] font-extrabold text-amber-900">Review before sending</h3><p className="mt-1 text-[10px] leading-5 text-amber-900/80">This can send up to <strong>{totalEmails} emails</strong> from {creatorIds.length} creator account{creatorIds.length === 1 ? "" : "s"} to {selectedEmails.length} selected brand contact{selectedEmails.length === 1 ? "" : "s"}. Anti-spam cooldown and email allowance are checked separately for every creator and recipient. Contacts still in cooldown will be skipped.</p><p className="mt-2 break-words text-[9px] text-amber-900/70">To: {selectedEmails.join(", ")}</p></section>}
        </div>
        </div>
        <div role="separator" aria-label="Resize email and follow-up panels" aria-orientation="vertical" aria-valuemin={320} aria-valuemax={680} aria-valuenow={followupPaneWidth} tabIndex={0} onPointerDown={startFollowupPaneResize} onPointerMove={moveFollowupPaneResize} onPointerUp={stopFollowupPaneResize} onPointerCancel={stopFollowupPaneResize} onKeyDown={handleFollowupPaneResizeKey} className="group relative hidden w-3 shrink-0 cursor-col-resize touch-none items-center justify-center bg-[#fbfbfd] outline-none transition-colors hover:bg-[#f3f1fa] focus-visible:bg-[#f3f1fa] lg:flex" title="Drag to resize the email and follow-up panels"><span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#e6e8ec] group-hover:bg-[#b9b0dc] group-focus-visible:bg-[#8d80bd]"/><span className="relative z-10 flex h-10 w-3 items-center justify-center rounded-full border border-[#e6e8ec] bg-white text-[#98a2b3] shadow-sm group-hover:border-[#c9c2e2] group-hover:text-[#5e51a8]"><GripVertical size={12}/></span></div>
        <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
        <section className="overflow-hidden rounded-2xl border border-[#e9e3ff] bg-white">
          <div className="flex items-center justify-between gap-3 px-3.5 py-3"><div className="flex min-w-0 items-center gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#f0eaff] text-[#5e51a8]"><Repeat size={13}/></span><span><span className="block text-xs font-bold text-[#5e51a8]">Auto follow-up</span><span className="block text-[9px] text-[#898398]">Scheduled replies in the same email thread</span></span></div><button type="button" disabled={confirmSend} onClick={() => followupEnabled ? setFollowupEnabled(false) : enableFollowupsForSelectedCreators()} aria-pressed={followupEnabled} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${followupEnabled ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]" : "bg-gray-300"}`}><span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${followupEnabled ? "translate-x-5" : "translate-x-0.5"}`}/></button></div>
          {followupEnabled && <div className="space-y-3 border-t border-[#f0edf4] bg-gradient-to-br from-[#faf7ff] to-white p-3"><div className="flex flex-wrap items-center gap-2 text-[10px] text-[#2f2b54]"><span>Wait</span><input type="number" min={3} max={30} value={followupDelayDays} disabled={confirmSend} onChange={(event) => setFollowupDelayDays(Math.max(3, Math.min(30, Number(event.target.value) || 3)))} className="h-8 w-14 rounded-lg border border-[#e6e8ec] bg-white px-2 text-xs focus:border-[#2f2b54]/40 focus:outline-none disabled:bg-[#f8f7fa]"/><span>days before the first follow-up (default for all creators)</span></div>
            {creatorIds.length ? <div className="space-y-2">{creatorIds.map((creatorId) => { const creator = creators.find((item) => item.id === creatorId); const steps = getFollowupSteps(creatorId); const enabled = isFollowupEnabledFor(creatorId); const options = savedTalentTemplates.filter((template) => template.type === "followup" && templateAvailableForCreator(template, creatorId)); return <article key={creatorId} className="space-y-2 rounded-xl border border-[#ece7fb] bg-white p-2.5"><div className="flex items-center justify-between gap-3"><h4 className="min-w-0 truncate text-[10px] font-extrabold text-[#514a68]">{creator?.name || "Creator"}</h4><button type="button" disabled={confirmSend} onClick={() => setFollowupCreatorEnabled((current) => ({ ...current, [creatorId]: !enabled }))} aria-pressed={enabled} aria-label={`${enabled ? "Disable" : "Enable"} follow-up for ${creator?.name || "creator"}`} className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${enabled ? "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]" : "bg-gray-300"}`}><span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition ${enabled ? "translate-x-4" : "translate-x-0.5"}`}/></button></div>{enabled && <div className="flex items-center justify-between gap-2 rounded-lg bg-[#faf9fc] px-2 py-1.5"><label className="flex min-w-0 items-center gap-2 text-[8px] font-bold text-[#71608f]">Wait before first follow-up<input type="number" min={3} max={30} value={getFollowupDelayDays(creatorId)} disabled={confirmSend} onChange={(event) => setFollowupDelayDaysByCreator((current) => ({ ...current, [creatorId]: Math.max(3, Math.min(30, Number(event.target.value) || 3)) }))} className="h-7 w-12 rounded-md border border-[#e6e8ec] bg-white px-1.5 text-[9px] text-[#514a68]"/>days</label>{Object.prototype.hasOwnProperty.call(followupDelayDaysByCreator, creatorId) && <button type="button" disabled={confirmSend} onClick={() => setFollowupDelayDaysByCreator((current) => { const next = { ...current }; delete next[creatorId]; return next })} className="shrink-0 text-[8px] font-bold text-[#71608f] hover:text-[#5e51a8]">Use default ({followupDelayDays}d)</button>}</div>}{enabled && <>{steps.map((step, index) => <div key={`${creatorId}-followup-${index}`} className="space-y-2 rounded-lg bg-[#faf9fc] p-2"><div className="flex items-center justify-between gap-2"><span className="text-[9px] font-bold uppercase tracking-wide text-[#82779e]">Follow-up {index + 1}</span>{steps.length > 1 && <button type="button" disabled={confirmSend} onClick={() => updateFollowupSteps(creatorId, (current) => current.filter((_, i) => i !== index))} className="text-[9px] font-semibold text-[#98a2b3] hover:text-red-500">Remove</button>}</div><select value={step.templateId} disabled={confirmSend} onChange={(event) => { const template = options.find((item) => item.id === event.target.value); updateFollowupSteps(creatorId, (current) => current.map((item, i) => i === index ? { templateId: template?.id || "", body: template?.body || "" } : item)) }} className="h-9 w-full rounded-lg border border-[#e6e8ec] bg-white px-3 text-[10px] text-[#514a68] focus:border-[#9985ca] focus:outline-none disabled:bg-[#f8f7fa]"><option value="">Write a follow-up or choose a saved template</option>{options.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select><details data-outreach-message-editor className="group"><summary className="cursor-pointer list-none text-[9px] font-bold text-[#71608f] marker:hidden">Review and edit this message <span className="text-[#a09aac]">· {step.templateId ? options.find((item) => item.id === step.templateId)?.name || "Saved template" : "Custom message"}</span></summary><div className="mt-2"><SimpleEmailEditor value={step.body} subject={`Follow-up ${index + 1}`} variableGroups={creatorEmailVariableGroupsFor(creatorId)} onChange={(nextBody) => updateFollowupSteps(creatorId, (current) => current.map((item, i) => i === index ? { ...item, body: nextBody } : item))}/></div></details></div>)}{steps.length < 3 && <button type="button" disabled={confirmSend} onClick={() => updateFollowupSteps(creatorId, (current) => [...current, { templateId: "", body: "" }])} className="text-[9px] font-bold text-[#5e51a8] hover:text-[#bf2d99]"><Plus size={11} className="mr-1 inline"/>Add follow-up</button>}</>}</article>})}</div> : <p className="rounded-lg bg-white p-3 text-[10px] text-[#898398]">Select creator accounts to configure their follow-ups.</p>}
            <p className="text-[9px] leading-4 text-[#898398]">Each creator’s default follow-up is preselected. Follow-ups stop automatically when the brand replies and remain subject to each creator account’s plan.</p>
          </div>}
        </section>
        <section className="overflow-hidden rounded-2xl border border-pink-100 bg-white">
          <div className="flex items-center justify-between gap-3 px-3.5 py-3"><div className="flex min-w-0 items-center gap-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-pink-100 bg-pink-50 text-[#bf2d99]"><Mail size={12}/></span><span><span className="block text-xs font-bold text-[#bf2d99]">Opened but no reply</span><span className="block text-[9px] text-[#898398]">Send a gentle reminder after an open</span></span></div><button type="button" disabled={confirmSend} onClick={() => openedNoReplyEnabled ? setOpenedNoReplyEnabled(false) : enableOpenedNoReplyForSelectedCreators()} aria-pressed={openedNoReplyEnabled} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${openedNoReplyEnabled ? "bg-gradient-to-br from-pink-500 to-[#bf2d99]" : "bg-gray-300"}`}><span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${openedNoReplyEnabled ? "translate-x-5" : "translate-x-0.5"}`}/></button></div>
          {openedNoReplyEnabled && <div className="space-y-3 border-t border-pink-100 bg-gradient-to-br from-pink-50/60 to-violet-50/30 p-3"><div className="flex flex-wrap items-center gap-2 text-[10px] text-[#2f2b54]"><span>Wait</span><input type="number" min={0} max={14} value={openedNoReplyDelayDays} disabled={confirmSend} onChange={(event) => setOpenedNoReplyDelayDays(Math.max(0, Math.min(14, Number(event.target.value) || 0)))} className="h-8 w-14 rounded-lg border border-pink-200 bg-white px-2 text-xs focus:border-[#bf2d99]/40 focus:outline-none disabled:bg-[#f8f7fa]"/><span>days after open</span></div>{creatorIds.length ? <div className="space-y-2">{creatorIds.map((creatorId) => { const creator = creators.find((item) => item.id === creatorId); const draft = getOpenedDraft(creatorId); const enabled = isOpenedNoReplyEnabledFor(creatorId); const options = savedTalentTemplates.filter((template) => template.type === "opened_noreply" && templateAvailableForCreator(template, creatorId)); return <article key={creatorId} className="space-y-2 rounded-xl border border-pink-100 bg-white p-2.5"><div className="flex items-center justify-between gap-3"><h4 className="min-w-0 truncate text-[10px] font-extrabold text-[#514a68]">{creator?.name || "Creator"}</h4><button type="button" disabled={confirmSend} onClick={() => setOpenedNoReplyCreatorEnabled((current) => ({ ...current, [creatorId]: !enabled }))} aria-pressed={enabled} aria-label={`${enabled ? "Disable" : "Enable"} opened-no-reply reminder for ${creator?.name || "creator"}`} className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${enabled ? "bg-gradient-to-br from-pink-500 to-[#bf2d99]" : "bg-gray-300"}`}><span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition ${enabled ? "translate-x-4" : "translate-x-0.5"}`}/></button></div>{enabled && <><select value={draft.templateId} disabled={confirmSend || sending} onChange={(event) => { const template = options.find((item) => item.id === event.target.value); setCreatorOpenedDrafts((current) => ({ ...current, [creatorId]: { templateId: template?.id || "", body: template?.body || "" } })) }} className="h-9 w-full rounded-lg border border-pink-100 bg-white px-3 text-[10px] text-[#514a68] focus:border-[#bf2d99]/50 focus:outline-none disabled:bg-[#f8f7fa]"><option value="">Write a reminder or choose a saved template</option>{options.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select><details data-outreach-message-editor className="group"><summary className="cursor-pointer list-none text-[9px] font-bold text-[#71608f] marker:hidden">Review and edit this message <span className="text-[#a09aac]">· {draft.templateId ? options.find((item) => item.id === draft.templateId)?.name || "Saved template" : "Custom message"}</span></summary><div className="mt-2"><SimpleEmailEditor value={draft.body} subject="Opened but no reply" variableGroups={creatorEmailVariableGroupsFor(creatorId)} onChange={(body) => setCreatorOpenedDrafts((current) => ({ ...current, [creatorId]: { ...getOpenedDraft(creatorId), ...current[creatorId], body } }))}/></div></details></>}</article>})}</div> : <p className="rounded-lg bg-white p-3 text-[10px] text-[#898398]">Select creator accounts to configure their reminders.</p>}<p className="text-[9px] leading-4 text-[#898398]">Sent only when the recipient opens the email and does not reply; each creator can enable or disable this reminder independently.</p></div>}
        </section>
        </div>
      {historyOpen && <div className="absolute inset-0 z-50" onMouseDown={(event) => { if (event.target === event.currentTarget) setHistoryOpen(false) }}>
          <div className="absolute inset-0 bg-[#211d36]/10" onMouseDown={() => setHistoryOpen(false)} />
          <div className="absolute inset-y-0 right-0 w-[min(360px,100%)] overflow-hidden rounded-l-2xl border-l border-[#e8e1f0] bg-white shadow-2xl">
            <TalentBrandEmailHistoryPanel brandId={brand._id} collapsed={false} onToggleCollapsed={() => setHistoryOpen(false)} />
          </div>
        </div>}
      </div>
    </>}
    <footer className="flex shrink-0 justify-end gap-2 border-t border-[#eeeaf3] px-5 py-4 sm:px-6"><button type="button" onClick={() => confirmSend ? setConfirmSend(false) : onClose()} disabled={sending} className="h-9 rounded-xl px-3 text-xs font-semibold text-[#817b90]">{sendReport || !confirmSend ? (sendReport ? "Close" : "Cancel") : "Back to edit"}</button>{!sendReport && (confirmSend ? <button type="button" onClick={() => void submitSend()} disabled={sending || !creatorIds.length || !selectedEmails.length} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white disabled:opacity-50">{sending ? <LoaderCircle size={13} className="animate-spin" /> : <Send size={13} />}{sending ? "Sending…" : `Confirm and send ${totalEmails}`}</button> : <button type="submit" disabled={sending || !creatorIds.length || !selectedEmails.length || !subject.trim() || !body.trim()} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white disabled:opacity-50"><Check size={13} />Review before sending</button>)}</footer>
  </form></div></Portal>
}
