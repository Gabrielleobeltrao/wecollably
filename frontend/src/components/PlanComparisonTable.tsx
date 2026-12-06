import { Check } from "lucide-react"
import { Fragment } from "react"
import type { PlanName, PublicPlanCatalog, PublicPlanDefinition } from "../lib/api"

const PLAN_KEYS: PlanName[] = ["free", "pro", "plus", "max"]

type FeatureKey = keyof PublicPlanDefinition["features"]
type Row =
  | { label: string; kind: "feature"; key: FeatureKey }
  | { label: string; kind: "standardContacts" | "premiumContacts" | "emailLimit" | "templateLimit" | "aiCredits" | "aiTokens" | "followupSteps" | "banner" }

const GROUPS: Array<{ title: string; rows: Row[] }> = [
  {
    title: "Discover and contact brands",
    rows: [
      { label: "Search and filter the brand directory", kind: "feature", key: "brandDiscovery" },
      { label: "Standard brand email addresses listed", kind: "standardContacts" },
      { label: "PRO brand email addresses listed", kind: "premiumContacts" },
      { label: "Manual email sending", kind: "feature", key: "manualEmailSending" },
      { label: "Outreach emails per month", kind: "emailLimit" },
      { label: "Send to multiple contacts", kind: "feature", key: "multiSend" },
    ],
  },
  {
    title: "Inbox and writing tools",
    rows: [
      { label: "Inbox, replies, drafts, search and categories", kind: "feature", key: "inbox" },
      { label: "Rich email editor and preview", kind: "feature", key: "richEmailEditor" },
      { label: "WeCollab inbox messages excluded from Creator email credits", kind: "feature", key: "internalInboxNoCreatorCredits" },
      { label: "Saved email templates", kind: "templateLimit" },
      { label: "Plan-specific profile banner", kind: "banner" },
    ],
  },
  {
    title: "AI and automation",
    rows: [
      { label: "AI-assisted email writing", kind: "feature", key: "aiWriting" },
      { label: "AI credits per month", kind: "aiCredits" },
      { label: "Approximate AI tokens per month", kind: "aiTokens" },
      { label: "Automated follow-ups", kind: "feature", key: "followups" },
      { label: "Follow-up steps per contact", kind: "followupSteps" },
      { label: "Opened-but-no-reply follow-up (ONR)", kind: "feature", key: "openedNoReply" },
    ],
  },
  {
    title: "Account",
    rows: [
      { label: "Optional installable app and push notifications", kind: "feature", key: "appNotifications" },
    ],
  },
]

function count(value: number) {
  return new Intl.NumberFormat("en-US").format(value)
}

function featureValue(available: boolean) {
  return available
    ? <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-50 text-emerald-700" aria-label="Included"><Check size={14} strokeWidth={3} /></span>
    : <span className="text-[#a6a1b2]" aria-label="Not included">—</span>
}

function valueForRow(row: Row, plan: PublicPlanDefinition, catalog: PublicPlanCatalog) {
  switch (row.kind) {
    case "feature": return featureValue(plan.features[row.key])
    case "standardContacts": return <span className="font-semibold tabular-nums">{count(catalog.directoryContacts.standard)}</span>
    case "premiumContacts": return plan.features.proContacts
      ? <span className="font-semibold tabular-nums">{count(catalog.directoryContacts.premium)}</span>
      : <span className="text-[#a6a1b2]">—</span>
    case "emailLimit": return <span className="font-semibold tabular-nums">{count(plan.limits.emailsPerMonth)}</span>
    case "templateLimit": return <span className="font-semibold tabular-nums">{count(plan.limits.templates)}</span>
    case "aiCredits": return <span className="font-semibold tabular-nums">{count(plan.limits.aiCredits)}</span>
    case "aiTokens": return <span className="font-semibold tabular-nums">{count(plan.limits.aiCredits * catalog.aiTokensPerCredit)}</span>
    case "followupSteps": return plan.features.followups
      ? <span className="font-semibold tabular-nums">Up to {catalog.maxFollowupStepsPerContact}</span>
      : <span className="text-[#a6a1b2]">—</span>
    case "banner": return plan.features.tierProfileBanner
      ? featureValue(true)
      : <span className="text-[#a6a1b2]">—</span>
    default: return null
  }
}

