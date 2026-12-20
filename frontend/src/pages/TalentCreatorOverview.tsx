import { useEffect, useState } from "react"
import { Link, useOutletContext } from "react-router-dom"
import { ArrowUpRight, Building2, CalendarDays, Clock3, DollarSign, Mail, Package, ShieldCheck, Sparkles, UserRound } from "lucide-react"
import { fetchCurrentUser, listTalentOffers, toPublicUrl, type TalentBrandContact, type TalentOffer, type TalentWorkspaceOverview } from "../lib/api"
import { TalentPeerChatButton } from "../components/talent/TalentPeerChat"
import { formatTalentMoney, inTalentFinancePeriod, summarizeTalentFinance, type TalentFinancePeriod } from "../lib/talentFinance"

function contactDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

function BrandContactRow({ brand }: { brand: TalentBrandContact }) {
  return <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#f0edf4] bg-[#fcfbfd] px-3.5 py-3 sm:px-4">
    <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-xl border border-[#eeeaf3] bg-[#f0ebfa] text-[#7059ac]">{brand.brandImageUrl ? <img src={toPublicUrl(brand.brandImageUrl)} alt="" className="h-full w-full object-cover" /> : <Building2 size={16} />}</span>
    <div className="min-w-0 flex-1"><div className="truncate text-xs font-extrabold text-[#373149]">{brand.brandName}</div><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-[#878197]"><span>First contact · {contactDate(brand.firstContactAt)}</span><span>Latest contact · {contactDate(brand.latestContactAt)}</span></div></div>
  </div>
}

function Stat({ label, value, icon: Icon }: { label: string; value: number | string; icon: typeof Mail }) {
  return <div className="rounded-2xl border border-[#ece9f1] bg-white p-4 sm:p-5"><div className="flex items-center gap-2 text-[11px] font-semibold text-[#858095]"><Icon size={14} className="text-[#7965b5]" />{label}</div><div className="mt-3 break-words text-2xl font-extrabold text-[#2a2540]">{value}</div></div>
}

function PendingProposalCard({ offer, creatorPhotoUrl, creatorName }: { offer: TalentOffer; creatorPhotoUrl: string | null; creatorName: string }) {
  const typeLabel = offer.kind === "paid" ? "Paid campaign" : "PR / product"
  return <Link to="/talent/offers" state={{ offerId: offer.id }} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-[#ebe7f1] bg-white p-3 transition hover:border-[#d9d0e9] hover:bg-[#fcfbfe] hover:shadow-[0_8px_22px_-18px_rgba(65,50,105,.35)]">
    <span className="relative h-12 w-[66px] shrink-0">
      <span className="absolute left-0 top-0 grid h-11 w-11 place-items-center overflow-hidden rounded-xl border border-[#ece8f2] bg-white text-[11px] font-extrabold text-[#766b91] shadow-sm">{offer.brandImageUrl ? <img src={toPublicUrl(offer.brandImageUrl)} alt="" className="h-full w-full object-cover" /> : offer.brandName.trim().slice(0, 1).toUpperCase()}</span>
      <span className="absolute right-0 top-1 grid h-10 w-10 place-items-center overflow-hidden rounded-full border-[3px] border-white bg-[#f0edff] text-[9px] font-extrabold text-[#65519e] shadow-sm">{creatorPhotoUrl ? <img src={toPublicUrl(creatorPhotoUrl)} alt="" className="h-full w-full object-cover" /> : creatorName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
      <span className="absolute bottom-0 -right-1 z-10 grid h-5 w-5 place-items-center rounded-full border-2 border-white bg-[#f1ebff] text-[#65519e] shadow-sm" title={typeLabel}>{offer.kind === "paid" ? <DollarSign size={10} strokeWidth={2.5} /> : <Package size={10} strokeWidth={2.5} />}</span>
    </span>
    <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-extrabold text-[#302b43]" title={offer.title}>{offer.title}</span><span className="mt-1 block truncate text-[9px] font-semibold text-[#766f86]" title={`${offer.brandName} · ${typeLabel}`}>{offer.brandName} <span className="mx-0.5 text-[#c0bacb]">·</span> {typeLabel}</span></span>
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-amber-200 bg-amber-50 text-amber-800" title="Waiting for your response"><Clock3 size={13} /></span>
  </Link>
}

export default function TalentCreatorOverview() {
  const { workspace } = useOutletContext<{ workspace: TalentWorkspaceOverview }>()
  const activeManager = workspace.creatorViews.find((item) => item.status === "active" && item.managerStatus === "active")
  const relationship = activeManager || workspace.creatorViews[0]
  const managerName = relationship?.manager?.name || "Talent Manager"
  const active = relationship?.status === "active" && relationship.managerStatus === "active"
  const activity = workspace.ownActivity
  const [offers, setOffers] = useState<TalentOffer[]>([])
  const [financePeriod, setFinancePeriod] = useState<TalentFinancePeriod>("lifetime")
  const [creatorPhotoUrl, setCreatorPhotoUrl] = useState<string | null>(null)
  const [creatorName, setCreatorName] = useState("Creator")

  useEffect(() => {
    let live = true
    listTalentOffers(undefined, "creator").then((offers) => {
      if (live) setOffers(offers)
    }).catch(() => { if (live) setOffers([]) })
    fetchCurrentUser({ globalLoading: false }).then((user) => {
      if (!live || !user) return
      setCreatorPhotoUrl(user.profilePhotoUrl || null)
      setCreatorName([user.firstName, user.lastName].filter(Boolean).join(" ") || user.name || "Creator")
    }).catch(() => {})
    return () => { live = false }
  }, [])

  const pendingOffers = offers.filter((offer) => offer.status === "pending").sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()).slice(0, 4)
  const finance = summarizeTalentFinance(offers.filter((offer) => inTalentFinancePeriod(offer, financePeriod)))

  return <div className="space-y-6">
    <section className="talent-banner-gradient relative isolate overflow-hidden rounded-[28px] border border-white/15 p-5 text-white shadow-[0_18px_42px_-30px_rgba(91,43,129,.58)] sm:p-7 lg:p-8">
      <div className="relative z-[2] flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[.18em] text-white/90 shadow-sm backdrop-blur-sm"><Sparkles size={12} className="text-pink-200" /> Your Talent journey</div>
          <h2 className="mt-4 text-2xl font-black tracking-tight text-white sm:text-3xl">Your creator journey, with a team behind you.</h2>
          <p className="mt-2 max-w-xl text-xs leading-5 text-white/80 sm:text-sm sm:leading-6">Stay connected with your Talent Manager and keep track of your creator activity in one dedicated space.</p>
        </div>
        <div className={`inline-flex w-fit shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-[10px] font-extrabold shadow-lg backdrop-blur-md ${active ? "border-emerald-100/30 bg-emerald-300/15 text-white" : "border-white/20 bg-white/10 text-white/90"}`}><span className={`h-2 w-2 rounded-full ${active ? "bg-emerald-300 shadow-[0_0_12px_rgba(110,255,196,.9)]" : "bg-white/70"}`} />{active ? "Talent access active" : "Management paused"}</div>
      </div>
    </section>

    <section><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div className="text-xs font-extrabold uppercase tracking-wider text-[#736d84]">Your account activity</div><label className="flex items-center gap-2 text-[10px] font-semibold text-[#878197]">Offer period<select value={financePeriod} onChange={(event) => setFinancePeriod(event.target.value as TalentFinancePeriod)} className="h-8 rounded-lg border border-[#e6e2ef] bg-white px-2 text-[10px] font-bold text-[#514a66] outline-none focus:border-[#9985ca]"><option value="lifetime">Lifetime</option><option value="month">Last 30 days</option><option value="week">Last 7 days</option></select></label></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><Stat label="Emails sent" value={activity.sent} icon={Mail} /><Stat label="Emails received" value={activity.received} icon={Mail} /><Stat label="Brands contacted" value={workspace.brandContacts.length} icon={Building2} /></div><div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3"><Stat label="Potential payout" value={formatTalentMoney(finance.creatorPotential)} icon={DollarSign} /><Stat label="To receive" value={formatTalentMoney(finance.creatorPending)} icon={DollarSign} /><Stat label="Received" value={formatTalentMoney(finance.creatorReceived)} icon={ShieldCheck} /></div><p className="mt-3 px-1 text-[10px] leading-5 text-[#9993a7]">Potential payouts await your approval; “To receive” includes accepted paid campaigns not marked paid. PR products are not counted as cash.</p></section>

    {pendingOffers.length > 0 && <section className="rounded-3xl border border-[#eae7f0] bg-white p-4 sm:p-5"><div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-sm font-extrabold text-[#302b43]">Waiting for your response</h3><p className="mt-0.5 text-[10px] text-[#918ba0]">Your latest campaign and PR proposals.</p></div><Link to="/talent/offers" className="inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-2 text-[10px] font-bold text-[#7059ac] hover:bg-[#f6f3fb]">View all<ArrowUpRight size={12} /></Link></div><div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">{pendingOffers.map((offer) => <PendingProposalCard key={offer.id} offer={offer} creatorPhotoUrl={creatorPhotoUrl} creatorName={creatorName} />)}</div></section>}

    <section className="rounded-3xl border border-[#eae7f0] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f0ebfa] text-[#7059ac]"><Building2 size={16} /></span><div><h3 className="text-sm font-extrabold text-[#302b43]">Brands contacted for you</h3><p className="mt-0.5 text-[10px] text-[#918ba0]">Brands your Talent Manager has contacted on your behalf.</p></div></div>
        {workspace.brandContacts.length > 0 && <Link to="/talent/brand-contacts" className="inline-flex h-9 items-center gap-1 rounded-xl px-3 text-[11px] font-bold text-[#7059ac] hover:bg-[#f6f3fb]">View all {workspace.brandContacts.length}<ArrowUpRight size={13} /></Link>}
      </div>
      {workspace.brandContacts.length ? <div className="mt-4 grid gap-2.5">{workspace.brandContacts.slice(0, 5).map((brand) => <BrandContactRow key={brand.brandId} brand={brand} />)}</div> : <div className="mt-4 rounded-2xl border border-dashed border-[#e5e0ed] bg-[#fcfbfd] px-4 py-6 text-center"><CalendarDays size={18} className="mx-auto text-[#a59bb9]" /><p className="mt-2 text-xs font-bold text-[#5f596f]">No brand outreach yet</p><p className="mt-1 text-[10px] text-[#9993a7]">When your manager contacts brands through WeCollably, they’ll appear here.</p></div>}
    </section>

    {relationship ? <section className="flex flex-col gap-5 rounded-3xl border border-[#eae7f0] bg-white p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <div className="text-[10px] font-extrabold uppercase tracking-widest text-[#89839a]">Your Talent Manager</div>
        <div className="mt-4 flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#eee7fb] to-[#f9e4f2] text-sm font-extrabold text-[#6653a5]">{managerName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
          <div className="min-w-0"><div className="text-base font-extrabold text-[#302b43]">{managerName}</div><div className="mt-1 text-xs text-[#8a8499]">{active ? "Assigned to support your creator work" : "Your management relationship is paused"}</div><div className="mt-1.5 flex items-center gap-1 text-[9px] font-medium text-[#a19aaf]"><CalendarDays size={11}/>Since {new Date(relationship.linkedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</div></div>
        </div>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:max-w-[560px]">
        <div className="flex min-w-0 items-start gap-2.5 rounded-2xl bg-[#faf9fc] p-3.5"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-[#7662b0]"/><p className="text-[10px] leading-4 text-[#7f798f]">Your activity is private to your account. Your manager’s personal account and email threads stay separate.</p></div>
        {active && <TalentPeerChatButton className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5e51a8] to-[#bd389a] px-4 text-xs font-bold text-white" label={`Message ${managerName.split(" ")[0]}`} />}
      </div>
    </section> : <section className="rounded-3xl border border-dashed border-[#dcd6e8] bg-white p-8 text-center"><UserRound size={26} className="mx-auto text-[#8b79bd]" /><h3 className="mt-3 text-sm font-extrabold text-[#342f49]">No Talent Manager is linked</h3><p className="mx-auto mt-2 max-w-md text-xs leading-5 text-[#858095]">If the Admin assigns your account to a manager, the relationship and your activity overview will appear here.</p></section>}
  </div>
}
