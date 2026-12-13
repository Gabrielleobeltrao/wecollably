import type { PlanName, PublicPlanDefinition } from "./api"

export type PlanHighlight = { label: string; premium?: boolean; highlight?: boolean }

/** Concise sales-card bullets derived from the backend-owned plan definition. */
export function getPlanHighlights(planKey: PlanName, plan: PublicPlanDefinition): PlanHighlight[] {
  const features = plan.features
  const highlights: PlanHighlight[] = [
    { label: `${plan.limits.emailsPerMonth} outreach emails / month`, highlight: true },
    { label: `${plan.limits.templates} saved email templates` },
    { label: features.proContacts ? "PRO contacts unlocked" : "Standard brand contacts", premium: features.proContacts },
    { label: "Brand discovery and search" },
    { label: "Manual email sending, inbox and rich editor" },
    { label: "Send to multiple contacts" },
  ]

  if (features.aiWriting) {
    highlights.push({
      label: plan.limits.aiCredits === null
        ? "Unlimited AI writing and Manager usage"
        : `${plan.limits.aiCredits} AI writing credits / month`,
      highlight: true,
    })
  }
  if (features.followups) {
    highlights.push({ label: "Automated follow-ups and opened-but-no-reply steps", highlight: true })
  }
  if (features.tierProfileBanner) {
    highlights.push({ label: `${planKey === "max" ? "Max" : plan.name} profile banner` })
  }
  return highlights
}

export function formatPlanPrice(plan: PublicPlanDefinition) {
  return plan.monthlyPriceUsd === 0 ? "$0" : `$${plan.monthlyPriceUsd.toFixed(2)}`
}
