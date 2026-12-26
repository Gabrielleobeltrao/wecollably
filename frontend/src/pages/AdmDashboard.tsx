import { useEffect, useState, type ReactNode } from "react"
import { Link, useNavigate } from "react-router-dom"
import {
  Users, Building2, MessageCircle, Send, TrendingUp, CheckCircle2, ArrowRight, Crown, ShieldCheck, Bot,
  Mail, AlertCircle, Repeat, Tag as TagIcon, Inbox as InboxIcon, UserPlus, Calendar,
  DollarSign, TrendingDown, Clock, Sparkles, MailCheck, AlertTriangle, Eye, Wallet,
  LogIn, Activity, Timer, Gift, RefreshCw, Smartphone, Bell, Copy, ChevronDown,
} from "lucide-react"
import {
  fetchAdminOverview, getAdminEmailAddonOverview, getAdminPushOverview, getAdminSystemPopups,
  getAdminTalentFinancialSummary,
  getMarketingStats, isAdmin, toPublicUrl,
  getAdminAffiliateWithdrawals, updateAffiliateWithdrawalSettings, adminDecideAffiliateWithdrawal, adminRetryAffiliateWithdrawalNotification,
  getAdminAiTeamUsage, getAdminAiTeamPlatformControl, updateAdminAiTeamPlatformControl, getAdminAiTeamBrandIntelligence,
  type AdminNotificationWindow, type AdminOverview, type AdminEmailAddonOverview, type AdminPushOverview, type AdminSystemPopupsOverview,
  type MarketingStatsResponse,
  type AffiliateWithdrawalSettings, type AdminAffiliateWithdrawal, type AdminTalentFinancialSummary,
  type AiTeamUsage, type AdminAiTeamPlatformControl, type AdminBrandIntelligenceRow,
} from "../lib/api"
import BrandSignalsModal from "../components/admin/BrandSignalsModal"
import AdminOverviewListsModal from "../components/admin/AdminOverviewListsModal"
import AdminHunterOverviewCard from "../components/admin/AdminHunterOverviewCard"
import AdminTalentOverviewCard from "../components/admin/AdminTalentOverviewCard"

function fmtDate(iso?: string): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

function fmtRelative(iso?: string): string {
  if (!iso) return "—"
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return "now"
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  const d = Math.floor(h / 24)
  if (d < 7) return `${d}d`
  return fmtDate(iso)
}

function pctChange(current: number, prev: number): { value: number; up: boolean } | null {
  if (!prev) return null
  const diff = ((current - prev) / prev) * 100
  return { value: Math.abs(Math.round(diff)), up: diff >= 0 }
}

type RangeKey = "today" | "24h" | "7d" | "30d" | "90d" | "all" | "custom"
const RANGE_LABELS: Record<RangeKey, string> = { today: "Today", "24h": "Last 24 hours", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", all: "All time", custom: "Custom range" }
const RANGE_DAYS:   Record<Exclude<RangeKey, "custom" | "24h" | "today" | "all">, number> = { "7d": 7, "30d": 30, "90d": 90 }

function todayISO()      { return new Date().toISOString().slice(0, 10) }
function daysAgoISO(n: number) { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10) }
function newYorkDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date)
  return Object.fromEntries(parts.map(part => [part.type, part.value])) as Record<string, string>
}

