import { useEffect, useRef, useState } from "react"
import BrandsFilter from "../components/BrandsFilter"
import Search from "../components/Search"
import BrandPreview from "../components/BrandPreview"
import BrandPopup from "../components/BrandPopup"
import { listBrands, type Brand, type ListBrandsResponse } from "../lib/api"

// debounce simples para o search
function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return v
}

// detecta desktop (lg: 1024px)
function useIsDesktop(breakpoint = 1024) {
  const getMatch = () =>
    typeof window !== "undefined"
      ? window.matchMedia(`(min-width: ${breakpoint}px)`).matches
      : true // em SSR assume desktop para evitar piscadas

  const [isDesktop, setIsDesktop] = useState<boolean>(getMatch)

  useEffect(() => {
    if (typeof window === "undefined") return
    const mq = window.matchMedia(`(min-width: ${breakpoint}px)`)
    const onChange = () => setIsDesktop(mq.matches)
    // suporte moderno e fallback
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
  // --- estado de filtros/paginação ---
  const [q, setQ] = useState("")                         // texto digitado
  const debouncedQ = useDebounced(q, 300)                // evita chamar API a cada tecla
  const [selectedTags, setSelectedTags] = useState<string[]>([]) // tags escolhidas
  const [page, setPage] = useState(1)

  // --- dados carregados ---
  const [rows, setRows] = useState<Brand[]>([])
  const [totalPages, setTotalPages] = useState(1)
  const [err, setErr] = useState<string | null>(null)

  // --- seleção do popup ---
  const [selectedBrand, setSelectedBrand] = useState<Brand | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)

  const isDesktop = useIsDesktop() // true a partir de md (>=768px)

  // Handlers popup
  function handleReadMore(brand: Brand) {
    setSelectedBrand(brand)
    setDetailsOpen(true)
    setContactOpen(false)
  }

  function handleContact(brand: Brand) {
    setSelectedBrand(brand)
    if (isDesktop) {
      // Desktop: mantém detalhes aberto e abre contato ao lado
      setDetailsOpen(true)
      setContactOpen(true)
    } else {
      // Mobile: fecha detalhes e abre só contato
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

  // Quando filtros (exceto page/limit) mudam, volta pra página 1
  useEffect(() => { setPage(1) }, [debouncedQ, selectedTags])

  // Carregar da API sempre que filtros/paginação mudarem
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
        if (alive) setErr(e.message || "Erro ao carregar")
      }
    })()
    return () => { alive = false }
  }, [debouncedQ, selectedTags, page])

  // ref para a div scrollável
  const scrollRef = useRef<HTMLDivElement>(null)

  // sempre que mudar de página, rola para o topo da div
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: 0, behavior: "auto" })
    const id = requestAnimationFrame(() => {
      el.scrollTo({ top: 0, behavior: "smooth" })
    })
    return () => cancelAnimationFrame(id)
  }, [page, rows.length]) // <- inclui rows.length

  const onPrev = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur() // evita auto-scroll pro botão focado
    setPage(p => Math.max(1, p - 1))
  }
  const onNext = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur()
    setPage(p => Math.min(totalPages, p + 1))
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
          // Abrir contato a partir do botão dentro de DETALHES
          setContactOpen(true)
          if (!isDesktop) setDetailsOpen(false) // mobile: fecha detalhes
        }}
        onDismissAll={closeAll}
      />

      {/* COLUNA ESQUERDA: filtro por tags */}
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

      {/* CONTEÚDO */}
      <section 
        className="flex flex-col w-full h-full mr-4 lg:mr-10 overflow-y-auto"
        ref={scrollRef}
      >
        <h1 className="text-xl font-bold mt-10 mb-5 flex md:hidden">Brands</h1>

        {/* busca por texto */}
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

        {/* paginação */}
        <div className="flex justify-center items-center gap-2 mt-6 mb-10">
          <button
            className="px-5 py-2 rounded-full border-2 border-[#2f2b54] text-[#2f2b54] bg-white hover:bg-[#f0f2f6] transition"
            disabled={page <= 1}
            onClick={onPrev}
          >Prev</button>

          <span className="px-2 text-[#0f172a]">Page {page} / {totalPages}</span>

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