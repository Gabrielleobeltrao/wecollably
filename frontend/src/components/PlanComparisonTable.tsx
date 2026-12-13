import { ArrowRight, Check, Crown, Sparkles } from "lucide-react"
import { Fragment, useState } from "react"
import { Link } from "react-router-dom"
import PlanPositioningBadge from "./PlanPositioningBadge"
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
      { label: "AI usage allowance", kind: "aiCredits" },
      { label: "Approximate AI tokens", kind: "aiTokens" },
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
    ? <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#f1edf8] text-[#5e51a8]" aria-label="Included"><Check size={14} strokeWidth={3} /></span>
    : <span className="text-[#a6a1b2]" aria-label="Not included">—</span>
}

function rowLabel(row: Row, catalog: PublicPlanCatalog) {
  if (row.kind === "standardContacts") {
    return { label: row.label, count: count(catalog.directoryContacts.standard) }
  }
  if (row.kind === "premiumContacts") {
    return { label: row.label, count: count(catalog.directoryContacts.premium) }
  }
  return { label: row.label, count: null }
}

function valueForRow(row: Row, plan: PublicPlanDefinition, catalog: PublicPlanCatalog) {
  switch (row.kind) {
    case "feature": return featureValue(plan.features[row.key])
    case "standardContacts": return featureValue(plan.features.standardContacts)
    case "premiumContacts": return featureValue(plan.features.proContacts)
    case "emailLimit": return <span className="font-semibold tabular-nums">{count(plan.limits.emailsPerMonth)}</span>
    case "templateLimit": return <span className="font-semibold tabular-nums">{count(plan.limits.templates)}</span>
    case "aiCredits": return <span className="font-semibold tabular-nums">{plan.limits.aiCredits === null ? "Unlimited" : count(plan.limits.aiCredits)}</span>
    case "aiTokens": return <span className="font-semibold tabular-nums">{plan.limits.aiCredits === null ? "Unlimited" : count(plan.limits.aiCredits * catalog.aiTokensPerCredit)}</span>
    case "followupSteps": return plan.features.followups
      ? <span className="font-semibold tabular-nums">Up to {catalog.maxFollowupStepsPerContact}</span>
      : <span className="text-[#a6a1b2]">—</span>
    case "banner": return plan.features.tierProfileBanner
      ? featureValue(true)
      : <span className="text-[#a6a1b2]">—</span>
    default: return null
  }
}

function MobileValue({ available }: { available: boolean }) {
  return available ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#f1edf8] px-2 py-1 text-[10px] font-bold text-[#5e51a8]">
      <Check size={12} strokeWidth={3} /> Included
    </span>
  ) : <span className="text-[10px] font-semibold text-[#89839a]">Not included</span>
}

function mobileValueForRow(row: Row, plan: PublicPlanDefinition, catalog: PublicPlanCatalog) {
  switch (row.kind) {
    case "feature": return <MobileValue available={plan.features[row.key]} />
    case "standardContacts": return <MobileValue available={plan.features.standardContacts} />
    case "premiumContacts": return <MobileValue available={plan.features.proContacts} />
    case "emailLimit": return <span className="text-xs font-extrabold tabular-nums">{count(plan.limits.emailsPerMonth)} / month</span>
    case "templateLimit": return <span className="text-xs font-extrabold tabular-nums">{count(plan.limits.templates)}</span>
    case "aiCredits": return <span className="text-xs font-extrabold tabular-nums">{plan.limits.aiCredits === null ? "Unlimited" : count(plan.limits.aiCredits)}</span>
    case "aiTokens": return <span className="text-xs font-extrabold tabular-nums">{plan.limits.aiCredits === null ? "Unlimited" : count(plan.limits.aiCredits * catalog.aiTokensPerCredit)}</span>
    case "followupSteps": return plan.features.followups
      ? <span className="text-xs font-extrabold">Up to {catalog.maxFollowupStepsPerContact}</span>
      : <span className="text-[10px] font-semibold text-[#89839a]">Not included</span>
    case "banner": return <MobileValue available={plan.features.tierProfileBanner} />
    default: return null
  }
}

