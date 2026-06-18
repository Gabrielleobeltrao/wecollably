import { useState } from "react"
import { Crown, Sparkles, Check, ArrowRight, X, Award, Zap } from "lucide-react"
import Portal from "./Portal"
import { DriftingSpotlight, FloatingDots, FloatingSparkles } from "./PlanAnimations"
import { dismissPlanWelcome, type PendingPlanWelcome, type PlanName } from "../lib/api"

/**
 * Popup pós-upgrade. Cada tier tem tratamento visual distinto:
 *   Pro  — clean & welcoming (single lavender accent)
 *   Plus — vibrant (lavender→pink gradient + sparkle accents no ícone)
 *   Max  — premium (animated multi-color gradient, floating sparkles,
 *          gradient text title, feature items com cores-tipo confetti)
 */
type Props = {
  notice: PendingPlanWelcome
  onClose: () => void
}

/** Lista de perks por tier — cada item agora pode ter um destaque opcional. */
type Perk = { label: string; highlight?: boolean }
const PLAN_PERKS: Record<PlanName, { copy: string; perks: Perk[] }> = {
  free: { copy: "Get started with the essentials.", perks: [
    { label: "2 templates" },
    { label: "15 emails/month" },
    { label: "15 AI credits/month" },
  ] },
  pro: { copy: "More room to ship, more brands to reach.", perks: [
    { label: "5 templates", highlight: true },
    { label: "100 emails/month — 6× more than Free", highlight: true },
    { label: "30 AI credits/month" },
    { label: "Access to PRO brands directory" },
  ] },
  plus: { copy: "Where outreach starts compounding.", perks: [
    { label: "10 templates" },
    { label: "300 emails/month", highlight: true },
    { label: "100 AI credits/month", highlight: true },
    { label: "Automatic follow-ups (time-based)", highlight: true },
    { label: "Opened-but-no-reply nudges" },
  ] },
  max: { copy: "Everything we ship — no limits in your way.", perks: [
    { label: "25 templates" },
    { label: "700 emails/month", highlight: true },
    { label: "300 AI credits/month", highlight: true },
    { label: "Full Campaigns dashboard (sequences + analytics)", highlight: true },
    { label: "Priority on new features as we ship them", highlight: true },
  ] },
}

const PLAN_LABEL: Record<PlanName, string> = {
  free: "Free", pro: "Pro", plus: "Plus", max: "Max",
}

/** Theme config — varia tier a tier. */
type Theme = {
  heroBg: string                 // gradient/cor do hero
  heroExtra?: React.ReactNode    // overlay decorativo (sparkles, glow…)
  titleClass: string             // size/weight + cor (max usa gradient text)
  subtitleClass: string
  iconBg: string
  iconColor: string
  Icon: React.ComponentType<{ size: number }>
  perkChipBg: string             // bg do checkmark
  perkChipBorder: string
  perkChipFg: string
  perkHighlightBg?: string       // fundo do label se highlight (max usa gradient)
  ctaBg: string                  // gradient do botão
  ribbonText?: string            // ribbon "★ TOP TIER" no Max
}

function getTheme(plan: PlanName): Theme {
  if (plan === "max") {
    return {
      heroBg: "bg-[linear-gradient(135deg,#2f2b54_0%,#5e51a8_25%,#bf2d99_55%,#e87428_80%,#f3bf3f_100%)] bg-[length:200%_200%] animate-[plan-shimmer_5s_ease-in-out_infinite]",
      heroExtra: <FloatingSparkles />,
      titleClass: "text-3xl sm:text-4xl font-extrabold bg-gradient-to-r from-white via-amber-100 to-white bg-clip-text text-transparent drop-shadow-[0_2px_6px_rgba(0,0,0,0.25)]",
      subtitleClass: "text-sm text-white/90 leading-snug",
      iconBg: "bg-white/20 backdrop-blur-md ring-2 ring-white/30 shadow-[0_0_24px_rgba(255,255,255,0.4)]",
      iconColor: "text-white",
      Icon: Sparkles,
      perkChipBg: "bg-gradient-to-br from-amber-100 to-pink-100",
      perkChipBorder: "border-amber-300",
      perkChipFg: "text-[#bf2d99]",
      perkHighlightBg: "bg-gradient-to-r from-[#f7f3ff] via-pink-50 to-amber-50 border border-amber-200/60 rounded-xl px-2.5 py-1 font-semibold",
      ctaBg: "bg-[linear-gradient(135deg,#2f2b54,#bf2d99,#e87428)] hover:brightness-110",
      ribbonText: "★ TOP TIER",
    }
  }
  if (plan === "plus") {
    return {
      // Animated 4-color gradient — mais lento e mais "rico" que Pro, sem
      // chegar no nível shimmer rápido do Max. Adiciona profundidade visual.
      heroBg: "bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_30%,#bf2d99_70%,#e87428_100%)] bg-[length:180%_180%] animate-[plan-shimmer_8s_ease-in-out_infinite]",
      heroExtra: <FloatingDots />,
      titleClass: "text-2xl sm:text-3xl font-bold bg-gradient-to-r from-white via-pink-100 to-white bg-clip-text text-transparent",
      subtitleClass: "text-sm text-white/90 leading-snug",
      iconBg: "bg-white/20 backdrop-blur-md ring-2 ring-white/30",
      iconColor: "text-white",
      Icon: Award,
      perkChipBg: "bg-gradient-to-br from-pink-50 to-[#f7f3ff]",
      perkChipBorder: "border-pink-200",
      perkChipFg: "text-[#bf2d99]",
      perkHighlightBg: "bg-gradient-to-r from-[#f7f3ff] to-pink-50 rounded-lg px-2 py-0.5 font-semibold text-[#2f2b54] border border-pink-100",
      ctaBg: "bg-gradient-to-r from-[#5e51a8] via-[#bf2d99] to-[#5e51a8] bg-[length:200%_100%] hover:bg-[position:100%_0] transition-[background-position] duration-700",
      ribbonText: "★ MOST POPULAR",
    }
  }
  // Pro — gradient lavanda estático em 3 stops + spotlight drifting por cima
  // (luz semi-transparente que desliza diagonal). Movimento clean e visível,
  // bem distinto de Plus/Max sem partículas.
  return {
    heroBg: "bg-[linear-gradient(135deg,#2f2b54_0%,#5e51a8_50%,#8b6fc2_100%)]",
    heroExtra: <DriftingSpotlight />,
    titleClass: "text-2xl font-bold text-white",
    subtitleClass: "text-sm text-white/85 leading-snug",
    iconBg: "bg-white/15 backdrop-blur ring-1 ring-white/20",
    iconColor: "text-white",
    Icon: Crown,
    perkChipBg: "bg-emerald-50",
    perkChipBorder: "border-emerald-200",
    perkChipFg: "text-emerald-700",
    ctaBg: "bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] hover:opacity-90",
  }
}

