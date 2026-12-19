import { useOutletContext } from "react-router-dom"
import { CalendarDays, CheckCircle2, Mail, MessageSquareText, ShieldCheck, Sparkles, UserRound } from "lucide-react"
import type { TalentWorkspaceOverview } from "../lib/api"
import { TalentPeerChatButton } from "../components/talent/TalentPeerChat"

function Stat({ label, value, icon: Icon }: { label: string; value: number; icon: typeof Mail }) {
  return <div className="rounded-2xl border border-[#ece9f1] bg-white p-4 sm:p-5"><div className="flex items-center gap-2 text-[11px] font-semibold text-[#858095]"><Icon size={14} className="text-[#7965b5]" />{label}</div><div className="mt-3 text-2xl font-extrabold text-[#2a2540]">{value}</div></div>
}

export default function TalentCreatorOverview() {
  const { workspace } = useOutletContext<{ workspace: TalentWorkspaceOverview }>()
  const activeManager = workspace.creatorViews.find((item) => item.status === "active" && item.managerStatus === "active")
  const relationship = activeManager || workspace.creatorViews[0]
  const managerName = relationship?.manager?.name || "Talent Manager"
  const active = relationship?.status === "active" && relationship.managerStatus === "active"
  const activity = workspace.ownActivity

  return <div className="space-y-6">
    <section className="talent-banner-gradient relative isolate overflow-hidden rounded-[28px] border border-white/15 p-5 text-white shadow-[0_18px_42px_-30px_rgba(91,43,129,.58)] sm:p-7 lg:p-8">
      <div className="relative z-[2] flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[.18em] text-white/90 shadow-sm backdrop-blur-sm"><Sparkles size={12} className="text-amber-200" /> Your Talent journey</div>
          <h2 className="mt-4 text-2xl font-black tracking-tight text-white sm:text-3xl">Your creator journey, with a team behind you.</h2>
          <p className="mt-2 max-w-xl text-xs leading-5 text-white/80 sm:text-sm sm:leading-6">Stay connected with your Talent Manager and keep track of your creator activity in one dedicated space.</p>
        </div>
        <div className={`inline-flex w-fit shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-[10px] font-extrabold shadow-lg backdrop-blur-md ${active ? "border-emerald-100/30 bg-emerald-300/15 text-white" : "border-amber-100/30 bg-amber-200/15 text-white"}`}><span className={`h-2 w-2 rounded-full ${active ? "bg-emerald-300 shadow-[0_0_12px_rgba(110,255,196,.9)]" : "bg-amber-200 shadow-[0_0_12px_rgba(255,221,126,.9)]"}`} />{active ? "Talent access active" : "Management paused"}</div>
      </div>
    </section>

    <section><div className="mb-3 text-xs font-extrabold uppercase tracking-wider text-[#736d84]">Your account activity</div><div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><Stat label="Emails sent" value={activity.sent} icon={Mail} /><Stat label="Emails received" value={activity.received} icon={Mail} /><Stat label="Open conversations" value={activity.activeConversations} icon={MessageSquareText} /><Stat label="Unread conversations" value={activity.unreadConversations} icon={CheckCircle2} /></div><p className="mt-3 px-1 text-[10px] leading-5 text-[#9993a7]">High-level counts only. This page does not display email contents or the manager’s private work.</p></section>

    {relationship ? <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(250px,.65fr)]"><div className="rounded-3xl border border-[#eae7f0] bg-white p-5 sm:p-6"><div className="text-[10px] font-extrabold uppercase tracking-widest text-[#89839a]">Your Talent Manager</div><div className="mt-4 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#eee7fb] to-[#f9e4f2] text-sm font-extrabold text-[#6653a5]">{managerName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><div><div className="text-base font-extrabold text-[#302b43]">{managerName}</div><div className="mt-1 text-xs text-[#8a8499]">{active ? "Assigned to support your creator work" : "Your management relationship is paused"}</div></div></div><div className="mt-5 flex items-start gap-3 rounded-2xl bg-[#faf9fc] p-4"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-[#7662b0]" /><p className="text-xs leading-5 text-[#7f798f]">This page shows activity from your account only. Your manager’s personal account, credits and private email threads stay separate.</p></div>{active && <TalentPeerChatButton className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white" label={`Message ${managerName.split(" ")[0]}`} />}</div><div className="rounded-3xl border border-[#eae7f0] bg-white p-5 sm:p-6"><div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-widest text-[#89839a]"><CalendarDays size={13} />Relationship started</div><div className="mt-4 text-lg font-extrabold text-[#302b43]">{new Date(relationship.linkedAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</div><div className="mt-2 text-xs leading-5 text-[#89839a]">Your service details and commercial terms are arranged directly with your manager.</div></div></section> : <section className="rounded-3xl border border-dashed border-[#dcd6e8] bg-white p-8 text-center"><UserRound size={26} className="mx-auto text-[#8b79bd" /><h3 className="mt-3 text-sm font-extrabold text-[#342f49]">No Talent Manager is linked</h3><p className="mx-auto mt-2 max-w-md text-xs leading-5 text-[#858095]">If the Admin assigns your account to a manager, the relationship and your activity overview will appear here.</p></section>}
  </div>
}
