import { useState } from "react"
import { Crown } from "lucide-react"
import { createProCheckoutSession, type PlanName } from "../lib/api"
import Portal from "./Portal"
import Toast from "./Toast"

type Props = {
  open: boolean
  onClose: () => void
  user?: {
    plan?: PlanName
    monthEmailsSent?: number
    emailsPerMonthLimit?: number
    templates?: string
  }
  reason?: string
  ctaLabel?: string
}

export default function UpgradePlan({
  open,
  onClose,
  user,
  reason = "Unlock more power with Pro.",
  ctaLabel = "Upgrade to Pro",
}: Props) {
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  if (!open) return null

  const month = user?.monthEmailsSent ?? 0


  async function handleUpgrade() {
    try {
      setLoading(true)
      await createProCheckoutSession()
      // redireciona para a Stripe dentro da função
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to start checkout" })
      setLoading(false)
    }
  }

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-2xl bg-white shadow-xl"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="p-6">
            <h2 className="text-lg font-semibold">Go <span className="font-bold rounded-lg text-white gradient-brand px-2 py-1">Pro</span> to Keep Growing</h2>
            <p className="mt-2 text-sm text-gray-600">{reason}</p>

            <div className="mt-4 grid gap-3 rounded-xl bg-gray-50 p-4 text-sm">
              {typeof user?.emailsPerMonthLimit === "number" && (
                <div className="flex items-center justify-between">
                  <span>Monthly contacts</span>
                  <span className="font-medium">
                    {month}/300
                  </span>
                </div>
              )}
              <ul className="mt-2 list-disc pl-5 text-gray-700">
                <li>Reach up to 300 contacts/month</li>
                <li>1,000 AI credits/month for template generation</li>
                <li>Create up to 10 templates</li>
                <li>Unlock contacts with the <span className="font-bold rounded-lg text-white gradient-brand px-2 py-1">PRO</span> tag — direct PR &amp; marketing leads</li>
                <li>Fully automated follow-ups</li>
                <li className="text-xs text-gray-500 list-none mt-1">
                  Quotas renew on your billing date — pay once, get exactly one full cycle.
                </li>
              </ul>
              <div className="mt-4 border-t border-gray-200 pt-3 text-center">
                <span className="text-[#2f2b54] font-bold text-sm">
                  Upgrade for only $19.99/month
                </span>
              </div>
            </div>

            <div className="mt-6 flex gap-3">
              <button
                onClick={onClose}
                className="flex-1 rounded-xl border border-gray-300 px-4 py-2 text-gray-700 hover:bg-gray-100"
              >
                Maybe later
              </button>
              <button
                onClick={handleUpgrade}
                disabled={loading}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-4 py-2.5 font-bold text-white hover:opacity-90 disabled:opacity-60 shadow-sm"
              >
                <Crown size={14} /> {loading ? "Redirecting..." : ctaLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
      <Toast
        open={!!toast}
        type={toast?.type}
        message={toast?.message || ""}
        onClose={() => setToast(null)}
      />
    </Portal>
  )
}
