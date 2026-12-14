import { useState } from "react"
import { Mail, ArrowUpRight, Users, Crown, Inbox, Megaphone } from "lucide-react"
import { toPublicUrl, type Brand as ApiBrand } from "../lib/api"
import { getBrandReplyRate } from "../lib/brandStats"
import PopularBadge from "./PopularBadge"
import WeCollabVerifiedBadge from "./WeCollabVerifiedBadge"

type Props = {
  brand: ApiBrand
  onReadMore: () => void
  onContact: () => void
  firstPitchTarget?: boolean
  // Threshold de score pra mostrar o badge "Popular" — vem do response do listBrands.
  popularThreshold?: number
}

function getContactCounts(brand: ApiBrand): { total: number; pro: number } {
  if (!Array.isArray(brand.emailList)) return { total: 0, pro: 0 }
  const list = brand.emailList
  if (list.length === 0) return { total: 0, pro: 0 }
  // emailList vem como string[] em legacy ou BrandEmail[] no schema atual
  const proCount = list.filter((e: any) => typeof e === "object" && e?.pro === true).length
  return { total: list.length, pro: proCount }
}

export default function BrandPreview({ brand, onReadMore, onContact, popularThreshold, firstPitchTarget }: Props) {
  const [imgError, setImgError] = useState(false)
  const cardImage = brand.bannerUrl || brand.imageUrl
  const hasImage = !!cardImage && !imgError
  const tags = Array.isArray(brand.tags) ? brand.tags.filter(t => t && t.trim() !== "") : []

  return (
    <div
      onClick={onReadMore}
      data-first-pitch-brand-card={firstPitchTarget ? "true" : undefined}
      className="group relative flex flex-col overflow-hidden rounded-[24px] border border-[#e6e8ec] bg-white cursor-pointer h-[420px]"
    >
      {/* Fixed hero height keeps every brand banner aligned regardless of footer content. */}
      <div className="relative h-[250px] shrink-0 overflow-hidden bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1]">
        {hasImage ? (
          <img
            src={toPublicUrl(cardImage)}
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

        {isPopular(brand, popularThreshold) && (
          <div className="absolute left-3 top-3 z-10">
            <PopularBadge variant="overlay" />
          </div>
        )}

        {/* Arrow indicator no hover (top-right) */}
        <div className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/15 backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
          <ArrowUpRight size={16} className="text-white" strokeWidth={2.5} />
        </div>

        {/* Conteúdo sobreposto no bottom da imagem */}
        <div className="absolute bottom-0 left-0 right-0 p-5 text-white">
          <div className="flex min-w-0 items-center gap-2">
            {brand.isWeCollabBusinessBrand && (
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-white/80 bg-white/95 shadow-sm" title="Official WeCollab Business brand">
                <WeCollabVerifiedBadge iconOnly size={15} title="Official WeCollab Business brand" />
              </span>
            )}
            <h2 className="min-w-0 truncate text-xl font-bold tracking-tight drop-shadow-sm">{brand.name}</h2>
          </div>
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

      {/* FOOTER — descrição compacta + stats + CTA */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        <p
          className="min-h-[32px] text-xs text-[#64748b]"
          style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
        >
          {brand.description}
        </p>

        {/* Reserve a consistent two-line stats area; official status is shown by the seal beside the name. */}
        <BrandStatsRow brand={brand} />

        <button
          onClick={(e) => { e.stopPropagation(); onContact() }}
          data-tour="brand-contact-btn"
          data-first-pitch-contact={firstPitchTarget ? "true" : undefined}
          className="group/cta mt-auto flex h-[40px] shrink-0 items-center justify-center gap-2 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-sm font-bold text-white transition-opacity hover:opacity-90"
        >
          <Mail size={16} />
          Contact
          <span className="inline-block transition-transform duration-200 group-hover/cta:translate-x-1">→</span>
        </button>
      </div>
    </div>
  )
}

/** Helper: brand está no top 10% (score >= threshold). */
function isPopular(brand: ApiBrand, threshold?: number): boolean {
  if (threshold === undefined || !Number.isFinite(threshold)) return false
  return (brand.stats?.score || 0) >= threshold
}

/**
 * Reply rate + contacts occupy a consistent area below each brand banner.
 * Official status is conveyed by the shared verification seal near the brand name.
 */
function BrandStatsRow({ brand }: { brand: ApiBrand }) {
  const replyRate = getBrandReplyRate(brand.stats)
  const { total: contactCount, pro: proCount } = getContactCounts(brand)
  const campaignCount = Math.max(0, Number(brand.openCampaignCount || 0))

  if (replyRate === null && contactCount === 0 && campaignCount === 0) return <div className="min-h-8" aria-hidden="true" />

  const rateColor = replyRate === null
    ? "text-[#98a2b3]"
    : replyRate >= 30
      ? "text-emerald-600"
      : replyRate >= 10
        ? "text-amber-600"
        : "text-[#64748b]"

  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold text-[#64748b]">
      {replyRate !== null && (
        <span className={`inline-flex whitespace-nowrap items-center gap-1 ${rateColor}`}>
          <Inbox size={11} /> {replyRate}% reply rate
        </span>
      )}
      {replyRate !== null && contactCount > 0 && (
        <span className="text-[#cbd5e1]">·</span>
      )}
      {contactCount > 0 && (
        <span className="inline-flex whitespace-nowrap items-center gap-1">
          <Users size={11} /> {contactCount} contact{contactCount === 1 ? "" : "s"}
          {proCount > 0 && (
            <>
              <span className="text-[#cbd5e1] ml-0.5">·</span>
              <Crown size={10} className="text-amber-500" />
              <span className="text-amber-700">{proCount} PRO</span>
            </>
          )}
        </span>
      )}
      {campaignCount > 0 && (
        <>
          {(replyRate !== null || contactCount > 0) && <span className="text-[#cbd5e1]">·</span>}
          <span className="inline-flex whitespace-nowrap items-center gap-1 text-[#5e51a8]">
            <Megaphone size={11} /> {campaignCount} open campaign{campaignCount === 1 ? "" : "s"}
          </span>
        </>
      )}
    </div>
  )
}
