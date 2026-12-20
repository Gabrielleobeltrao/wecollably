import { Link, useOutletContext } from "react-router-dom"
import { useEffect, useMemo, useState } from "react"
import { ArrowUpRight, CheckCircle2, DollarSign, Inbox, Mail, Search, Send, UsersRound, X, RefreshCw } from "lucide-react"
import { getTalentCreatorConversation, getTalentManagerInbox, getTalentManagerOverviewMetrics, listTalentCreatorConversations, listTalentOffers, replyToTalentCreatorConversation, sendTalentCreatorEmail, type TalentEmailConversationRow, type TalentManagerInboxResponse, type TalentManagerOverviewMetrics, type TalentOffer, type TalentWorkspaceOverview } from "../lib/api"
import { TalentPeerChatButton } from "../components/talent/TalentPeerChat"
import TalentTemplatePicker from "../components/talent/TalentTemplatePicker"
import { formatTalentMoney, type TalentFinancePeriod } from "../lib/talentFinance"

function Metric({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return <div className="rounded-2xl border border-[#ece9f1] bg-white p-3 sm:p-4"><div className="text-[10px] font-semibold text-[#878198]">{label}</div><div className="mt-1.5 text-xl font-extrabold tracking-tight text-[#2a2540]">{value}</div>{hint && <div className="mt-1 text-[9px] text-[#a09aaf]">{hint}</div>}</div>
}

function FinanceMetric({ label, value, hint, received = false }: { label: string; value: string; hint: string; received?: boolean }) {
  return <div className="min-w-0 rounded-2xl border border-[#e9e3f0] bg-white p-3.5 shadow-[0_4px_16px_-14px_rgba(58,42,94,.32)] sm:p-4">
    <div className="flex items-center gap-2"><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${received ? "bg-[#eaf7f1] text-[#23825f]" : "bg-[#f1edfa] text-[#6e5aa4]"}`}><DollarSign size={15}/></span><span className="min-w-0 text-[10px] font-bold leading-4 text-[#6f687e]">{label}</span></div>
    <div className="mt-3 break-words text-lg font-extrabold leading-tight tracking-tight text-[#2a2540] sm:text-xl">{value}</div>
    <div className="mt-1.5 text-[9px] leading-4 text-[#9690a2]">{hint}</div>
  </div>
}

function escapeTalentEmailHtml(value: string) {
  return `<p>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/\n/g, "<br/>")}</p>`
}

export default function TalentManagerWorkspace() {
  const { workspace } = useOutletContext<{ workspace: TalentWorkspaceOverview }>()
  const [search, setSearch] = useState("")
  const [selectedId, setSelectedId] = useState("")
  const [composeOpen, setComposeOpen] = useState(false)
  const [reviewSend, setReviewSend] = useState(false)
  const [toText, setToText] = useState("")
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState("")
  const [sendResult, setSendResult] = useState<{ sent: number; failed: number } | null>(null)
  const [sentCounts, setSentCounts] = useState<Record<string, number>>({})
  const [threads, setThreads] = useState<TalentEmailConversationRow[]>([])
  const [offers, setOffers] = useState<TalentOffer[]>([])
  const [offersLoading, setOffersLoading] = useState(false)
  const [financePeriod, setFinancePeriod] = useState<TalentFinancePeriod>("lifetime")
  const [overviewMetrics, setOverviewMetrics] = useState<TalentManagerOverviewMetrics | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [recentConversations, setRecentConversations] = useState<TalentManagerInboxResponse["conversations"]>([])
  const [recentLoading, setRecentLoading] = useState(false)
  const [threadsLoading, setThreadsLoading] = useState(false)
  const [threadsError, setThreadsError] = useState("")
  const [openThread, setOpenThread] = useState<any>(null)
  const [threadLoading, setThreadLoading] = useState(false)
  const [replyText, setReplyText] = useState("")
  const [replyReview, setReplyReview] = useState(false)
  const [replySending, setReplySending] = useState(false)
  const [replyError, setReplyError] = useState("")
  const manager = workspace.manager
  const creators = useMemo(() => (manager?.creators || []).filter((row) => `${row.creator.name} ${row.creator.username}`.toLowerCase().includes(search.toLowerCase())), [manager?.creators, search])
  const managedCreatorIds = (manager?.creators || []).map((row) => row.creator.id).join(",")
  const selected = (manager?.creators || []).find((row) => row.creator.id === selectedId) || (manager?.creators || [])[0]
  const recentThreads = useMemo(() => [...threads].sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()).slice(0, 5), [threads])
  const totals = (manager?.creators || []).reduce((sum, row) => ({ sent: sum.sent + row.activity.sent, received: sum.received + row.activity.received, conversations: sum.conversations + row.activity.activeConversations, unread: sum.unread + row.activity.unreadConversations }), { sent: 0, received: 0, conversations: 0, unread: 0 })
  const offerCounts = useMemo(() => offers.reduce((sum, offer) => {
    if (offer.status === "pending") sum.pending += 1
    else if (offer.status === "approved") sum.accepted += 1
    else if (offer.status === "declined" || offer.status === "cancelled") sum.declined += 1
    else if (offer.status === "expired") sum.expired += 1
    return sum
  }, { pending: 0, accepted: 0, declined: 0, expired: 0 }), [offers])
  const selectedOfferCounts = useMemo(() => offers.filter((offer) => offer.creatorId === selected?.creator.id).reduce((sum, offer) => {
    if (offer.status === "pending") sum.pending += 1
    else if (offer.status === "approved") sum.accepted += 1
    else if (offer.status === "declined" || offer.status === "cancelled") sum.declined += 1
    else if (offer.status === "expired") sum.expired += 1
    return sum
  }, { pending: 0, accepted: 0, declined: 0, expired: 0 }), [offers, selected?.creator.id])
  useEffect(() => {
    if (!selectedId && manager?.creators.length) setSelectedId(manager.creators[0].creator.id)
  }, [manager?.creators, selectedId])
  const refreshThreads = async (creatorId: string) => {
    setThreadsLoading(true)
    setThreadsError("")
    try { setThreads(await listTalentCreatorConversations(creatorId)) }
    catch (error) { setThreadsError(error instanceof Error ? error.message : "Could not load email threads") }
    finally { setThreadsLoading(false) }
  }
  const loadThread = async (creatorId: string, conversationId: string) => {
    setThreadLoading(true)
    setReplyError("")
    setReplyReview(false)
    setReplyText("")
    try { setOpenThread((await getTalentCreatorConversation(creatorId, conversationId)).conversation) }
    catch (error) { setReplyError(error instanceof Error ? error.message : "Could not load email thread") }
    finally { setThreadLoading(false) }
  }
  useEffect(() => {
    setComposeOpen(false)
    setReviewSend(false)
    setSendResult(null)
    setOpenThread(null)
    setThreads([])
    if (selected) void refreshThreads(selected.creator.id)
  }, [selected?.creator.id])
  useEffect(() => {
    if (!managedCreatorIds) { setRecentConversations([]); return }
    let active = true
    setRecentLoading(true)
    getTalentManagerInbox({ limit: 10 })
      .then((result) => { if (active) setRecentConversations(result.conversations.slice(0, 5)) })
      .catch(() => { if (active) setRecentConversations([]) })
      .finally(() => { if (active) setRecentLoading(false) })
    return () => { active = false }
  }, [managedCreatorIds])
  useEffect(() => {
    if (!managedCreatorIds) { setOffers([]); return }
    let active = true
    const refreshOffers = async () => {
      setOffersLoading(true)
      try { const result = await listTalentOffers(undefined, "manager"); if (active) setOffers(result) }
      catch { if (active) setOffers([]) }
      finally { if (active) setOffersLoading(false) }
    }
    void refreshOffers()
    window.addEventListener("talent:offers-updated", refreshOffers)
    return () => { active = false; window.removeEventListener("talent:offers-updated", refreshOffers) }
  }, [managedCreatorIds])
  useEffect(() => {
    if (!manager?.creators.length) { setOverviewMetrics(null); return }
    let active = true
    setOverviewLoading(true)
    getTalentManagerOverviewMetrics(financePeriod)
      .then((result) => { if (active) setOverviewMetrics(result) })
      .catch(() => { if (active) setOverviewMetrics(null) })
      .finally(() => { if (active) setOverviewLoading(false) })
    return () => { active = false }
  }, [financePeriod, managedCreatorIds])
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("wecollably:talent-selected-creator", { detail: { creatorId: selected?.creator.id } }))
  }, [selected?.creator.id])
  if (manager?.status === "paused") return <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 sm:p-8"><div className="text-xs font-extrabold uppercase tracking-widest text-amber-700">Manager access paused</div><h2 className="mt-2 text-xl font-bold text-[#302b3f]">Your Talent workspace is temporarily paused</h2><p className="mt-2 max-w-xl text-sm leading-6 text-[#746d7e]">The platform administrator can reactivate access. Your normal Creator workspace remains available.</p></div>

  return <div className="space-y-6">
    <section className="overflow-hidden rounded-[26px] bg-gradient-to-r from-[#4e4694] via-[#7555ad] to-[#c13c99] p-5 text-white shadow-sm sm:p-7">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider"><UsersRound size={13} />Talent Manager</div><h2 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">Your creator roster</h2><p className="mt-2 max-w-xl text-sm leading-6 text-white/80">A separate workspace for the creators assigned to you. Switch between profiles to review activity and keep work organized.</p></div><div className="rounded-2xl border border-white/20 bg-white/10 px-4 py-3"><div className="text-[10px] font-bold uppercase tracking-wider text-white/70">Active creators</div><div className="mt-1 text-2xl font-extrabold">{manager?.creators.length || 0}</div></div></div>
    </section>

    {selected && <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="text-xs font-extrabold text-[#38334e]">Manager overview</h3><p className="mt-0.5 text-[10px] text-[#918ba0]">Activity and offer totals across your managed creators</p></div><label className="flex items-center gap-2 text-[10px] font-semibold text-[#878197]">Period<select value={financePeriod} onChange={(event) => setFinancePeriod(event.target.value as TalentFinancePeriod)} className="h-8 rounded-lg border border-[#e6e2ef] bg-white px-2 text-[10px] font-bold text-[#514a66] outline-none focus:border-[#9985ca]"><option value="lifetime">Lifetime</option><option value="month">Last 30 days</option><option value="week">Last 7 days</option></select></label></div>
      <div className="overflow-x-auto pb-1"><div className="grid min-w-[720px] grid-cols-5 gap-3">
        <Metric label="Emails sent" value={overviewLoading ? "—" : overviewMetrics?.sent ?? totals.sent + Object.values(sentCounts).reduce((sum, count) => sum + count, 0)} hint="Across Talent inboxes" />
        <Metric label="Open conversations" value={overviewLoading ? "—" : overviewMetrics?.openConversations ?? totals.conversations} hint="Across Talent inboxes" />
        <Metric label="Unread conversations" value={overviewLoading ? "—" : overviewMetrics?.unreadConversations ?? totals.unread} hint="Across Talent inboxes" />
        <Metric label="Offers waiting" value={overviewLoading ? "—" : overviewMetrics?.offersWaiting ?? offerCounts.pending} hint="Across managed creators" />
        <Metric label="Offers accepted" value={overviewLoading ? "—" : overviewMetrics?.offersAccepted ?? offerCounts.accepted} hint="Across managed creators" />
      </div></div>
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <FinanceMetric label="Creator payout · pending" value={overviewLoading ? "—" : formatTalentMoney(overviewMetrics?.finance.creatorPending || {})} hint="Net creator amount, not marked paid" />
        <FinanceMetric label="Creator payout · received" value={overviewLoading ? "—" : formatTalentMoney(overviewMetrics?.finance.creatorReceived || {})} hint="Net creator amount, marked paid" received />
        <FinanceMetric label="Talent fee · pending" value={overviewLoading ? "—" : formatTalentMoney(overviewMetrics?.finance.feePending || {})} hint="20% fee on pending payouts" />
        <FinanceMetric label="Talent fee · received" value={overviewLoading ? "—" : formatTalentMoney(overviewMetrics?.finance.feeReceived || {})} hint="20% fee on paid campaigns" received />
      </div>
    </section>}

    {manager?.creators.length ? <section className="grid gap-4 lg:grid-cols-[minmax(220px,.75fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
      <div className="overflow-hidden rounded-3xl border border-[#eae7f0] bg-white lg:flex lg:h-[560px] lg:flex-col">
        <div className="shrink-0 border-b border-[#f0edf4] p-4 sm:p-5"><h3 className="text-sm font-extrabold text-[#2c2742]">Managed creators</h3><div className="relative mt-3"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9a94a8]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a creator" disabled={composeOpen || Boolean(openThread) || threadLoading} className="h-10 w-full rounded-xl border border-[#e9e5ef] bg-[#fbfaff] pl-9 pr-3 text-xs outline-none focus:border-[#9985ca] disabled:opacity-60" /></div></div>
        <div className="p-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">{creators.map((row) => <button key={row.creator.id} type="button" disabled={composeOpen || Boolean(openThread) || threadLoading} onClick={() => setSelectedId(row.creator.id)} className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition disabled:cursor-not-allowed ${selected?.creator.id === row.creator.id ? "bg-[#f4f0fb]" : "hover:bg-[#faf9fc]"}`}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#e8e0fb] to-[#f8e3f1] text-sm font-extrabold text-[#6553a3]">{row.creator.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold text-[#302b43]">{row.creator.name}</span><span className="mt-1 block truncate text-[10px] text-[#8c869b]">{row.creator.username ? `@${row.creator.username}` : "Creator account"}</span></span><ArrowUpRight size={15} className="text-[#a29bb0]" /></button>)}{!creators.length && <p className="p-4 text-xs text-[#898398]">No creators match that search.</p>}</div>
      </div>
      <section className="overflow-hidden rounded-3xl border border-[#eae7f0] bg-white">
        <div className="flex items-center justify-between gap-2 border-b border-[#f0edf4] px-4 py-3.5"><div><h3 className="text-xs font-extrabold text-[#302b43]">Recent contacts</h3><p className="mt-0.5 text-[9px] text-[#918ba0]">Latest activity across your creators</p></div><Link to="/talent/inbox" className="text-[10px] font-bold text-[#6b5aa1] hover:underline">View inbox</Link></div>
        <div className="divide-y divide-[#f1eef5] px-3">
          {recentLoading && !recentConversations.length ? <div className="space-y-3 py-4">{[0, 1, 2].map((item) => <div key={item} className="animate-pulse"><div className="h-2.5 w-2/5 rounded bg-[#f0edf4]"/><div className="mt-2 h-2 w-4/5 rounded bg-[#f5f2f8]"/></div>)}</div>
            : recentConversations.length ? recentConversations.map((conversation) => <button key={`${conversation.creatorId}:${conversation.id}`} type="button" onClick={() => { setSearch(""); setSelectedId(conversation.creatorId); void loadThread(conversation.creatorId, conversation.id) }} className="flex w-full items-center gap-2.5 py-3 text-left hover:bg-[#fbfaff]"><span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${conversation.unreadCount > 0 ? "bg-[#f8eaf4] text-[#b33b8c]" : "bg-[#f3f0f8] text-[#71658f]"}`}><Mail size={14}/></span><span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-bold text-[#39344e]">{conversation.recipient}</span><span className="mt-0.5 block truncate text-[9px] text-[#817b90]">{conversation.subject || "(no subject)"} · {conversation.creator?.name || "Creator"}</span></span>{conversation.unreadCount > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-gradient-to-r from-[#df4ca4] to-[#7451c7] px-1 text-[9px] font-extrabold text-white">{conversation.unreadCount}</span>}</button>)
            : <div className="px-2 py-6 text-center"><Inbox size={18} className="mx-auto text-[#b1aabe]"/><p className="mt-2 text-[10px] font-semibold text-[#77718c]">No recent contacts</p><p className="mt-1 text-[9px] text-[#9993a7]">New creator conversations will show here.</p></div>}
        </div>
      </section>
      </div>

      {selected && <div className="min-w-0 rounded-3xl border border-[#eae7f0] bg-white p-5 sm:p-6 lg:col-span-2"><div className="flex flex-col justify-between gap-4 border-b border-[#f0edf4] pb-5 sm:flex-row sm:items-center"><div className="flex min-w-0 items-center gap-3"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#f1ebfa] text-base font-extrabold text-[#6553a3]">{selected.creator.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><div className="min-w-0"><div className="truncate text-lg font-extrabold text-[#2c2742]">{selected.creator.name}</div><div className="mt-1 truncate text-xs text-[#8a8498]">{selected.creator.username ? `@${selected.creator.username}` : "Creator account"}</div></div></div><span className="w-fit rounded-full bg-emerald-50 px-3 py-1.5 text-[10px] font-extrabold text-emerald-700">Active relationship</span></div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3"><Metric label="Emails sent" value={selected.activity.sent + (sentCounts[selected.creator.id] || 0)} /><Metric label="Emails received" value={selected.activity.received} /><Metric label="Open conversations" value={selected.activity.activeConversations} /><Metric label="Unread" value={selected.activity.unreadConversations} /><Metric label="Offers waiting" value={offersLoading ? "—" : selectedOfferCounts.pending} /><Metric label="Offers accepted" value={offersLoading ? "—" : selectedOfferCounts.accepted} /></div>
          <div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => { setComposeOpen(true); setSendError(""); setSendResult(null) }} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white shadow-sm transition hover:brightness-105"><Mail size={14} />Compose as {selected.creator.name.split(" ")[0]}</button><TalentPeerChatButton creatorId={selected.creator.id} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e4deed] bg-white px-4 text-xs font-bold text-[#66558f] transition hover:bg-[#f8f5fc]" label={`Message ${selected.creator.name.split(" ")[0]}`} /></div>
          <div className="mt-6 border-t border-[#f0edf4] pt-5"><div className="flex items-center justify-between gap-3"><div><h4 className="text-xs font-extrabold text-[#38334e]">Talent email threads</h4><p className="mt-1 text-[10px] text-[#918ba0]">Private to you and this creator’s managed workspace.</p></div><button type="button" onClick={() => void refreshThreads(selected.creator.id)} disabled={threadsLoading} aria-label="Refresh email threads" className="grid h-9 w-9 place-items-center rounded-xl border border-[#e9e5ef] text-[#746b8c] disabled:opacity-50"><RefreshCw size={14} className={threadsLoading ? "animate-spin" : ""} /></button></div>{threadsError && <p role="alert" className="mt-3 text-xs text-rose-600">{threadsError.replaceAll("_", " ")}</p>}{threadsLoading && !threads.length ? <p className="mt-4 text-xs text-[#8c869b]">Loading threads…</p> : threads.length ? <div className="mt-3 max-h-[300px] overflow-y-auto divide-y divide-[#f1eef5]">{recentThreads.map((thread) => <button key={thread.id} type="button" onClick={() => void loadThread(selected.creator.id, thread.id)} className="flex w-full items-center gap-3 py-3 text-left hover:bg-[#fbfaff]"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${thread.unreadCount ? "bg-[#f7e9f3] text-[#b33b8c]" : "bg-[#f2eff7] text-[#6e6390]"}`}><Mail size={15} /></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-bold text-[#39344e]">{thread.subject || "(no subject)"}</span><span className="mt-1 block truncate text-[10px] text-[#898398]">{thread.recipient} · {thread.latest?.direction === "inbound" ? "Reply received" : "Sent by manager"}</span></span>{thread.unreadCount > 0 && <span className="rounded-full bg-gradient-to-r from-[#df4ca4] to-[#7451c7] px-2 py-1 text-[9px] font-extrabold text-white">{thread.unreadCount} new</span>}</button>)}</div> : <p className="mt-4 text-xs text-[#8c869b]">No Talent email threads yet.</p>}</div>
      </div>}
    </section> : <section className="rounded-3xl border border-dashed border-[#dcd6e8] bg-white p-8 text-center"><UsersRound size={26} className="mx-auto text-[#8b79bd]" /><h3 className="mt-3 text-sm font-extrabold text-[#342f49]">Your roster is being set up</h3><p className="mx-auto mt-2 max-w-md text-xs leading-5 text-[#858095]">When the Admin links creator accounts to you, they’ll appear here with a separate activity overview.</p></section>}
    <div className="flex items-center gap-2 px-1 text-[10px] text-[#9993a7]"><Mail size={13} /> Activity counts are based on each linked creator account. Your own account usage and credits are excluded.</div>
    {composeOpen && selected && <div className="fixed inset-0 z-[300] flex items-center justify-center bg-[#201c35]/40 p-3 backdrop-blur-[2px] sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !sending) setComposeOpen(false) }}><section role="dialog" aria-modal="true" aria-labelledby="talent-compose-title" className="max-h-[94dvh] w-full max-w-xl overflow-y-auto rounded-[26px] bg-white p-5 shadow-2xl sm:p-7"><div className="flex items-start justify-between gap-4"><div><div className="text-[10px] font-extrabold uppercase tracking-[.16em] text-[#806bb8]">Send on behalf of</div><h3 id="talent-compose-title" className="mt-1 text-xl font-extrabold text-[#2b2640]">{selected.creator.name}</h3><p className="mt-1 text-xs text-[#878197]">The email uses the creator’s WeCollably sender identity and email allowance.</p></div><button type="button" disabled={sending} onClick={() => setComposeOpen(false)} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f4f2f7] text-[#69627b] disabled:opacity-40"><X size={17} /></button></div>
      {sendResult ? <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5"><CheckCircle2 size={22} className="text-emerald-600" /><div className="mt-2 text-sm font-extrabold text-emerald-800">{sendResult.sent} email{sendResult.sent === 1 ? "" : "s"} sent from {selected.creator.name}’s account</div>{sendResult.failed > 0 && <p className="mt-1 text-xs text-amber-800">{sendResult.failed} recipient{sendResult.failed === 1 ? "" : "s"} could not be sent. Check the recipient addresses and creator’s email allowance.</p>}<p className="mt-2 text-[11px] text-emerald-800">This send is recorded as your action in the creator’s account.</p><button type="button" onClick={() => setComposeOpen(false)} className="mt-4 h-9 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white">Done</button></div> : <form className="mt-6 space-y-4" onSubmit={(event) => { event.preventDefault(); setSendError(""); setReviewSend(true) }}>
        <label className="block text-xs font-bold text-[#514b63]">To <span className="ml-1 font-normal text-[#918ba0]">Separate multiple addresses with commas</span><input required type="text" value={toText} onChange={(event) => setToText(event.target.value)} placeholder="brand@example.com" disabled={reviewSend || sending} className="mt-1.5 h-11 w-full rounded-xl border border-[#e6e2ed] bg-white px-3 text-sm outline-none focus:border-[#9985ca] disabled:bg-[#f8f7fa]" /></label>
        <TalentTemplatePicker onApply={(template) => { setSubject(template?.subject || ""); setBody(template?.body || "") }} disabled={reviewSend || sending} />
        <label className="block text-xs font-bold text-[#514b63]">Subject<input required maxLength={500} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder="Partnership inquiry" disabled={reviewSend || sending} className="mt-1.5 h-11 w-full rounded-xl border border-[#e6e2ed] bg-white px-3 text-sm outline-none focus:border-[#9985ca] disabled:bg-[#f8f7fa]" /></label>
        <label className="block text-xs font-bold text-[#514b63]">Message<textarea required maxLength={50000} rows={7} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write the message to send…" disabled={reviewSend || sending} className="mt-1.5 w-full resize-y rounded-xl border border-[#e6e2ed] bg-white p-3 text-sm leading-6 outline-none focus:border-[#9985ca] disabled:bg-[#f8f7fa]" /></label>
        {sendError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">{sendError.replaceAll("_", " ")}</div>}
        {reviewSend ? <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4"><div className="text-xs font-extrabold text-amber-900">Confirm email send</div><p className="mt-1 text-xs leading-5 text-amber-900/80">This will send {toText.split(/[;,\s]+/).filter(Boolean).length} message(s) from <strong>{selected.creator.name}</strong>. The creator’s plan and email allowance apply. Your manager identity will be recorded on the sent messages.</p><div className="mt-3 flex gap-2"><button type="button" disabled={sending} onClick={() => setReviewSend(false)} className="h-9 rounded-xl border border-amber-300 bg-white px-3 text-xs font-bold text-amber-900">Back to edit</button><button type="button" disabled={sending} onClick={async () => { setSending(true); setSendError(""); try { const recipients = toText.split(/[;,\s]+/).map((email) => email.trim()).filter(Boolean); const result = await sendTalentCreatorEmail(selected.creator.id, { toEmails: recipients, subject, text: body, html: escapeTalentEmailHtml(body) }); if (!result.sent && result.failed.length) { setSendError(result.failed[0].error || "send_failed"); setReviewSend(false); return } setSentCounts((current) => ({ ...current, [selected.creator.id]: (current[selected.creator.id] || 0) + result.sent })); setSendResult({ sent: result.sent, failed: result.failed.length }); void refreshThreads(selected.creator.id) } catch (error) { setSendError(error instanceof Error ? error.message : "send_failed") } finally { setSending(false) } }} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white disabled:opacity-50"><Send size={13} />{sending ? "Sending…" : "Send from creator account"}</button></div></div> : <button type="submit" className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white"><CheckCircle2 size={14} />Review before sending</button>}
      </form>}</section></div>}
    {(openThread || threadLoading) && selected && <div className="fixed inset-0 z-[310] flex items-center justify-center bg-[#201c35]/45 p-3 backdrop-blur-[2px] sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !replySending) setOpenThread(null) }}><section role="dialog" aria-modal="true" aria-labelledby="talent-thread-title" className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[26px] bg-white shadow-2xl"><header className="flex items-start justify-between gap-4 border-b border-[#eeeaf3] p-5 sm:p-6"><div className="min-w-0"><div className="text-[10px] font-extrabold uppercase tracking-[.16em] text-[#806bb8]">Private Talent thread · {selected.creator.name}</div><h3 id="talent-thread-title" className="mt-1 truncate text-lg font-extrabold text-[#2b2640]">{openThread?.subject || "Email conversation"}</h3><p className="mt-1 truncate text-xs text-[#878197]">{openThread?.recipient || "Loading conversation…"}</p></div><button type="button" disabled={replySending} onClick={() => setOpenThread(null)} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#f4f2f7] text-[#69627b]"><X size={17} /></button></header>
      {threadLoading ? <div className="p-8 text-center text-xs text-[#8b849e]">Loading private email thread…</div> : <><div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#faf9fc] p-4 sm:p-6">{(openThread?.messages || []).map((message: any) => <article key={message.id} className={`max-w-[92%] rounded-2xl border p-4 ${message.direction === "outbound" ? "ml-auto border-[#ded8ef] bg-[#f2eff9]" : "mr-auto border-[#e8e5ed] bg-white"}`}><div className="flex items-center justify-between gap-3"><span className="text-[10px] font-extrabold text-[#4a4364]">{message.direction === "outbound" ? (message.sentByManager ? "Sent by you" : message.sentByPreviousManager ? "Sent by previous manager" : selected.creator.name) : (message.fromName || "Brand")}</span><span className="text-[9px] text-[#938da1]">{new Date(message.createdAt).toLocaleString()}</span></div><p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-[#484258]">{message.text || String(message.html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || "(No text preview)"}</p><div className="mt-2 text-[9px] font-semibold text-[#9a94a8]">{message.status}</div></article>)}</div>
      <div className="border-t border-[#eeeaf3] p-4 sm:p-5">{replyError && <div role="alert" className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-700">{replyError.replaceAll("_", " ")}</div>}{replyReview ? <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4"><div className="text-xs font-extrabold text-amber-900">Confirm reply from {selected.creator.name}</div><p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs leading-5 text-amber-900/80">{replyText}</p><div className="mt-3 flex gap-2"><button type="button" disabled={replySending} onClick={() => setReplyReview(false)} className="h-9 rounded-xl border border-amber-300 bg-white px-3 text-xs font-bold text-amber-900">Back to edit</button><button type="button" disabled={replySending} onClick={async () => { setReplySending(true); setReplyError(""); try { await replyToTalentCreatorConversation(selected.creator.id, openThread.id, { text: replyText, html: escapeTalentEmailHtml(replyText) }); const refreshed = await getTalentCreatorConversation(selected.creator.id, openThread.id); setOpenThread(refreshed.conversation); setReplyText(""); setReplyReview(false); void refreshThreads(selected.creator.id) } catch (error) { setReplyError(error instanceof Error ? error.message : "send_failed") } finally { setReplySending(false) } }} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white disabled:opacity-50"><Send size={13} />{replySending ? "Sending…" : "Send reply"}</button></div></div> : <form onSubmit={(event) => { event.preventDefault(); setReplyError(""); setReplyReview(true) }} className="space-y-3"><label className="block text-xs font-bold text-[#514b63]">Reply<textarea required maxLength={50000} rows={3} value={replyText} onChange={(event) => setReplyText(event.target.value)} placeholder="Write a reply…" className="mt-1.5 w-full resize-y rounded-xl border border-[#e6e2ed] p-3 text-sm leading-6 outline-none focus:border-[#9985ca]" /></label><button type="submit" className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white"><CheckCircle2 size={13} />Review reply</button></form>}</div></>}
      </section></div>}
  </div>
}