type PaidTier = Exclude<PlanName, "free">

type PlanComparisonTableProps = {
  catalog: PublicPlanCatalog
  signedIn: boolean
  sessionPending: boolean
  onChoosePaidPlan: (plan: PaidTier) => void
}

function PlanAction({
  planKey,
  planName,
  signedIn,
  sessionPending,
  onChoosePaidPlan,
}: {
  planKey: PlanName
  planName: string
  signedIn: boolean
  sessionPending: boolean
  onChoosePaidPlan: (plan: PaidTier) => void
}) {
  const base = "inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition"
  const paidStyle = planKey === "pro"
    ? "bg-[linear-gradient(135deg,#2f2b54_0%,#5e51a8_50%,#8b6fc2_100%)] text-white shadow-sm hover:brightness-110"
    : "bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_30%,#bf2d99_70%,#e87428_100%)] bg-[length:180%_180%] animate-[plan-shimmer_8s_ease-in-out_infinite] text-white shadow-sm hover:brightness-110"

  if (sessionPending) {
    return <span className={`${base} border border-[#e9e3f3] bg-white text-[#a6a1b2]`}>Checking account…</span>
  }
  if (planKey === "free") {
    return <Link to={signedIn ? "/HomeCreator" : "/register"} className={`${base} border border-[#d9d2e8] bg-white text-[#514786] hover:border-[#b9add7] hover:bg-[#f8f5fc]`}>
      Start free <ArrowRight size={13} />
    </Link>
  }
  if (signedIn) {
    return <button type="button" onClick={() => onChoosePaidPlan(planKey)} className={`${base} relative isolate overflow-hidden ${paidStyle}`}>
      <FloatingButtonEffects planKey={planKey} />
      <span className="relative z-10 inline-flex items-center gap-1.5"><Crown size={13} /> Choose {planName} <ArrowRight size={13} /></span>
    </button>
  }
  return <Link to={`/register?plan=${planKey}`} className={`${base} relative isolate overflow-hidden ${paidStyle}`}>
    <FloatingButtonEffects planKey={planKey} />
    <span className="relative z-10 inline-flex items-center gap-1.5"><Crown size={13} /> Choose {planName} <ArrowRight size={13} /></span>
  </Link>
}

function FloatingButtonEffects({ planKey }: { planKey: PlanName }) {
  if (planKey === "pro" || planKey === "free") return null

  const effects = planKey === "plus"
    ? [
        { left: "15%", top: "76%", delay: "0s", duration: "5.5s", size: 3 },
        { left: "37%", top: "70%", delay: "1.2s", duration: "6s", size: 3 },
        { left: "65%", top: "82%", delay: "0.6s", duration: "4.8s", size: 4 },
        { left: "86%", top: "74%", delay: "2s", duration: "5.2s", size: 3 },
      ]
    : [
        { left: "15%", top: "76%", delay: "0s", duration: "3.8s", size: 8 },
        { left: "37%", top: "70%", delay: "0.6s", duration: "4.4s", size: 9 },
        { left: "65%", top: "82%", delay: "1.2s", duration: "3.2s", size: 7 },
        { left: "86%", top: "74%", delay: "0.3s", duration: "4.6s", size: 8 },
      ]

  return <span aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-full">
    {effects.map((effect, index) => <span
      key={index}
      className={planKey === "plus"
        ? "absolute rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]"
        : "absolute text-amber-200 drop-shadow-[0_0_4px_rgba(255,255,255,0.8)]"}
      style={{
        left: effect.left,
        top: effect.top,
        width: planKey === "plus" ? effect.size : undefined,
        height: planKey === "plus" ? effect.size : undefined,
        animation: `plan-float-up ${effect.duration} ${effect.delay} ease-in-out infinite`,
      }}
    >{planKey === "max" && <Sparkles size={effect.size} />}</span>)}
  </span>
}

