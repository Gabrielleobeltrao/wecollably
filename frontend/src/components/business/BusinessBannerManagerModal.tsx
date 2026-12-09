import { useRef, type ChangeEvent, type RefObject } from "react"
import { Eye, ImagePlus, Loader2, X } from "lucide-react"
import Portal from "../Portal"
import { toPublicUrl } from "../../lib/api"

type Props = {
  businessName: string
  cardBannerUrl?: string
  cardFallbackUrl?: string
  profileBannerUrl?: string
  cardUploading: boolean
  profileUploading: boolean
  notice?: string
  error?: string
  onUploadCard: (file?: File) => void
  onUploadProfile: (file?: File) => void
  onClose: () => void
}

export default function BusinessBannerManagerModal({
  businessName,
  cardBannerUrl,
  cardFallbackUrl,
  profileBannerUrl,
  cardUploading,
  profileUploading,
  notice,
  error,
  onUploadCard,
  onUploadProfile,
  onClose,
}: Props) {
  const cardInput = useRef<HTMLInputElement>(null)
  const profileInput = useRef<HTMLInputElement>(null)

  function handleChange(event: ChangeEvent<HTMLInputElement>, upload: (file?: File) => void) {
    upload(event.target.files?.[0])
    event.currentTarget.value = ""
  }

  return <Portal>
    <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section role="dialog" aria-modal="true" aria-labelledby="business-banners-title" onMouseDown={(event) => event.stopPropagation()} className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-[24px] border border-[#e8e2f1] bg-white shadow-2xl">
        <header className="flex shrink-0 items-start gap-3 border-b border-[#eeeaf4] px-4 py-4 sm:px-6">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f3effb] text-[#6d5da2]"><ImagePlus size={18} /></span>
          <div className="min-w-0 flex-1">
            <h2 id="business-banners-title" className="text-sm font-extrabold text-[#302b4e]">Manage Business banners</h2>
            <p className="mt-1 text-[11px] leading-5 text-[#89839a]">Use one image for the Creator directory card and another for the expanded Business profile. Each preview shows how its image will be cropped.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close banner manager" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#77718b] transition hover:bg-[#f3f1f7]"><X size={18} /></button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {error && <div role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">{error}</div>}
          {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{notice}</div>}
          <div className="grid gap-4 lg:grid-cols-2">
            <BannerOption
              title="Directory card banner"
              description="The compact image creators see while browsing Business cards."
              businessName={businessName}
              imageUrl={cardBannerUrl || cardFallbackUrl}
              aspectClass="aspect-[1.44/1]"
              previewWidthClass="mx-auto w-[70%] sm:w-[62%] lg:w-[55%]"
              uploading={cardUploading}
              uploadsDisabled={cardUploading || profileUploading}
              inputRef={cardInput}
              onUpload={(event) => handleChange(event, onUploadCard)}
              buttonLabel={cardBannerUrl ? "Replace card banner" : "Upload card banner"}
              note={!cardBannerUrl && cardFallbackUrl ? "Currently previewing the expanded profile banner as a fallback." : undefined}
            />
            <BannerOption
              title="Expanded profile banner"
              description="The wider cover shown when a creator opens your Business profile."
              businessName={businessName}
              imageUrl={profileBannerUrl}
              aspectClass="aspect-[2.25/1]"
              previewWidthClass="w-full"
              uploading={profileUploading}
              uploadsDisabled={cardUploading || profileUploading}
              inputRef={profileInput}
              onUpload={(event) => handleChange(event, onUploadProfile)}
              buttonLabel={profileBannerUrl ? "Replace profile banner" : "Upload profile banner"}
            />
          </div>
          <p className="mt-4 rounded-2xl bg-[#faf8fd] px-4 py-3 text-[10px] leading-5 text-[#827b91]">Upload a PNG, JPG, WEBP or GIF up to 5 MB. You can replace either banner independently; updating one does not change the other.</p>
        </div>

        <footer className="flex shrink-0 justify-end border-t border-[#eeeaf4] px-4 py-3 sm:px-6">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center gap-2 rounded-full gradient-brand px-5 text-xs font-bold text-white">Done</button>
        </footer>
      </section>
    </div>
  </Portal>
}

function BannerOption({ title, description, businessName, imageUrl, aspectClass, previewWidthClass, uploading, uploadsDisabled, inputRef, onUpload, buttonLabel, note }: {
  title: string
  description: string
  businessName: string
  imageUrl?: string
  aspectClass: string
  previewWidthClass: string
  uploading: boolean
  uploadsDisabled: boolean
  inputRef: RefObject<HTMLInputElement | null>
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void
  buttonLabel: string
  note?: string
}) {
  return <section className="min-w-0 rounded-3xl border border-[#ece7f2] bg-[#fcfbfe] p-3.5 sm:p-4">
    <div className="mb-3 flex items-start gap-2"><Eye size={15} className="mt-0.5 shrink-0 text-[#7666a6]" /><div className="min-w-0"><h3 className="text-xs font-extrabold text-[#3b3655]">{title}</h3><p className="mt-1 text-[10px] leading-4 text-[#89839a]">{description}</p></div></div>
    <div className={`${previewWidthClass} ${aspectClass} relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#2f2b54] via-[#6f6aa1] to-[#bf2d99] shadow-inner`}>
      {imageUrl ? <img src={toPublicUrl(imageUrl)} alt={`${businessName} ${title.toLowerCase()} preview`} className="absolute inset-0 h-full w-full object-cover" /> : <div className="absolute inset-0 flex items-center justify-center text-white/45"><ImagePlus size={30} /></div>}
      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/5 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 truncate px-4 pb-3 text-sm font-extrabold text-white drop-shadow">{businessName || "Business name"}</div>
      {imageUrl && <span className="absolute right-2 top-2 rounded-full border border-white/40 bg-black/25 px-2 py-1 text-[8px] font-bold uppercase tracking-wide text-white backdrop-blur-sm">Preview</span>}
    </div>
    <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={uploadsDisabled} className="hidden" onChange={onUpload} />
    <button type="button" onClick={() => inputRef.current?.click()} disabled={uploadsDisabled} className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-full border border-[#ded6ed] bg-white px-4 text-[10px] font-bold text-[#655393] transition hover:bg-[#f7f4fc] disabled:cursor-not-allowed disabled:opacity-55">
      {uploading ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}{uploading ? "Uploading…" : buttonLabel}
    </button>
    {note && <p className="mt-2 text-[9px] leading-4 text-[#89839a]">{note}</p>}
  </section>
}
