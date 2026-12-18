import { useEffect, useState } from "react"
import { ArrowRight, FileText, Mail, MessageCircleReply, UsersRound } from "lucide-react"
import { Link } from "react-router-dom"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import { getBusinessDashboardStats, getBusinessTeamActivityStats, listBusinessEmailFormResponses, type BusinessDashboardStats, type BusinessTeamActivityPeriod, type BusinessTeamActivityStats } from "../../lib/api"

const numberFormat = new Intl.NumberFormat("en-US")

const statCards = [
  { key: "emailsReceived", label: "Emails sent to your business", icon: Mail, description: "Across every business email address" },
  { key: "responseRate", label: "Response rate", icon: MessageCircleReply, description: "Creator conversations answered by your team" },
  { key: "contacts", label: "Creator contacts", icon: UsersRound, description: "Unique email addresses in your workspace inbox" },
] as const

export default function BusinessHome() {
  const { overview } = useBusinessWorkspace()
  const canReadInbox = overview.membership.permissions.canReadInbox
  const canManageTeam = ["owner", "admin"].includes(overview.membership.role) || overview.membership.permissions.canManageTeam
  const [stats, setStats] = useState<BusinessDashboardStats | null>(null)
  const [loading, setLoading] = useState(canReadInbox)
  const [error, setError] = useState("")
  const [activityPeriod, setActivityPeriod] = useState<BusinessTeamActivityPeriod>("7d")
  const [teamActivity, setTeamActivity] = useState<BusinessTeamActivityStats | null>(null)
  const [teamActivityLoading, setTeamActivityLoading] = useState(canReadInbox)
  const [teamActivityError, setTeamActivityError] = useState("")
  const [formStats, setFormStats] = useState<{ sent: number; viewed: number; visits: number; submitted: number } | null>(null)
  const hour = new Date().getHours()
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"

  useEffect(() => {
    if (!canReadInbox) {
      setLoading(false)
      setStats(null)
      return
    }
    let active = true
    setLoading(true)
    setError("")
    getBusinessDashboardStats()
      .then((result) => { if (active) setStats(result) })
      .catch((cause: any) => { if (active) setError(cause?.message || "Could not load workspace activity.") })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [canReadInbox])

  useEffect(() => {
    if (!canReadInbox) {
      setTeamActivity(null)
      setTeamActivityLoading(false)
      setTeamActivityError("")
      return
    }
    let active = true
    setTeamActivityLoading(true)
    setTeamActivityError("")
    getBusinessTeamActivityStats(activityPeriod)
      .then((result) => { if (active) setTeamActivity(result) })
      .catch((cause: any) => { if (active) setTeamActivityError(cause?.message || "Could not load team email activity.") })
      .finally(() => { if (active) setTeamActivityLoading(false) })
    return () => { active = false }
  }, [canReadInbox, activityPeriod])

  useEffect(() => {
    if (!canReadInbox) { setFormStats(null); return }
    let active = true
    listBusinessEmailFormResponses({ page: 1, limit: 1 })
      .then((result) => { if (active) setFormStats(result.stats) })
      .catch(() => { if (active) setFormStats(null) })
    return () => { active = false }
  }, [canReadInbox])

  function valueFor(key: typeof statCards[number]["key"]) {
    if (!stats) return "—"
    if (key === "emailsReceived") return numberFormat.format(stats.emailsReceived)
    if (key === "contacts") return numberFormat.format(stats.contacts)
    return stats.responseRate === null ? "—" : `${stats.responseRate.toFixed(1)}%`
  }

  function descriptionFor(key: typeof statCards[number]["key"], fallback: string) {
    if (stats?.scope === "assigned" && (key === "emailsReceived" || key === "contacts")) {
      return key === "emailsReceived" ? "Across the email addresses available to your role" : "Unique addresses in the inboxes available to your role"
    }
    if (key === "responseRate" && stats) {
      return stats.inboundConversations
        ? `${numberFormat.format(stats.repliedConversations)} of ${numberFormat.format(stats.inboundConversations)} conversations received a reply`
        : "No creator conversations received yet"
    }
    return fallback
  }

  const welcomeSubtitle = !canReadInbox
    ? `Welcome to ${overview.workspace.name}. Your team workspace is ready.`
    : loading
      ? `Here’s a quick look at creator activity across ${overview.workspace.name}.`
      : error
        ? `Your ${overview.workspace.name} workspace is ready. Check the inbox overview below when activity loads.`
        : !stats || stats.emailsReceived === 0
          ? "Your workspace is ready to build creator relationships. Messages to any business address will show up here."
          : stats.responseRate === 100
      ? "Great momentum — your team has replied to every creator conversation so far."
      : stats.repliedConversations > 0
        ? `Your team has replied to ${numberFormat.format(stats.repliedConversations)} creator conversations. Keep the conversations moving.`
        : "Creator messages are coming in. A thoughtful reply can turn interest into a partnership."
  const formVisitRate = formStats?.sent ? Math.round((formStats.viewed / formStats.sent) * 100) : 0
  const formCompletionRate = formStats?.sent ? Math.round((formStats.submitted / formStats.sent) * 100) : 0
  const formsAwaiting = formStats ? Math.max(0, formStats.sent - formStats.submitted) : 0

  return <section aria-label="Business home" className="mx-auto min-h-full max-w-7xl px-4 py-5 sm:px-7 sm:py-8 lg:px-10">
    <header>
      <h1 className="text-2xl font-black tracking-tight text-[#2f2b54]">{greeting}{overview.membership.firstName ? `, ${overview.membership.firstName}` : ""}! 👋</h1>
      <p className="mt-1 text-sm text-[#77718f]">{welcomeSubtitle}</p>
    </header>

    <div className="mt-6">
      {canReadInbox ? <>
        <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.15em] text-[#8a7db5]"><Mail size={13} /> Inbox overview</div>
        {error ? <div role="alert" className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">{error}</div> : <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {statCards.map(({ key, label, icon: Icon }, index) => <article key={key} className="min-w-0 rounded-2xl border border-[#eae6f0] bg-white p-4 shadow-[0_4px_16px_rgba(47,43,84,0.035)] sm:p-5">
            <div className="flex items-center gap-2"><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${index === 0 ? "bg-[#f2edfa] text-[#7161a2]" : index === 1 ? "bg-emerald-50 text-emerald-700" : "bg-[#fff4e8] text-[#b57635]"}`}><Icon size={15} /></span><h2 className="truncate text-[11px] font-bold text-[#77718f]">{label}</h2></div>
            {loading ? <div className="mt-4 h-8 w-24 animate-pulse rounded-lg bg-[#f1eef6]" /> : <div className="mt-3 text-2xl font-black tracking-tight text-[#302b4e]">{valueFor(key)}</div>}
            <p className="mt-1 min-h-8 text-[10px] leading-4 text-[#9690a4]">{descriptionFor(key, key === "emailsReceived" ? "Across every business email address" : key === "contacts" ? "Unique email addresses in your workspace inbox" : "Creator conversations answered by your team")}</p>
          </article>)}
        </div>}
      </> : <p className="rounded-2xl border border-[#eae6f0] bg-white px-4 py-3 text-xs text-[#89839a]">Inbox activity is hidden because your team access does not include inbox permissions.</p>}

      {canReadInbox && <section aria-label="Form shortcuts" className="mt-5 rounded-2xl border border-[#eae6f0] bg-white p-4 shadow-[0_4px_16px_rgba(47,43,84,0.035)] sm:p-5"><div className="mb-3 flex items-center justify-between gap-3"><div className="flex items-center gap-2"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#f2edfa] text-[#7161a2]"><FileText size={15}/></span><div><h2 className="text-xs font-extrabold text-[#302b4e]">Forms</h2><p className="text-[9px] text-[#9690a4]">Activity at a glance</p></div></div><Link to="/business/forms?view=overview" className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-[#655393] hover:underline">Overview <ArrowRight size={12}/></Link></div><div className="grid grid-cols-3 gap-2">{[
        { label: "Requests sent", detail: formStats ? `${numberFormat.format(formsAwaiting)} awaiting a response` : "Total form requests", value: formStats ? numberFormat.format(formStats.sent) : "—", href: "/business/forms?view=overview" },
        { label: "Recipients visited", detail: formStats ? `${formVisitRate}% of sent requests` : "Opened forms", value: formStats ? numberFormat.format(formStats.viewed) : "—", href: "/business/forms?view=overview" },
        { label: "Responses", detail: formStats ? `${formCompletionRate}% completion rate` : "Submitted answers", value: formStats ? numberFormat.format(formStats.submitted) : "—", href: "/business/forms?view=responses&status=submitted" },
      ].map((item, index) => <Link key={item.label} to={item.href} className="group min-w-0 rounded-xl border border-[#f0edf5] bg-[#fcfbfe] px-2.5 py-3 transition hover:border-[#d8cbed] hover:bg-[#f8f5fc] sm:px-4"><div className="flex items-center justify-between gap-1"><p className="truncate text-[9px] font-bold text-[#77718f] sm:text-[10px]">{item.label}</p><ArrowRight size={12} className="shrink-0 text-[#a49bb7] transition group-hover:translate-x-0.5 group-hover:text-[#655393]"/></div><p className={`mt-1 text-xl font-black tabular-nums tracking-tight ${index === 2 ? "text-emerald-700" : "text-[#302b4e]"}`}>{item.value}</p><p className="mt-0.5 truncate text-[8px] text-[#9690a4] sm:text-[9px]">{item.detail}</p></Link>)}</div></section>}

      {canManageTeam && <aside aria-label="Team overview" className="mt-5 min-w-0 overflow-hidden rounded-2xl border border-[#eae6f0] bg-white shadow-[0_4px_16px_rgba(47,43,84,0.035)] lg:ml-auto lg:w-1/2">
        <div className="flex items-center gap-3 border-b border-[#f0edf5] px-4 py-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f2edfa] text-[#7161a2]"><UsersRound size={17} /></span>
          <div className="min-w-0 flex-1"><h2 className="text-xs font-extrabold text-[#302b4e]">Our team</h2><p className="mt-0.5 text-[10px] text-[#9690a4]">Workspace members and email activity</p></div>
          <span className="rounded-full bg-[#f5f1fb] px-2.5 py-1 text-xs font-black text-[#655393]">{numberFormat.format(overview.teamPagination.total)}</span>
        </div>
        <div className="border-b border-[#f0edf5] px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="text-[10px] font-extrabold uppercase tracking-[.12em] text-[#8a7db5]">Email activity</h3><p className="mt-0.5 text-[9px] text-[#9690a4]">Sent and received across {teamActivity?.scope === "assigned" ? "your assigned inboxes" : "team inboxes"}</p></div>
            <div role="group" aria-label="Email activity period" className="inline-flex shrink-0 items-center rounded-full bg-[#f6f3fa] p-0.5">
              {([{ id: "7d", label: "7 days" }, { id: "30d", label: "30 days" }, { id: "all", label: "All time" }] as const).map(({ id, label }) => <button key={id} type="button" aria-pressed={activityPeriod === id} onClick={() => setActivityPeriod(id)} className={`h-7 rounded-full px-2.5 text-[9px] font-bold transition ${activityPeriod === id ? "bg-white text-[#5e5187] shadow-sm" : "text-[#89839a] hover:text-[#5e5187]"}`}>{label}</button>)}
            </div>
          </div>
          {!canReadInbox ? <p className="mt-3 rounded-xl bg-[#faf8fd] px-3 py-2.5 text-[10px] leading-4 text-[#89839a]">Email activity is hidden because your role does not include inbox access.</p>
            : teamActivityError ? <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2.5 text-[10px] leading-4 text-red-700">{teamActivityError}</p>
              : <div className="mt-3 grid grid-cols-3 gap-2">
                {[{ label: "Sent", value: teamActivity?.emailsSent, note: "by team" }, { label: "Received", value: teamActivity?.emailsReceived, note: "from creators" }, { label: "Exchanged", value: teamActivity?.emailsExchanged, note: "total messages" }].map((metric) => <div key={metric.label} className="min-w-0 rounded-xl border border-[#f0edf5] bg-[#fcfbfe] px-2.5 py-2.5">
                  <p className="truncate text-[9px] font-bold text-[#89839a]">{metric.label}</p>
                  {teamActivityLoading ? <div className="mt-2 h-5 w-10 animate-pulse rounded bg-[#f0edf5]" /> : <p className="mt-1 text-lg font-black tabular-nums tracking-tight text-[#302b54]">{numberFormat.format(metric.value || 0)}</p>}
                  <p className="mt-0.5 truncate text-[8px] text-[#aaa4b8]">{metric.note}</p>
                </div>)}
              </div>}
          <p className="mt-2 text-[8px] leading-4 text-[#aaa4b8]">Outbound counts include successfully sent messages; failed attempts are excluded.</p>
        </div>
        {overview.teamPagination.total ? <div className="divide-y divide-[#f4f1f7] px-4">
          {overview.team.slice(0, 4).map((member) => {
            const roleLabel = member.role === "owner" ? "Owner" : member.role === "admin" ? "Business Admin" : member.role === "custom" ? member.customRoleName || "Custom role" : member.role === "sender" ? "Sender" : "Viewer"
            const initials = member.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()
            return <div key={member.userId} className="flex min-w-0 items-center gap-2.5 py-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#eee8f8] to-[#fbeaf4] text-[10px] font-extrabold text-[#66558f]">{initials || "T"}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-[#514a68]">{member.name}</span><span className="mt-0.5 block truncate text-[9px] text-[#9690a4]">{roleLabel}</span></span>
            </div>
          })}
          {overview.teamPagination.total > 4 && <p className="py-2 text-[10px] font-semibold text-[#89839a]">+{numberFormat.format(overview.teamPagination.total - 4)} more team members</p>}
        </div> : <p className="px-4 py-4 text-[10px] leading-4 text-[#9690a4]">No team members yet. Create an account to share workspace access.</p>}
        <div className="border-t border-[#f0edf5] p-3">
          <Link to="/business/manage" className="flex h-9 items-center justify-between rounded-xl bg-[#faf8fd] px-3 text-[10px] font-bold text-[#655393] transition hover:bg-[#f3effb]">Manage team <ArrowRight size={14} /></Link>
        </div>
      </aside>}
    </div>
  </section>
}
