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

/** Sales-page ordering that leads with creator outcomes and automation. */
export function getLandingPlanHighlights(planKey: PlanName, plan: PublicPlanDefinition): PlanHighlight[] {
  const outreach = `${plan.limits.emailsPerMonth} outreach emails / month`
  const templates = `${plan.limits.templates} saved pitch templates`
  const premiumContacts = { label: "Premium brand contacts", highlight: true }

  if (planKey === "max") return [
    { label: "Hub + opt-in AI Collab workflows", highlight: true },
    { label: "Brand discovery, inbox sorting, reply prep, offer review and follow-ups", highlight: true },
    { label: "Unlimited AI writing and Manager usage", highlight: true },
    premiumContacts,
    { label: outreach },
    { label: templates },
  ]

  if (planKey === "plus") return [
    { label: "AI-assisted pitch writing and editing", highlight: true },
    { label: "Automated follow-ups that stop when a brand replies", highlight: true },
    { label: `${plan.limits.aiCredits} AI writing credits / month`, highlight: true },
    premiumContacts,
    { label: outreach },
    { label: templates },
  ]

  if (planKey === "pro") return [
    premiumContacts,
    { label: "More room for hands-on outreach", highlight: true },
    { label: outreach },
    { label: templates },
    { label: "Brand search, sending and a shared inbox" },
  ]

  return [
    { label: "Start finding brands and building your pitch", highlight: true },
    { label: outreach },
    { label: templates },
    { label: "Brand search, manual sending and an organized inbox" },
  ]
}

export function getLandingPlanTagline(planKey: PlanName) {
  if (planKey === "max") return "Your AI creator team: Hub guidance and optional workflow automations."
  if (planKey === "plus") return "Add AI pitch writing and scheduled follow-ups to your outreach."
  if (planKey === "pro") return "More room to run hands-on outreach with premium contacts."
  return "Build your creator outreach process and start reaching brands."
}

export function formatPlanPrice(plan: PublicPlanDefinition) {
  return plan.monthlyPriceUsd === 0 ? "$0" : `$${plan.monthlyPriceUsd.toFixed(2)}`
}
