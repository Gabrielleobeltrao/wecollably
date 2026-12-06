import { DriftingSpotlight, FloatingDots, FloatingSparkles } from "./PlanAnimations"
import type { CreatorProfileBannerId } from "../lib/creatorProfileThemes"

/** Adds the same plan-specific motion used on the pricing cards to creator banners. */
export default function CreatorTierBannerEffects({ theme }: { theme: CreatorProfileBannerId }) {
  const effect = theme === "plus-prism"
    ? <FloatingDots />
    : theme === "max-gold"
      ? <FloatingSparkles />
      : theme === "pro-ember"
        ? <DriftingSpotlight />
        : null

  if (!effect) return null
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[1]">{effect}</div>
}
