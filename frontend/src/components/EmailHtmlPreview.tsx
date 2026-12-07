import { useEffect, useState } from "react"
import { Eye, Monitor, Smartphone, X } from "lucide-react"
import Portal from "./Portal"
import { bindEmailHtmlLinkClicks, prepareEmailHtmlForExternalLinks } from "../lib/emailHtmlLinks"

type Props = {
  open: boolean
  onClose: () => void
  html: string
  subject?: string
  title?: string
}

export function plainTextToEmailHtml(text: string) {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;")

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:24px;background:#fff"><div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#2f2b54;white-space:pre-wrap;overflow-wrap:anywhere">${escaped}</div></body></html>`
}

export default function EmailHtmlPreview({ open, onClose, html, subject, title = "Email preview" }: Props) {
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop")

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const width = viewport === "mobile" ? 390 : 680
  const documentHtml = html.trim() || "<p style=\"font-family:Arial,sans-serif;color:#98a2b3;text-align:center;padding:48px 16px\">Your email body is empty.</p>"

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[2200] flex items-center justify-center bg-[#17152a]/55 p-0 backdrop-blur-sm sm:p-5"
        onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="flex h-full w-full max-w-5xl flex-col overflow-hidden bg-[#f6f7f9] shadow-2xl sm:h-[min(92vh,900px)] sm:rounded-3xl sm:border sm:border-white/70"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[#e6e8ec] bg-white px-4 py-3.5 sm:px-6">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f7f3ff] text-[#5e51a8]"><Eye size={16} /></span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-bold text-[#2f2b54]">{title}</h2>
              <p className="text-[10px] text-[#98a2b3]">Preview of the current email body</p>
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-full border border-[#e6e8ec] bg-[#fafbfc] p-1">
              <button
                type="button"
                onClick={() => setViewport("desktop")}
                aria-pressed={viewport === "desktop"}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold transition ${viewport === "desktop" ? "bg-white text-[#5e51a8] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"}`}
              ><Monitor size={13} /><span className="hidden sm:inline">Desktop</span></button>
              <button
                type="button"
                onClick={() => setViewport("mobile")}
                aria-pressed={viewport === "mobile"}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[10px] font-bold transition ${viewport === "mobile" ? "bg-white text-[#5e51a8] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"}`}
              ><Smartphone size={13} /><span className="hidden sm:inline">Mobile</span></button>
            </div>
            <button type="button" onClick={onClose} aria-label="Close preview" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#64748b] hover:bg-[#f0f2f6] hover:text-[#2f2b54]"><X size={17} /></button>
          </header>

          <div className="min-h-0 flex-1 overflow-auto px-3 py-4 sm:px-6 sm:py-6">
            <div className="mx-auto overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white shadow-sm transition-[width] duration-200" style={{ width, maxWidth: "100%" }}>
              {subject !== undefined && (
                <div className="border-b border-[#e6e8ec] bg-white px-4 py-3 sm:px-5">
                  <div className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">Subject</div>
                  <div className="mt-1 break-words text-xs font-semibold text-[#2f2b54]">{subject || "(no subject)"}</div>
                </div>
              )}
              <iframe
                title="Rendered email body"
                sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                srcDoc={prepareEmailHtmlForExternalLinks(documentHtml)}
                onLoad={(event) => bindEmailHtmlLinkClicks(event.currentTarget)}
                className="block h-[calc(100vh-150px)] min-h-[320px] max-h-[720px] w-full border-0 bg-white sm:h-[calc(92vh-190px)]"
              />
            </div>
            <p className="mx-auto mt-3 max-w-2xl text-center text-[10px] leading-relaxed text-[#98a2b3]">
              Email apps can render some fonts and CSS differently. This preview is isolated from the app and does not run scripts.
            </p>
          </div>
        </section>
      </div>
    </Portal>
  )
}