export default function PlanComparisonTable({ catalog, signedIn, sessionPending, onChoosePaidPlan }: PlanComparisonTableProps) {
  const [mobilePlan, setMobilePlan] = useState<PlanName>("plus")
  const selectedPlan = catalog.plans[mobilePlan]
  return (
    <section className="mt-10" aria-labelledby="plan-comparison-title">
      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 id="plan-comparison-title" className="text-xl font-bold text-[#2f2b54]">Compare every plan</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#77718f]">A full breakdown of what each tier includes.</p>
        </div>
        <p className="hidden text-[10px] font-medium text-[#89839a] sm:text-right md:block">All plan details are shown side by side below.</p>
      </div>

      <div className="md:hidden">
        <p className="mb-3 text-xs leading-relaxed text-[#77718f]">Choose a plan to see its features and monthly limits.</p>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Choose a plan to compare">
          {PLAN_KEYS.map((key) => {
            const plan = catalog.plans[key]
            const selected = mobilePlan === key
            return <button
              key={key}
              type="button"
              aria-pressed={selected}
              onClick={() => setMobilePlan(key)}
              className={`min-h-[78px] rounded-2xl border p-3 text-left transition ${selected ? "border-[#5e51a8] bg-[#f7f4fc] shadow-sm ring-1 ring-[#5e51a8]/15" : "border-[#e9e3f3] bg-white hover:border-[#cfc4e4]"}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wide text-[#2f2b54]">{plan.name}</span>
                {key === "plus" && <span className="rounded-full bg-[#fff0f7] px-1.5 py-0.5 text-[8px] font-extrabold uppercase text-[#a82a88]">Popular</span>}
              </span>
              <span className="mt-1 block text-sm font-extrabold text-[#514786]">{plan.monthlyPriceUsd === 0 ? "Free" : `$${plan.monthlyPriceUsd.toFixed(2)} / mo`}</span>
            </button>
          })}
        </div>

        <article className="mt-4 overflow-hidden rounded-3xl border border-[#e9e3f3] bg-white shadow-sm">
          <div className={`border-b border-[#ece8f2] px-4 py-4 ${mobilePlan === "plus" ? "bg-[#f8f4ff]" : "bg-[#fbfaff]"}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-lg font-extrabold text-[#2f2b54]">{selectedPlan.name}</h4>
                <div className="mt-2"><PlanPositioningBadge label={selectedPlan.positioning} /></div>
              </div>
              <div className="text-right">
                <div className="text-xl font-extrabold tabular-nums text-[#2f2b54]">{selectedPlan.monthlyPriceUsd === 0 ? "$0" : `$${selectedPlan.monthlyPriceUsd.toFixed(2)}`}</div>
                <div className="text-[10px] font-semibold text-[#77718f]">{selectedPlan.monthlyPriceUsd === 0 ? "forever" : "per month"}</div>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[#615a8a]">{selectedPlan.tagline}</p>
            <div className="mt-4">
              <PlanAction
                planKey={mobilePlan}
                planName={selectedPlan.name}
                signedIn={signedIn}
                sessionPending={sessionPending}
                onChoosePaidPlan={onChoosePaidPlan}
              />
            </div>
          </div>

          <div className="divide-y divide-[#f0edf5] px-4">
            {GROUPS.map((group) => <section key={group.title} className="py-3.5">
              <h5 className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#5e51a8]">{group.title}</h5>
              <div className="divide-y divide-[#f4f1f7]">
                {group.rows.map((row) => {
                  const label = rowLabel(row, catalog)
                  return <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5">
                    <div className="min-w-0 text-xs font-semibold leading-snug text-[#4b4564]">
                      <span>{label.label}</span>
                      {label.count !== null && <span className="ml-1.5 inline-flex whitespace-nowrap rounded-full bg-[#f1edf8] px-1.5 py-0.5 text-[9px] font-extrabold tabular-nums text-[#5e51a8]">{label.count} contacts</span>}
                    </div>
                    <div className="shrink-0 text-right text-[#2f2b54]">{mobileValueForRow(row, selectedPlan, catalog)}</div>
                  </div>
                })}
              </div>
            </section>)}
          </div>
        </article>

        <div className="mt-3 space-y-2 rounded-2xl bg-[#f7f4fc] p-3 text-[10px] leading-relaxed text-[#77718f]">
          <p>Standard and PRO contact counts are available listings, not monthly email limits. Free includes standard contacts; Pro and above also include PRO contacts.</p>
          <p>Monthly email limits apply to outgoing pitches and scheduled follow-ups. Replies and official WeCollab inbox messages do not use that allowance.</p>
          <p>Plus usage is measured in credits (about {count(catalog.aiTokensPerCredit)} combined input and output tokens each). Max includes unlimited AI usage.</p>
        </div>
      </div>

      <div className="hidden overflow-x-auto rounded-3xl border border-[#e9e3f3] bg-white shadow-sm [scrollbar-width:thin] md:block">
        <table className="w-full min-w-[820px] border-separate border-spacing-0 text-left text-xs">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-20 min-w-[270px] border-b border-[#ece8f2] bg-[#fbfaff] px-4 py-4 text-[10px] font-bold uppercase tracking-wider text-[#817a95]">Feature</th>
              {PLAN_KEYS.map((key) => {
                const plan = catalog.plans[key]
                return <th key={key} scope="col" className={`min-w-[135px] border-b border-[#ece8f2] px-4 py-4 text-center ${key === "plus" ? "bg-[#f8f4ff]" : "bg-[#fbfaff]"}`}>
                  <span className="block text-xs font-extrabold uppercase tracking-wide text-[#2f2b54]">{plan.name}</span>
                  <span className="mt-1 block text-[11px] font-semibold text-[#77718f]">{plan.monthlyPriceUsd === 0 ? "$0 / forever" : `$${plan.monthlyPriceUsd.toFixed(2)} / month`}</span>
                  <span className="mt-2 flex justify-center"><PlanPositioningBadge label={plan.positioning} /></span>
                  <div className="mt-3"><PlanAction
                    planKey={key}
                    planName={plan.name}
                    signedIn={signedIn}
                    sessionPending={sessionPending}
                    onChoosePaidPlan={onChoosePaidPlan}
                  /></div>
                </th>
              })}
            </tr>
          </thead>
          <tbody>
            {GROUPS.map((group) => <Fragment key={group.title}>
              <tr key={`${group.title}-heading`}>
                <th colSpan={5} className="border-b border-[#eeeaf4] bg-[#f7f4fc] px-4 py-2.5 text-[10px] font-extrabold uppercase tracking-wider text-[#5e51a8]">{group.title}</th>
              </tr>
              {group.rows.map((row) => {
                const label = rowLabel(row, catalog)
                return <tr key={`${group.title}-${row.label}`} className="group">
                <th scope="row" className="sticky left-0 z-10 border-b border-[#f0edf5] bg-white px-4 py-3 text-left font-semibold text-[#4b4564] group-hover:bg-[#fcfbff]">
                  <span>{label.label}</span>
                  {label.count !== null && <span className="ml-2 inline-flex items-center justify-center rounded-full bg-[#f1edf8] px-2 py-0.5 text-[10px] font-extrabold text-[#5e51a8]" aria-label={`${label.count} contacts`}><span className="tabular-nums">{label.count}</span><span className="ml-1">contacts</span></span>}
                </th>
                {PLAN_KEYS.map((key) => <td key={key} className={`border-b border-[#f0edf5] px-4 py-3 text-center text-[#2f2b54] group-hover:bg-[#fcfbff] ${key === "plus" ? "bg-[#fcfaff] group-hover:bg-[#f8f4ff]" : ""}`}>
                  {valueForRow(row, catalog.plans[key], catalog)}
                </td>)}
              </tr>
              })}
            </Fragment>)}
          </tbody>
        </table>
      </div>

      <div className="mt-3 hidden gap-1 text-[10px] leading-relaxed text-[#89839a] sm:grid-cols-2 md:grid">
        <p>Directory contact counts reflect currently listed brand email addresses, not a monthly cap. Free can access standard contacts; Pro and above also access PRO contacts.</p>
        <p>Plus AI usage is measured in credits (about {count(catalog.aiTokensPerCredit)} combined input and output tokens each); Max includes unlimited AI usage. Monthly email limits cover outgoing outreach and scheduled follow-ups; replies and official WeCollab inbox messages do not use that allowance.</p>
      </div>
    </section>
  )
}
