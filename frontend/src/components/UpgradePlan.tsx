import { useEffect, useState } from "react"
import { Crown, Check, Sparkles, ArrowRight, X } from "lucide-react"
import { createCheckoutSession, planLabel, type PlanName } from "../lib/api"
import Portal from "./Portal"
import Toast from "./Toast"
import { usePlanCatalog } from "../hooks/usePlanCatalog"
import { formatPlanPrice, getPlanHighlights } from "../lib/planPresentation"

type PaidTier = "pro" | "plus" | "max"

type Props = {
  open: boolean
  onClose: () => void
  user?: {
    plan?: PlanName
    monthEmailsSent?: number
    emailsPerMonthLimit?: number
    templates?: string
  }
  /** Subtítulo opcional (ex.: "PRO contacts are locked on your plan"). */
  reason?: string
  /** Plano sugerido inicialmente (default: "pro"). */
  defaultPlan?: PaidTier
}

export default function UpgradePlan({
  open, onClose, user, reason, defaultPlan = "plus",
}: Props) {
  const [picked, setPicked] = useState<PaidTier>(defaultPlan)
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)
  const { catalog, error: catalogError } = usePlanCatalog({ enabled: open })

  // Reset pick quando abre (e respeita defaultPlan se mudou)
  useEffect(() => {
    if (open) setPicked(defaultPlan)
  }, [open, defaultPlan])

  if (!open) return null

  // Esconde o tier atual do usuário (não faz sentido "upgradar" pro mesmo).
  // Mostra todos os outros pagos.
  const currentPlan = user?.plan || "free"
  const visibleTiers = catalog
    ? (["pro", "plus", "max"] as PaidTier[]).filter((key) => key !== currentPlan).map((key) => ({
        key,
        label: catalog.plans[key].name,
        price: formatPlanPrice(catalog.plans[key]),
        tagline: catalog.plans[key].tagline,
        highlight: key === "plus",
        features: getPlanHighlights(key, catalog.plans[key]).map((feature) => feature.label),
      }))
    : []

  async function handleCheckout() {
    try {
      setLoading(true)
      await createCheckoutSession(picked)
      // Redirect acontece dentro da função (window.location)
    } catch (e: any) {
      setToast({ type: "error", message: e?.message || "Failed to start checkout" })
      setLoading(false)
    }
  }

  const pickedTier = visibleTiers.find((t) => t.key === picked) || visibleTiers[0]

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-4xl max-h-[95dvh] sm:max-h-[90vh] flex flex-col rounded-3xl bg-white shadow-2xl overflow-hidden"
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header — fixo no topo */}
          <div className="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 sm:py-5 border-b border-[#f0f2f6] shrink-0">
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-lg font-bold text-[#2f2b54] flex items-center gap-2">
                <Crown size={18} className="text-[#bf2d99] shrink-0" /> Pick your plan
              </h2>
              <p className="mt-1 text-xs text-[#64748b] leading-snug">
                {reason || `You're currently on ${planLabel(currentPlan)}. Upgrade for more email capacity, tools, and features.`}
              </p>
            </div>
            <button onClick={onClose} className="text-[#98a2b3] hover:text-[#2f2b54] shrink-0">
              <X size={18} />
            </button>
          </div>

          {/* Cards grid — scrollable no mobile */}
          <div className={`grid gap-4 p-5 sm:p-6 overflow-y-auto flex-1 ${visibleTiers.length === 1 ? "" : visibleTiers.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
            {!catalog && <p className="col-span-full py-10 text-center text-sm text-[#64748b]">{catalogError ? "Plan details are temporarily unavailable." : "Loading current plan details…"}</p>}
            {visibleTiers.map((t) => {
              const isPicked = t.key === picked
              const isHighlight = t.highlight
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setPicked(t.key)}
                  className={`relative text-left rounded-2xl border-2 p-4 transition flex flex-col ${
                    isPicked
                      ? "border-[#5e51a8] bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] shadow-lg shadow-fuchsia-500/10"
                      : "border-[#e6e8ec] bg-white hover:border-[#5e51a8]/40 hover:shadow-md"
                  }`}
                >
                  {isPicked && (
                    <div className="absolute top-3 right-3 w-6 h-6 rounded-full bg-[#5e51a8] text-white flex items-center justify-center shadow-sm">
                      <Check size={12} strokeWidth={3} />
                    </div>
                  )}
                  {isHighlight && !isPicked && (
                    <div className="absolute -top-2 left-1/2 -translate-x-1/2 text-[9px] font-bold rounded-full px-2 py-0.5 bg-gradient-to-r from-amber-300 to-pink-400 text-[#2f2b54] inline-flex items-center gap-1 uppercase tracking-wider shadow-sm whitespace-nowrap">
                      <Crown size={9} /> Most popular
                    </div>
                  )}

                  <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">{t.label}</div>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="text-2xl font-bold text-[#2f2b54]">{t.price}</span>
                    <span className="text-[10px] font-semibold text-[#98a2b3]">/ month</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#64748b]">{t.tagline}</p>

                  <ul className="mt-3 flex flex-col gap-1.5 text-[11px]">
                    {t.features.map((f, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className={`h-3.5 w-3.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                          isPicked
                            ? "bg-[#5e51a8] text-white"
                            : "bg-emerald-100 text-emerald-700"
                        }`}>
                          <Check size={9} strokeWidth={3} />
                        </span>
                        <span className="text-[#2f2b54]">{f}</span>
                      </li>
                    ))}
                  </ul>
                </button>
              )
            })}
          </div>

          {/* Footer com CTA — fixo no fundo, stackeia no mobile */}
          <div className="border-t border-[#f0f2f6] px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-[#fafbfc] shrink-0">
            <div className="text-[11px] text-[#64748b]">
              {pickedTier ? <>
              <span>Going with</span>{" "}
              <strong className="text-[#2f2b54]">{pickedTier.label}</strong>{" "}
              <span className="text-[#98a2b3]">· {pickedTier.price}/month · cancel anytime</span>
              </> : <span>Plan details unavailable.</span>}
            </div>
            <div className="flex items-center gap-2 sm:shrink-0">
              <button
                onClick={onClose}
                className="text-xs font-bold text-[#64748b] hover:text-[#2f2b54] px-3 py-2 shrink-0"
              >
                Maybe later
              </button>
              <button
                onClick={handleCheckout}
                disabled={loading || !pickedTier}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-4 sm:px-5 py-2.5 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60 shadow-sm transition whitespace-nowrap"
              >
                {pickedTier?.key === "max" ? <Sparkles size={14} /> : <Crown size={14} />}
                {loading ? "Redirecting…" : pickedTier ? `Upgrade to ${pickedTier.label}` : "Unavailable"}
                {!loading && <ArrowRight size={14} />}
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
