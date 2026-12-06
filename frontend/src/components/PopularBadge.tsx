import { useEffect, useRef, useState } from "react"
import { Flame, X } from "lucide-react"

/**
 * Badge "Popular" + popover explicando os critérios. Padrão pra todas as
 * brands marcadas como populares — texto idêntico em todas.
 *
 * Triggers:
 *   - Desktop: hover (mouseEnter/Leave)
 *   - Mobile/touch: tap (onClick toggle)
 *   - Outside click fecha
 *
 * Variantes:
 *   - "overlay": pra colocar sobre imagem (card hero). Texto branco + glow.
 *   - "inline": pra contextos com fundo branco (popup de detalhes). Largo.
 */
export default function PopularBadge({
  variant = "inline",
}: {
  variant?: "overlay" | "inline"
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // Fecha quando clica fora
  useEffect(() => {
    if (!open) return
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", onDocClick)
    return () => document.removeEventListener("mousedown", onDocClick)
  }, [open])

  // Click no badge toggla — stopPropagation pra não abrir o card (no caso do
  // BrandPreview, o wrapper inteiro é clickable pra openDetails).
  function onClick(e: React.MouseEvent) {
    e.stopPropagation()
    setOpen(o => !o)
  }

  const badgeCls = variant === "overlay"
    ? "inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-white text-[10px] font-bold uppercase tracking-wider shadow-sm shadow-pink-500/30 cursor-pointer"
    : "inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-white text-xs font-bold uppercase tracking-wider shadow-sm shadow-pink-500/20 cursor-pointer"

  return (
    <div
      ref={ref}
      className="relative inline-block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={onClick}
        className={badgeCls}
        aria-label="What makes this brand popular"
      >
        <Flame size={variant === "overlay" ? 11 : 12} />
        {variant === "overlay" ? "Popular" : "Popular brand"}
      </button>

      {open && (
        <div
          // Popover absoluto abaixo do badge. min-w pra não espremer; max-w
          // pra não vazar do card no mobile estreito.
          className="absolute top-full left-0 mt-2 z-50 w-[260px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-[#e6e8ec] p-3.5 text-left"
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
        >
          {/* Botão de fechar no mobile (tap → tap fora também funciona, mas
              o X dá affordance explícita). */}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setOpen(false) }}
            aria-label="Close"
            className="absolute top-2 right-2 w-6 h-6 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#98a2b3]"
          >
            <X size={12} />
          </button>

          <div className="flex items-center gap-1.5 text-xs font-bold text-[#2f2b54] mb-1.5">
            <Flame size={12} className="text-pink-500" />
            What makes a brand popular
          </div>
          <p className="text-[11px] text-[#64748b] leading-relaxed mb-2">
            Top 10% of brands by engagement on WeCollably™. Score combines:
          </p>
          <ul className="flex flex-col gap-1 text-[11px] text-[#475569]">
            <li className="flex items-center gap-1.5">
              <span className="w-1 h-1 rounded-full bg-emerald-500 shrink-0" />
              <strong className="font-bold">Replies</strong> from the brand <span className="text-[#98a2b3]">(weight 2×)</span>
            </li>
            <li className="flex items-center gap-1.5">
              <span className="w-1 h-1 rounded-full bg-[#5e51a8] shrink-0" />
              <strong className="font-bold">Conversations</strong> started <span className="text-[#98a2b3]">(weight 0.5×)</span>
            </li>
            <li className="flex items-center gap-1.5">
              <span className="w-1 h-1 rounded-full bg-amber-500 shrink-0" />
              <strong className="font-bold">Opens</strong> on emails sent <span className="text-[#98a2b3]">(weight 0.3×)</span>
            </li>
          </ul>
          <p className="text-[10px] text-[#98a2b3] mt-2 italic">
            Replies weigh most — they prove the brand actually engages.
          </p>
        </div>
      )}
    </div>
  )
}
