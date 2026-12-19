import type { PlanFeatures } from "./api"
import type { CSSProperties } from "react"

export type CreatorProfileBannerId = "signature" | "sunset" | "ocean" | "blush" | "talent" | "talent-aurora" | "pro-ember" | "plus-prism" | "max-gold"
export type CreatorProfilePaidPlan = "pro" | "plus" | "max"

const PLAN_LABEL: Record<CreatorProfilePaidPlan, string> = { pro: "Pro", plus: "Plus", max: "Max" }

export const CREATOR_PROFILE_BANNERS: Array<{
  id: CreatorProfileBannerId
  name: string
  description: string
  gradient: string
  requiredPlan?: CreatorProfilePaidPlan
}> = [
  {
    id: "signature",
    name: "WeCollably™ Signature",
    description: "The classic WeCollably™ gradient framed by fine orbit lines.",
    gradient: "bg-gradient-to-r from-[#2f2b54] via-[#655393] to-[#bf2d99]",
  },
  {
    id: "sunset",
    name: "Sunset",
    description: "A glowing sun over layered, sculpted dusk hills.",
    gradient: "bg-gradient-to-r from-[#7b355f] via-[#d66d70] to-[#f2b65d]",
  },
  {
    id: "ocean",
    name: "Ocean",
    description: "Flowing wave contours in a calm deep blue and teal sea.",
    gradient: "bg-gradient-to-r from-[#183b5b] via-[#287a91] to-[#62b6a5]",
  },
  {
    id: "blush",
    name: "Blush",
    description: "A delicate petal emblem surrounded by soft concentric lines.",
    gradient: "bg-gradient-to-r from-[#674267] via-[#bc719d] to-[#e9a9bd]",
  },
  {
    id: "talent",
    name: "Talent Spotlight",
    description: "A signature spotlight for creators represented by a WeCollab Talent manager.",
    gradient: "bg-gradient-to-r from-[#27234f] via-[#7650a8] to-[#d85c9e]",
  },
  {
    id: "talent-aurora",
    name: "Talent Aurora",
    description: "Deep blue and luminous teal inspired by northern lights.",
    gradient: "bg-gradient-to-r from-[#102b48] via-[#176a7c] to-[#8ed8c9]",
  },
  {
    id: "pro-ember",
    name: "Pro Ember",
    description: "Sharp ember facets create a bold, architectural silhouette.",
    gradient: "bg-gradient-to-r from-[#332750] via-[#a84978] to-[#ed9b67]",
    requiredPlan: "pro",
  },
  {
    id: "plus-prism",
    name: "Plus Prism",
    description: "A faceted glass prism catches the light across violet and rose.",
    gradient: "bg-gradient-to-r from-[#25234f] via-[#7755c9] to-[#d65b9e]",
    requiredPlan: "plus",
  },
  {
    id: "max-gold",
    name: "Max Gold",
    description: "A celestial gold crest wrapped in elegant orbiting lines.",
    gradient: "bg-gradient-to-r from-[#211b35] via-[#80602d] to-[#e6bd68]",
    requiredPlan: "max",
  },
]

export function creatorProfileBannerPlanLabel(plan: CreatorProfilePaidPlan): string {
  return PLAN_LABEL[plan]
}

export function isTalentCreatorProfileBanner(bannerId: CreatorProfileBannerId): boolean {
  return bannerId === "talent" || bannerId.startsWith("talent-")
}

export function creatorProfileBannerMotionClass(bannerId: CreatorProfileBannerId): string {
  if (!isTalentCreatorProfileBanner(bannerId)) return ""
  const variant = bannerId === "talent" ? "spotlight" : bannerId.slice("talent-".length)
  return `talent-profile-banner talent-profile-banner--${variant}`
}

export function creatorProfileBannerMotionStyle(bannerId: CreatorProfileBannerId): CSSProperties | undefined {
  if (!isTalentCreatorProfileBanner(bannerId)) return undefined
  const phase = (durationMs: number, offsetMs = 0) => {
    const elapsed = ((Date.now() + offsetMs) % durationMs + durationMs) % durationMs
    return `${-(elapsed / 1000)}s`
  }
  return {
    "--talent-banner-sweep-delay": phase(6500),
    "--talent-spotlight-shot-one-delay": phase(7200),
    "--talent-spotlight-shot-two-delay": phase(8300, 1000),
    "--talent-spotlight-shot-three-delay": phase(9700, 2100),
    "--talent-spotlight-shot-four-delay": phase(11200, 3200),
    "--talent-spotlight-shot-five-delay": phase(7800, 4300),
    "--talent-spotlight-shot-six-delay": phase(8900, 5400),
    "--talent-spotlight-shot-seven-delay": phase(10300, 6500),
    "--talent-spotlight-shot-eight-delay": phase(12100, 7600),
  } as CSSProperties
}

export function hasCreatorProfileBannerAccess(bannerId: CreatorProfileBannerId, features?: PlanFeatures | null, talentAccess = false): boolean {
  const banner = CREATOR_PROFILE_BANNERS.find((option) => option.id === bannerId)
  if (banner && isTalentCreatorProfileBanner(banner.id)) return talentAccess
  if (!banner?.requiredPlan) return Boolean(banner)
  return features?.profileBannerThemes?.includes(bannerId) === true
}

export function resolveCreatorProfileBanner(value: unknown, features?: PlanFeatures | null, trustSerializedValue = false, talentAccess = false): CreatorProfileBannerId {
  const normalizedValue = value === "talent-evergreen" || value === "talent-sapphire" ? "talent" : value
  const theme = CREATOR_PROFILE_BANNERS.find((option) => option.id === normalizedValue)
  if (!theme) return "signature"
  if (isTalentCreatorProfileBanner(theme.id) && !trustSerializedValue && !talentAccess) return "signature"
  if (theme.requiredPlan && !trustSerializedValue && !hasCreatorProfileBannerAccess(theme.id, features)) return "signature"
  return theme.id
}

export function isCreatorProfileBannerId(value: unknown): value is CreatorProfileBannerId {
  return CREATOR_PROFILE_BANNERS.some((option) => option.id === value)
}
