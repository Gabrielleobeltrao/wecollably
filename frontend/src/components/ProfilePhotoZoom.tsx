import { useEffect, useState, type KeyboardEvent, type ReactEventHandler } from "react"
import { X } from "lucide-react"
import Portal from "./Portal"

export default function ProfilePhotoZoom({
  src,
  alt,
  className = "",
  onError,
}: {
  src: string
  alt: string
  className?: string
  onError?: ReactEventHandler<HTMLImageElement>
}) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open])

  function openFromKeyboard(event: KeyboardEvent<HTMLImageElement>) {
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    setOpen(true)
  }

  return <>
    <img
      src={src}
      alt={alt}
      role="button"
      tabIndex={0}
      aria-label={`View larger photo${alt ? ` of ${alt}` : ""}`}
      title="View larger photo"
      onClick={(event) => { event.stopPropagation(); setOpen(true) }}
      onKeyDown={openFromKeyboard}
      onError={onError}
      className={`cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b77bd] focus-visible:ring-offset-2 ${className}`}
    />
    {open && <Portal>
      <div
        className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm sm:p-8"
        role="dialog"
        aria-modal="true"
        aria-label="Profile photo preview"
        onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) setOpen(false) }}
      >
        <button
          type="button"
          aria-label="Close photo preview"
          onClick={(event) => { event.stopPropagation(); setOpen(false) }}
          className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white shadow-lg backdrop-blur transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X size={20} />
        </button>
        <img
          src={src}
          alt={alt}
          onClick={(event) => event.stopPropagation()}
          className="max-h-[88dvh] max-w-[94vw] rounded-2xl object-contain shadow-2xl sm:max-h-[86vh] sm:max-w-[min(92vw,1000px)]"
        />
      </div>
    </Portal>}
  </>
}