export default function PlanWelcomePopup({ notice, onClose }: Props) {
  const [busy, setBusy] = useState(false)
  const target = notice.toPlan
  const theme = getTheme(target)
  const { Icon } = theme
  const data = PLAN_PERKS[target] || PLAN_PERKS.free

  async function handleDismiss() {
    if (busy) return
    setBusy(true)
    try { await dismissPlanWelcome() } catch { /* silent */ }
    finally { onClose() }
  }

  return (
    <Portal>
      {/* Keyframes (plan-shimmer, plan-drift, plan-float-up, plan-pulse-glow)
          vivem em index.css pra serem reusadas pela landing page também. */}
      <div
        className="fixed inset-0 z-[1100] bg-black/40 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
        onClick={(e) => { if (e.target === e.currentTarget && !busy) handleDismiss() }}
      >
        <div className="w-full max-w-md max-h-[95dvh] rounded-3xl bg-white shadow-2xl overflow-hidden flex flex-col">

          {/* ===== Hero ===== */}
          <div className={`relative px-6 pt-7 pb-6 text-center text-white overflow-hidden ${theme.heroBg}`}>
            {theme.heroExtra}
            {theme.ribbonText && (
              <div className="absolute top-3 left-3 text-[9px] font-extrabold tracking-[0.25em] bg-white/15 border border-white/30 rounded-full px-2.5 py-1 backdrop-blur">
                {theme.ribbonText}
              </div>
            )}
            <button
              type="button"
              onClick={handleDismiss}
              disabled={busy}
              className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white transition disabled:opacity-50 z-10"
              aria-label="Close"
            >
              <X size={18} />
            </button>
            <div className="relative flex flex-col items-center gap-2.5 z-0">
              <div
                className={`w-16 h-16 rounded-2xl flex items-center justify-center ${theme.iconBg} ${theme.iconColor}`}
                style={target === "max" ? { animation: "plan-pulse-glow 2.4s ease-in-out infinite" } : undefined}
              >
                <Icon size={30} />
              </div>
              <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/70 mt-1">
                Welcome to
              </div>
              <h2 className={theme.titleClass}>
                {PLAN_LABEL[target]} plan
              </h2>
              <p className={`${theme.subtitleClass} max-w-xs`}>
                {data.copy}
              </p>
            </div>
          </div>

          {/* ===== Features list ===== */}
          <div className="px-6 py-5 flex flex-col gap-3 overflow-y-auto">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#98a2b3] flex items-center gap-1.5">
              {target === "max"
                ? <><Zap size={11} className="text-[#bf2d99]" /> You just unlocked everything</>
                : <>You just unlocked</>}
            </div>
            <ul className="flex flex-col gap-2.5">
              {data.perks.map((perk, i) => {
                const isHighlight = perk.highlight && !!theme.perkHighlightBg
                return (
                  <li key={i} className="flex items-start gap-2.5">
                    <span className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${theme.perkChipBg} ${theme.perkChipBorder}`}>
                      <Check size={11} className={theme.perkChipFg} strokeWidth={3} />
                    </span>
                    <span className={`text-sm text-[#2f2b54] leading-snug ${isHighlight ? theme.perkHighlightBg : ""}`}>
                      {perk.label}
                    </span>
                  </li>
                )
              })}
            </ul>

            {notice.source === "admin" && (
              <p className="text-[11px] text-[#98a2b3] italic mt-1 leading-relaxed">
                This upgrade was granted by the WeCollably team.
              </p>
            )}
          </div>

          {/* ===== CTA ===== */}
          <div className="px-6 pb-6 pt-2">
            <button
              type="button"
              onClick={handleDismiss}
              disabled={busy}
              className={`w-full inline-flex items-center justify-center gap-2 h-11 rounded-full text-white text-sm font-bold transition disabled:opacity-50 ${theme.ctaBg}`}
            >
              {target === "max" ? "Let's make it count" : "Let's go"}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </Portal>
  )
}

/* Overlays movidos pra components/PlanAnimations.tsx (compartilhados com a LP) */
