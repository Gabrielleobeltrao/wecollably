import { useEffect, useRef, useState } from "react"
import BrandsFilter from "../components/BrandsFilter"
import Search from "../components/Search"
import BrandPreview from "../components/BrandPreview"
import BrandPopup from "../components/BrandPopup"
import { listBrands, type Brand, type ListBrandsResponse } from "../lib/api"

// simple debounce for search input
function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

// detect desktop (lg: 1024px)
function useIsDesktop(breakpoint = 1024) {
  const getMatch = () =>
    typeof window !== "undefined"
      ? window.matchMedia(`(min-width: ${breakpoint}px)`).matches
      : true // in SSR assume desktop to avoid flicker

  const [isDesktop, setIsDesktop] = useState<boolean>(getMatch)

  useEffect(() => {
    if (typeof window === "undefined") return
    const mq = window.matchMedia(`(min-width: ${breakpoint}px)`)
    const onChange = () => setIsDesktop(mq.matches)
    if (mq.addEventListener) mq.addEventListener("change", onChange)
    else mq.addListener(onChange)
    onChange()
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", onChange)
      else mq.removeListener(onChange)
    }
  }, [breakpoint])

  return isDesktop
}

export default function Brands() {
  // --- filters and pagination state ---
  const [q, setQ] = useState("")                         // search text
  const debouncedQ = useDebounced(q, 300)                // debounce to reduce API calls
  const [selectedTags, setSelectedTags] = useState<string[]>([]) // selected tags
  const [page, setPage] = useState(1)
  const [pageInput, setPageInput] = useState("1")

  // --- loaded data ---
  const [rows, setRows] = useState<Brand[]>([])
  const [totalPages, setTotalPages] = useState(1)
  const [err, setErr] = useState<string | null>(null)

  // --- popup selection ---
  const [selectedBrand, setSelectedBrand] = useState<Brand | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)

  const isDesktop = useIsDesktop()

  // Popup handlers
  function handleReadMore(brand: Brand) {
    setSelectedBrand(brand)
    setDetailsOpen(true)
    setContactOpen(false)
  }

  function handleContact(brand: Brand) {
    setSelectedBrand(brand)
    if (isDesktop) {
      // Desktop: keep details open and open contact side-by-side
      setDetailsOpen(true)
      setContactOpen(true)
    } else {
      // Mobile: close details and open only contact
      setDetailsOpen(false)
      setContactOpen(true)
    }
  }

  function closeDetails() {
    setDetailsOpen(false)
    if (!contactOpen) setSelectedBrand(null)
  }
  function closeContact() {
    setContactOpen(false)
    if (!detailsOpen) setSelectedBrand(null)
  }
  function closeAll() {
    setDetailsOpen(false)
    setContactOpen(false)
    setSelectedBrand(null)
  }

  // When filters (except page/limit) change, reset to page 1
  useEffect(() => { setPage(1) }, [debouncedQ, selectedTags])
  useEffect(() => { setPageInput(String(page)) }, [page])

  // Load API data whenever filters/pagination change
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const resp: ListBrandsResponse = await listBrands({
          q: debouncedQ,
          tags: selectedTags,
          page,
        })
        if (!alive) return
        setRows(resp.data)
        setTotalPages(resp.totalPages)
      } catch (e: any) {
        if (alive) setErr(e.message || "Failed to load brands")
      }
    })()
    return () => { alive = false }
  }, [debouncedQ, selectedTags, page])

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

  if (err) return <p className="p-6 text-red-500">{err}</p>

  return (
    <main className="flex h-full">
      {/* POPUP */}
      <BrandPopup
        brand={selectedBrand}
        detailsOpen={detailsOpen}
        contactOpen={contactOpen}
        onCloseDetails={closeDetails}
        onCloseContact={closeContact}
        onOpenContact={() => {
          // open contact from button inside DETAILS
          setContactOpen(true)
          if (!isDesktop) setDetailsOpen(false)
        }}
        onDismissAll={closeAll}
      />

      {/* LEFT COLUMN: tag filters */}
      <section className="w-1/5 mr-0 mt-10 flex-col min-h-0 min-w-40 gap-[30px] hidden md:flex">
        <h1 className="text-xl font-bold text-[#2f2b54]">Brands</h1>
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
      </section>

      <div className="bg-[#e6e8ec] h-full w-[6px] mx-10 hidden md:flex"></div>

      {/* CONTENT */}
      <section 
        className="flex flex-col w-full h-full mr-4 lg:mr-10 overflow-y-auto"
        ref={scrollRef}
      >
        <h1 className="text-xl font-bold mt-10 mb-5 flex md:hidden">Brands</h1>

        {/* search bar */}
        <div className="mt-0 md:mt-10 items-center flex flex-wrap gap-3">
          <Search value={q} onChange={setQ} />
        </div>

        {/* GRID */}
        <div className="grid gap-10 grid-cols-1 lg:grid-cols-2 mt-10">
          {rows.map(b => (
            <BrandPreview
              key={b._id}
              brand={b}
              onReadMore={() => handleReadMore(b)}
              onContact={() => handleContact(b)}
            />
          ))}
        </div>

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
