import { useEffect, useState } from "react"
import { Eye, Loader2, X } from "lucide-react"
import BrandPopup from "../BrandPopup"
import BrandPreview from "../BrandPreview"
import Portal from "../Portal"
import { getBrand, listBrands, type Brand } from "../../lib/api"

type Props = { brand: Brand; onClose: () => void }

export default function BusinessBrandPreviewModal({ brand, onClose }: Props) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [contactOpen, setContactOpen] = useState(false)
  const [directoryBrand, setDirectoryBrand] = useState<Brand | null>(null)
  const [popularThreshold, setPopularThreshold] = useState<number | undefined>()
  const [loadingDirectoryData, setLoadingDirectoryData] = useState(true)
  const [directoryDataError, setDirectoryDataError] = useState(false)

  useEffect(() => {
    let active = true
    setLoadingDirectoryData(true)
    setDirectoryDataError(false)

    // Pull the latest directory stats at preview time so the reply rate and
    // popularity badge match what creators currently see for this brand.
    void Promise.allSettled([
      getBrand(brand._id, { globalLoading: false }),
      listBrands({ page: 1, limit: 1, globalLoading: false }),
    ]).then(([brandResult, listResult]) => {
      if (!active) return
      if (brandResult.status === "fulfilled") setDirectoryBrand(brandResult.value)
      else setDirectoryDataError(true)
      if (listResult.status === "fulfilled") setPopularThreshold(listResult.value.popularThreshold)
      else setDirectoryDataError(true)
    }).finally(() => {
      if (active) setLoadingDirectoryData(false)
    })

    return () => { active = false }
  }, [brand._id])

  function openDetails() {
    setContactOpen(false)
    setDetailsOpen(true)
  }

  function openContactFromCard() {
    // Mirrors the Creator flow when Contact is pressed directly on the card.
    setDetailsOpen(false)
    setContactOpen(true)
  }

  function closeNestedPreview() {
    setDetailsOpen(false)
    setContactOpen(false)
  }

  const currentPreviewBrand: Brand = {
    ...brand,
    // Profile edits are previewed immediately; only the activity metrics come
    // from the latest saved directory record.
    stats: directoryBrand?.stats ?? brand.stats,
  }
  const expandedDetailsOpen = detailsOpen && !contactOpen

  return <Portal>
      <div
        className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-5"
        onClick={onClose}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-label="Creator directory preview"
          onClick={(event) => event.stopPropagation()}
          className="relative flex h-[min(92dvh,56rem)] w-[min(96vw,72rem)] max-w-full flex-col overflow-hidden rounded-[24px] bg-white shadow-2xl"
        >
          <header className="flex shrink-0 items-start gap-3 border-b border-[#e6e8ec] px-5 py-4 sm:px-6">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f3effb] text-[#6f629f]"><Eye size={17} /></div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-extrabold text-[#302b4e]">Creator directory preview</h2>
              <p className="mt-1 text-xs leading-5 text-[#797389]">Select the card to open the same profile and contact preview creators see. Email sending is disabled here.</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close preview" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#77718b] transition hover:bg-[#f3f1f7]"><X size={18} /></button>
          </header>

          <div className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-white ${expandedDetailsOpen ? "p-0" : "px-4 py-5 sm:px-6 sm:py-6"}`}>
            <div className="w-full max-w-[360px] shrink-0">
              <p className="mb-3 text-center text-[10px] font-bold uppercase tracking-[.14em] text-[#89839a]">Directory card · select it to preview the full profile</p>
              {loadingDirectoryData ? (
                <div className="flex h-[420px] flex-col items-center justify-center gap-3 rounded-[24px] border border-[#e6e8ec] bg-[#faf9fc] text-[#746d84]">
                  <Loader2 size={20} className="animate-spin text-[#75679f]" />
                  <span className="text-xs font-semibold">Loading current directory information…</span>
                </div>
              ) : (
                <BrandPreview brand={currentPreviewBrand} onReadMore={openDetails} onContact={openContactFromCard} popularThreshold={popularThreshold} />
              )}
              {!loadingDirectoryData && directoryDataError && (
                <p role="status" className="mt-2 text-center text-[10px] font-medium text-amber-700">Some live directory information could not be refreshed.</p>
              )}
            </div>
            <BrandPopup
              brand={currentPreviewBrand}
              detailsOpen={detailsOpen}
              contactOpen={contactOpen}
              onCloseDetails={() => setDetailsOpen(false)}
              onCloseContact={() => setContactOpen(false)}
              onOpenContact={() => setContactOpen(true)}
              onDismissAll={closeNestedPreview}
              popularThreshold={popularThreshold}
              previewOnly
              containedPreview
            />
          </div>

          <footer className="shrink-0 border-t border-[#e6e8ec] px-5 py-3.5 text-center text-[11px] font-medium text-[#8b849a] sm:px-6">
            Preview only · no email can be sent from this window
          </footer>
        </section>
      </div>
    </Portal>
}
