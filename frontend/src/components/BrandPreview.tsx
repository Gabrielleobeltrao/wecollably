import { useState } from "react"
import { Mail, ArrowUpRight } from "lucide-react"
import { toPublicUrl, type Brand as ApiBrand } from "../lib/api"

type Props = {
  brand: ApiBrand
  onReadMore: () => void
  onContact: () => void
}

export default function BrandPreview({ brand, onReadMore, onContact }: Props) {
  const [imgError, setImgError] = useState(false)
  const hasImage = !!brand.imageUrl && !imgError
  const tags = Array.isArray(brand.tags) ? brand.tags.filter(t => t && t.trim() !== "") : []

  return (
    <div
      onClick={onReadMore}
      className="group relative flex flex-col overflow-hidden rounded-[24px] border border-[#e6e8ec] bg-white cursor-pointer h-[420px]"
    >
      {/* HERO ~70% — imagem com gradient overlay */}
      <div className="relative flex-1 min-h-0 overflow-hidden bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]">
        {hasImage ? (
          <img
            src={toPublicUrl(brand.imageUrl)}
            loading="lazy"
            decoding="async"
            alt={brand.name}
            // absolute inset-0 + min-w/h-full garante que cobre o bloco mesmo quando
            // a imagem original é menor; object-cover faz o crop centralizado.
            className="absolute inset-0 w-full h-full min-w-full min-h-full object-cover object-center transition duration-500 group-hover:scale-105"
            onError={() => setImgError(true)}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-white/40 text-6xl font-bold tracking-tight">
              {brand.name.charAt(0)}
            </span>
          </div>
        )}

        {/* Gradient bottom-to-top pra legibilidade do texto sobreposto */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />

        {/* Arrow indicator no hover (top-right) */}
        <div className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/15 backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
          <ArrowUpRight size={16} className="text-white" strokeWidth={2.5} />
        </div>

        {/* Conteúdo sobreposto no bottom da imagem */}
        <div className="absolute bottom-0 left-0 right-0 p-5 text-white">
          <h2 className="text-xl font-bold tracking-tight drop-shadow-sm">{brand.name}</h2>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {tags.slice(0, 3).map(t => (
                <span
                  key={t}
                  className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white/15 backdrop-blur-sm border border-white/20"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* FOOTER — descrição compacta + CTA */}
      <div className="flex flex-col gap-3 p-4 shrink-0">
        <p
          className="text-xs text-[#64748b]"
          style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
        >
          {brand.description}
        </p>
        <button
          onClick={(e) => { e.stopPropagation(); onContact() }}
          data-tour="brand-contact-btn"
          className="group/cta flex items-center justify-center gap-2 bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white rounded-full h-[40px] text-sm font-bold hover:opacity-90 transition-opacity"
        >
          <Mail size={16} />
          Contact
          <span className="inline-block transition-transform duration-200 group-hover/cta:translate-x-1">→</span>
        </button>
      </div>
    </div>
  )
}
