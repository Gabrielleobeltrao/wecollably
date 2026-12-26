import { useEffect, useState } from "react"
import { ArrowRight, Bell, FileText, Mail, MapPin, MessageCircleReply, Sparkles, UsersRound } from "lucide-react"
import { Link } from "react-router-dom"
import { useBusinessWorkspace } from "../../components/business/BusinessLayout"
import BusinessCreatorContactModal from "../../components/business/BusinessCreatorContactModal"
import CreatorProfileBannerArtwork from "../../components/CreatorProfileBannerArtwork"
import CreatorTierBannerEffects from "../../components/CreatorTierBannerEffects"
import { CREATOR_PROFILE_BANNERS } from "../../lib/creatorProfileThemes"
import { getBusinessCreatorSpotlight, getBusinessDashboardStats, getBusinessTeamActivityStats, listBusinessEmailFormResponses, toPublicUrl, type BusinessCreatorSpotlightResponse, type BusinessDashboardStats, type BusinessTeamActivityPeriod, type BusinessTeamActivityStats, type EmailFormResponseRow } from "../../lib/api"

const numberFormat = new Intl.NumberFormat("en-US")

const statCards = [
  { key: "emailsReceived", label: "Emails sent to your business", icon: Mail, description: "Across every business email address" },
  { key: "responseRate", label: "Response rate", icon: MessageCircleReply, description: "Creator conversations answered by your team" },
  { key: "contacts", label: "Creator contacts", icon: UsersRound, description: "Unique email addresses in your workspace inbox" },
] as const

