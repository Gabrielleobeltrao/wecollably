import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { AlertTriangle, HelpCircle } from "lucide-react"
import Portal from "./Portal"
import WeCollabVerifiedBadge from "./WeCollabVerifiedBadge"

type Props = {
  /** ISO string da última delivered event do Resend pra esse email. */
  lastDeliveredAt?: string | null
  /** ISO string do último bounce. Renderiza badge vermelho quando set. */
  bouncedAt?: string | null
  /** Razão do bounce (mostrada no tooltip — admin context). */
  bounceReason?: string | null
  /** Tamanho do badge em px (default 18). */
  size?: number
}

function fmtDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

function relativeDays(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const days = Math.floor(ms / 86_400_000)
  if (days < 1) return "today"
  if (days === 1) return "yesterday"
  if (days < 30) return `${days} days ago`
  if (days < 365) return `${Math.floor(days / 30)}mo ago`
  return `${Math.floor(days / 365)}y ago`
}

/**
 * Email delivery status: purple (delivery confirmed), gray (no event yet), red (bounced).
 * Hover (desktop) or tap (mobile) shows the latest delivery/bounce details.
 *
 * Popover é renderizado via Portal pra escapar de overflow:hidden de
 * containers ancestrais (modais, scroll containers, etc.).
 */
export default function EmailVerifiedBadge({
  lastDeliveredAt, bouncedAt, bounceReason, size = 18,
}: Props) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const triggerRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  // Recalcula posição do popover quando abre OU em scroll/resize (pra
  // acompanhar o trigger mesmo se a página rola com o popover aberto).
  useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    function place() {
      const t = triggerRef.current
      if (!t) return
      const rect = t.getBoundingClientRect()
      // Centraliza horizontalmente sob o trigger; clampa pra não sair da tela
      const POPOVER_W = 280
      const GAP = 8
      let left = rect.left + rect.width / 2 - POPOVER_W / 2
      left = Math.max(8, Math.min(window.innerWidth - POPOVER_W - 8, left))
      const top = rect.bottom + GAP
      setPos({ top, left })
    }
    place()
    window.addEventListener("scroll", place, true)  // capture pra pegar scroll de qualquer ancestral
    window.addEventListener("resize", place)
    return () => {
      window.removeEventListener("scroll", place, true)
      window.removeEventListener("resize", place)
    }
  }, [open])

  // Fecha popover ao clicar fora (mobile)
  useEffect(() => {
    if (!open) return
    function onDocClick(e: Event) {
      const target = e.target as Node
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) return
      setOpen(false)
    }
    document.addEventListener("mousedown", onDocClick)
    document.addEventListener("touchstart", onDocClick)
    return () => {
      document.removeEventListener("mousedown", onDocClick)
      document.removeEventListener("touchstart", onDocClick)
    }
  }, [open])

  // ===== Resolve estado: bounced > delivered > unknown =====
  let state: "bounced" | "verified" | "unknown"
  if (bouncedAt) state = "bounced"
  else if (lastDeliveredAt) state = "verified"
  else state = "unknown"

  const styles = {
    bounced: {
      wrap: "bg-red-100 text-red-600 ring-red-200 hover:bg-red-200",
      icon: <AlertTriangle size={size * 0.6} strokeWidth={2.5} />,
    },
    verified: {
      wrap: "bg-[#f4effb] text-[#5e51a8] ring-[#e9e3ff] hover:bg-[#ebe4f8]",
      icon: <WeCollabVerifiedBadge iconOnly size={size * 0.7} title="Delivery confirmed by Resend" />,
    },
    unknown: {
      wrap: "bg-[#f0f2f6] text-[#98a2b3] ring-[#e6e8ec] hover:bg-[#e6e8ec]",
      icon: <HelpCircle size={size * 0.6} strokeWidth={2.5} />,
    },
  }[state]

  // Conteúdo do popover
  let title: string
  let line: string
  if (state === "bounced") {
    title = "Bounce reported"
    line = bounceReason
      ? `${bounceReason} · ${fmtDate(bouncedAt!)}`
      : `Marked invalid ${relativeDays(bouncedAt!)} (${fmtDate(bouncedAt!)})`
  } else if (state === "verified") {
    title = "Delivery confirmed"
    line = `Resend marked it delivered ${relativeDays(lastDeliveredAt!)} (${fmtDate(lastDeliveredAt!)})`
  } else {
    title = "No delivery record yet"
    line = "No successful delivery is on file. This address is not marked invalid; its receiving server has not been confirmed yet."
  }

  const titleColor = state === "bounced" ? "text-red-600"
    : state === "verified" ? "text-[#5e51a8]"
    : "text-[#64748b]"

  return (
    <>
      {/* Trigger usa <span role="button"> em vez de <button> pra poder ser
          aninhado dentro de outro <button> (ex: pílula de email no BrandPopup).
          Nested <button> é HTML inválido — span+role evita isso. */}
      <span
        ref={triggerRef}
        role="button"
        tabIndex={0}
        aria-label={title}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); setOpen((p) => !p) }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.stopPropagation()
            e.preventDefault()
            setOpen((p) => !p)
          }
        }}
        className={`inline-flex items-center justify-center rounded-full ring-2 transition-all cursor-pointer select-none ${styles.wrap}`}
        style={{ width: size, height: size }}
      >
        {styles.icon}
      </span>

      {open && pos && (
        <Portal>
          <div
            ref={popoverRef}
            role="tooltip"
            // Mesma handler de hover do trigger pra evitar flicker quando
            // o cursor entra no popover (desktop).
            onMouseEnter={() => setOpen(true)}
            onMouseLeave={() => setOpen(false)}
            className="fixed z-[10000] w-[280px] rounded-xl border border-[#e6e8ec] bg-white px-3 py-2 shadow-2xl shadow-black/10"
            style={{ top: pos.top, left: pos.left }}
          >
            <div className={`text-[11px] font-bold mb-0.5 ${titleColor}`}>{title}</div>
            <div className="text-[11px] text-[#64748b] leading-relaxed">{line}</div>
            {state === "verified" && <div className="mt-1 text-[10px] leading-relaxed text-[#98a2b3]">This confirms the receiving mail server accepted the message; it does not confirm that it was opened.</div>}
          </div>
        </Portal>
      )}
    </>
  )
}