export default function AdmDashboard() {
  const navigate = useNavigate()
  const [data, setData] = useState<AdminOverview | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [range, setRange] = useState<RangeKey>(() => {
    const saved = localStorage.getItem("admOverview.range") as RangeKey | null
    return saved && ["today", "24h", "7d", "30d", "90d", "all", "custom"].includes(saved) ? saved : "30d"
  })
  const [customFrom, setCustomFrom] = useState<string>(() => localStorage.getItem("admOverview.from") || daysAgoISO(30))
  const [customTo, setCustomTo]     = useState<string>(() => localStorage.getItem("admOverview.to")   || todayISO())
  const [pickerOpen, setPickerOpen] = useState(false)
  const [marketingStats, setMarketingStats] = useState<MarketingStatsResponse | null>(null)
  const [marketingStatsLoading, setMarketingStatsLoading] = useState(true)
  const [marketingStatsError, setMarketingStatsError] = useState<string | null>(null)
  const [systemPopups, setSystemPopups] = useState<AdminSystemPopupsOverview | null>(null)
  const [appPush, setAppPush] = useState<AdminPushOverview | null>(null)
  const [notificationWindow, setNotificationWindow] = useState<AdminNotificationWindow>("24h")
  const [usageWindow, setUsageWindow] = useState<AdminNotificationWindow>("24h")
  const [aiTeamUsageWindow, setAiTeamUsageWindow] = useState<AdminNotificationWindow>("30d")
  const [notificationMetricsLoading, setNotificationMetricsLoading] = useState(true)
  const [notificationMetricsError, setNotificationMetricsError] = useState(false)
  const [affiliateRefreshToken, setAffiliateRefreshToken] = useState(0)
  const [talentFinancial, setTalentFinancial] = useState<AdminTalentFinancialSummary | null>(null)
  const [talentFinancialLoading, setTalentFinancialLoading] = useState(true)
  const [emailAddonOverview, setEmailAddonOverview] = useState<AdminEmailAddonOverview | null>(null)
  const [emailAddonLoading, setEmailAddonLoading] = useState(true)
  const [emailAddonYtd, setEmailAddonYtd] = useState<AdminEmailAddonOverview | null>(null)
  const [emailAddonYtdLoading, setEmailAddonYtdLoading] = useState(true)
  const [brandSignalHighlights, setBrandSignalHighlights] = useState<AdminBrandIntelligenceRow[]>([])
  const [brandSignalHighlightsLoading, setBrandSignalHighlightsLoading] = useState(true)
  const [brandSignalsOpen, setBrandSignalsOpen] = useState(false)
  const [overviewListOpen, setOverviewListOpen] = useState<"signups" | "brands" | "topCreators" | null>(null)

  const rangeDays = range === "custom" || range === "24h" || range === "today" || range === "all" ? null : RANGE_DAYS[range]

  // Gate admin
  useEffect(() => {
    let alive = true
    ;(async () => {
      const ok = await isAdmin().catch(() => false)
      if (!ok && alive) navigate("/HomeCreator", { replace: true })
    })()
    return () => { alive = false }
  }, [navigate])

  // Stale-while-revalidate: mantém `data` entre refetches pra não dar flash
  // de unmount/remount na troca de filtros. `loading` cobre só primeira carga
  // (data === null); subsequente usa `refreshing` (dim discreto, mesmo conteúdo).
  const [refreshing, setRefreshing] = useState(false)
  useEffect(() => {
    let alive = true
    localStorage.setItem("admOverview.range", range)
    if (range === "custom") {
      localStorage.setItem("admOverview.from", customFrom)
      localStorage.setItem("admOverview.to", customTo)
    }
    ;(async () => {
      try {
        if (data) setRefreshing(true)
        else      setLoading(true)
        const d = range === "custom"
          ? await fetchAdminOverview({ from: customFrom, to: customTo })
          : range === "24h" || range === "today" || range === "all"
            ? await fetchAdminOverview({ window: range })
            : await fetchAdminOverview({ days: rangeDays! })
        if (alive) setData(d)
      } catch (e: any) {
        if (alive) setErr(e?.message || "Failed to load")
      } finally {
        if (alive) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, rangeDays, customFrom, customTo, affiliateRefreshToken])

  // This card always shows the current calendar month's marketing traffic,
  // independent of the selected Admin Overview range and the provider quota.
  useEffect(() => {
    let alive = true
    const now = new Date()
    const since = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`
    setMarketingStatsLoading(true)
    getMarketingStats({ since, until: now.toISOString(), source: "all" })
      .then(stats => { if (alive) setMarketingStats(stats) })
      .catch((error: any) => { if (alive) setMarketingStatsError(error?.message || "Could not load marketing email usage") })
      .finally(() => { if (alive) setMarketingStatsLoading(false) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    getAdminAiTeamBrandIntelligence({ limit: 3 })
      .then((result) => { if (alive) setBrandSignalHighlights(result.items) })
      .catch(() => { if (alive) setBrandSignalHighlights([]) })
      .finally(() => { if (alive) setBrandSignalHighlightsLoading(false) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    setEmailAddonLoading(true)
    getAdminEmailAddonOverview(range === "custom" ? { window: "custom", from: customFrom, to: customTo } : { window: range })
      .then(summary => { if (alive) setEmailAddonOverview(summary) })
      .catch(() => { if (alive) setEmailAddonOverview(null) })
      .finally(() => { if (alive) setEmailAddonLoading(false) })
    return () => { alive = false }
  }, [range, customFrom, customTo, data?.generatedAt])

  useEffect(() => {
    let alive = true
    const today = newYorkDateParts()
    setEmailAddonYtdLoading(true)
    getAdminEmailAddonOverview({ window: "custom", from: `${today.year}-01-01`, to: `${today.year}-${today.month}-${today.day}` })
      .then(summary => { if (alive) setEmailAddonYtd(summary) })
      .catch(() => { if (alive) setEmailAddonYtd(null) })
      .finally(() => { if (alive) setEmailAddonYtdLoading(false) })
    return () => { alive = false }
  }, [data?.generatedAt])

  useEffect(() => {
    let alive = true
    setTalentFinancialLoading(true)
    getAdminTalentFinancialSummary(range === "custom" ? { from: customFrom, to: customTo } : { window: range })
      .then(summary => { if (alive) setTalentFinancial(summary) })
      .catch(() => { if (alive) setTalentFinancial(null) })
      .finally(() => { if (alive) setTalentFinancialLoading(false) })
    return () => { alive = false }
  }, [data?.generatedAt, range, customFrom, customTo])

  // Notification activity has its own rolling window, independent of the
  // main Admin Overview date range.
  useEffect(() => {
    let alive = true
    setNotificationMetricsLoading(true)
    ;(async () => {
      const [popupResult, pushResult] = await Promise.allSettled([
        getAdminSystemPopups(notificationWindow),
        getAdminPushOverview(notificationWindow),
      ])
      if (!alive) return
      setSystemPopups(popupResult.status === "fulfilled" ? popupResult.value : null)
      setAppPush(pushResult.status === "fulfilled" ? pushResult.value : null)
      setNotificationMetricsError(popupResult.status === "rejected" || pushResult.status === "rejected")
      setNotificationMetricsLoading(false)
    })()
    return () => { alive = false }
  }, [notificationWindow])

  // Só mostra "Loading…" full-page na PRIMEIRA carga. Refetches subsequentes
  // mantêm o conteúdo visível com opacidade reduzida + spinner no header.
  if (loading && !data) return <p className="p-6 text-sm text-[#64748b]">Loading…</p>
  if (err && !data)     return <p className="p-6 text-sm text-red-500">{err}</p>
  if (!data)            return null

  const userGrowth = pctChange(data.users.newThisMonth, data.users.newLastMonth)
  // PAYING = Stripe ativo/trialing (receita real). GIFTED = grants do admin.
  // Conversion usa só os pagantes reais — presentes não devem inflar a métrica.
  // Fallback pra usuários antigos do API (sem byPlanPaid): assume tudo como pago.
  const payingCount  = data.users.totalPaying ?? (
    (data.users.byPlan.pro || 0) + (data.users.byPlan.plus || 0) + (data.users.byPlan.max || 0)
  )
  const giftedCount  = data.users.totalGifted ?? 0
  const payingPct    = data.users.total > 0 ? Math.round((payingCount / data.users.total) * 100) : 0
  const giftsExpiring = data.users.giftsExpiringSoon ?? 0

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      {/* Header — sempre visível, indica refresh via spinner sutil. */}
      <div className="mt-10 flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#2f2b54] inline-flex items-center gap-2">
            Admin Overview
            {refreshing && <RefreshCw size={12} className="animate-spin text-[#5e51a8]" />}
          </h1>
          <p className="text-xs text-[#98a2b3] mt-0.5">
            Updated {fmtRelative(data.generatedAt)} · {range === "custom" ? `${fmtDate(customFrom)} – ${fmtDate(customTo)}` : RANGE_LABELS[range].toLowerCase()} · Today uses New York time
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative inline-flex items-center rounded-full bg-[#f0f2f6] p-1 border border-[#e6e8ec]">
            <Calendar size={12} className="text-[#98a2b3] ml-2 mr-1" />
            {(["today", "24h", "7d", "30d", "90d", "all"] as RangeKey[]).map((k) => (
              <button
                key={k}
                onClick={() => { setRange(k); setPickerOpen(false) }}
                className={`text-xs font-bold px-3 h-7 rounded-full transition ${
                  range === k
                    ? "bg-white text-[#2f2b54] shadow-sm"
                    : "text-[#64748b] hover:text-[#2f2b54]"
                }`}
              >
                {k === "24h" ? "24h" : k === "today" ? "Today" : k === "all" ? "All time" : k}
              </button>
            ))}
            <button
              onClick={() => { setRange("custom"); setPickerOpen(v => !v) }}
              className={`text-xs font-bold px-3 h-7 rounded-full transition flex items-center gap-1 ${
                range === "custom"
                  ? "bg-white text-[#2f2b54] shadow-sm"
                  : "text-[#64748b] hover:text-[#2f2b54]"
              }`}
            >
              {range === "custom" ? `${fmtDate(customFrom)} – ${fmtDate(customTo)}` : "Custom"}
            </button>

            {pickerOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setPickerOpen(false)} />
                <div className="absolute top-full right-0 mt-2 z-50 bg-white border border-[#e6e8ec] rounded-2xl shadow-xl p-4 w-72">
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3] mb-3">Custom range</div>
                  <div className="flex flex-col gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#64748b] font-semibold">From</span>
                      <input
                        type="date"
                        value={customFrom}
                        max={customTo}
                        onChange={(e) => setCustomFrom(e.target.value)}
                        className="h-9 px-3 rounded-full border border-[#e6e8ec] text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#64748b] font-semibold">To</span>
                      <input
                        type="date"
                        value={customTo}
                        min={customFrom}
                        max={todayISO()}
                        onChange={(e) => setCustomTo(e.target.value)}
                        className="h-9 px-3 rounded-full border border-[#e6e8ec] text-sm text-[#2f2b54] focus:outline-none focus:ring-2 focus:ring-[#2f2b54]/20"
                      />
                    </label>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        onClick={() => setPickerOpen(false)}
                        className="text-xs font-bold px-3 h-8 rounded-full text-[#64748b] hover:bg-[#f0f2f6]"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              to="/adm/emails"
              className="flex items-center gap-1.5 h-[40px] px-4 rounded-full border border-[#e6e8ec] text-emerald-700 text-sm font-bold hover:bg-emerald-50 transition"
            >
              <Mail size={14} /> Email logs
            </Link>
            <Link
              to="/adm/users"
              className="flex items-center gap-2 h-[40px] px-4 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white text-sm font-bold hover:opacity-90 transition"
            >
              <Users size={14} /> Manage users <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>

      {/* Wrapper de conteúdo — fica com opacity reduzida durante refresh,
          dando feedback visual sem unmount/remount (anti-piscada).            */}
      <div className={`transition-opacity duration-200 ${refreshing ? "opacity-60 pointer-events-none" : "opacity-100"}`}>
      {/* ===== Live pulse hero ===== */}
      <section className="mt-6 rounded-3xl bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] text-white p-6 lg:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center gap-6 lg:gap-10">
          <div className="flex items-center gap-4">
            <div className="relative w-3 h-3">
              <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-75" />
              <span className="absolute inset-0 rounded-full bg-emerald-400" />
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider font-bold text-white/60">Online now</div>
              <div className="text-5xl font-bold tabular-nums leading-none mt-1">{data.activity.onlineNow.toLocaleString()}</div>
              <div className="text-[11px] text-white/60 mt-1">sessions in the last hour</div>
            </div>
          </div>

          <div className="hidden lg:block w-px h-16 bg-white/15" />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 lg:gap-6 flex-1">
            <PulseStat label="Daily active"   value={data.activity.dau} />
            <PulseStat label="Weekly active"  value={data.activity.wau} />
            <PulseStat label="Monthly active" value={data.activity.mau} />
            <PulseStat label="Sessions"       value={data.activity.activeSessionsTotal} />
          </div>
        </div>
      </section>

      {/* ===== Revenue ===== */}
      <RevenueSection data={data} talent={talentFinancial} talentLoading={talentFinancialLoading} emailAddons={emailAddonOverview} emailAddonsLoading={emailAddonLoading} emailAddonsYtd={emailAddonYtd} emailAddonsYtdLoading={emailAddonYtdLoading} onRefresh={() => setAffiliateRefreshToken(value => value + 1)} />
      <EmailAddonOverviewCard summary={emailAddonOverview} loading={emailAddonLoading} />

      {/* ===== AI Team operations + emergency visibility control ===== */}
      <AiTeamAdminSection
        window={aiTeamUsageWindow}
        onWindowChange={setAiTeamUsageWindow}
      />

      {/* ===== Rolling usage snapshot — depois do bloco financeiro/afiliados ===== */}
      <UsageSnapshotSection
        data={data}
        marketingStats={marketingStats}
        marketingStatsLoading={marketingStatsLoading}
        marketingStatsError={marketingStatsError}
        window={usageWindow}
        onWindowChange={setUsageWindow}
      />

      <NotificationOverviewSection
        popups={systemPopups}
        appPush={appPush}
        loading={notificationMetricsLoading}
        hasError={notificationMetricsError}
        window={notificationWindow}
        onWindowChange={setNotificationWindow}
      />

      {/* ===== Three grouped panels: Users · Brands · Messaging ===== */}
      <div className="grid gap-4 grid-cols-1 lg:grid-cols-3 mt-4">
        {/* Users panel */}
        <GroupPanel icon={<Users size={14} />} title="Users" actionHref="/adm/users" actionLabel="Manage">
          <BigStat
            value={data.users.total}
            label="Total users"
            delta={userGrowth ? `${userGrowth.up ? "+" : "-"}${userGrowth.value}% vs last month` : null}
            deltaPositive={userGrowth?.up}
          />
          <SubGrid>
            <SubStat icon={<CheckCircle2 size={12} />} label="Verified"     value={data.users.verified}                  hint={`${data.users.unverified} unverified`} />
            <SubStat icon={<TrendingUp size={12} />}   label="New / month"  value={data.users.newThisMonth}              hint={`${data.users.newLastMonth} last`} />
            <SubStat icon={<Crown size={12} />}        label="Paying"       value={payingCount}                          hint={`${data.users.byPlan.free || 0} free`} />
            <SubStat
              icon={<Gift size={12} />}
              label="Gifted"
              value={giftedCount}
              hint={giftsExpiring > 0 ? `${giftsExpiring} expiring in 7d` : "admin grants"}
            />
            <SubStat
              icon={<Sparkles size={12} />}
              label="Paid conversion"
              value={payingPct}
              suffix="%"
              hint={data.revenue.trialing > 0 ? `${data.revenue.trialing} trialing` : "paying / total"}
            />
          </SubGrid>
        </GroupPanel>

        {/* Brands panel */}
        <GroupPanel icon={<Building2 size={14} />} title="Brands" actionHref="/adm/brands" actionLabel="Manage">
          <BigStat
            value={data.brands.total}
            label="Total brands"
            delta={`+${data.brands.newThisMonth} this month`}
            deltaPositive={data.brands.newThisMonth > 0}
          />
          <SubGrid>
            <SubStat icon={<Mail size={12} />}    label="Email addresses" value={data.brands.totalEmailAddresses} hint={`${data.brands.avgEmailsPerBrand} avg`} />
            <SubStat icon={<Crown size={12} />}   label="PRO email addresses" value={data.brands.proEmailAddresses} hint={`${Math.round((data.brands.proEmailAddresses / Math.max(data.brands.totalEmailAddresses, 1)) * 100)}% of contacts`} />
            <SubStat icon={<TagIcon size={12} />} label="Unique tags"     value={data.brands.uniqueTags}          hint={data.brands.topTags[0]?.tag ? `top: ${data.brands.topTags[0].tag}` : "—"} />
            <SubStat icon={<Building2 size={12} />} label="Top tag count" value={data.brands.topTags[0]?.count || 0} hint={data.brands.topTags[0]?.tag || "—"} />
          </SubGrid>
          <div className="mt-3 rounded-xl border border-[#eee9f4] bg-[#fcfbfe] p-3">
            <div className="flex items-center justify-between gap-2"><p className="flex items-center gap-1.5 text-[10px] font-extrabold text-[#514786]"><Sparkles size={12} /> Opportunity momentum</p><button type="button" onClick={() => setBrandSignalsOpen(true)} className="inline-flex items-center gap-1 text-[9px] font-bold text-[#5e51a8] hover:underline">All brands <ArrowRight size={11} /></button></div>
            {brandSignalHighlightsLoading ? <p className="mt-2 text-[9px] text-[#9690a4]">Loading brand signals…</p> : brandSignalHighlights.length ? <div className="mt-2 divide-y divide-[#eee9f4]">{brandSignalHighlights.map((brand, index) => <div key={brand.id} className="flex items-center gap-2 py-1.5 first:pt-0 last:pb-0"><span className="w-3 text-[8px] font-extrabold text-[#9891a8]">{index + 1}</span><span className="min-w-0 flex-1 truncate text-[9px] font-bold text-[#453d5e]">{brand.name}</span><span className="shrink-0 text-[9px] font-extrabold tabular-nums text-[#514786]">{brand.relevanceScore}</span></div>)}</div> : <p className="mt-2 text-[9px] text-[#9690a4]">No brand signals yet.</p>}
            <p className="mt-2 text-[8px] leading-relaxed text-[#9690a4]">Live PR/paid estimates, human reply signals, and marketplace momentum.</p>
          </div>
        </GroupPanel>

        {/* Messaging panel */}
        <GroupPanel icon={<MessageCircle size={14} />} title="Messaging & Engagement">
          <BigStat
            value={data.conversations.total}
            label="Conversations"
            delta={`${data.conversations.replyRate}% reply rate`}
            deltaPositive={data.conversations.replyRate >= 30}
          />
          <SubGrid>
            <SubStat icon={<Send size={12} />}         label="Sent / month"     value={data.messages.outboundThisMonth} hint={`${data.messages.totalOutbound} lifetime`} />
            <SubStat icon={<InboxIcon size={12} />}    label="Received / month" value={data.messages.inboundThisMonth}  hint={`${data.messages.totalInbound} lifetime`} />
            <SubStat icon={<MailCheck size={12} />}    label="WeCollab / month" value={data.messages.emailTrafficThisMonth?.wecollab ?? 0} hint="internal · no creator quota" />
            <SubStat icon={<Repeat size={12} />}       label="Follow-ups"       value={data.conversations.withFollowups} hint="threads ongoing" />
            <SubStat icon={<AlertCircle size={12} />}  label="Failed / month"   value={data.messages.failedThisMonth} hint="delivery errors" tone={data.messages.failedThisMonth > 0 ? "danger" : undefined} />
          </SubGrid>
        </GroupPanel>
      </div>

      <AdminTalentOverviewCard summary={talentFinancial} loading={talentFinancialLoading} />
      <AdminHunterOverviewCard />

      {/* ===== Email validity panel ===== */}
      <EmailValiditySection data={data} />

      {/* ===== Access log panel ===== */}
      <AccessLogSection data={data} />

      {/* ===== Trends (charts) ===== */}
      <section className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6">
        <div className="grid gap-6 grid-cols-1 lg:grid-cols-2">
          {/* Accounts created — area chart */}
          <div>
            <div className="flex items-baseline justify-between mb-3">
              <div>
                <h3 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
                  <UserPlus size={14} /> Accounts created
                </h3>
                <p className="text-[11px] text-[#98a2b3]">{data.trends.signups.length} day{data.trends.signups.length === 1 ? "" : "s"} · daily new users</p>
              </div>
              <div className="text-right">
                <div className="text-2xl font-bold text-[#2f2b54] tabular-nums">
                  {data.trends.signups.reduce((a, p) => a + p.count, 0)}
                </div>
                <div className="text-[11px] text-[#98a2b3]">in selected range</div>
              </div>
            </div>
            <AreaChart points={data.trends.signups} color="#2f2b54" gradientId="g-signups" showDots={false} />
          </div>

          {/* Messages — grouped bars */}
          <div>
            <div className="flex items-baseline justify-between mb-3">
              <div>
                <h3 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
                  <Send size={14} /> Messages activity
                </h3>
                <p className="text-[11px] text-[#98a2b3]">Sent vs received · {data.trends.outbound.length} day{data.trends.outbound.length === 1 ? "" : "s"}</p>
              </div>
              <div className="flex items-center gap-4 text-[11px]">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#2f2b54]" /> Sent</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" /> Received</span>
              </div>
            </div>
            <BarsDual
              a={data.trends.outbound}
              b={data.trends.inbound}
              colorA="#2f2b54"
              colorB="#34d399"
            />
          </div>
        </div>
      </section>

      {/* ===== Distributions (donuts) + tags side by side ===== */}
      <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 mt-4">
        <section className="rounded-2xl border border-[#e6e8ec] bg-white p-5">
          <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2 mb-4">
            <TrendingUp size={14} /> Distributions
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <Donut
                title="Plans"
                segments={[
                  { label: "Free", value: data.users.byPlan.free || 0, color: "#cbd5e1" },
                  { label: "Pro",  value: data.users.byPlan.pro  || 0, color: "#a78bfa" },
                  { label: "Plus", value: data.users.byPlan.plus || 0, color: "#f59e0b" },
                  { label: "Max",  value: data.users.byPlan.max  || 0, color: "#2f2b54" },
                ]}
              />
              {/* Sub-split: paying vs gifted dentro dos planos pagos. Vai abaixo
                  do donut pra dar contexto sem complicar a viz principal. */}
              {data.users.byPlanPaid && data.users.byPlanGifted && (
                <div className="mt-3 rounded-2xl border border-[#e6e8ec] bg-[#fafbfc] p-3 text-[11px]">
                  <div className="font-bold text-[10px] uppercase tracking-wider text-[#98a2b3] mb-2">
                    Paid plans split
                  </div>
                  <ul className="space-y-1.5">
                    {(["pro", "plus", "max"] as const).map((p) => {
                      const paid   = data.users.byPlanPaid?.[p]   || 0
                      const gifted = data.users.byPlanGifted?.[p] || 0
                      const total  = paid + gifted
                      if (total === 0) return null
                      return (
                        <li key={p} className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#2f2b54] capitalize">{p}</span>
                          <span className="text-[#64748b]">
                            <span className="text-emerald-700 font-bold tabular-nums">{paid}</span> paying
                            {gifted > 0 && <>
                              <span className="mx-1 text-[#cbd5e1]">·</span>
                              <span className="text-[#2f2b54] font-bold tabular-nums">{gifted}</span> gifted
                            </>}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
            </div>
            <Donut
              title="Conversation status"
              segments={[
                { label: "Open",     value: data.conversations.byStatus.open     || 0, color: "#60a5fa" },
                { label: "Replied",  value: data.conversations.byStatus.replied  || 0, color: "#34d399" },
                { label: "Archived", value: data.conversations.byStatus.archived || 0, color: "#9ca3af" },
              ]}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-[#e6e8ec] bg-white p-5">
          <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2 mb-4">
            <TagIcon size={14} /> Top tags in brands
          </h2>
          {data.brands.topTags.length === 0 ? (
            <p className="text-xs text-[#64748b] italic">No tags yet.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {data.brands.topTags.map(t => (
                <span key={t.tag} className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-[#f0f2f6] text-[#2f2b54]">
                  {t.tag}
                  <span className="text-[10px] text-[#98a2b3] font-bold">{t.count}</span>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ===== Top performers ===== */}
      <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 mt-4">
        {/* Top brands */}
        <section className="rounded-2xl border border-[#e6e8ec] bg-white">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
              <Building2 size={14} /> Top brands by outreach
            </h2>
            <span className="text-[11px] text-[#98a2b3]">conversations</span>
          </div>
          {data.topBrands.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-[#64748b]">No data yet.</p>
          ) : (
            <ul className="divide-y divide-[#e6e8ec]">
              {data.topBrands.map((b, i) => (
                <li key={b.brandId} className="flex items-center gap-3 px-5 py-3">
                  <span className="text-xs font-bold text-[#98a2b3] w-5">{i + 1}</span>
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] overflow-hidden flex items-center justify-center shrink-0">
                    {b.imageUrl ? (
                      <img src={toPublicUrl(b.imageUrl)} alt={b.name} loading="lazy" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-white text-xs font-bold">{b.name.charAt(0)}</span>
                    )}
                  </div>
                  <span className="flex-1 text-sm font-semibold text-[#2f2b54] truncate">{b.name}</span>
                  <span className="text-sm font-bold text-[#2f2b54] tabular-nums">{b.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Top creators */}
        <section className="rounded-2xl border border-[#e6e8ec] bg-white">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
            <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
              <Users size={14} /> Top creators by activity
            </h2>
            <button onClick={() => setOverviewListOpen("topCreators")} className="text-[11px] font-semibold text-[#6f6aa1] hover:underline">View all <ArrowRight size={12} className="ml-1 inline" /></button>
          </div>
          {data.topCreators.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-[#64748b]">No data yet.</p>
          ) : (
            <ul className="divide-y divide-[#e6e8ec]">
              {data.topCreators.map((u, i) => (
                <li key={u.userId} className="flex items-center gap-3 px-5 py-3">
                  <span className="text-xs font-bold text-[#98a2b3] w-5">{i + 1}</span>
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
                    {(u.name || u.email).charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#2f2b54] truncate">{u.name}</span>
                      {u.plan === "pro" && <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-gradient-to-r from-amber-400 to-pink-500 text-white">PRO</span>}
                    </div>
                    <div className="text-[11px] text-[#64748b] truncate">{u.email}</div>
                  </div>
                  <span className="text-sm font-bold text-[#2f2b54] tabular-nums">{u.sent}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* ===== Recent users + Recent brands ===== */}
      <div className="grid gap-4 grid-cols-1 lg:grid-cols-2 mt-4">
        <RecentListCard
          title="Recent signups"
          items={data.recentUsers.map(u => ({
            id: u.id,
            primary: u.name || u.email,
            secondary: u.email,
            meta: fmtDate(u.createdAt),
            badge: u.plan === "pro" ? { text: "PRO", color: "bg-gradient-to-r from-amber-400 to-pink-500 text-white" } : null,
          }))}
          onAction={() => setOverviewListOpen("signups")}
          actionLabel="View all"
        />
        <RecentListCard
          title="Recent brands"
          items={data.recentBrands.map(b => ({
            id: b.id,
            primary: b.name,
            secondary: b.tags.slice(0, 2).join(" · ") || "no tags",
            meta: fmtDate(b.createdAt),
            imageUrl: b.imageUrl,
          }))}
          onAction={() => setOverviewListOpen("brands")}
          actionLabel="Manage all"
        />
      </div>
      {brandSignalsOpen && <BrandSignalsModal onClose={() => setBrandSignalsOpen(false)} />}
      {overviewListOpen && <AdminOverviewListsModal initialKind={overviewListOpen} onClose={() => setOverviewListOpen(null)} />}
      </div>
    </main>
  )
}

// ===== Revenue section =====
function fmtMoney(value: number, currency = "USD") {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency", currency, maximumFractionDigits: value % 1 === 0 ? 0 : 2,
    }).format(value)
  } catch {
    return `$${value.toLocaleString()}`
  }
}

function UsageSnapshotSection({ data, marketingStats, marketingStatsLoading, marketingStatsError, window, onWindowChange }: {
  data: AdminOverview
  marketingStats: MarketingStatsResponse | null
  marketingStatsLoading: boolean
  marketingStatsError: string | null
  window: AdminNotificationWindow
  onWindowChange: (window: AdminNotificationWindow) => void
}) {
  const number = (value: number) => value.toLocaleString()
  const usageByWindow = {
    "24h": {
      title: "Last 24 hours",
      emailCount: data.messages.outboundLast24h || 0,
      receivedCount: data.messages.inboundLast24h || 0,
      traffic: data.messages.emailTrafficLast24h,
    },
    today: {
      title: "Today",
      emailCount: data.messages.outboundToday || 0,
      receivedCount: data.messages.inboundToday || 0,
      traffic: data.messages.emailTrafficToday,
    },
    "7d": {
      title: "Last 7 days",
      emailCount: data.messages.outboundLast7d || 0,
      receivedCount: data.messages.inboundLast7d || 0,
      traffic: data.messages.emailTrafficLast7d,
    },
    "30d": {
      title: "Last 30 days",
      emailCount: data.messages.outboundLast30d || 0,
      receivedCount: data.messages.inboundLast30d || 0,
      traffic: data.messages.emailTrafficLast30d,
    },
    all: {
      title: "All time",
      emailCount: data.messages.outboundAllTime ?? data.messages.totalOutbound,
      receivedCount: data.messages.inboundAllTime ?? data.messages.totalInbound,
      traffic: data.messages.emailTrafficAllTime,
    },
  } satisfies Record<AdminNotificationWindow, {
    title: string
    emailCount: number
    receivedCount: number
    traffic?: { wecollab: number; resend: number }
  }>
  const selectedUsage = usageByWindow[window]
  const totalEmailCount = selectedUsage.traffic
    ? selectedUsage.traffic.wecollab + selectedUsage.traffic.resend
    : selectedUsage.emailCount + selectedUsage.receivedCount
  const wecollabCount = selectedUsage.traffic?.wecollab || 0
  const resendCount = selectedUsage.traffic?.resend ?? Math.max(0, totalEmailCount - wecollabCount)
  const usageDescription = window === "all" ? "All recorded activity" : window === "today" ? "Calendar day · America/New_York" : `Rolling ${selectedUsage.title.toLowerCase()} window`

  return (
    <section className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
            <Activity size={14} /> Usage at a glance
          </h2>
          <p className="text-[11px] text-[#98a2b3] mt-1">{usageDescription} · channel counts separate Resend from internal WeCollab inbox messages</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-8 rounded-full border border-[#e6e8ec] bg-[#f8f9fb] p-0.5" aria-label="Usage date range">
            {(["24h", "today", "7d", "30d", "all"] as AdminNotificationWindow[]).map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={window === option}
                onClick={() => onWindowChange(option)}
                className={`rounded-full px-2.5 text-[10px] font-bold transition sm:px-3 ${window === option ? "bg-white text-[#4b3d91] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"}`}
              >
                {option === "all" ? "All time" : option === "today" ? "Today" : option}
              </button>
            ))}
          </div>
        </div>
      </div>

      <UsageWindow
        title={selectedUsage.title}
        totalEmailCount={totalEmailCount}
        resendCount={resendCount}
        wecollabCount={wecollabCount}
        number={number}
        accent="violet"
      />

      <MonthlyEmailUsage
        usage={data.resend}
        number={number}
        marketingStats={marketingStats}
        marketingStatsLoading={marketingStatsLoading}
        marketingStatsError={marketingStatsError}
      />
    </section>
  )
}

function NotificationOverviewSection({ popups, appPush, loading, hasError, window, onWindowChange }: {
  popups: AdminSystemPopupsOverview | null
  appPush: AdminPushOverview | null
  loading: boolean
  hasError: boolean
  window: AdminNotificationWindow
  onWindowChange: (window: AdminNotificationWindow) => void
}) {
  const popupList = popups?.popups || []
  const popupImpressions = popupList.reduce((sum, popup) => sum + popup.metrics.impressions, 0)
  const popupClicks = popupList.reduce((sum, popup) => sum + popup.metrics.ctaClicks, 0)
  const popupDismissals = popupList.reduce((sum, popup) => sum + popup.metrics.dismissals, 0)
  const popupClickRate = popupImpressions > 0 ? Math.round((popupClicks / popupImpressions) * 100) : 0
  const automatedPush = popups?.pushAlerts || []
  const automatedPushEvents = automatedPush.reduce((sum, alert) => sum + alert.metrics.attempts, 0)
  const enabledAutomatedAlerts = automatedPush.filter(alert => alert.enabled).length
  const enabledPopups = popupList.filter(popup => popup.enabled).length
  const popupNumber = (value: number) => loading ? "…" : popups ? value.toLocaleString() : "—"
  const pushNumber = (value: number | undefined) => loading ? "…" : appPush && value != null ? value.toLocaleString() : "—"
  const popupStatus = loading ? "…" : popups ? `${enabledPopups} of ${popupList.length} active` : "Unavailable"
  const pushStatus = loading ? "…" : !appPush ? "Unavailable" : appPush.configured ? "Push configured" : "Push not configured"
  const windowLabel = window === "all" ? "all time" : window === "today" ? "today (New York time)" : window === "24h" ? "last 24 hours" : window === "7d" ? "last 7 days" : "last 30 days"

  return (
    <section className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#2f2b54]">
            <Bell size={14} /> Notifications & app adoption
          </h2>
          <p className="mt-1 text-[11px] text-[#98a2b3]">Activity over {windowLabel} · current push subscriptions</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-8 rounded-full border border-[#e6e8ec] bg-[#f8f9fb] p-0.5" aria-label="Notification activity range">
            {(["24h", "today", "7d", "30d", "all"] as AdminNotificationWindow[]).map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={window === option}
                onClick={() => onWindowChange(option)}
                className={`rounded-full px-3 text-[10px] font-bold transition ${window === option ? "bg-white text-[#4b3d91] shadow-sm" : "text-[#64748b] hover:text-[#2f2b54]"}`}
              >
                {option === "all" ? "All time" : option === "today" ? "Today" : option}
              </button>
            ))}
          </div>
          <Link to="/adm/notifications" className="flex items-center gap-1 text-[11px] font-semibold text-[#6f6aa1] hover:underline">
            Manage notifications <ArrowRight size={11} />
          </Link>
        </div>
      </div>

      {hasError && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[10px] text-amber-800">Some notification metrics could not be loaded. Open Notifications to review the controls.</p>}

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-violet-100 bg-gradient-to-br from-violet-50/80 to-white p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#5e51a8]">In-app pop-ups</h3>
            <span className="rounded-full bg-white/80 px-2 py-1 text-[9px] font-semibold text-[#6f6aa1]">
              {popupStatus}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 xl:grid-cols-4">
            <NotificationMetric label="Impressions" value={popupNumber(popupImpressions)} icon={<Eye size={12} />} />
            <NotificationMetric label="CTA clicks" value={popupNumber(popupClicks)} hint={popups ? `${popupClickRate}% click rate` : undefined} icon={<ArrowRight size={12} />} />
            <NotificationMetric label="Dismissals" value={popupNumber(popupDismissals)} icon={<AlertCircle size={12} />} />
            <NotificationMetric label="Pop-up rules" value={popupNumber(popupList.length)} hint={popups ? `${enabledPopups} enabled` : undefined} icon={<Bell size={12} />} />
          </div>
        </div>

        <div className="rounded-xl border border-amber-100 bg-gradient-to-br from-amber-50/80 to-white p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-amber-700">App & push</h3>
            <span className={`rounded-full px-2 py-1 text-[9px] font-semibold ${appPush?.configured ? "bg-emerald-50 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
              {pushStatus}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 xl:grid-cols-4">
            <NotificationMetric label={window === "all" ? "Installed users" : "New installs"} value={pushNumber(appPush?.newlyInstalledUsers)} hint={appPush ? `${pushNumber(appPush.installedUsers)} accounts total · install/app launch signal` : undefined} icon={<Smartphone size={12} />} />
            <NotificationMetric label="Push-enabled" value={pushNumber(appPush?.pushEnabledUsers)} hint={appPush ? `${pushNumber(appPush.registeredDevices)} active devices` : undefined} icon={<Bell size={12} />} />
            <NotificationMetric label="Push broadcasts" value={pushNumber(appPush?.metrics?.broadcasts)} hint={appPush ? `${pushNumber(appPush.metrics?.accepted)} accepted · ${pushNumber(appPush.metrics?.failed)} failed` : undefined} icon={<Send size={12} />} />
            <NotificationMetric label="Automatic alerts" value={popups ? popupNumber(automatedPushEvents) : loading ? "…" : "—"} hint={popups ? `${enabledAutomatedAlerts} of ${automatedPush.length} rules enabled` : undefined} icon={<Activity size={12} />} />
          </div>
          <p className="mt-3 border-t border-amber-100 pt-2 text-[9px] leading-relaxed text-[#98a2b3]">“Accepted” means the push provider accepted the request; it does not confirm that the person opened it. Install counts rely on a browser-reported install or app launch.</p>
        </div>
      </div>
    </section>
  )
}

function NotificationMetric({ label, value, hint, icon }: {
  label: string
  value: string
  hint?: string
  icon: ReactNode
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 truncate text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{icon}{label}</div>
      <div className="mt-0.5 text-lg font-bold tabular-nums leading-tight text-[#2f2b54]">{value}</div>
      {hint && <div className="truncate text-[9px] text-[#98a2b3]" title={hint}>{hint}</div>}
    </div>
  )
}

function MonthlyEmailUsage({
  usage, number, marketingStats, marketingStatsLoading, marketingStatsError,
}: {
  usage: AdminOverview["resend"]
  number: (value: number) => string
  marketingStats: MarketingStatsResponse | null
  marketingStatsLoading: boolean
  marketingStatsError: string | null
}) {
  const monthly = usage?.status === "available" ? usage.monthly : null
  const unavailableMessage = usage?.status === "not_configured"
    ? "RESEND_API_KEY is not configured on the backend."
    : "Resend account usage is unavailable. Check the API key's usage permissions."
  const hasLimit = monthly?.limit != null
  const percent = hasLimit && monthly!.limit! > 0
    ? Math.min(100, (monthly!.used / monthly!.limit!) * 100)
    : 0
  const resetLabel = monthly?.resetsAt
    ? new Date(monthly.resetsAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
    : "—"
  const rate = (value: number) => `${Math.max(0, Math.min(100, value))}%`
  const marketingItems = [
    { label: "Marketing sent", value: marketingStats ? number(marketingStats.totals.sent) : "—", tone: "text-[#2f2b54]" },
    { label: "Broadcasts", value: marketingStats ? number(marketingStats.bySource.campaign.sent) : "—", tone: "text-[#5e51a8]" },
    { label: "Automations", value: marketingStats ? number(marketingStats.bySource.trigger.sent) : "—", tone: "text-[#a04f83]" },
    { label: "Open rate", value: marketingStats ? rate(marketingStats.totals.openRate) : "—", tone: "text-emerald-700" },
    { label: "Click rate", value: marketingStats ? rate(marketingStats.totals.clickRate) : "—", tone: "text-amber-700" },
  ]

  return (
    <section className="mt-3 rounded-2xl border border-[#e6e8ec] bg-gradient-to-br from-sky-50/50 via-white to-violet-50/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#2f2b54]">
            <MailCheck size={15} className="text-[#5e51a8]" /> Email usage this month
          </h3>
          <p className="mt-1 text-[10px] text-[#64748b]">Resend usage includes external system email and marketing. Internal WeCollab conversations bypass Resend and creator email credits.</p>
        </div>
        <Link to="/adm/marketing" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-violet-200 bg-white/80 px-3 text-[10px] font-bold text-[#5e51a8] transition hover:bg-white">
          Open Email Center <ArrowRight size={12} />
        </Link>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-sky-100 bg-white/80 p-3 sm:p-4">
          <div className="mb-3">
            <h4 className="text-xs font-bold text-[#2f2b54]">Resend account quota</h4>
          <p className="mt-0.5 text-[9px] text-[#64748b]">Actual Resend account traffic · internal WeCollab conversations are excluded</p>
          </div>
          {monthly ? <>
            <div className="rounded-xl border border-sky-50 bg-sky-50/50 px-3 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-lg font-extrabold tabular-nums text-[#2f2b54]">
                  {number(monthly.used)} <span className="text-xs font-semibold text-[#98a2b3]">/ {hasLimit ? number(monthly.limit!) : "∞"}</span>
                </div>
                <span className="text-[10px] font-bold text-sky-800">{hasLimit ? `${number(monthly.remaining || 0)} left` : "No cap"}</span>
              </div>
              {hasLimit && <div className="mt-2 h-2 overflow-hidden rounded-full bg-sky-100"><div className={`h-full rounded-full transition-all ${percent >= 90 ? "bg-amber-500" : "bg-sky-600"}`} style={{ width: `${percent}%` }} /></div>}
              <div className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-[#98a2b3]">Monthly quota used</div>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <UsageMiniStat icon={<Send size={11} />} label="Sent by platform" value={number(monthly.sent)} />
              <UsageMiniStat icon={<InboxIcon size={11} />} label="Received by platform" value={number(monthly.received)} />
              <UsageMiniStat icon={<Calendar size={11} />} label="Quota resets" value={resetLabel} />
            </div>
            {usage?.fetchedAt && <p className="mt-2 text-right text-[9px] text-[#98a2b3]">Updated {fmtRelative(usage.fetchedAt)}</p>}
          </> : <p className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-3 text-[10px] text-[#64748b]">{unavailableMessage}</p>}
        </div>

        <div className="rounded-xl border border-violet-100 bg-white/80 p-3 sm:p-4">
          <div className="mb-3">
            <h4 className="text-xs font-bold text-[#2f2b54]">Marketing performance</h4>
            <p className="mt-0.5 text-[9px] text-[#64748b]">Current month · a breakdown of sent emails, included in Resend above</p>
          </div>
          {marketingStatsError ? (
            <p className="rounded-xl border border-amber-100 bg-amber-50/50 px-3 py-3 text-[10px] text-amber-800">Marketing stats are temporarily unavailable.</p>
          ) : (
            <div className={`grid grid-cols-2 gap-2 transition-opacity sm:grid-cols-3 ${marketingStatsLoading && !marketingStats ? "opacity-50" : "opacity-100"}`}>
              {marketingItems.map(item => <div key={item.label} className="rounded-xl border border-violet-50 bg-violet-50/40 px-3 py-2.5">
                <div className={`text-base font-extrabold tabular-nums ${item.tone}`}>{item.value}</div>
                <div className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-[#98a2b3]">{item.label}</div>
              </div>)}
            </div>
          )}
          {marketingStatsLoading && !marketingStats && !marketingStatsError && <p className="mt-2 text-[9px] text-[#98a2b3]">Loading marketing stats…</p>}
        </div>
      </div>
    </section>
  )
}

function UsageWindow({
  title, totalEmailCount, resendCount, wecollabCount, number, accent,
}: {
  title: string
  totalEmailCount: number
  resendCount: number
  wecollabCount: number
  number: (value: number) => string
  accent: "violet" | "amber"
}) {
  return (
    <div className={`rounded-2xl border p-4 ${accent === "amber" ? "border-amber-100 bg-gradient-to-br from-amber-50/70 to-white" : "border-[#e9e3ff] bg-gradient-to-br from-[#f8f5ff] to-white"}`}>
      <div className="flex items-center gap-2 mb-3">
        <span className={`w-7 h-7 rounded-full flex items-center justify-center ${accent === "amber" ? "bg-amber-100 text-amber-700" : "bg-[#eee9ff] text-[#5e51a8]"}`}>
          <Clock size={13} />
        </span>
        <h3 className="text-xs font-bold text-[#2f2b54]">{title}</h3>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <UsageMiniStat icon={<Mail size={11} />} label="Total inbox messages" value={number(totalEmailCount)} hint="Sent + received" />
        <UsageMiniStat icon={<Send size={11} />} label="Resend inbox traffic" value={number(resendCount)} hint="Creator inbox · external" />
        <UsageMiniStat icon={<MailCheck size={11} />} label="WeCollab internal" value={number(wecollabCount)} hint="Included in total · no creator quota" />
      </div>
    </div>
  )
}

function UsageMiniStat({
  icon, label, value, hint,
}: {
  icon: ReactNode
  label: string
  value: string
  hint?: string
}) {
  return (
    <div className="min-w-0 rounded-xl border border-white/80 bg-white/80 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">
        {icon} <span className="truncate">{label}</span>
      </div>
      <div className="mt-1 text-base font-bold leading-tight tabular-nums text-[#2f2b54] truncate" title={value}>{value}</div>
      {hint && <div className="mt-0.5 text-[9px] text-[#98a2b3]">{hint}</div>}
    </div>
  )
}

function EmailAddonOverviewCard({ summary, loading }: { summary: AdminEmailAddonOverview | null; loading: boolean }) {
  return <section className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-bold text-[#2f2b54]"><Mail size={15} /> ADD1 · Email add-on sales</h2><p className="mt-1 text-[10px] text-[#98a2b3]">Paid Stripe purchases in the selected Admin Overview date range. Admin grants are excluded from sales.</p></div><div className="rounded-xl border border-violet-100 bg-violet-50 px-4 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-violet-700">ADD1 revenue</div><div className="mt-0.5 text-lg font-extrabold tabular-nums text-[#342e53]">{loading ? "Loading…" : fmtMoney((summary?.revenueCents || 0) / 100, summary?.currency || "USD")}</div><div className="text-[9px] text-[#817991]">{summary?.purchases || 0} purchases · {summary?.emailsGranted || 0} emails added</div></div></div>
    <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{(summary?.packs || [20, 50, 100, 200].map((emails) => ({ key: String(emails), label: "Email pack", emails, priceCents: 0, purchases: 0, emailsGranted: 0, revenueCents: 0 }))).map((pack) => <div key={pack.key} className="rounded-xl border border-[#eee9f4] bg-[#fcfbfe] p-3"><div className="flex items-center justify-between gap-2"><span className="text-[10px] font-extrabold text-[#514786]">{pack.emails} emails</span><span className="text-[9px] font-bold text-[#817991]">{loading ? "—" : `${pack.purchases} sold`}</span></div><div className="mt-2 flex items-baseline justify-between gap-2"><span className="text-[9px] text-[#98a2b3]">Pack price</span><strong className="text-xs tabular-nums text-[#342e53]">{fmtMoney(pack.priceCents / 100, summary?.currency || "USD")}</strong></div><div className="mt-1 flex items-baseline justify-between gap-2"><span className="text-[9px] text-[#98a2b3]">Revenue</span><strong className="text-xs tabular-nums text-[#342e53]">{loading ? "—" : fmtMoney(pack.revenueCents / 100, summary?.currency || "USD")}</strong></div></div>)}</div>
  </section>
}

function AddonPackSalesTile({ summary, loading }: { summary: AdminEmailAddonOverview | null; loading: boolean }) {
  return <div className="flex flex-col justify-center border-b border-r border-[#f0f2f6] px-4 py-5 lg:[&:nth-child(4n)]:border-r-0"><div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]"><Mail size={12} /> ADD1 pack sales</div><div className="mt-1.5 flex flex-col gap-0.5 text-[10px]">{(summary?.packs || [20, 50, 100, 200].map((emails) => ({ key: String(emails), emails, purchases: 0 }))).map((pack) => <div key={pack.key} className="flex justify-between gap-2"><span className="text-[#64748b] font-semibold">{pack.emails} emails</span><span className="font-bold tabular-nums text-[#2f2b54]">{loading ? "—" : pack.purchases}</span></div>)}</div><div className="mt-1 truncate text-[9px] text-[#98a2b3]">paid packs · selected range</div></div>
}

function RevenueSection({ data, talent, talentLoading, emailAddons, emailAddonsLoading, emailAddonsYtd, emailAddonsYtdLoading, onRefresh }: { data: AdminOverview; talent: AdminTalentFinancialSummary | null; talentLoading: boolean; emailAddons: AdminEmailAddonOverview | null; emailAddonsLoading: boolean; emailAddonsYtd: AdminEmailAddonOverview | null; emailAddonsYtdLoading: boolean; onRefresh: () => void }) {
  const r = data.revenue
  const payoutSummary = data.affiliateFinance?.withdrawals || null
  const [payoutSettings, setPayoutSettings] = useState<AffiliateWithdrawalSettings>(payoutSummary?.settings || {
    withdrawalsEnabled: false,
    minimumWithdrawalCents: 2_500,
    affiliateFeeRateBps: 25,
    affiliateFeeFixedCents: 25,
    estimatedMonthlyActiveAccountCostCents: 200,
    estimatedPayoutFeeRateBps: 25,
    estimatedPayoutFeeFixedCents: 25,
  })
  const [payoutConfigured, setPayoutConfigured] = useState(payoutSummary?.configured === true)
  const [withdrawalRows, setWithdrawalRows] = useState<AdminAffiliateWithdrawal[]>([])
  const [withdrawalFilter, setWithdrawalFilter] = useState("pending_approval")
  const [withdrawalReload, setWithdrawalReload] = useState(0)
  const [withdrawalLoading, setWithdrawalLoading] = useState(true)
  const [withdrawalSaving, setWithdrawalSaving] = useState(false)
  const [withdrawalBusyId, setWithdrawalBusyId] = useState<string | null>(null)
  const [withdrawalMessage, setWithdrawalMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [withdrawalsExpanded, setWithdrawalsExpanded] = useState(false)

  useEffect(() => {
    if (payoutSummary?.settings) setPayoutSettings(payoutSummary.settings)
    if (payoutSummary) setPayoutConfigured(payoutSummary.configured)
  }, [payoutSummary])

  useEffect(() => {
    let active = true
    setWithdrawalLoading(true)
    getAdminAffiliateWithdrawals(withdrawalFilter, 1, 50)
      .then(response => {
        if (!active) return
        setWithdrawalRows(response.data)
        setPayoutSettings(response.settings)
        setPayoutConfigured(response.configured)
      })
      .catch((error: any) => { if (active) setWithdrawalMessage({ text: error?.message || "Could not load withdrawal requests.", error: true }) })
      .finally(() => { if (active) setWithdrawalLoading(false) })
    return () => { active = false }
  }, [withdrawalFilter, withdrawalReload])

  async function savePayoutSettings(patch: Partial<AffiliateWithdrawalSettings>) {
    setWithdrawalSaving(true)
    setWithdrawalMessage(null)
    try {
      const updated = await updateAffiliateWithdrawalSettings(patch)
      setPayoutSettings(updated)
      setWithdrawalMessage({ text: "Withdrawal settings saved." })
      onRefresh()
    } catch (error: any) {
      setWithdrawalMessage({ text: error?.message || "Could not save withdrawal settings.", error: true })
    } finally { setWithdrawalSaving(false) }
  }

  async function decideWithdrawal(row: AdminAffiliateWithdrawal, action: "approve" | "reject") {
    const note = action === "reject" ? window.prompt("Optional rejection reason") || undefined : undefined
    if (action === "reject" && note === undefined && !window.confirm("Reject this withdrawal request without a note?")) return
    if (action === "approve" && !window.confirm(`Approve ${row.referenceCode} for manual payment of ${fmtMoney(row.netCents / 100, row.currency)} in Stripe Dashboard? No money will move from this action.`)) return
    setWithdrawalBusyId(row.id)
    setWithdrawalMessage(null)
    try {
      const result = await adminDecideAffiliateWithdrawal(row.id, action, note)
      setWithdrawalMessage({ text: result.message || (action === "approve" ? `Approved. Pay ${fmtMoney(row.netCents / 100, row.currency)} manually in Stripe Dashboard; include ${row.referenceCode} in the description.` : "Withdrawal rejected; reserved balance released.") })
      setWithdrawalReload(value => value + 1)
      onRefresh()
    } catch (error: any) {
      setWithdrawalMessage({ text: error?.message || "Could not update withdrawal request.", error: true })
    } finally { setWithdrawalBusyId(null) }
  }

  const lifetimeCurrencies = r.lifetimeCollectedByCurrency || []
  const affiliateCurrencies = data.affiliateFinance?.byCurrency || []
  const affiliateRows = affiliateCurrencies.length
    ? affiliateCurrencies
    : [{ currency: r.currency || "USD", referredRevenueCents: 0, earnedCommissionCents: 0, availableToWithdrawCents: 0, paidOutCents: 0, paidInvoiceCount: 0, creatorCount: 0 }]
  const paidAffiliateInvoices = affiliateCurrencies.reduce((total, row) => total + row.paidInvoiceCount, 0)
  const affiliateCreatorCount = affiliateCurrencies.reduce((total, row) => total + row.creatorCount, 0)
  const churnRate = (r.activeSubscriptions + r.canceled) > 0
    ? Math.round((r.canceled / (r.activeSubscriptions + r.canceled)) * 100)
    : 0
  const talentMoney = (amounts: Record<string, number> | undefined) => {
    const rows = Object.entries(amounts || {}).filter(([, amount]) => Number.isFinite(amount) && amount !== 0)
    return rows.length ? rows.map(([currency, amount]) => fmtMoney(amount, currency)).join(" · ") : fmtMoney(0, r.currency)
  }
  const talentMoneyLabel = (amounts: Record<string, number> | undefined) => talentLoading ? "Loading…" : talent ? talentMoney(amounts) : "Unavailable"
  return (
    <section className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white overflow-hidden">
      {/* Top: big MRR + ARR */}
      <div className="grid grid-cols-1 gap-y-3 lg:grid-cols-3 lg:gap-x-4">
        {/* MRR hero (left) */}
        <div className="lg:col-span-1 bg-gradient-to-br from-emerald-50 to-white p-5 lg:p-6 border-b lg:border-b-0 border-[#e6e8ec]">
          <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
            <span className="flex items-center gap-2"><DollarSign size={12} /> Monthly recurring revenue</span>
            {r.source === "stripe" ? (
              <span
                title={`Live from Stripe API · fetched ${r.fetchedAt ? new Date(r.fetchedAt).toLocaleTimeString() : "just now"} · cached 5 min`}
                className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-emerald-100 text-emerald-700 inline-flex items-center gap-1"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> LIVE
              </span>
            ) : (
              <span
                title="Stripe API unavailable — falling back to estimate (active subs × per-tier env prices)"
                className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-amber-100 text-amber-700"
              >
                EST
              </span>
            )}
          </div>
          <div className="mt-1 text-3xl font-bold text-emerald-700 tabular-nums leading-tight">
            {fmtMoney(r.mrr, r.currency)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748b]">
            {r.activeSubscriptions} active{r.source === "stripe" ? " · normalized from real prices" : " · est. from per-tier prices"}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-[10px]">
            <PlanMixChip label="Pro"  count={r.activeByPlan.pro || 0}  mrr={r.mrrByPlan.pro || 0}  currency={r.currency} color="#a78bfa" />
            <PlanMixChip label="Plus" count={r.activeByPlan.plus || 0} mrr={r.mrrByPlan.plus || 0} currency={r.currency} color="#f59e0b" />
            <PlanMixChip label="Max"  count={r.activeByPlan.max || 0}  mrr={r.mrrByPlan.max || 0}  currency={r.currency} color="#2f2b54" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <TalentCountTile label="Talent managers" value={talent?.managers ?? 0} />
            <TalentCountTile label="Talent users" value={talent?.talentUsers ?? 0} />
          </div>
          <div className="mt-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto">
            <div className="inline-flex shrink-0 items-center gap-1 text-[9px] font-bold rounded-full border border-emerald-100 bg-emerald-50 px-2 py-1 text-emerald-700" title="Annual recurring subscription revenue."><TrendingUp size={9} /> ARR {fmtMoney(r.arr, r.currency)}</div>
            <div className="inline-flex shrink-0 items-center gap-1 text-[9px] font-bold rounded-full border border-violet-100 bg-violet-50 px-2 py-1 text-violet-700" title="One-time Talent fees received year to date; tracked separately from recurring subscription ARR."><Wallet size={9} /> Talent · YTD {talentMoneyLabel(talent?.feeReceivedYearToDate)}</div>
            <div className="inline-flex shrink-0 items-center gap-1 text-[9px] font-bold rounded-full border border-[#e6e8ec] bg-white px-2 py-1 text-[#514786]" title="ADD1 one-time email-pack purchases year to date."><Mail size={9} /> ADD1 · YTD {emailAddonsYtdLoading ? "Loading…" : fmtMoney((emailAddonsYtd?.revenueCents || 0) / 100, emailAddonsYtd?.currency || "USD")}</div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2">
            <div className="min-w-0 rounded-xl border border-emerald-100 bg-white/85 px-3 py-2.5">
              <div title={r.lifetimeCollectedFetchedAt ? `Updated ${new Date(r.lifetimeCollectedFetchedAt).toLocaleString()}` : undefined} className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">
                <Wallet size={11} /> <span className="truncate">Total collected · Stripe</span>
              </div>
              <div className="mt-1 truncate text-sm font-extrabold leading-tight tabular-nums text-[#2f2b54]" title={lifetimeCurrencies.map(item => fmtMoney(item.amountCents / 100, item.currency)).join(" · ") || "Unavailable"}>
                {lifetimeCurrencies.length ? lifetimeCurrencies.map(item => fmtMoney(item.amountCents / 100, item.currency)).join(" · ") : r.lifetimeCollectedByCurrency ? fmtMoney(0, r.currency) : "Unavailable"}
              </div>
              <div className="mt-1 truncate text-[9px] text-[#98a2b3]">{lifetimeCurrencies.reduce((total, item) => total + item.paidInvoices, 0)} paid invoices · gross</div>
            </div>
            <div className="min-w-0 rounded-xl border border-[#e6e8ec] bg-white/85 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]"><Mail size={11} /> <span className="truncate">ADD1 · received</span></div>
              <div className="mt-1 truncate text-sm font-extrabold leading-tight tabular-nums text-[#2f2b54]" title={emailAddonsLoading ? "Loading…" : fmtMoney((emailAddons?.revenueCents || 0) / 100, emailAddons?.currency || "USD")}>{emailAddonsLoading ? "Loading…" : fmtMoney((emailAddons?.revenueCents || 0) / 100, emailAddons?.currency || "USD")}</div>
              <div className="mt-1 truncate text-[9px] text-[#98a2b3]">{emailAddons?.purchases || 0} paid pack purchases · selected range</div>
            </div>
          <div className="rounded-xl border border-violet-100 bg-white/85 px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider text-[#8170b3]"><Wallet size={11} /> Talent fees · received</div>
            <div className="mt-1 truncate text-sm font-extrabold leading-tight tabular-nums text-[#2f2b54]" title={talentMoneyLabel(talent?.finance.feeReceived)}>{talentMoneyLabel(talent?.finance.feeReceived)}</div>
            <div className="mt-1 truncate text-[9px] text-[#98a2b3]">One-time offer commissions · all time</div>
          </div>
          </div>
        </div>

        {/* KPIs (right 2/3) */}
        <div className="flex flex-col lg:col-span-2 lg:border-l lg:border-[#e6e8ec] lg:pl-4">
          <div className="grid grid-cols-2 lg:grid-cols-4">
          <RevTile
            icon={<Crown size={12} />}
            label="Active subs"
            value={r.activeSubscriptions}
            hint={`${r.activeByPlan.pro} pro · ${r.activeByPlan.plus} plus · ${r.activeByPlan.max} max`}
          />
          <RevTile
            icon={<UserPlus size={12} />}
            label="New subs in range"
            value={r.newSubsInRange}
            hint={r.newSubsRevenue > 0 ? `+${fmtMoney(r.newSubsRevenue, r.currency)} MRR est.` : `${r.trialing} trialing`}
            tone={r.newSubsInRange > 0 ? "positive" : undefined}
          />
          <RevTile
            icon={<AlertCircle size={12} />}
            label="Past due"
            value={r.pastDue}
            hint="subscription payment overdue"
            tone={r.pastDue > 0 ? "danger" : undefined}
          />
          <RevTile
            icon={<TrendingDown size={12} />}
            label="Canceled"
            value={r.canceled}
            hint={`All-time · ${churnRate}% churn`}
          />
          <PlanPricesTile prices={r.prices} currency={r.currency} />
          <GiftPlansTile plans={data.users.byPlanGifted} />
          <AddonPackSalesTile summary={emailAddons} loading={emailAddonsLoading} />
          <RevTile icon={<DollarSign size={12} />} label="ADD1 revenue" value={emailAddonsLoading ? "Loading…" : fmtMoney((emailAddons?.revenueCents || 0) / 100, emailAddons?.currency || "USD")} hint={`${emailAddons?.purchases || 0} paid purchases`} />
          <RevTile icon={<Gift size={12} />} label="PRs confirmed" value={talent?.prs.approved || 0} hint="confirmed" />
          <RevTile icon={<Clock size={12} />} label="PRs pending" value={talent?.prs.pending || 0} hint="awaiting creator" />
          <RevTile icon={<CheckCircle2 size={12} />} label="Campaigns confirmed" value={talent?.campaigns.approved || 0} hint="paid offers confirmed" />
          <RevTile icon={<Clock size={12} />} label="Campaigns pending" value={talent?.campaigns.pending || 0} hint="awaiting creator" />
          <div className="col-span-2 grid min-h-0 grid-cols-1 border-t border-[#e6e8ec] sm:grid-cols-2 lg:col-span-4">
            <TalentMoneyTile icon={<CheckCircle2 size={12} />} label="Platform fees received" value={talentMoneyLabel(talent?.platformFees.received)} hint="Paid campaign commissions" tone="neutral" />
            <TalentMoneyTile icon={<Clock size={12} />} label="Platform fees pending" value={talentMoneyLabel(talent?.platformFees.pending)} hint="Approved campaigns awaiting payout" tone="pending" />
          </div>
        </div>
      </div>
      </div>

      {/* Affiliate liabilities are shown separately from company revenue. */}
      <div className="border-t border-[#e6e8ec] bg-gradient-to-br from-violet-50 via-white to-amber-50/60 p-5 lg:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#6f4b9d]"><Users size={13} /> Affiliate commissions</h3>
            <p className="mt-1 text-[10px] text-[#64748b]">Confirmed creator balances at each creator’s saved rate (20% default) on paid subscription invoices.</p>
          </div>
          <span className="rounded-full border border-violet-100 bg-white/80 px-2.5 py-1 text-[9px] font-bold text-[#7c65a8]">{affiliateCreatorCount} creators · {paidAffiliateInvoices} paid invoices</span>
        </div>
        <div className="mt-3 grid gap-3">
          {affiliateRows.map((item) => (
            <div key={item.currency} className="grid grid-cols-1 gap-2 rounded-xl border border-violet-100/80 bg-white/80 p-3 sm:grid-cols-3 sm:gap-3">
              <AffiliateFinanceTile label="Attributed subscription volume" value={fmtMoney(item.referredRevenueCents / 100, item.currency)} tone="slate" />
              <AffiliateFinanceTile label="Creator commissions" value={fmtMoney(item.earnedCommissionCents / 100, item.currency)} tone="purple" />
              <AffiliateFinanceTile label="Available to withdraw" value={fmtMoney(item.availableToWithdrawCents / 100, item.currency)} tone="amber" />
            </div>
          ))}
        </div>
        <div className="mt-4 overflow-hidden rounded-2xl border border-violet-100 bg-white/90">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <button
              type="button"
              aria-expanded={withdrawalsExpanded}
              aria-controls="affiliate-withdrawals-details"
              onClick={() => setWithdrawalsExpanded(value => !value)}
              className="flex min-w-0 flex-1 items-start gap-2 text-left"
            >
              <ChevronDown size={14} className={`mt-0.5 shrink-0 text-[#7c65a8] transition-transform ${withdrawalsExpanded ? "rotate-180" : ""}`} />
              <span className="min-w-0">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#5e51a8]">Affiliate withdrawals</span>
                <span className="mt-1 block text-[9px] leading-relaxed text-[#64748b]">Manage the global payout gate, creator fees, monthly costs, and withdrawal requests.</span>
              </span>
            </button>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${payoutSettings.withdrawalsEnabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{payoutSettings.withdrawalsEnabled ? "Global withdrawals on" : "Global withdrawals off"}</span>
              <button type="button" role="switch" aria-label="Enable global affiliate withdrawals" aria-checked={payoutSettings.withdrawalsEnabled} disabled={withdrawalSaving || (!payoutSettings.withdrawalsEnabled && !payoutConfigured)} onClick={() => void savePayoutSettings({ withdrawalsEnabled: !payoutSettings.withdrawalsEnabled })} title={!payoutConfigured ? "Configure the Global Payouts API key and webhook first" : undefined} className={`relative h-7 w-12 rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 ${payoutSettings.withdrawalsEnabled ? "bg-emerald-500" : "bg-[#cbd0d8]"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${payoutSettings.withdrawalsEnabled ? "left-6" : "left-1"}`} /></button>
            </div>
          </div>

          {withdrawalsExpanded && <div id="affiliate-withdrawals-details" className="border-t border-violet-100 p-4">
          <div className={`rounded-xl px-3 py-2 text-[9px] ${payoutConfigured ? "border border-emerald-100 bg-emerald-50/60 text-emerald-800" : "border border-amber-200 bg-amber-50 text-amber-800"}`}>
            {payoutConfigured ? "Stripe Global Payouts API and webhook are configured in this environment." : "Stripe Global Payouts is not configured. The global switch stays off and users cannot set up or request withdrawals."}
          </div>

          <form onSubmit={event => { event.preventDefault(); const { minimumWithdrawalCents, affiliateFeeRateBps, affiliateFeeFixedCents, estimatedMonthlyActiveAccountCostCents, estimatedPayoutFeeRateBps, estimatedPayoutFeeFixedCents } = payoutSettings; void savePayoutSettings({ minimumWithdrawalCents, affiliateFeeRateBps, affiliateFeeFixedCents, estimatedMonthlyActiveAccountCostCents, estimatedPayoutFeeRateBps, estimatedPayoutFeeFixedCents }) }} className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <PayoutSettingInput label="Minimum withdrawal ($)" value={payoutSettings.minimumWithdrawalCents / 100} step="0.01" onChange={value => setPayoutSettings(current => ({ ...current, minimumWithdrawalCents: Math.round(value * 100) }))} />
            <PayoutSettingInput label="Creator fee (%)" value={payoutSettings.affiliateFeeRateBps / 100} step="0.01" onChange={value => setPayoutSettings(current => ({ ...current, affiliateFeeRateBps: Math.round(value * 100) }))} />
            <PayoutSettingInput label="Creator fixed fee ($)" value={payoutSettings.affiliateFeeFixedCents / 100} step="0.01" onChange={value => setPayoutSettings(current => ({ ...current, affiliateFeeFixedCents: Math.round(value * 100) }))} />
            <PayoutSettingInput label="Est. active account cost / month ($)" value={payoutSettings.estimatedMonthlyActiveAccountCostCents / 100} step="0.01" onChange={value => setPayoutSettings(current => ({ ...current, estimatedMonthlyActiveAccountCostCents: Math.round(value * 100) }))} />
            <PayoutSettingInput label="Est. Stripe payout fee (%)" value={payoutSettings.estimatedPayoutFeeRateBps / 100} step="0.01" onChange={value => setPayoutSettings(current => ({ ...current, estimatedPayoutFeeRateBps: Math.round(value * 100) }))} />
            <PayoutSettingInput label="Est. Stripe fixed payout fee ($)" value={payoutSettings.estimatedPayoutFeeFixedCents / 100} step="0.01" onChange={value => setPayoutSettings(current => ({ ...current, estimatedPayoutFeeFixedCents: Math.round(value * 100) }))} />
            <div className="flex items-end"><button type="submit" disabled={withdrawalSaving} className="h-9 w-full rounded-xl bg-[#2f2b54] px-3 text-[10px] font-bold text-white disabled:opacity-50">{withdrawalSaving ? "Saving…" : "Save payout settings"}</button></div>
          </form>

          {payoutSummary && <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <AffiliateFinanceTile label="Pending withdrawals" value={`${payoutSummary.pendingCount} · ${fmtMoney(payoutSummary.pendingAmountCents / 100)}`} tone="amber" />
            <AffiliateFinanceTile label="Withdrawals paid · all time" value={`${payoutSummary.completedCount} · ${fmtMoney(payoutSummary.paidOutNetCents / 100)}`} tone="purple" />
            <AffiliateFinanceTile label="Active payout accounts · this month" value={`${payoutSummary.monthlyActivePayoutAccounts} · ${fmtMoney(payoutSummary.estimatedMonthlyAccountCostCents / 100)}`} tone="slate" />
            <AffiliateFinanceTile label="Creator fees recovered · all time" value={fmtMoney(payoutSummary.feesRecoveredCents / 100)} tone="amber" />
            <AffiliateFinanceTile label="Est. Stripe cost · this month" value={fmtMoney(payoutSummary.estimatedTotalStripeCostCents / 100)} tone="slate" />
            <AffiliateFinanceTile label="Est. net platform cost · this month" value={fmtMoney(payoutSummary.estimatedNetPlatformCostCents / 100)} tone="purple" />
          </div>}
          {payoutSummary && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[9px] text-[#64748b]">
            <span>{payoutSummary.completedWithdrawalsThisMonth} completed payouts this month</span>
            <span>{fmtMoney(payoutSummary.feesRecoveredThisMonthCents / 100)} creator fees recovered this month</span>
            <span>Estimated payout fees: {fmtMoney(payoutSummary.estimatedPayoutFeesCents / 100)}</span>
            <span>Confirmed Stripe fees: {payoutSummary.confirmedStripeFeesCents == null ? "not reported by webhook yet" : fmtMoney(payoutSummary.confirmedStripeFeesCents / 100)}</span>
          </div>}

          <div className="mt-4 border-t border-violet-100 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-[10px] font-bold text-[#2f2b54]">Withdrawal requests</h5>
              <select value={withdrawalFilter} onChange={event => setWithdrawalFilter(event.target.value)} className="h-8 rounded-lg border border-[#e6e8ec] bg-white px-2 text-[9px] font-semibold text-[#475569]">
                <option value="pending_approval">Pending approval</option><option value="approved_pending_payment">Approved · awaiting Stripe payment</option><option value="processing">Processing</option><option value="paid">Paid</option><option value="failed">Failed</option><option value="returned">Returned</option><option value="rejected">Rejected</option><option value="all">All statuses</option>
              </select>
            </div>
            {withdrawalMessage && <p role="status" className={`mt-2 rounded-lg px-3 py-2 text-[9px] ${withdrawalMessage.error ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{withdrawalMessage.text}</p>}
            {withdrawalLoading ? <p className="py-4 text-center text-[10px] text-[#98a2b3]">Loading withdrawal requests…</p> : withdrawalRows.length ? (
              <div className="mt-2 max-h-[420px] overflow-auto rounded-xl border border-[#edf0f3]">
                {withdrawalRows.map(row => (
                  <div key={row.id} className="grid gap-2 border-b border-[#f0f2f6] bg-white px-3 py-3 last:border-0 md:grid-cols-[minmax(0,1.2fr)_minmax(150px,0.9fr)_auto] md:items-center">
                    <div className="min-w-0">
                      <div className="truncate text-[10px] font-bold text-[#2f2b54]">{row.userName} <span className="font-normal text-[#98a2b3]">· {row.userEmail}</span></div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[9px] text-[#64748b]"><span>{row.referenceCode}</span><span>{fmtDate(row.requestedAt)}</span><span className="capitalize">{row.status.replaceAll("_", " ")}</span></div>
                      <div className="mt-1 text-[9px] text-[#64748b]">Requested {fmtMoney(row.amountCents / 100, row.currency)} · fee {fmtMoney(row.feeCents / 100, row.currency)} · net {fmtMoney(row.netCents / 100, row.currency)}</div>
                      {row.status === "approved_pending_payment" && <div className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-[9px] font-semibold text-amber-800">Manually send {fmtMoney(row.netCents / 100, row.currency)} to recipient {row.payoutAccountId} in Stripe Global Payouts. Add {row.referenceCode} as the internal note.</div>}
                      {row.failureReason && <div className="mt-1 rounded-md bg-red-50 px-2 py-1 text-[9px] font-semibold text-red-700">Stripe needs follow-up: {row.failureReason}</div>}
                      {row.notificationStatus === "failed" && <div className="mt-1 text-[9px] text-red-600">Team email failed: {row.notificationError || "unknown error"}</div>}
                    </div>
                    <div className="text-[9px] text-[#64748b]">Payout recipient <code className="break-all text-[#475569]">{row.payoutAccountId}</code><br />Email notice: {row.notificationStatus}</div>
                    <div className="flex flex-wrap gap-2 md:justify-end">
                      {row.status === "pending_approval" && <>
                        <button type="button" disabled={withdrawalBusyId === row.id || !row.userEnabled || !payoutSettings.withdrawalsEnabled} onClick={() => void decideWithdrawal(row, "approve")} className="h-8 rounded-full bg-emerald-600 px-3 text-[9px] font-bold text-white disabled:opacity-40">{withdrawalBusyId === row.id ? "Saving…" : "Approve"}</button>
                        <button type="button" disabled={withdrawalBusyId === row.id} onClick={() => void decideWithdrawal(row, "reject")} className="h-8 rounded-full border border-red-200 px-3 text-[9px] font-bold text-red-600 disabled:opacity-40">Reject</button>
                      </>}
                      {row.notificationStatus === "failed" && <button type="button" disabled={withdrawalBusyId === row.id} onClick={async () => { setWithdrawalBusyId(row.id); try { await adminRetryAffiliateWithdrawalNotification(row.id); setWithdrawalMessage({ text: `Team notification resent for ${row.referenceCode}.` }); setWithdrawalReload(value => value + 1) } catch (error: any) { setWithdrawalMessage({ text: error?.message || "Could not resend the notification.", error: true }) } finally { setWithdrawalBusyId(null) } }} className="h-8 rounded-full border border-[#e6e8ec] px-3 text-[9px] font-bold text-[#475569] disabled:opacity-40">Retry email</button>}
                      <button type="button" onClick={() => void navigator.clipboard?.writeText(row.referenceCode)} title="Copy reference" className="inline-flex h-8 items-center gap-1 rounded-full border border-[#e6e8ec] px-2.5 text-[9px] font-bold text-[#475569]"><Copy size={11} /> Reference</button>
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="py-4 text-center text-[10px] text-[#98a2b3]">No withdrawal requests in this status.</p>}
          </div>
          {!data.affiliateFinance?.payoutTrackingConfigured && (
            <p className="mt-3 text-[9px] leading-relaxed text-[#8b7b9d]">Payouts are not recorded in the system yet, so the available balance equals all confirmed commissions. This is creator money owed, separate from WeCollably™ revenue.</p>
          )}
          </div>}
        </div>
      </div>

      {/* Status breakdown bar — sempre visível (StatusBar tem seu próprio zero state) */}
      <div className="border-t border-[#e6e8ec] p-5">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-[11px] uppercase tracking-wider font-bold text-[#98a2b3]">Subscription status</h3>
          <span className="text-[10px] text-[#98a2b3] font-semibold">{r.activeSubscriptions + r.trialing + r.pastDue + r.canceled} total</span>
        </div>
        <StatusBar
          segments={[
            { label: "Active",    value: r.activeSubscriptions, color: "#10b981" },
            { label: "Trialing",  value: r.trialing,            color: "#60a5fa" },
            { label: "Past due",  value: r.pastDue,             color: "#f59e0b" },
            { label: "Canceled",  value: r.canceled,            color: "#9ca3af" },
          ]}
        />
      </div>
    </section>
  )
}

function AffiliateFinanceTile({ label, value, tone }: { label: string; value: string; tone: "slate" | "purple" | "amber" }) {
  const tones = {
    slate: "text-[#475569]",
    purple: "text-[#6f4b9d]",
    amber: "text-[#b7791f]",
  }
  return (
    <div className="min-w-0 rounded-lg border border-[#f0f2f6] bg-white px-3 py-2">
      <div className="truncate text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</div>
      <div className={`mt-1 text-lg font-extrabold tabular-nums ${tones[tone]}`}>{value}</div>
    </div>
  )
}

function PayoutSettingInput({ label, value, step, onChange }: { label: string; value: number; step: string; onChange: (value: number) => void }) {
  return (
    <label className="min-w-0">
      <span className="mb-1 block truncate text-[8px] font-bold uppercase tracking-wider text-[#98a2b3]">{label}</span>
      <input type="number" min="0" step={step} value={Number.isFinite(value) ? value : 0} onChange={event => onChange(Number(event.target.value) || 0)} className="h-9 w-full rounded-lg border border-[#e6e8ec] bg-white px-2.5 text-[10px] font-semibold tabular-nums text-[#2f2b54] outline-none focus:border-[#8175c6]" />
    </label>
  )
}

function PlanMixChip({
  label, count, mrr, currency, color,
}: {
  label: string
  count: number
  mrr: number
  currency: string
  color: string
}) {
  return (
    <div className="rounded-lg border border-[#e6e8ec] bg-white px-2 py-1.5 flex flex-col gap-0.5">
      <span className="flex items-center gap-1 text-[9px] uppercase tracking-wider font-bold text-[#98a2b3]">
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} /> {label}
      </span>
      <span className="text-sm font-bold text-[#2f2b54] tabular-nums leading-none">{count}</span>
      {count > 0 && <span className="text-[9px] font-semibold text-[#64748b] tabular-nums">{fmtMoney(mrr, currency)}</span>}
    </div>
  )
}

function PlanPricesTile({ prices, currency }: { prices: { pro: number; plus: number; max: number }; currency: string }) {
  return (
    <div className="flex flex-col justify-center px-4 py-7 border-b border-r border-[#f0f2f6] last:border-r-0 lg:[&:nth-child(4n)]:border-r-0 lg:[&:nth-last-child(-n+4)]:border-b-0">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
        <ShieldCheck size={12} /> Plan prices
      </div>
      <div className="mt-1.5 flex flex-col gap-0.5 text-[11px]">
        <div className="flex justify-between"><span className="text-[#64748b] font-semibold">Pro</span>  <span className="font-bold text-[#2f2b54] tabular-nums">{fmtMoney(prices.pro, currency)}</span></div>
        <div className="flex justify-between"><span className="text-[#64748b] font-semibold">Plus</span> <span className="font-bold text-[#2f2b54] tabular-nums">{fmtMoney(prices.plus, currency)}</span></div>
        <div className="flex justify-between"><span className="text-[#64748b] font-semibold">Max</span>  <span className="font-bold text-[#2f2b54] tabular-nums">{fmtMoney(prices.max, currency)}</span></div>
      </div>
      <div className="text-[9px] text-[#98a2b3] mt-1 truncate">{currency}/month · env</div>
    </div>
  )
}

function GiftPlansTile({ plans }: { plans?: { pro: number; plus: number; max: number } }) {
  const counts = plans || { pro: 0, plus: 0, max: 0 }
  const total = counts.pro + counts.plus + counts.max
  return (
    <div className="flex flex-col justify-center px-4 py-7 border-b border-r border-[#f0f2f6] last:border-r-0 lg:[&:nth-child(4n)]:border-r-0 lg:[&:nth-last-child(-n+4)]:border-b-0">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
        <Gift size={12} /> Gift plans
      </div>
      <div className="mt-1.5 flex flex-col gap-0.5 text-[11px]">
        <div className="flex justify-between"><span className="text-[#64748b] font-semibold">Pro</span><span className="font-bold text-[#2f2b54] tabular-nums">{counts.pro.toLocaleString()}</span></div>
        <div className="flex justify-between"><span className="text-[#64748b] font-semibold">Plus</span><span className="font-bold text-[#2f2b54] tabular-nums">{counts.plus.toLocaleString()}</span></div>
        <div className="flex justify-between"><span className="text-[#64748b] font-semibold">Max</span><span className="font-bold text-[#2f2b54] tabular-nums">{counts.max.toLocaleString()}</span></div>
      </div>
      <div className="text-[9px] text-[#98a2b3] mt-1 truncate">{total.toLocaleString()} active gifted plans</div>
    </div>
  )
}

function RevTile({
  icon, label, value, hint, tone, formatAsMoney, currency,
}: {
  icon: React.ReactNode
  label: string
  value: number | string
  hint?: string
  tone?: "positive" | "danger"
  formatAsMoney?: boolean
  currency?: string
}) {
  const numericValue = typeof value === "number" ? value : 0
  return (
    <div className="flex flex-col justify-center px-4 py-7 border-b border-r border-[#f0f2f6] last:border-r-0 lg:[&:nth-child(4n)]:border-r-0 lg:[&:nth-last-child(-n+4)]:border-b-0">
      <div className="flex min-w-0 items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
        <span className="shrink-0">{icon}</span><span className="min-w-0 truncate whitespace-nowrap" title={label}>{label}</span>
      </div>
      <div className={`mt-1 text-lg font-bold tabular-nums ${
        tone === "danger"   && numericValue > 0 ? "text-red-500"
        : tone === "positive" && numericValue > 0 ? "text-emerald-600"
        : "text-[#2f2b54]"
      }`}>
        {formatAsMoney && typeof value === "number" ? fmtMoney(value, currency) : typeof value === "number" ? value.toLocaleString() : value}
      </div>
      {hint && <div className="text-[10px] leading-4 text-[#98a2b3]">{hint}</div>}
    </div>
  )
}

function TalentCountTile({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-violet-100 bg-white/85 px-3 py-2">
      <div className="truncate text-[9px] font-bold uppercase tracking-wider text-[#8170b3]">{label}</div>
      <div className="mt-0.5 text-lg font-extrabold leading-tight tabular-nums text-[#2f2b54]">{value.toLocaleString()}</div>
      {hint && <div className="truncate text-[9px] text-[#98a2b3]">{hint}</div>}
    </div>
  )
}

function TalentMoneyTile({ icon, label, value, hint, tone }: { icon: ReactNode; label: string; value: string; hint?: string; tone: "pending" | "positive" | "neutral" }) {
  return (
    <div className="min-w-0 flex flex-col justify-center border-b border-[#f0f2f6] px-4 py-4 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0">
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#8170b3]">
        {icon} <span className="truncate">{label}</span>
      </div>
      <div className={`mt-1 truncate text-lg font-bold tabular-nums ${tone === "positive" ? "text-emerald-700" : "text-[#2f2b54]"}`} title={value}>{value}</div>
      {hint && <div className="truncate text-[10px] text-[#98a2b3]" title={hint}>{hint}</div>}
    </div>
  )
}

function StatusBar({ segments }: { segments: Array<{ label: string; value: number; color: string }> }) {
  const total = segments.reduce((a, s) => a + s.value, 0)
  return (
    <>
      <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-[#f0f2f6]">
        {segments.map((s) => {
          const pct = total ? (s.value / total) * 100 : 0
          if (!pct) return null
          return <div key={s.label} style={{ width: `${pct}%`, background: s.color }} />
        })}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
        {segments.map((s) => {
          const pct = total ? Math.round((s.value / total) * 100) : 0
          return (
            <li key={s.label} className="flex items-center gap-1.5 text-[11px]">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ background: s.color }} />
              <span className="text-[#2f2b54] font-semibold">{s.label}</span>
              <span className="text-[#64748b]">
                <span className="font-bold text-[#2f2b54] tabular-nums">{s.value}</span> · {pct}%
              </span>
            </li>
          )
        })}
      </ul>
    </>
  )
}

// ===== Hero pulse stat =====
function PulseStat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider font-bold text-white/60">{label}</div>
      <div className="text-2xl font-bold tabular-nums leading-tight mt-0.5">{value.toLocaleString()}</div>
    </div>
  )
}

// ===== Grouped panel (Users / Brands / Messaging) =====
function GroupPanel({
  icon, title, actionHref, actionLabel, children,
}: {
  icon: React.ReactNode
  title: string
  actionHref?: string
  actionLabel?: string
  children: React.ReactNode
}) {
  return (
    <section className="rounded-2xl border border-[#e6e8ec] bg-white p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
          {icon} {title}
        </h2>
        {actionHref && (
          <Link to={actionHref} className="text-[11px] font-semibold text-[#6f6aa1] hover:underline flex items-center gap-1">
            {actionLabel || "View all"} <ArrowRight size={11} />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

// ===== Hero stat inside GroupPanel =====
function BigStat({
  value, label, delta, deltaPositive,
}: {
  value: number
  label: string
  delta?: string | null
  deltaPositive?: boolean
}) {
  return (
    <div>
      <div className="text-3xl font-bold text-[#2f2b54] tabular-nums leading-none">{value.toLocaleString()}</div>
      <div className="text-[11px] text-[#98a2b3] uppercase tracking-wide font-bold mt-1">{label}</div>
      {delta && (
        <div className={`mt-1 text-[11px] font-semibold ${
          deltaPositive === false ? "text-red-500"
          : deltaPositive === true ? "text-emerald-600"
          : "text-[#98a2b3]"}`}
        >
          {delta}
        </div>
      )}
    </div>
  )
}

function SubGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#f0f2f6]">{children}</div>
}

function SubStat({
  icon, label, value, hint, tone, suffix,
}: {
  icon: React.ReactNode
  label: string
  value: number
  hint?: string
  tone?: "danger" | "warning"
  suffix?: string
}) {
  const colorCls = tone === "danger"  && value > 0 ? "text-red-500"
                 : tone === "warning" && value > 0 ? "text-amber-600"
                 : "text-[#2f2b54]"
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">
        {icon} {label}
      </div>
      <div className={`mt-0.5 text-lg font-bold tabular-nums ${colorCls}`}>
        {value.toLocaleString()}{suffix || ""}
      </div>
      {hint && <div className="text-[10px] text-[#98a2b3] truncate">{hint}</div>}
    </div>
  )
}

// ===== Donut chart (SVG) — vertical layout =====
function Donut({
  title, segments,
}: {
  title: string
  segments: Array<{ label: string; value: number; color: string }>
}) {
  const total = segments.reduce((a, s) => a + s.value, 0)
  const cx = 70, cy = 70, r = 54, sw = 16
  const c = 2 * Math.PI * r
  let acc = 0
  return (
    <div className="flex flex-col items-center">
      <h3 className="text-xs font-bold text-[#2f2b54] mb-3 self-start">{title}</h3>
      <svg width={140} height={140} viewBox="0 0 140 140" className="shrink-0">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#f0f2f6" strokeWidth={sw} />
        {total > 0 && segments.map((s, i) => {
          const frac = s.value / total
          const dash = frac * c
          const offset = -acc * c
          acc += frac
          return (
            <circle
              key={i}
              cx={cx} cy={cy} r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={sw}
              strokeDasharray={`${dash} ${c - dash}`}
              strokeDashoffset={offset}
              transform={`rotate(-90 ${cx} ${cy})`}
              strokeLinecap="butt"
            />
          )
        })}
        <text x={cx} y={cy - 2} textAnchor="middle" className="fill-[#2f2b54]" fontSize="22" fontWeight="700">{total}</text>
        <text x={cx} y={cy + 16} textAnchor="middle" className="fill-[#98a2b3]" fontSize="10" fontWeight="700">TOTAL</text>
      </svg>
      <ul className="flex flex-col gap-2 w-full mt-4">
        {segments.map((s) => {
          const pct = total ? Math.round((s.value / total) * 100) : 0
          return (
            <li key={s.label} className="flex items-center gap-2 text-xs">
              <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: s.color }} />
              <span className="text-[#2f2b54] font-semibold flex-1">{s.label}</span>
              <span className="text-[#2f2b54] font-bold tabular-nums">{s.value}</span>
              <span className="text-[#98a2b3] font-semibold tabular-nums w-10 text-right">{pct}%</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ===== Chart helpers =====
function trendStats(points: Array<{ date: string; count: number }>) {
  if (points.length === 0) return { total: 0, peak: 0, peakDate: "", avg: 0 }
  let total = 0, peak = 0, peakDate = points[0].date
  for (const p of points) {
    total += p.count
    if (p.count > peak) { peak = p.count; peakDate = p.date }
  }
  return { total, peak, peakDate, avg: Math.round((total / points.length) * 10) / 10 }
}

function ChartStatChip({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="flex-1 min-w-[110px] rounded-xl bg-[#f8f9fb] border border-[#e6e8ec] px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider font-bold text-[#98a2b3]">{label}</div>
      <div className="text-base font-bold text-[#2f2b54] tabular-nums leading-tight">{value}</div>
      {sub && <div className="text-[10px] text-[#98a2b3] truncate">{sub}</div>}
    </div>
  )
}

// ===== Area chart (signups) — with Y-axis, value labels, hover tooltip =====
function AreaChart({
  points, color, gradientId, showDots = true,
}: {
  points: Array<{ date: string; count: number }>
  color: string
  gradientId: string
  showDots?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  if (points.length === 0) return <div className="h-40 flex items-center justify-center text-xs text-[#98a2b3]">No data</div>
  const stats = trendStats(points)
  // x-scale: stretch with viewBox; y-scale: native px (no stretch) by separate column
  const W = 600, H = 150, padL = 28, padR = 8, padT = 18, padB = 22
  const max = Math.max(1, ...points.map(p => p.count))
  const innerW = W - padL - padR
  const innerH = H - padT - padB
  const dx = innerW / Math.max(points.length - 1, 1)
  const coords = points.map((p, i) => {
    const x = padL + i * dx
    const y = padT + (1 - p.count / max) * innerH
    return { x, y, ...p }
  })
  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x},${c.y}`).join(" ")
  const areaPath = `${linePath} L ${coords[coords.length - 1].x},${padT + innerH} L ${coords[0].x},${padT + innerH} Z`
  const showEveryLabel = points.length <= 14
  return (
    <div>
      <div className="relative">
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="block">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.25" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* Y-axis gridlines + labels */}
          {[0, 0.25, 0.5, 0.75, 1].map((g) => {
            const y = padT + g * innerH
            const v = Math.round(max * (1 - g))
            return (
              <g key={g}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#f0f2f6" strokeWidth="1" />
                <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" className="fill-[#98a2b3]" fontWeight="600">{v}</text>
              </g>
            )
          })}
          <path d={areaPath} fill={`url(#${gradientId})`} />
          <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {/* Value labels above points (only when small enough or peaks) */}
          {coords.map((c, i) => {
            const isPeak = c.count === max && c.count > 0
            const show = c.count > 0 && (showEveryLabel || isPeak)
            return (
              <g key={i}>
                {show && (
                  <text x={c.x} y={c.y - 6} textAnchor="middle" fontSize="9" className="fill-[#2f2b54]" fontWeight="700">{c.count}</text>
                )}
                {showDots && <circle cx={c.x} cy={c.y} r={2.5} fill="white" stroke={color} strokeWidth="1.5" />}
                {/* Hover hit area */}
                <rect
                  x={c.x - dx / 2} y={padT} width={dx} height={innerH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(prev => prev === i ? null : prev)}
                  style={{ cursor: "crosshair" }}
                />
                {hover === i && (
                  <line x1={c.x} x2={c.x} y1={padT} y2={padT + innerH} stroke={color} strokeDasharray="2 2" strokeWidth="1" />
                )}
              </g>
            )
          })}
          {/* X-axis date labels (first / mid / last) */}
          {[0, Math.floor(points.length / 2), points.length - 1].filter((v, i, arr) => arr.indexOf(v) === i).map((i) => (
            <text key={i} x={coords[i].x} y={H - 6} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} fontSize="9" className="fill-[#98a2b3]" fontWeight="600">{fmtDate(points[i].date)}</text>
          ))}
        </svg>
        {/* Floating tooltip */}
        {hover !== null && (
          <div
            className="absolute -translate-x-1/2 -translate-y-full top-0 px-2 py-1 rounded-md bg-[#2f2b54] text-white text-[10px] font-bold whitespace-nowrap pointer-events-none shadow"
            style={{ left: `${((coords[hover].x) / W) * 100}%`, marginTop: 4 }}
          >
            {fmtDate(points[hover].date)} · <span className="tabular-nums">{points[hover].count}</span>
          </div>
        )}
      </div>
      {/* Summary stats strip */}
      <div className="flex flex-wrap gap-2 mt-3">
        <ChartStatChip label="Total"   value={stats.total} />
        <ChartStatChip label="Peak"    value={stats.peak} sub={stats.peak > 0 ? fmtDate(stats.peakDate) : ""} />
        <ChartStatChip label="Avg/day" value={stats.avg} />
        <ChartStatChip label="Today"   value={points[points.length - 1]?.count || 0} />
      </div>
    </div>
  )
}

// ===== Dual bar chart (sent vs received) — with Y-axis, totals, hover =====
function BarsDual({
  a, b, colorA, colorB,
}: {
  a: Array<{ date: string; count: number }>
  b: Array<{ date: string; count: number }>
  colorA: string
  colorB: string
}) {
  const [hover, setHover] = useState<number | null>(null)
  if (a.length === 0) return <div className="h-40 flex items-center justify-center text-xs text-[#98a2b3]">No data</div>
  const sentStats = trendStats(a)
  const recvStats = trendStats(b)
  const W = 600, H = 150, padL = 28, padR = 8, padT = 18, padB = 22
  const n = a.length
  const max = Math.max(1, ...a.map(p => p.count), ...b.map(p => p.count))
  const innerW = W - padL - padR
  const innerH = H - padT - padB
  const groupW = innerW / n
  const barW = Math.max(1.5, (groupW - 2) / 2)
  const baseY = padT + innerH
  return (
    <div>
      <div className="relative">
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" className="block">
          {/* Y-axis */}
          {[0, 0.25, 0.5, 0.75, 1].map((g) => {
            const y = padT + g * innerH
            const v = Math.round(max * (1 - g))
            return (
              <g key={g}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#f0f2f6" strokeWidth="1" />
                <text x={padL - 4} y={y + 3} textAnchor="end" fontSize="9" className="fill-[#98a2b3]" fontWeight="600">{v}</text>
              </g>
            )
          })}
          {a.map((p, i) => {
            const groupX = padL + i * groupW
            const x = groupX + (groupW - barW * 2 - 1) / 2
            const ah = (p.count / max) * innerH
            const bh = (b[i].count / max) * innerH
            return (
              <g key={i}>
                <rect x={x} y={baseY - ah} width={barW} height={ah} fill={colorA} rx={1} />
                <rect x={x + barW + 1} y={baseY - bh} width={barW} height={bh} fill={colorB} rx={1} />
                {/* Hover hit area */}
                <rect
                  x={groupX} y={padT} width={groupW} height={innerH}
                  fill={hover === i ? "rgba(47,43,84,0.04)" : "transparent"}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(prev => prev === i ? null : prev)}
                  style={{ cursor: "crosshair" }}
                />
              </g>
            )
          })}
          {[0, Math.floor(n / 2), n - 1].filter((v, i, arr) => arr.indexOf(v) === i).map((i) => (
            <text key={i} x={padL + i * groupW + groupW / 2} y={H - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fontSize="9" className="fill-[#98a2b3]" fontWeight="600">{fmtDate(a[i].date)}</text>
          ))}
        </svg>
        {hover !== null && (
          <div
            className="absolute -translate-x-1/2 -translate-y-full top-0 px-2 py-1 rounded-md bg-[#2f2b54] text-white text-[10px] font-bold whitespace-nowrap pointer-events-none shadow"
            style={{ left: `${((padL + hover * groupW + groupW / 2) / W) * 100}%`, marginTop: 4 }}
          >
            {fmtDate(a[hover].date)} · <span className="tabular-nums">sent {a[hover].count}</span> · <span className="tabular-nums">recv {b[hover].count}</span>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        <ChartStatChip label="Sent total"     value={sentStats.total} sub={`peak ${sentStats.peak}`} />
        <ChartStatChip label="Received total" value={recvStats.total} sub={`peak ${recvStats.peak}`} />
        <ChartStatChip label="Avg sent/day"   value={sentStats.avg} />
        <ChartStatChip label="Avg recv/day"   value={recvStats.avg} />
      </div>
    </div>
  )
}

// ===== RecentListCard =====
type RecentItem = {
  id: string
  primary: string
  secondary?: string
  meta?: string
  badge?: { text: string; color: string } | null
  imageUrl?: string | null
}

function RecentListCard({
  title, items, actionHref, actionLabel, onAction,
}: {
  title: string
  items: RecentItem[]
  actionHref?: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <section className="rounded-2xl border border-[#e6e8ec] bg-white">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec]">
        <h2 className="text-sm font-bold text-[#2f2b54]">{title}</h2>
        {onAction ? (
          <button onClick={onAction} className="text-xs font-semibold text-[#6f6aa1] hover:underline flex items-center gap-1">
            {actionLabel || "View all"} <ArrowRight size={12} />
          </button>
        ) : actionHref && (
          <Link to={actionHref} className="text-xs font-semibold text-[#6f6aa1] hover:underline flex items-center gap-1">
            {actionLabel || "View all"} <ArrowRight size={12} />
          </Link>
        )}
      </div>
      {items.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-[#64748b]">Nothing here yet.</p>
      ) : (
        <ul className="divide-y divide-[#e6e8ec]">
          {items.map(it => (
            <li key={it.id} className="flex items-center gap-3 px-5 py-3">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] overflow-hidden flex items-center justify-center shrink-0">
                {it.imageUrl ? (
                  <img src={toPublicUrl(it.imageUrl)} alt={it.primary} loading="lazy" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-white text-[10px] font-bold">{it.primary.charAt(0)}</span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-sm font-semibold text-[#2f2b54] truncate">{it.primary}</span>
                  {it.badge && (
                    <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 ${it.badge.color}`}>{it.badge.text}</span>
                  )}
                </div>
                {it.secondary && <div className="text-[11px] text-[#64748b] truncate">{it.secondary}</div>}
              </div>
              {it.meta && <span className="text-[11px] text-[#98a2b3] shrink-0">{it.meta}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// ===== Email validity section =====
// Lê data.messages.{deliveredLifetime,bouncedLifetime,openedLifetime} +
// totalOutbound. Calcula taxas com guard de divisão por zero.
function EmailValiditySection({ data }: { data: AdminOverview }) {
  const m = data.messages
  const total = m.totalOutbound || 0
  const delivered = m.deliveredLifetime ?? 0
  const bounced   = m.bouncedLifetime   ?? 0
  const opened    = m.openedLifetime    ?? 0
  const replied   = data.conversations.byStatus?.replied ?? 0
  const pct = (n: number) => total > 0 ? Math.round((n / total) * 100) : 0

  const deliveryRate = pct(delivered)
  const bounceRate   = pct(bounced)
  const openRate     = pct(opened)
  const replyRate    = data.conversations.replyRate ?? 0
  const bounceTone = bounceRate > 5 ? "danger" : bounceRate > 2 ? "warn" : undefined

  return (
    <section className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6">
      <div className="flex items-baseline justify-between mb-4">
        <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
          <MailCheck size={14} /> Email validity
        </h2>
        <span className="text-[11px] text-[#98a2b3]">Lifetime · derived from provider webhook events</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <ValidityTile icon={<Send size={12} />}        label="Outbound (lifetime)" value={total}     hint={null} />
        <ValidityTile icon={<MailCheck size={12} />}   label={`Delivered (${deliveryRate}%)`} value={delivered} hint="provider confirmed" tone="ok" />
        <ValidityTile icon={<AlertTriangle size={12} />} label={`Bounced (${bounceRate}%)`}    value={bounced}   hint={bounceRate > 5 ? "above 5% threshold" : "healthy"} tone={bounceTone} />
        <ValidityTile icon={<Eye size={12} />}         label={`Open signals (${openRate}%)`} value={opened}    hint="Pixel fetches that passed automation checks; not confirmed reads" />
        <ValidityTile icon={<InboxIcon size={12} />}   label={`Replied (${replyRate}%)`}      value={replied}   hint="convs with reply" />
      </div>

      {/* Alert global se bounce rate global > 5% — reputação de sender */}
      {total >= 100 && bounceRate > 5 && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>
            <strong>Platform-wide bounce rate is {bounceRate}%.</strong> Above 5% hurts sender reputation
            across the whole MAIL_FROM_DOMAIN. Audit top bounce contributors in the Users tab
            (sort by bounced).
          </span>
        </div>
      )}
    </section>
  )
}

function ValidityTile({
  icon, label, value, hint, tone,
}: {
  icon: React.ReactNode
  label: string
  value: number
  hint?: string | null
  tone?: "ok" | "warn" | "danger"
}) {
  const colorCls = tone === "danger"
    ? "text-red-600"
    : tone === "warn"
      ? "text-amber-700"
      : tone === "ok"
        ? "text-emerald-700"
        : "text-[#2f2b54]"
  return (
    <div className="rounded-xl border border-[#e6e8ec] p-3 flex flex-col gap-1">
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">
        {icon} {label}
      </div>
      <div className={`text-xl font-bold tabular-nums ${colorCls}`}>{value.toLocaleString()}</div>
      {hint && <div className="text-[10px] text-[#98a2b3]">{hint}</div>}
    </div>
  )
}

// ===== Access log section =====
// Lê data.accessLog (sessions do Better Auth). Logout exato não existe,
// totalTime é estimativa (sum updatedAt - createdAt). Range respeita o filtro
// from/to/days do dashboard (mesma janela dos outros trends).
function fmtDuration(ms: number) {
  if (!ms || ms < 0) return "0m"
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m`
  return "<1m"
}
function fmtDateTime(iso?: string | null) {
  if (!iso) return "—"
  return new Date(iso).toLocaleString(undefined, {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  })
}
function AccessLogSection({ data }: { data: AdminOverview }) {
  const a = data.accessLog
  if (!a) return null
  const trendTotal = a.trend.reduce((s, p) => s + p.count, 0)

  return (
    <section className="mt-4 rounded-2xl border border-[#e6e8ec] bg-white p-5 lg:p-6">
      <div className="flex items-baseline justify-between mb-4 flex-wrap gap-2">
        <h2 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
          <LogIn size={14} /> Access log
        </h2>
        <span className="text-[11px] text-[#98a2b3]">Derived from Better Auth sessions · logout not tracked</span>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <AccessKpiTile icon={<LogIn size={12} />}      label="Logins today"            value={a.buckets.loginsToday.toLocaleString()}     hint="last 24h" />
        <AccessKpiTile icon={<Activity size={12} />}   label="Logins · last 7d"        value={a.buckets.loginsLast7Days.toLocaleString()} hint="rolling week" />
        <AccessKpiTile icon={<Calendar size={12} />}   label="Logins this month"       value={a.buckets.loginsThisMonth.toLocaleString()} hint="since 1st" />
        <AccessKpiTile icon={<Timer size={12} />}      label="Avg session (range)"     value={fmtDuration(a.range.avgSessionMs)} hint={`${a.range.logins.toLocaleString()} logins`} />
        <AccessKpiTile icon={<Clock size={12} />}      label="Avg session (lifetime)"  value={fmtDuration(a.lifetime.avgSessionMs)} hint={`${a.lifetime.totalLogins.toLocaleString()} logins`} />
        <AccessKpiTile icon={<TrendingUp size={12} />} label="Total time on platform"  value={fmtDuration(a.lifetime.totalTimeMs)} hint="lifetime" />
      </div>

      <div className="grid gap-6 grid-cols-1 lg:grid-cols-2 mt-6">
        {/* Login trend chart */}
        <div>
          <div className="flex items-baseline justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
                <LogIn size={14} /> Login activity
              </h3>
              <p className="text-[11px] text-[#98a2b3]">{a.trend.length} day{a.trend.length === 1 ? "" : "s"} · sessions created per day</p>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold text-[#2f2b54] tabular-nums">{trendTotal}</div>
              <div className="text-[11px] text-[#98a2b3]">in selected range</div>
            </div>
          </div>
          <AreaChart points={a.trend} color="#5e51a8" gradientId="g-logins" showDots={false} />
        </div>

        {/* Top engaged users */}
        <div>
          <div className="flex items-baseline justify-between mb-3">
            <h3 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
              <Timer size={14} /> Most engaged users
            </h3>
            <span className="text-[11px] text-[#98a2b3]">Lifetime time on platform</span>
          </div>
          {a.topEngaged.length === 0 ? (
            <p className="text-xs text-[#64748b] italic">No session data yet.</p>
          ) : (
            <ul className="rounded-xl border border-[#e6e8ec] divide-y divide-[#f0f2f6]">
              {a.topEngaged.map((u, i) => (
                <li key={u.userId || i} className="flex items-center gap-3 px-3 py-2.5 text-xs">
                  <span className="w-5 h-5 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center text-[10px] font-bold shrink-0">
                    {i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-[#2f2b54] truncate">{u.name}</div>
                    <div className="text-[#64748b] truncate">{u.email} · {u.sessionCount} session{u.sessionCount === 1 ? "" : "s"}</div>
                  </div>
                  <span className="text-[#2f2b54] font-bold tabular-nums shrink-0">{fmtDuration(u.totalTimeMs)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Recent logins */}
      <div className="mt-6">
        <div className="flex items-baseline justify-between mb-3">
          <h3 className="text-sm font-bold text-[#2f2b54] flex items-center gap-2">
            <Activity size={14} /> Recent logins
          </h3>
          <span className="text-[11px] text-[#98a2b3]">Last 10 distinct users · per-user history in /adm/users</span>
        </div>
        {a.recentLogins.length === 0 ? (
          <p className="text-xs text-[#64748b] italic">No recent sessions.</p>
        ) : (
          <ul className="rounded-xl border border-[#e6e8ec] divide-y divide-[#f0f2f6]">
            {a.recentLogins.map((s, i) => (
              <li key={i} className="flex items-center gap-3 px-3 py-2.5 text-xs">
                <Clock size={12} className="text-[#98a2b3] shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[#2f2b54] truncate">{s.name}</div>
                  <div className="text-[#64748b] truncate">{s.email}</div>
                </div>
                <span className="text-[#98a2b3] shrink-0 hidden sm:inline">{fmtDateTime(s.loginAt)}</span>
                {s.active ? (
                  <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-emerald-100 text-emerald-700 uppercase shrink-0">Active</span>
                ) : (
                  <span className="text-[9px] font-bold rounded px-1.5 py-0.5 bg-[#f0f2f6] text-[#98a2b3] uppercase shrink-0">Ended</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function AccessKpiTile({
  icon, label, value, hint,
}: {
  icon: React.ReactNode
  label: string
  value: string
  hint?: string
}) {
  return (
    <div className="rounded-xl border border-[#e6e8ec] p-3 flex flex-col gap-1">
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#98a2b3]">
        {icon} {label}
      </div>
      <div className="text-xl font-bold tabular-nums text-[#2f2b54]">{value}</div>
      {hint && <div className="text-[10px] text-[#98a2b3]">{hint}</div>}
    </div>
  )
}

function AiTeamAdminSection({ window, onWindowChange }: {
  window: AdminNotificationWindow
  onWindowChange: (window: AdminNotificationWindow) => void
}) {
  const [usage, setUsage] = useState<AiTeamUsage | null>(null)
  const [control, setControl] = useState<AdminAiTeamPlatformControl | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([getAdminAiTeamUsage(window), getAdminAiTeamPlatformControl()])
      .then(([nextUsage, nextControl]) => {
        if (!alive) return
        setUsage(nextUsage)
        setControl(nextControl)
        setError("")
      })
      .catch((cause: any) => { if (alive) setError(cause?.message || "Could not load AI Team metrics.") })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [window])

  async function toggleManagerChat() {
    if (!control || saving) return
    setSaving(true)
    setError("")
    try {
      setControl(await updateAdminAiTeamPlatformControl({ managerChatEnabled: !control.managerChatEnabled }))
    } catch (cause: any) {
      setError(cause?.message || "Could not update Manager chat availability.")
    } finally {
      setSaving(false)
    }
  }

  async function toggleAutomations() {
    if (!control || saving) return
    setSaving(true)
    setError("")
    try {
      setControl(await updateAdminAiTeamPlatformControl({ automationsEnabled: !control.automationsEnabled }))
    } catch (cause: any) {
      setError(cause?.message || "Could not update background automation availability.")
    } finally {
      setSaving(false)
    }
  }

  const summary = usage?.summary
  const providerRows = usage?.providerUsage?.byProvider || []
  const voyageUsage = summarizeExternalUsage(providerRows.filter((row) => row.provider === "voyage"))
  const transcriptionUsage = summarizeExternalUsage(providerRows.filter((row) => row.provider === "openai"))
  const externalCost = [voyageUsage.cost, transcriptionUsage.cost].some((value) => value != null)
    ? (voyageUsage.cost || 0) + (transcriptionUsage.cost || 0)
    : null
  const periodShortLabel = window === "24h" ? "24 hours" : window === "today" ? "today · New York" : window === "7d" ? "7 days" : window === "30d" ? "30 days" : "all time"
  const formattedCost = summary?.estimatedCostUsd == null
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(summary.estimatedCostUsd)
  const kpis = [
    { label: `AI Team executions · ${periodShortLabel}`, value: summary ? summary.calls.toLocaleString() : "—" },
    { label: "Credits charged", value: summary ? summary.credits.toLocaleString() : "—" },
    { label: "Tokens processed", value: summary ? summary.totalTokens.toLocaleString() : "—" },
    { label: "Model estimated cost", value: formattedCost },
  ]
  const agentRows = usage?.byAgent.slice(0, 5) || []
  const accountRows = usage?.byUser.slice(0, 5) || []

  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-[#e7e1f0] bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eeeaf4] bg-gradient-to-r from-[#faf8ff] via-white to-[#fff8fc] px-5 py-4 lg:px-6">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#6a55a4] to-[#bf2d99] text-white shadow-sm"><Bot size={17} /></div>
          <div>
            <h2 className="text-sm font-bold text-[#2f2b54]">AI Team & usage</h2>
            <p className="text-[10px] text-[#817a95]">Manager, AI features, tokens and platform access</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <div className="flex h-8 rounded-full border border-[#e6e1ed] bg-white/80 p-0.5" aria-label="AI Team usage date range">
            {(["24h", "today", "7d", "30d", "all"] as AdminNotificationWindow[]).map((option) => (
              <button key={option} type="button" aria-pressed={window === option} onClick={() => onWindowChange(option)} className={`rounded-full px-2.5 text-[9px] font-bold transition sm:px-3 ${window === option ? "bg-[#f1edf8] text-[#514786] shadow-sm" : "text-[#817a95] hover:text-[#2f2b54]"}`}>
                {option === "all" ? "All time" : option === "today" ? "Today" : option}
              </button>
            ))}
          </div>
          <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${control?.managerChatEnabled ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
            {control ? control.managerChatEnabled ? "Chat available" : "Chat paused globally" : loading ? "Loading status" : "Status unavailable"}
          </span>
          <button type="button" role="switch" aria-label="Enable Manager chat for eligible accounts" aria-checked={control?.managerChatEnabled === true} disabled={!control || saving} onClick={() => void toggleManagerChat()} className={`relative h-7 w-12 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${control?.managerChatEnabled ? "bg-emerald-500" : "bg-[#cbd0d8]"}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${control?.managerChatEnabled ? "left-6" : "left-1"}`} />
          </button>
          <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${control?.automationsEnabled ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
            {control ? control.automationsEnabled ? "Automations active" : "Automations paused" : loading ? "Loading status" : "Status unavailable"}
          </span>
          <button type="button" role="switch" aria-label="Enable scheduled and event AI automations" aria-checked={control?.automationsEnabled === true} disabled={!control || saving} onClick={() => void toggleAutomations()} className={`relative h-7 w-12 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${control?.automationsEnabled ? "bg-emerald-500" : "bg-[#cbd0d8]"}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${control?.automationsEnabled ? "left-6" : "left-1"}`} />
          </button>
          <Link to="/adm/ai-team/overview" className="hidden text-[10px] font-bold text-[#6554ad] hover:underline sm:inline-flex sm:items-center sm:gap-1">AI Team overview <ArrowRight size={11} /></Link>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-4 lg:gap-3 lg:p-5">
        {kpis.map((item) => <div key={item.label} className="min-w-0 rounded-xl border border-[#eeeaf4] bg-[#fcfbfe] px-3 py-3">
          <div className="text-[9px] font-bold uppercase tracking-wide text-[#9891a8]">{item.label}</div>
          <div className="mt-1 truncate text-lg font-extrabold tabular-nums text-[#342d5d]" title={item.value}>{loading ? "…" : item.value}</div>
        </div>)}
      </div>
      <div className="mx-4 mb-4 rounded-xl border border-[#e7e1f0] bg-[#fcfbfe] p-3 lg:mx-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-[10px] font-bold text-[#342d5d]">External AI provider costs</h3><p className="text-[8px] text-[#89839a]">Separate from model tokens · {periodShortLabel}</p></div><span className="rounded-full bg-white px-2.5 py-1 text-[8px] font-bold text-[#5e51a8]">{formatAiCost(externalCost)} estimated total</span></div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[#eeeaf4] bg-white px-3 py-2.5"><div className="min-w-0"><p className="truncate text-[9px] font-bold text-[#514786]">Voyage embeddings</p><p className="mt-0.5 text-[8px] text-[#89839a]">{voyageUsage.calls.toLocaleString()} requests · {voyageUsage.quantity.toLocaleString()} tokens</p></div><span className="shrink-0 text-[10px] font-bold tabular-nums text-[#5e51a8]">{formatAiCost(voyageUsage.cost)}</span></div>
          <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[#eeeaf4] bg-white px-3 py-2.5"><div className="min-w-0"><p className="truncate text-[9px] font-bold text-[#514786]">Voice transcription</p><p className="mt-0.5 text-[8px] text-[#89839a]">{transcriptionUsage.calls.toLocaleString()} requests · {transcriptionUsage.quantity.toFixed(2)} audio minutes</p></div><span className="shrink-0 text-[10px] font-bold tabular-nums text-[#5e51a8]">{formatAiCost(transcriptionUsage.cost)}</span></div>
        </div>
        <p className="mt-2 text-[8px] leading-relaxed text-[#9891a8]">Rate-based estimates. Voyage's free account allowance is not deducted, so the list-rate estimate may exceed the actual invoice. Detailed tracking starts with this release; earlier requests cannot be reconstructed.</p>
      </div>
      {error && <div role="alert" className="mx-4 mb-4 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2 text-[10px] text-rose-700 lg:mx-5">{error}</div>}
      <p className="px-5 pb-4 text-[9px] leading-4 text-[#9891a8]">The chat switch controls Manager conversations. The separate automation switch stops new scheduled and event-driven AI work; an operation already in progress may finish. Token and cost totals come from recorded model usage; executions without a model call contribute no tokens or model cost.</p>
      <div className="grid gap-3 border-t border-[#eeeaf4] p-4 sm:grid-cols-2 lg:p-5">
        <AiUsageBreakdown title="Most used agents" empty="No model-backed agent usage in this period." loading={loading} hasRows={agentRows.length > 0}>
          {agentRows.map((agent) => (
            <li key={agent._id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-[#342d5d]">{agent.label}</div>
                <div className="mt-0.5 text-[10px] text-[#89839c]">{agent.calls.toLocaleString()} calls · {(agent.inputTokens + agent.outputTokens).toLocaleString()} tokens</div>
              </div>
              <span className="shrink-0 text-[10px] font-bold tabular-nums text-[#5e51a8]">{formatAiCost(agent.estimatedCostUsd)}</span>
            </li>
          ))}
        </AiUsageBreakdown>
        <AiUsageBreakdown title="Most active accounts" empty="No account usage in this period." loading={loading} hasRows={accountRows.length > 0}>
          {accountRows.map((account) => (
            <li key={account.userId} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-xs font-bold text-[#342d5d]">{account.name}</span>
                  <span className="shrink-0 rounded-full bg-[#f2eff8] px-1.5 py-0.5 text-[8px] font-bold uppercase text-[#746b91]">{account.plan}</span>
                </div>
                <div className="mt-0.5 text-[10px] text-[#89839c]">{account.calls.toLocaleString()} executions · {account.totalTokens.toLocaleString()} tokens</div>
              </div>
              <span className="shrink-0 text-[10px] font-bold tabular-nums text-[#5e51a8]">{formatAiCost(account.estimatedCostUsd)}</span>
            </li>
          ))}
        </AiUsageBreakdown>
      </div>
    </section>
  )
}

function formatAiCost(value: number | null | undefined): string {
  if (value == null) return "Cost unavailable"
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(value)
}

function summarizeExternalUsage(rows: NonNullable<AiTeamUsage["providerUsage"]>["byProvider"]) {
  return rows.reduce((summary, row) => ({
    calls: summary.calls + row.calls,
    quantity: summary.quantity + row.quantity,
    cost: summary.cost == null && row.estimatedCostUsd == null ? null : (summary.cost || 0) + (row.estimatedCostUsd || 0),
  }), { calls: 0, quantity: 0, cost: null as number | null })
}

function AiUsageBreakdown({ title, empty, loading, hasRows, children }: {
  title: string
  empty: string
  loading: boolean
  hasRows: boolean
  children: ReactNode
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-[#eeeaf4] bg-[#fdfcff]">
      <h3 className="border-b border-[#eeeaf4] px-3 py-2.5 text-[10px] font-extrabold uppercase tracking-wide text-[#817a95]">{title}</h3>
      {loading ? <p className="px-3 py-4 text-[10px] text-[#9891a8]">Loading usage…</p> : hasRows ? <ul className="divide-y divide-[#f0edf5]">{children}</ul> : <p className="px-3 py-4 text-[10px] text-[#9891a8]">{empty}</p>}
    </div>
  )
}