export default function BusinessHome() {
  const { overview } = useBusinessWorkspace()
  const canReadInbox = overview.membership.permissions.canReadInbox
  const canSearchCreators = overview.membership.permissions.canSearchCreators
  const canManageTeam = ["owner", "admin"].includes(overview.membership.role) || overview.membership.permissions.canManageTeam
  const [stats, setStats] = useState<BusinessDashboardStats | null>(null)
  const [loading, setLoading] = useState(canReadInbox)
  const [error, setError] = useState("")
  const [activityPeriod, setActivityPeriod] = useState<BusinessTeamActivityPeriod>("7d")
  const [teamActivity, setTeamActivity] = useState<BusinessTeamActivityStats | null>(null)
  const [teamActivityLoading, setTeamActivityLoading] = useState(canReadInbox)
  const [teamActivityError, setTeamActivityError] = useState("")
  const [pendingFormReviews, setPendingFormReviews] = useState<EmailFormResponseRow[]>([])
  const [pendingFormReviewCount, setPendingFormReviewCount] = useState(0)
  const [formReviewsLoading, setFormReviewsLoading] = useState(canReadInbox)
  const [creatorSpotlight, setCreatorSpotlight] = useState<BusinessCreatorSpotlightResponse | null>(null)
  const [creatorSpotlightLoading, setCreatorSpotlightLoading] = useState(canSearchCreators)
  const [contactCreator, setContactCreator] = useState<NonNullable<BusinessCreatorSpotlightResponse["profile"]> | null>(null)
  const [contactNotice, setContactNotice] = useState("")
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
    if (!canSearchCreators) {
      setCreatorSpotlight(null)
      setCreatorSpotlightLoading(false)
      return
    }
    let active = true
    setCreatorSpotlightLoading(true)
    getBusinessCreatorSpotlight()
      .then((result) => { if (active) setCreatorSpotlight(result) })
      .catch(() => { if (active) setCreatorSpotlight(null) })
      .finally(() => { if (active) setCreatorSpotlightLoading(false) })
    return () => { active = false }
  }, [canSearchCreators, overview.workspace.id])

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
    if (!canReadInbox) {
      setPendingFormReviews([])
      setPendingFormReviewCount(0)
      setFormReviewsLoading(false)
      return
    }
    let active = true
    setFormReviewsLoading(true)
    listBusinessEmailFormResponses({ source: "campaign", status: "pending", page: 1, limit: 10 })
      .then((result) => {
        if (!active) return
        setPendingFormReviews(result.responses)
        setPendingFormReviewCount(result.total)
      })
      .catch(() => {
        if (!active) return
        setPendingFormReviews([])
        setPendingFormReviewCount(0)
      })
      .finally(() => { if (active) setFormReviewsLoading(false) })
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
  const pendingFormReviewsHref = "/business/forms?view=responses&source=campaign&status=pending"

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

      {canReadInbox && <section aria-label="Pending form reviews" className="mt-5 overflow-hidden rounded-2xl border border-[#eae6f0] bg-white shadow-[0_4px_16px_rgba(47,43,84,0.035)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0edf5] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f2edfa] text-[#7161a2]"><Bell size={16}/></span>
            <div className="min-w-0"><h2 className="text-xs font-extrabold text-[#302b4e]">Form reviews</h2><p className="mt-0.5 text-[10px] text-[#9690a4]">Campaign forms waiting for your team</p></div>
            {!formReviewsLoading && pendingFormReviewCount > 0 && <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-[#eee8fa] px-1.5 text-[10px] font-black tabular-nums text-[#655393]">{numberFormat.format(pendingFormReviewCount)}</span>}
          </div>
          <Link to={pendingFormReviewsHref} className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-[#655393] hover:underline">{pendingFormReviewCount ? "Review pending" : "Open forms"} <ArrowRight size={12}/></Link>
        </div>
        {formReviewsLoading ? <div className="space-y-2 p-4 sm:p-5" aria-label="Loading pending form reviews"><div className="h-10 animate-pulse rounded-xl bg-[#f6f3fa]"/><div className="h-10 animate-pulse rounded-xl bg-[#f6f3fa]"/></div>
          : pendingFormReviews.length ? <div className="divide-y divide-[#f4f1f7]">
            {pendingFormReviews.slice(0, 3).map((item) => <Link key={item.id} to={pendingFormReviewsHref} className="group flex min-w-0 items-center gap-3 px-4 py-3 transition hover:bg-[#fcfbfe] sm:px-5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#faf6e9] text-[#a18136]"><FileText size={14}/></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-bold text-[#514a68]">{item.recipientName}</span><span className="mt-0.5 block truncate text-[10px] text-[#9690a4]">{item.campaignTitle} · {item.formName}</span></span>
              <span className="shrink-0 text-[9px] font-semibold text-[#a18136]">Pending</span>
              <ArrowRight size={13} className="shrink-0 text-[#aaa4b8] transition group-hover:translate-x-0.5 group-hover:text-[#655393]"/>
            </Link>)}
            {pendingFormReviewCount > 3 && <Link to={pendingFormReviewsHref} className="block px-4 py-2.5 text-center text-[10px] font-bold text-[#655393] hover:bg-[#fcfbfe] sm:px-5">View {numberFormat.format(pendingFormReviewCount - 3)} more pending {pendingFormReviewCount - 3 === 1 ? "response" : "responses"}</Link>}
          </div> : <div className="flex items-center gap-3 px-4 py-4 sm:px-5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700"><FileText size={14}/></span><div><p className="text-[11px] font-bold text-[#514a68]">All caught up</p><p className="mt-0.5 text-[10px] text-[#9690a4]">No campaign form responses are waiting for review.</p></div></div>}
      </section>}

      {(canManageTeam || canSearchCreators) && <div className="mt-5 grid items-stretch gap-5 lg:grid-cols-5">
      {canManageTeam && <aside aria-label="Team overview" className={`${canSearchCreators ? "lg:col-span-3" : "lg:col-span-5"} min-w-0 overflow-hidden rounded-2xl border border-[#eae6f0] bg-white shadow-[0_4px_16px_rgba(47,43,84,0.035)]`}>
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

      {canSearchCreators && <section aria-label="Creator in the spotlight" className={`${canManageTeam ? "lg:col-span-2" : "lg:col-span-5"} flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#eae6f0] bg-white shadow-[0_4px_16px_rgba(47,43,84,0.035)]`}>
        <div className="flex items-center justify-between gap-2 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[#f2edfa] text-[#7161a2]"><Sparkles size={15} /></span><div className="min-w-0"><h2 className="truncate text-xs font-extrabold text-[#302b4e]">Creator in the spotlight</h2><p className="text-[9px] text-[#9690a4]">Today’s niche match</p></div></div>
        </div>
        {creatorSpotlightLoading ? <div className="mx-3 mb-3 overflow-hidden rounded-2xl border border-[#e6e2ec]"><div className="h-[128px] animate-pulse bg-[#f1eef6]" /><div className="px-4 pb-4"><div className="-mt-[14px] flex items-end gap-3"><div className="h-[78px] w-[78px] animate-pulse rounded-[22px] border-4 border-white bg-[#e8e2ef]" /><div className="flex-1"><div className="h-4 w-2/3 animate-pulse rounded bg-[#f1eef6]" /><div className="mt-2 h-4 w-1/2 animate-pulse rounded bg-[#f1eef6]" /></div></div><div className="mt-3 h-10 animate-pulse rounded-full bg-[#f1eef6]" /></div></div>
          : creatorSpotlight?.profile ? <SpotlightCreatorCard spotlight={creatorSpotlight} onContact={setContactCreator} />
          : <div className="flex min-h-[250px] flex-col items-center justify-center px-5 py-8 text-center"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f5f1fb] text-[#7161a2]"><Sparkles size={19} /></span><p className="mt-3 text-xs font-bold text-[#514a68]">No creator match yet</p><p className="mt-1 text-[10px] leading-4 text-[#9690a4]">{creatorSpotlight?.reason || "We’ll feature a creator when we find a profile that matches your business categories."}</p></div>}
      </section>}
      </div>}
      {contactNotice && <p role="status" className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{contactNotice}</p>}
      {contactCreator && <BusinessCreatorContactModal creator={contactCreator} mailboxes={overview.mailboxes} permissions={overview.membership.permissions} role={overview.membership.role} onClose={() => setContactCreator(null)} onSent={() => setContactNotice(import.meta.env.DEV ? `Demo complete for ${contactCreator.name}. No email was sent.` : `Email sent to ${contactCreator.name}. You can follow replies in the selected Business inbox.`)} />}
    </div>
  </section>
}

function SpotlightCreatorCard({ spotlight, onContact }: { spotlight: BusinessCreatorSpotlightResponse; onContact: (creator: NonNullable<BusinessCreatorSpotlightResponse["profile"]>) => void }) {
  const profile = spotlight.profile
  if (!profile) return null
  const banner = CREATOR_PROFILE_BANNERS.find((item) => item.id === profile.bannerTheme) || CREATOR_PROFILE_BANNERS[0]
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()
  const location = profile.location || profile.addresses.map((address) => [address.city, address.country].filter(Boolean).join(", ")).filter(Boolean).join(" · ")
  const bio = profile.bio.trim() || profile.contentStyle.trim()
  const niches = profile.niche.split(/[,;]/).map((value) => value.trim()).filter(Boolean)
  const isTalent = spotlight.isTalent || profile.isTalent
  const planLabel = isTalent ? "Talent" : spotlight.tier && spotlight.tier !== "free" ? spotlight.tier.toUpperCase() : "Free"
  const platformOrder = ["instagram", "tiktok", "youtube"] as const
  const configuredPlatforms = platformOrder.map((platform) => ({ platform, account: profile.socialAccounts[platform] })).filter((item) => Boolean(item.account?.handle))
  const preferredPlatform = profile.socialOrder?.find((platform) => configuredPlatforms.some((item) => item.platform === platform))
  const primarySocial = configuredPlatforms.find((item) => item.platform === preferredPlatform)
    || [...configuredPlatforms].sort((a, b) => Number(b.account?.followers || 0) - Number(a.account?.followers || 0))[0]
  const formatMetric = (value: number | undefined, percent = false) => {
    const numeric = Number(value || 0)
    if (!Number.isFinite(numeric) || numeric <= 0) return "Not shared"
    return percent ? `${numeric.toFixed(1)}%` : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(numeric)
  }
  const spotlightMetrics = primarySocial ? [
    { label: primarySocial.platform === "youtube" ? "Subscribers" : "Followers", value: formatMetric(primarySocial.account?.followers) },
    { label: "Average views", value: formatMetric(primarySocial.account?.avgViews) },
    { label: "Engagement rate", value: formatMetric(primarySocial.account?.engagementRate, true) },
    { label: primarySocial.platform === "instagram" ? "Posts" : "Videos", value: formatMetric(primarySocial.account?.mediaCount) },
  ] : []

  return <article className="group mx-3 mb-3 flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#e6e2ec] bg-white shadow-[0_2px_12px_rgba(47,43,84,0.035)] transition duration-200 hover:border-[#cfc6e2] hover:shadow-[0_10px_26px_rgba(47,43,84,0.1)]">
    <Link to={`/business/creators?creator=${encodeURIComponent(profile.slug)}`} aria-label={`View ${profile.name}'s creator profile`} className="flex min-w-0 flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8b6bc2]">
      <div className={`relative h-[128px] shrink-0 overflow-hidden ${banner.gradient}`}>
        <CreatorProfileBannerArtwork theme={banner.id} />
        <CreatorTierBannerEffects theme={banner.id} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col px-4 pb-3">
        <div className="relative -mt-[14px] flex min-w-0 items-end gap-3">
          <div className="relative z-10 grid h-[78px] w-[78px] shrink-0 place-items-center overflow-hidden rounded-[22px] border-4 border-white bg-gradient-to-br from-[#eee8f8] to-[#fbeaf4] text-lg font-black text-[#66558f] shadow-md transition-transform group-hover:-translate-y-0.5">
            {profile.photoUrl ? <img src={toPublicUrl(profile.photoUrl)} alt={`${profile.name} profile`} className="h-full w-full object-cover" /> : initials || "C"}
          </div>
          <div className="min-w-0 flex-1 pb-0.5">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <h3 className="min-w-0 truncate text-[16px] font-extrabold leading-5 text-[#2f2b54]">{profile.name}</h3>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[8px] font-extrabold uppercase tracking-wide ${isTalent ? "bg-gradient-to-r from-[#7250c7] to-[#d14b91] text-white" : "bg-[#f0eaf8] text-[#655393]"}`}>{planLabel}</span>
            </div>
            {niches.length > 0 && <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1">{niches.slice(0, 2).map((niche) => <span key={niche} className="max-w-full truncate rounded-full bg-[#f3effb] px-2 py-0.5 text-[9px] font-bold text-[#66558f]">{niche}</span>)}{niches.length > 2 && <span className="text-[9px] font-semibold text-[#9690a4]">+{niches.length - 2}</span>}</div>}
          </div>
        </div>
        {bio && <p className={`mt-2 ${location ? "min-h-[40px]" : "min-h-[60px]"} text-[12px] leading-5 text-[#77718f]`} style={{ display: "-webkit-box", WebkitLineClamp: location ? 2 : 3, WebkitBoxOrient: "vertical", overflow: "hidden", textOverflow: "ellipsis" }}>{bio}</p>}
        {!bio && <div className={`mt-2 ${location ? "min-h-[40px]" : "min-h-[60px]"}`} aria-hidden="true" />}
        {location && <p aria-label={`Location: ${location}`} className="mt-1 flex h-4 min-w-0 items-center gap-1 truncate text-[10px] font-medium text-[#89839a]"><MapPin size={10} className="shrink-0" /><span className="truncate">{location}</span></p>}
        {spotlightMetrics.length > 0 && <div className="mt-3 grid grid-cols-2 gap-2">{spotlightMetrics.map((metric) => <div key={metric.label} className="min-w-0 rounded-xl border border-[#efecf3] bg-[#fcfbfd] px-2.5 py-2"><p className="truncate text-[9px] font-bold text-[#9690a4]">{metric.label}</p><p className={`mt-1 truncate text-[14px] font-black leading-5 tabular-nums ${metric.value === "Not shared" ? "text-[#aaa4b8]" : "text-[#383254]"}`}>{metric.value}</p><p className="mt-0.5 truncate text-[9px] font-semibold text-[#8a7db5]">{primarySocial?.platform === "youtube" ? "YouTube" : primarySocial?.platform === "tiktok" ? "TikTok" : "Instagram"}</p></div>)}</div>}
      </div>
    </Link>
    <div className="px-4 pb-4 pt-1"><button type="button" onClick={() => onContact(profile)} disabled={!profile.platformEmail && !import.meta.env.DEV} title={!profile.platformEmail && !import.meta.env.DEV ? "Creator contact address unavailable" : `Contact ${profile.name}`} className={`inline-flex h-9 w-full items-center justify-center gap-2 rounded-full gradient-brand px-4 text-[11px] font-bold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:bg-[#efedf3] disabled:bg-none disabled:text-[#9b95a7]`}><Mail size={13} /> Contact creator</button></div>
  </article>
}
