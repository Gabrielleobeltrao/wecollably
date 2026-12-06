import { useState } from "react"
import Portal from "./Portal"
import InputText from "./InputText"
import { sendBrandSuggestion } from "../lib/api"

type Props = {
  open: boolean
  onClose: () => void
}

export default function SuggestBrandModal({ open, onClose }: Props) {
  const [brandName, setBrandName] = useState("")
  const [website, setWebsite] = useState("")
  const [contactEmail, setContactEmail] = useState("")
  const [notes, setNotes] = useState("")
  const [loading, setLoading] = useState(false)
  const [ok, setOk] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  if (!open) return null

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErr(null)
    setOk(false)

    if (brandName.trim().length < 2) {
      setErr("Please add a brand name.")
      return
    }

    try {
      setLoading(true)
      await sendBrandSuggestion({
        brandName: brandName.trim(),
        website: website.trim() || undefined,
        contactEmail: contactEmail.trim() || undefined,
        notes: notes.trim() || undefined,
      })
      setOk(true)
      setBrandName("")
      setWebsite("")
      setContactEmail("")
      setNotes("")
    } catch (e: any) {
      setErr(e?.message || "Failed to send")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-0 sm:p-4"
        onClick={onClose}
      >
        <div
          className="w-full h-full sm:h-auto max-w-lg sm:max-h-[90vh] flex flex-col rounded-none sm:rounded-2xl bg-white shadow-xl overflow-hidden"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header sticky */}
          <div className="shrink-0 px-6 pt-6 pb-3 border-b border-[#f0f2f6]">
            <h2 className="text-lg font-semibold text-[#2f2b54]">Suggest a brand</h2>
            <p className="mt-1 text-sm text-[#64748b]">
              Share a brand you want to see on WeCollably™.
            </p>
          </div>

          {/* Body scrollable */}
          <form onSubmit={onSubmit} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 flex flex-col gap-3">
              {err && <div className="text-sm text-red-600">{err}</div>}
              {ok && <div className="text-sm text-green-600">Suggestion sent!</div>}

              <InputText
                text="Brand name"
                placeholder="e.g. Rare Beauty"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                required
              />

              <InputText
                text="Website (optional)"
                placeholder="https://brand.com"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />

              <InputText
                text="Contact email (optional)"
                placeholder="pr@brand.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />

              <div className="flex flex-col gap-1">
                <h3 className="text-sm text-[#2f2b54]">Notes (optional)</h3>
                <textarea
                  className="w-full min-h-[120px] rounded-2xl border border-[#e6e8ec] bg-white p-3 text-sm text-[#0f172a] focus:outline-none"
                  placeholder="Why should we add this brand?"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            {/* Footer sticky */}
            <div className="shrink-0 px-6 py-4 border-t border-[#f0f2f6] flex gap-2 bg-white">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-gray-300 px-4 py-2 text-gray-700 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-xl bg-[#2f2b54] px-4 py-2 font-medium text-white hover:opacity-90 disabled:opacity-60"
              >
                {loading ? "Sending..." : "Send suggestion"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </Portal>
  )
}