export default function PlanComparisonTable({ catalog }: { catalog: PublicPlanCatalog }) {
  return (
    <section className="mt-10" aria-labelledby="plan-comparison-title">
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 id="plan-comparison-title" className="text-xl font-bold text-[#2f2b54]">Compare every plan</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#77718f]">A full breakdown of what each tier includes.</p>
        </div>
        <p className="text-[10px] font-medium text-[#89839a] sm:text-right">Swipe horizontally to compare on smaller screens.</p>
      </div>

      <div className="overflow-x-auto rounded-3xl border border-[#e9e3f3] bg-white shadow-sm [scrollbar-width:thin]">
        <table className="w-full min-w-[820px] border-separate border-spacing-0 text-left text-xs">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-20 min-w-[270px] border-b border-[#ece8f2] bg-[#fbfaff] px-4 py-4 text-[10px] font-bold uppercase tracking-wider text-[#817a95]">Feature</th>
              {PLAN_KEYS.map((key) => {
                const plan = catalog.plans[key]
                return <th key={key} scope="col" className={`min-w-[135px] border-b border-[#ece8f2] px-4 py-4 text-center ${key === "plus" ? "bg-[#f8f4ff]" : "bg-[#fbfaff]"}`}>
                  <span className="block text-xs font-extrabold uppercase tracking-wide text-[#2f2b54]">{plan.name}</span>
                  <span className="mt-1 block text-[11px] font-semibold text-[#77718f]">{plan.monthlyPriceUsd === 0 ? "$0 / forever" : `$${plan.monthlyPriceUsd.toFixed(2)} / month`}</span>
                  <span className="mt-1 block text-[9px] font-bold uppercase tracking-wide text-[#9b91b4]">{plan.positioning}</span>
                </th>
              })}
            </tr>
          </thead>
          <tbody>
            {GROUPS.map((group) => <Fragment key={group.title}>
              <tr key={`${group.title}-heading`}>
                <th colSpan={5} className="border-b border-[#eeeaf4] bg-[#f7f4fc] px-4 py-2.5 text-[10px] font-extrabold uppercase tracking-wider text-[#5e51a8]">{group.title}</th>
              </tr>
              {group.rows.map((row) => <tr key={`${group.title}-${row.label}`} className="group">
                <th scope="row" className="sticky left-0 z-10 border-b border-[#f0edf5] bg-white px-4 py-3 text-left font-semibold text-[#4b4564] group-hover:bg-[#fcfbff]">{row.label}</th>
                {PLAN_KEYS.map((key) => <td key={key} className={`border-b border-[#f0edf5] px-4 py-3 text-center text-[#2f2b54] group-hover:bg-[#fcfbff] ${key === "plus" ? "bg-[#fcfaff] group-hover:bg-[#f8f4ff]" : ""}`}>
                  {valueForRow(row, catalog.plans[key], catalog)}
                </td>)}
              </tr>)}
            </Fragment>)}
          </tbody>
        </table>
      </div>

      <div className="mt-3 grid gap-1 text-[10px] leading-relaxed text-[#89839a] sm:grid-cols-2">
        <p>Directory contact counts reflect currently listed brand email addresses, not a monthly cap. Free can access standard contacts; Pro and above also access PRO contacts.</p>
        <p>One AI credit is approximately {count(catalog.aiTokensPerCredit)} combined input and output tokens. Monthly email limits cover outgoing outreach and scheduled follow-ups; replies and official WeCollab inbox messages do not use that allowance.</p>
      </div>
    </section>
  )
}
