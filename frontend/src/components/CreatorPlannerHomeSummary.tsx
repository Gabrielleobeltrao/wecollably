import { ArrowRight, Briefcase, CircleDollarSign, Clock3, Gift } from "lucide-react"
import { Link } from "react-router-dom"
import type { CreatorPlannerSummary } from "../lib/api"

export default function CreatorPlannerHomeSummary({ summary }: { summary: CreatorPlannerSummary }) {
  const pendingPayments = Object.entries(summary.pendingPayments || {})
    .filter(([, amount]) => Number(amount) > 0)
    .map(([currency, amount]) => `${currency} ${(Number(amount) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
    .join(" · ") || "None pending"
  return (
    <section aria-label="Creator Planner overview" data-testid="planner-home-summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Link to="/planner?focus=due-soon" className="group rounded-2xl border border-[#e6e8ec] bg-white p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#c9bde0] hover:shadow-md sm:p-4">
        <div className="flex items-center gap-2 text-[#75669e]"><Clock3 size={15}/><span className="text-[9px] font-bold uppercase tracking-wider">Due soon</span><ArrowRight size={12} className="ml-auto opacity-50 group-hover:opacity-100"/></div>
        <p className="mt-2 text-xl font-extrabold tabular-nums text-[#302b43]">{summary.dueSoon}</p>
        <p className="mt-0.5 text-[10px] text-[#827c90]">Next 7 days</p>
      </Link>
      <Link to="/planner?focus=active-collabs" className="group rounded-2xl border border-[#e6e8ec] bg-white p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#c9bde0] hover:shadow-md sm:p-4">
        <div className="flex items-center gap-2 text-[#75669e]"><Briefcase size={15}/><span className="text-[9px] font-bold uppercase tracking-wider">Active collabs</span><ArrowRight size={12} className="ml-auto opacity-50 group-hover:opacity-100"/></div>
        <p className="mt-2 text-xl font-extrabold tabular-nums text-[#302b43]">{summary.activeCollaborations}</p>
        <p className="mt-0.5 text-[10px] text-[#827c90]">In progress</p>
      </Link>
      <Link to="/planner?focus=awaiting-pr" className="group rounded-2xl border border-[#e6e8ec] bg-white p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#c9bde0] hover:shadow-md sm:p-4">
        <div className="flex items-center gap-2 text-[#a06f27]"><Gift size={15}/><span className="text-[9px] font-bold uppercase tracking-wider">Awaiting PR</span><ArrowRight size={12} className="ml-auto opacity-50 group-hover:opacity-100"/></div>
        <p className="mt-2 text-xl font-extrabold tabular-nums text-[#302b43]">{summary.awaitingPr}</p>
        <p className="mt-0.5 text-[10px] text-[#827c90]">Shipments to track</p>
      </Link>
      <Link to="/planner?focus=pending-payments" className="group min-w-0 rounded-2xl border border-[#e6e8ec] bg-white p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#c9bde0] hover:shadow-md sm:p-4">
        <div className="flex items-center gap-2 text-[#648264]"><CircleDollarSign size={15}/><span className="text-[9px] font-bold uppercase tracking-wider">Pending payments</span><ArrowRight size={12} className="ml-auto shrink-0 opacity-50 group-hover:opacity-100"/></div>
        <p className="mt-2 truncate text-sm font-extrabold tabular-nums text-[#302b43]" title={pendingPayments}>{pendingPayments}</p>
        <p className="mt-0.5 text-[10px] text-[#827c90]">By currency</p>
      </Link>
    </section>
  )
}
