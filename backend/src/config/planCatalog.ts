/**
 * Canonical subscription plan catalog.
 *
 * The backend owns this policy and exposes the public fields through
 * GET /user/plans. Keep all authorization decisions derived from this file;
 * prices here are the existing public monthly prices and do not replace the
 * Stripe Price IDs used by checkout/webhooks.
 */
export const AI_CREDITS_TOKENS_PER_UNIT = 100

export const PLAN_CATALOG = {
  free: {
    name: "Free",
    positioning: "Explore",
    tagline: "Explore the essentials and start reaching brands.",
    monthlyPriceUsd: 0,
    limits: { templates: 2, emailsPerMonth: 15, aiCredits: 0 },
    profileBannerThemes: ["signature", "sunset", "ocean", "blush"],
    features: {
      brandDiscovery: true,
      standardContacts: true,
      proContacts: false,
      manualEmailSending: true,
      multiSend: true,
      inbox: true,
      richEmailEditor: true,
      internalInboxNoCreatorCredits: true,
      aiWriting: false,
      followups: false,
      openedNoReply: false,
      appNotifications: true,
      tierProfileBanner: false,
    },
  },
  pro: {
    name: "Pro",
    positioning: "Do It Yourself",
    tagline: "Run manual outreach with more room and premium contacts.",
    monthlyPriceUsd: 9.99,
    limits: { templates: 5, emailsPerMonth: 100, aiCredits: 0 },
    profileBannerThemes: ["signature", "sunset", "ocean", "blush", "pro-ember"],
    features: {
      brandDiscovery: true,
      standardContacts: true,
      proContacts: true,
      manualEmailSending: true,
      multiSend: true,
      inbox: true,
      richEmailEditor: true,
      internalInboxNoCreatorCredits: true,
      aiWriting: false,
      followups: false,
      openedNoReply: false,
      appNotifications: true,
      tierProfileBanner: true,
    },
  },
  plus: {
    name: "Plus",
    positioning: "AI Assisted",
    tagline: "Add AI writing and automated follow-ups to your workflow.",
    monthlyPriceUsd: 29.99,
    limits: { templates: 10, emailsPerMonth: 300, aiCredits: 100 },
    profileBannerThemes: ["signature", "sunset", "ocean", "blush", "pro-ember", "plus-prism"],
    features: {
      brandDiscovery: true,
      standardContacts: true,
      proContacts: true,
      manualEmailSending: true,
      multiSend: true,
      inbox: true,
      richEmailEditor: true,
      internalInboxNoCreatorCredits: true,
      aiWriting: true,
      followups: true,
      openedNoReply: true,
      appNotifications: true,
      tierProfileBanner: true,
    },
  },
  max: {
    name: "Max",
    positioning: "AI Managed",
    tagline: "Unlimited AI Manager and writing, with the highest monthly capacity.",
    monthlyPriceUsd: 59.99,
    // Max AI usage is unlimited to the subscriber. The platform still records
    // token usage and estimated provider cost for internal reporting.
    limits: { templates: 25, emailsPerMonth: 700, aiCredits: null },
    profileBannerThemes: ["signature", "sunset", "ocean", "blush", "pro-ember", "plus-prism", "max-gold"],
    features: {
      brandDiscovery: true,
      standardContacts: true,
      proContacts: true,
      manualEmailSending: true,
      multiSend: true,
      inbox: true,
      richEmailEditor: true,
      internalInboxNoCreatorCredits: true,
      aiWriting: true,
      followups: true,
      openedNoReply: true,
      appNotifications: true,
      tierProfileBanner: true,
    },
  },
} as const

export type PlanName = keyof typeof PLAN_CATALOG
export type PlanFeatureKey = keyof typeof PLAN_CATALOG.free.features

export const PLAN_LIMITS = Object.fromEntries(
  Object.entries(PLAN_CATALOG).map(([plan, definition]) => [plan, definition.limits]),
) as { [P in PlanName]: (typeof PLAN_CATALOG)[P]["limits"] }

export const PLAN_FEATURES = Object.fromEntries(
  Object.entries(PLAN_CATALOG).map(([plan, definition]) => [plan, definition.features]),
) as { [P in PlanName]: (typeof PLAN_CATALOG)[P]["features"] }

export const PLAN_TIER_ORDER: Record<PlanName, number> = {
  free: 0,
  pro: 1,
  plus: 2,
  max: 3,
}

export const PROFILE_BANNER_REQUIRED_PLANS = {
  "pro-ember": "pro",
  "plus-prism": "plus",
  "max-gold": "max",
} as const satisfies Record<string, PlanName>

export const PROFILE_BANNER_TALENT_THEMES = ["talent", "talent-aurora", "talent-sapphire", "talent-evergreen"] as const

export const PROFILE_BANNER_THEMES = [
  "signature", "sunset", "ocean", "blush", ...PROFILE_BANNER_TALENT_THEMES,
  ...Object.keys(PROFILE_BANNER_REQUIRED_PLANS),
] as const

export function isTalentProfileBannerTheme(theme: string): boolean {
  return (PROFILE_BANNER_TALENT_THEMES as readonly string[]).includes(theme)
}

export function normalizeTalentProfileBannerTheme(theme: string): string {
  return theme === "talent-sapphire" || theme === "talent-evergreen" ? "talent" : theme
}

export function normalizePlan(plan: string | null | undefined): PlanName {
  return plan && plan in PLAN_CATALOG ? plan as PlanName : "free"
}

export function planMeetsMinimum(plan: string | null | undefined, minimum: string | null | undefined): boolean {
  const current = PLAN_TIER_ORDER[normalizePlan(plan)]
  const required = minimum && minimum in PLAN_TIER_ORDER
    ? PLAN_TIER_ORDER[minimum as PlanName]
    : 0
  return current >= required
}

export function getMinimumPlanForProfileBanner(theme: string): PlanName | undefined {
  return PROFILE_BANNER_REQUIRED_PLANS[theme as keyof typeof PROFILE_BANNER_REQUIRED_PLANS]
}

export function getPlanFeatures(plan: string | null | undefined) {
  return PLAN_FEATURES[normalizePlan(plan)]
}

export function hasPlanFeature(plan: string | null | undefined, feature: PlanFeatureKey): boolean {
  return getPlanFeatures(plan)[feature] === true
}
