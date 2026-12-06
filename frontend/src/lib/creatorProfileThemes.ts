import type { PlanFeatures } from "./api"

export type CreatorProfileBannerId = "signature" | "sunset" | "ocean" | "blush" | "pro-ember" | "plus-prism" | "max-gold"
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

export function hasCreatorProfileBannerAccess(bannerId: CreatorProfileBannerId, features?: PlanFeatures | null): boolean {
  const banner = CREATOR_PROFILE_BANNERS.find((option) => option.id === bannerId)
  if (!banner?.requiredPlan) return Boolean(banner)
  return features?.profileBannerThemes?.includes(bannerId) === true
}

export function resolveCreatorProfileBanner(value: unknown, features?: PlanFeatures | null, trustSerializedValue = false): CreatorProfileBannerId {
  const theme = CREATOR_PROFILE_BANNERS.find((option) => option.id === value)
  if (!theme) return "signature"
  if (theme.requiredPlan && !trustSerializedValue && !hasCreatorProfileBannerAccess(theme.id, features)) return "signature"
  return theme.id
}

export function isCreatorProfileBannerId(value: unknown): value is CreatorProfileBannerId {
  return CREATOR_PROFILE_BANNERS.some((option) => option.id === value)
}
