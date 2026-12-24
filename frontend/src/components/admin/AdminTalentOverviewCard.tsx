import { ArrowRight, CheckCircle2, Clock3, Mail, MessageSquareReply, Users, Wallet } from "lucide-react"
import { Link } from "react-router-dom"
import type { AdminTalentFinancialSummary } from "../../lib/api"

function moneyByCurrency(values?: Record<string, number>) {
  const rows = Object.entries(values || {}).filter(([, amount]) => Number.isFinite(amount) && amount !== 0)
  if (!rows.length) return "$0"
  return rows.map(([currency, amount]) => {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(amount)
    } catch {
      return `${currency} ${amount.toLocaleString()}`
    }
  }).join(" · ")
}

function count(value: number | undefined) {
  return Number(value || 0).toLocaleString()
}

function Metric({ icon, label, value, hint, tone = "violet" }: {
  icon: React.ReactNode
  label: string
  value: string
  hint?: string
  tone?: "violet" | "green" | "amber" | "neutral"
}) {
  const tones = {
    violet: "border-violet-100 bg-violet-50/60 text-[#5e51a8]",
    green: "border-emerald-100 bg-emerald-50/60 text-emerald-700",
    amber: "border-amber-100 bg-amber-50/60 text-amber-800",
    neutral: "border-[#e9e7ee] bg-white text-[#5b5666]",
  }
  return (
    <div className={`min-w-0 rounded-xl border px-3 py-2.5 ${tones[tone]}`}>
      <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider opacity-75">{icon}<span className="truncate">{label}</span></div>
      <div className="mt-1 truncate text-lg font-extrabold leading-tight tabular-nums" title={value}>{value}</div>
      {hint && <div className="mt-0.5 truncate text-[9px] text-[#817b8e]" title={hint}>{hint}</div>}
    </div>
  )
}

export default function AdminTalentOverviewCard({ summary, loading }: { summary: AdminTalentFinancialSummary | null; loading: boolean }) {
  const campaigns = summary?.campaigns
  const prs = summary?.prs
  const finance = summary?.finance
  const activity = summary?.emailActivity


  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-violet-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-violet-100 bg-gradient-to-r from-[#f8f5ff] via-white to-[#fcf8ff] px-5 py-4 lg:px-6">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#352d57]"><Users size={15} className="text-[#6f5bb2]" /> Talent operations</h2>
          <p className="mt-1 text-[10px] text-[#817b8e]">Manager outreach, brand email replies, creator offers and payouts.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/adm/talents" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-violet-100 bg-white px-3 text-[10px] font-bold text-[#5e51a8] hover:bg-violet-50">Manage Talent <ArrowRight size={11} /></Link>
          <Link to="/adm/emails?workspace=talent" className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#5e51a8] px-3 text-[10px] font-bold text-white hover:bg-[#4d418f]"><Mail size={11} /> Talent email log <ArrowRight size={11} /></Link>
        </div>
      </div>

      <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 lg:p-5">
        <Metric icon={<Users size={11} />} label="Talent managers" value={loading ? "—" : count(summary?.managers)} hint={loading ? "Loading" : `${count(summary?.activeManagers)} active`} />
        <Metric icon={<Users size={11} />} label="Talent users" value={loading ? "—" : count(summary?.talentUsers)} hint="active creator links" />
        <Metric icon={<Mail size={11} />} label="Manager emails sent" value={loading ? "—" : count(activity?.sentAllTime)} hint={`${count(activity?.sentLast30Days)} in the last 30 days`} />
        <Metric icon={<MessageSquareReply size={11} />} label="Brand email replies" value={loading ? "—" : count(activity?.repliesAllTime)} hint={`${count(activity?.repliesLast30Days)} replies to Talent outreach in the last 30 days`} />
      </div>

      <div className="space-y-5 border-t border-[#f0edf5] bg-[#fcfbfd] px-4 py-4 lg:px-5">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2 text-[9px] font-extrabold uppercase tracking-wider text-[#817b8e]"><span>Paid campaigns</span><span className="font-semibold normal-case tracking-normal">{loading ? "Loading" : `${count(campaigns?.total)} total campaigns`}</span></div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric icon={<Clock3 size={11} />} label="Awaiting response" value={loading ? "—" : count(campaigns?.pending)} hint="creator decision pending" tone="neutral" />
            <Metric icon={<CheckCircle2 size={11} />} label="Approved campaigns" value={loading ? "—" : count(campaigns?.approved)} hint="accepted by creators" tone="neutral" />
            <Metric icon={<Wallet size={11} />} label="Creator payout pending" value={loading ? "—" : moneyByCurrency(finance?.creatorPending)} hint="manual payment due" tone="neutral" />
            <Metric icon={<CheckCircle2 size={11} />} label="Talent fee received" value={loading ? "—" : moneyByCurrency(finance?.feeReceived)} hint="commission on paid offers" tone="neutral" />
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-2 text-[9px] font-extrabold uppercase tracking-wider text-[#817b8e]"><span>PRs &amp; product gifting</span><span className="font-semibold normal-case tracking-normal">{loading ? "Loading" : `${count(prs?.total)} total PRs`}</span></div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Metric icon={<CheckCircle2 size={11} />} label="PRs secured" value={loading ? "—" : count(prs?.approved)} hint="accepted by creators" tone="neutral" />
            <Metric icon={<Clock3 size={11} />} label="Awaiting response" value={loading ? "—" : count(prs?.pending)} hint="creator decision pending" tone="neutral" />
            <Metric icon={<Users size={11} />} label="Declined" value={loading ? "—" : count(prs?.declined)} hint={`${count(prs?.expired)} expired`} tone="neutral" />
          </div>
        </div>
      </div>
    </section>
  )
}
