import { useState } from "react"
import { ArrowRight, AtSign, BadgeCheck, Building2, Inbox, MailCheck, Search, ShieldCheck, UsersRound, X } from "lucide-react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { BUSINESS_FEATURE_ENABLED, BUSINESS_SIGNUP_ENABLED } from "../../lib/businessFeature"
import { BrandWordmark } from "../../components/BrandIdentity"

const BENEFITS = [
  { icon: Inbox, title: "One inbox for the whole team", body: "See conversations across the business and each teammate’s WeCollably™ address, grouped into ongoing threads." },
  { icon: UsersRound, title: "Permissions for every mailbox", body: "Give each teammate read, send and organize access mailbox by mailbox. Workspace owners can see every team inbox." },
  { icon: Search, title: "Find creators and contact them", body: "Search and filter creator profiles, review their work, and start a conversation using the contact addresses available to your plan." },
  { icon: BadgeCheck, title: "Choose which contacts are listed", body: "Show one Free business contact and optional Pro contacts in the Creator directory. Hide an address any time; existing conversations remain available." },
  { icon: MailCheck, title: "Platform messages stay in WeCollably™", body: "Messages between Creators and official WeCollably™ Business inboxes stay in the platform and do not use a Creator’s monthly email allowance." },
  { icon: AtSign, title: "A WeCollably™ address for each teammate", body: "Team members use their own @wecollably.com address in the workspace, with an external recovery email for first access and account recovery." },
]

