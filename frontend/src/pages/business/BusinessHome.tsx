import { useEffect, useState } from "react"
import { ArrowRight, Mail, MessageCircleReply, UsersRound } from "lucide-react"
import { Link } from "react-router-dom"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import { getBusinessDashboardStats, type BusinessDashboardStats } from "../../lib/api"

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

  return <section aria-label="Business home" className="mx-auto min-h-full max-w-7xl px-4 py-5 sm:px-7 sm:py-8 lg:px-10">
    <header>
      <h1 className="text-2xl font-black tracking-tight text-[#2f2b54]">{greeting}{overview.membership.firstName ? `, ${overview.membership.firstName}` : ""}! 👋</h1>
      <p className="mt-1 text-sm text-[#77718f]">{welcomeSubtitle}</p>
    </header>

    <div className={`mt-6 grid items-start gap-5 ${canManageTeam ? "xl:grid-cols-[minmax(0,1fr)_310px]" : "grid-cols-1"}`}>
      <div className="min-w-0">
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
      </div>

      {canManageTeam && <aside aria-label="Team overview" className="min-w-0 overflow-hidden rounded-2xl border border-[#eae6f0] bg-white shadow-[0_4px_16px_rgba(47,43,84,0.035)]">
        <div className="flex items-center gap-3 border-b border-[#f0edf5] px-4 py-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f2edfa] text-[#7161a2]"><UsersRound size={17} /></span>
          <div className="min-w-0 flex-1"><h2 className="text-xs font-extrabold text-[#302b4e]">Your team</h2><p className="mt-0.5 text-[10px] text-[#9690a4]">Workspace members and roles</p></div>
          <span className="rounded-full bg-[#f5f1fb] px-2.5 py-1 text-xs font-black text-[#655393]">{numberFormat.format(overview.team.length)}</span>
        </div>
        {overview.team.length ? <div className="divide-y divide-[#f4f1f7] px-4">
          {overview.team.slice(0, 4).map((member) => {
            const roleLabel = member.role === "owner" ? "Owner" : member.role === "admin" ? "Business Admin" : member.role === "custom" ? member.customRoleName || "Custom role" : member.role === "sender" ? "Sender" : "Viewer"
            const initials = member.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()
            return <div key={member.userId} className="flex min-w-0 items-center gap-2.5 py-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#eee8f8] to-[#fbeaf4] text-[10px] font-extrabold text-[#66558f]">{initials || "T"}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-[#514a68]">{member.name}</span><span className="mt-0.5 block truncate text-[9px] text-[#9690a4]">{roleLabel}</span></span>
            </div>
          })}
          {overview.team.length > 4 && <p className="py-2 text-[10px] font-semibold text-[#89839a]">+{numberFormat.format(overview.team.length - 4)} more team members</p>}
        </div> : <p className="px-4 py-4 text-[10px] leading-4 text-[#9690a4]">No team members yet. Create an account to share workspace access.</p>}
        <div className="border-t border-[#f0edf5] p-3">
          <Link to="/business/manage" className="flex h-9 items-center justify-between rounded-xl bg-[#faf8fd] px-3 text-[10px] font-bold text-[#655393] transition hover:bg-[#f3effb]">Manage team <ArrowRight size={14} /></Link>
        </div>
      </aside>}
    </div>
  </section>
}