export default function BusinessLanding() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [comingSoonOpen, setComingSoonOpen] = useState(searchParams.get("signup") === "coming-soon")

  function openWorkspaceSignup() {
    if (BUSINESS_SIGNUP_ENABLED) navigate("/business/register")
    else setComingSoonOpen(true)
  }

  function closeComingSoon() {
    setComingSoonOpen(false)
    if (searchParams.has("signup")) navigate("/for-business", { replace: true })
  }

  return <main className="min-h-dvh overflow-hidden bg-[#fbfaff] text-[#2f2b54]">
    <header className="relative z-10 border-b border-[#eeeaf5] bg-white/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 lg:px-10">
        <Link to="/" className="flex items-center gap-2"><img src="/wecollably.svg" alt="" className="h-8 w-8" /><BrandWordmark className="text-lg font-bold gradient-brand-text" /><span className="ml-1 rounded-full bg-[#f1edfa] px-2.5 py-1 text-[10px] font-bold text-[#655393]">FOR BUSINESS</span></Link>
        <div className="flex items-center gap-2">
          {BUSINESS_FEATURE_ENABLED && <Link to="/business/login" className="rounded-full px-4 py-2 text-sm font-semibold text-[#5e51a8] hover:bg-[#f5f1fc]">Log in</Link>}
          <button type="button" onClick={openWorkspaceSignup} className="inline-flex h-10 items-center gap-2 rounded-full gradient-brand px-5 text-sm font-bold text-white shadow-lg shadow-fuchsia-500/15">Create a workspace <ArrowRight size={15} /></button>
        </div>
      </div>
    </header>

    <section className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:py-24 lg:grid-cols-[1.05fr_.95fr] lg:px-10 lg:py-28">
      <div className="pointer-events-none absolute -left-36 top-0 h-96 w-96 rounded-full bg-pink-200/45 blur-3xl" /><div className="pointer-events-none absolute -right-28 bottom-0 h-96 w-96 rounded-full bg-amber-100/80 blur-3xl" />
      <div className="relative">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#e9e2f5] bg-white/80 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.13em] text-[#806fa8]"><Building2 size={13} /> <BrandWordmark /> for Business</div>
        {!BUSINESS_SIGNUP_ENABLED && <div className="mt-4 inline-flex rounded-full border border-[#f0dff0] bg-white px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.13em] text-[#a24d91]">Coming soon</div>}
        <h1 className="mt-6 max-w-2xl text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">Your team, your inboxes, <span className="gradient-brand-text">one creator workspace.</span></h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-[#716987] sm:text-lg">Discover creators, manage brand contacts and keep your team’s WeCollably™ conversations organized in one shared workspace.</p>
        <div className="mt-8 flex flex-wrap gap-3"><button type="button" onClick={openWorkspaceSignup} className="inline-flex h-12 items-center gap-2 rounded-full gradient-brand px-6 text-sm font-bold text-white shadow-xl shadow-fuchsia-500/20">Create a business account <ArrowRight size={16} /></button>{BUSINESS_FEATURE_ENABLED && <Link to="/business/login" className="inline-flex h-12 items-center rounded-full border border-[#e3ddef] bg-white px-6 text-sm font-bold text-[#5e51a8] hover:bg-[#faf8ff]">Business log in</Link>}</div>
        <p className="mt-4 text-xs text-[#9891aa]">{BUSINESS_SIGNUP_ENABLED ? "Give every teammate a WeCollably™ address and the mailbox access they need." : "New business workspaces are not open yet. Check back soon."}</p>
      </div>

      <div className="relative mx-auto w-full max-w-lg">
        <div className="absolute -inset-5 rounded-[36px] bg-gradient-to-br from-amber-200/55 via-pink-200/45 to-violet-200/55 blur-2xl" />
        <div className="relative overflow-hidden rounded-[28px] border border-white bg-white/90 p-4 shadow-[0_28px_80px_rgba(47,43,84,.16)] backdrop-blur-xl sm:p-6">
          <div className="flex items-center justify-between border-b border-[#f0edf5] pb-4"><div><div className="text-[10px] font-bold uppercase tracking-[.16em] text-[#9a91b2]">Business workspace</div><div className="mt-1 flex items-center gap-1.5 text-lg font-extrabold">Northstar Beauty <BadgeCheck size={15} className="fill-[#7964aa] text-white" /></div><div className="mt-1 text-[9px] font-semibold text-[#82799a]">Official WeCollably™ business profile</div></div><div className="flex -space-x-2"><span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#f3c94f] text-[10px] font-black text-[#563f40]">M</span><span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#ec8c76] text-[10px] font-black text-white">J</span><span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#8c79bc] text-[10px] font-black text-white">A</span></div></div>
          <div className="mt-4 grid grid-cols-[120px_1fr] gap-3">
            <div className="rounded-2xl bg-[#f8f6fc] p-2"><div className="rounded-xl bg-white px-3 py-2 text-[10px] font-bold text-[#5e51a8] shadow-sm">All inboxes</div><div className="mt-2 rounded-xl px-3 py-2 text-[9px] font-semibold text-[#858097]">team@wecollably.com</div><div className="rounded-xl px-3 py-2 text-[9px] text-[#858097]">maya.northstar@…</div><div className="rounded-xl px-3 py-2 text-[9px] text-[#858097]">jordan.northstar@…</div><div className="mt-2 flex items-center justify-between border-t border-[#eae5f1] px-3 pt-2 text-[9px] font-bold text-[#655393]"><span>Creators</span><span className="flex items-center gap-1"><Search size={9} /> Search</span></div></div>
            <div className="space-y-2"><div className="rounded-2xl border border-[#eeeaf5] p-3"><div className="flex items-center justify-between gap-2"><span className="truncate text-xs font-extrabold">Maya Chen</span><span className="text-[9px] text-[#9a91b2]">10:42 AM</span></div><div className="mt-1 text-[10px] font-semibold text-[#655393]">Creator partnership inquiry</div><p className="mt-1 line-clamp-1 text-[10px] text-[#89839a]">We’d love to learn more about your upcoming launch…</p><div className="mt-2 flex items-center gap-1 rounded-lg bg-[#f7f4fb] px-2 py-1 text-[8px] font-bold text-[#75649f]"><ShieldCheck size={10} /> Team access: Read · Send · Organize</div></div><div className="rounded-2xl border border-[#eeeaf5] p-3 opacity-90"><div className="flex items-center justify-between gap-2"><span className="truncate text-xs font-extrabold">Jordan Lee</span><span className="text-[9px] text-[#9a91b2]">Yesterday</span></div><div className="mt-1 text-[10px] font-semibold text-[#655393]">Re: Spring collection</div><p className="mt-1 line-clamp-1 text-[10px] text-[#89839a]">Thanks for sending over the media kit…</p><div className="mt-2 flex items-center gap-1 rounded-lg bg-[#f3faf6] px-2 py-1 text-[8px] font-bold text-[#4d8769]"><MailCheck size={10} /> In-platform · no Creator email allowance</div></div></div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-gradient-to-r from-[#f8f2ff] via-[#fff8f2] to-[#fffaf0] px-4 py-3"><div><div className="text-[9px] font-bold uppercase tracking-wide text-[#9a91b2]">Free brand contact</div><div className="mt-0.5 text-xs font-bold text-[#4f456e]">team@wecollably.com</div></div><span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-bold text-[#806fa8]">Optional Pro contacts</span></div>
        </div>
      </div>
    </section>

    <section className="relative border-y border-[#eeeaf5] bg-white/75 py-14 sm:py-20"><div className="mx-auto max-w-7xl px-5 lg:px-10"><div className="max-w-2xl"><div className="text-[10px] font-extrabold uppercase tracking-[.16em] text-[#8a7db5]">One team, one place</div><h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">Built around the way brand teams work.</h2><p className="mt-3 text-sm leading-6 text-[#77718f] sm:text-base">Manage creator discovery, business contacts and mailbox access without losing the conversation history between teammates.</p></div><div className="mt-9 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{BENEFITS.map(({ icon: Icon, title, body }) => <article key={title} className="rounded-3xl border border-[#eeeaf5] bg-white p-6 shadow-sm"><span className="flex h-11 w-11 items-center justify-center rounded-2xl gradient-brand text-white"><Icon size={19} /></span><h3 className="mt-5 text-base font-extrabold">{title}</h3><p className="mt-2 text-sm leading-6 text-[#77718f]">{body}</p></article>)}</div></div></section>

    <footer className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-5 py-8 text-xs text-[#918aa5] sm:flex-row lg:px-10"><span>© {new Date().getFullYear()} <BrandWordmark /> · Built for creators and the teams who work with them.</span><div className="flex gap-5"><Link to="/" className="hover:text-[#5e51a8]">For Creators</Link><Link to="/privacy" className="hover:text-[#5e51a8]">Privacy</Link><Link to="/terms" className="hover:text-[#5e51a8]">Terms</Link></div></footer>
    {comingSoonOpen && <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/50 px-4 py-8 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) closeComingSoon() }}>
      <section role="dialog" aria-modal="true" aria-labelledby="business-coming-soon-title" className="relative w-full max-w-md rounded-[28px] border border-white bg-white p-7 text-center shadow-[0_24px_80px_rgba(20,16,35,.28)] sm:p-9">
        <button type="button" onClick={closeComingSoon} aria-label="Close" className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-[#89839a] transition hover:bg-[#f6f3fa] hover:text-[#2f2b54]"><X size={18} /></button>
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[19px] gradient-brand text-white shadow-md shadow-fuchsia-500/15"><Building2 size={24} /></div>
        <span className="mt-5 inline-flex rounded-full bg-[#fbf4fb] px-3 py-1 text-[10px] font-extrabold uppercase tracking-[.14em] text-[#a24d91]">Coming soon</span>
        <h2 id="business-coming-soon-title" className="mt-3 text-2xl font-black tracking-tight text-[#2f2b54]">Business workspaces are on the way</h2>
        <p className="mt-2 text-sm leading-6 text-[#77718f]">We’re getting the Business experience ready. Creating a new workspace will be available soon.</p>
        <button type="button" onClick={closeComingSoon} className="mt-6 h-11 rounded-full gradient-brand px-6 text-sm font-bold text-white">Got it</button>
      </section>
    </div>}
  </main>
}
