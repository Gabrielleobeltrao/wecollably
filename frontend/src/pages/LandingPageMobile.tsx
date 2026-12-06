import { Link } from "react-router-dom"
import PlanPositioningBadge from "../components/PlanPositioningBadge"
import { BrandWordmark } from "../components/BrandIdentity"
import {
  ArrowRight, ArrowDown, Sparkles, Mail, Send, Repeat, ShieldCheck, Zap, Eye,
  Star, Check, Crown, MailCheck, Wand2, Inbox, Layers, Users, AtSign, BadgeCheck,
} from "lucide-react"
import { getPlanHighlights, formatPlanPrice } from "../lib/planPresentation"
import type { PlanName, PublicPlanCatalog } from "../lib/api"

/**
 * Mobile-only landing page. Includes the creator workflow, features, plan-aware
 * pricing, FAQs and legal links. Desktop LP stays in
 * LandingPage.tsx. Switching is done in LandingPage.tsx via useIsMobile.
 */

// ---------- tiny shared atoms ----------
function Pill({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1 rounded-full ${className}`}>
      {children}
    </span>
  )
}

// ---------- step preview mini-mockups (compact mobile versions) ----------
function MiniBrandsPreview() {
  const brands = [
    { name: "Glow Recipe", niche: "K-beauty", color: "from-pink-400 to-rose-500", verified: true },
    { name: "Rare Beauty", niche: "Makeup", color: "from-rose-400 to-fuchsia-500", verified: true },
    { name: "Sol de Janeiro", niche: "Body care", color: "from-amber-400 to-orange-500", verified: false },
  ]
  return (
    <div className="p-3 flex flex-col gap-1.5">
      {brands.map((b, i) => (
        <div key={i} className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-[#fafbff]">
          <div className={`h-7 w-7 rounded-full bg-gradient-to-br ${b.color} text-white flex items-center justify-center font-bold text-xs shrink-0`}>
            {b.name.charAt(0)}
          </div>
          <div className="flex-1 min-w-0 text-left">
            <div className="text-[11px] font-bold text-[#2f2b54] truncate flex items-center gap-1">
              {b.name}
              {b.verified && <MailCheck size={9} className="text-emerald-500 shrink-0" />}
            </div>
            <div className="text-[9px] text-[#98a2b3]">{b.niche}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

function MiniTemplatePreview() {
  return (
    <div className="p-3 text-left">
      <div className="text-[9px] font-bold text-[#98a2b3] uppercase tracking-widest mb-1">Subject</div>
      <div className="text-[11px] font-bold text-[#2f2b54] mb-2 leading-tight">
        Hey <span className="px-1 py-0.5 rounded bg-gradient-to-r from-amber-200 to-pink-200 text-[#bf2d99] font-bold">{`{{brand}}`}</span> team — love what you're doing
      </div>
      <div className="text-[10px] text-[#615a8a] leading-snug">
        Hi <span className="px-1 rounded bg-violet-100 text-[#5e51a8] font-semibold text-[9px]">{`{{name}}`}</span>, I'm <span className="px-1 rounded bg-pink-100 text-[#bf2d99] font-semibold text-[9px]">{`{{creator}}`}</span> and I'd love to collab on your launch...
      </div>
      <div className="mt-2 inline-flex items-center gap-1 text-[9px] font-bold text-white px-2 py-1 rounded-full gradient-brand">
        <Send size={9} /> Send pitch
      </div>
    </div>
  )
}

function MiniTimelinePreview() {
  const events = [
    { label: "Initial pitch sent", color: "bg-[#5e51a8]" },
    { label: "Follow-up #1", color: "bg-amber-400" },
    { label: "Reply received", color: "bg-emerald-500" },
  ]
  return (
    <div className="p-3 flex flex-col gap-1.5 text-left">
      {events.map((e, i) => (
        <div key={i} className="flex items-center gap-2">
          <div className={`h-2 w-2 rounded-full ${e.color} shrink-0`} />
          <div className="text-[10px] font-semibold text-[#2f2b54] truncate">{e.label}</div>
          <div className="ml-auto text-[8px] text-[#98a2b3] font-mono">
            {i === 0 ? "D0" : i === 1 ? "D+3" : "D+5"}
          </div>
        </div>
      ))}
    </div>
  )
}

function StepRow({
  step, title, desc, tint, children,
}: {
  step: string
  title: string
  desc: string
  tint: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative w-full max-w-[240px]">
        <div className={`absolute -top-2 -left-2 z-10 text-[10px] font-bold rounded-full px-2 py-0.5 bg-gradient-to-br ${tint} text-white shadow-md`}>
          {step}
        </div>
        <div className="rounded-2xl border border-[#efe7ff] bg-white shadow-lg shadow-fuchsia-500/5 overflow-hidden">
          {children}
        </div>
      </div>
      <h3 className="mt-4 text-lg font-bold leading-tight">{title}</h3>
      <p className="mt-1.5 text-sm text-[#615a8a] leading-relaxed max-w-[280px]">{desc}</p>
    </div>
  )
}

/** Conector vertical entre steps no mobile — mesma vibe das setas horizontais do desktop. */
function StepConnector() {
  return (
    <div className="h-10 w-10 rounded-full bg-white border-2 border-[#efe7ff] text-[#5e51a8] flex items-center justify-center shadow-lg shadow-fuchsia-500/10">
      <ArrowDown size={18} strokeWidth={2.5} />
    </div>
  )
}

// ---------- pricing card ----------
type PlanRow = { label: string; pro?: boolean }
function PricingCard({
  name, price, period, tagline, positioning, features, ctaLabel, ctaTo, highlight = false, theme = "light",
}: {
  name: string
  price: string
  period: string
  tagline: string
  positioning?: string
  features: PlanRow[]
  ctaLabel: string
  ctaTo: string
  highlight?: boolean
  theme?: "light" | "violet" | "max" | "premium"
}) {
  const isDark = theme !== "light"
  const cardCls =
    theme === "light"   ? "bg-white border border-[#efe7ff] text-[#2f2b54]" :
    theme === "violet"  ? "bg-[linear-gradient(135deg,#2f2b54_0%,#5e51a8_50%,#8b6fc2_100%)] text-white" :
    theme === "max" || theme === "premium" ? "bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_30%,#bf2d99_70%,#e87428_100%)] bg-[length:180%_180%] animate-[plan-shimmer_8s_ease-in-out_infinite] text-white" :
                                               "bg-[linear-gradient(135deg,#2f2b54_0%,#5e51a8_50%,#8b6fc2_100%)] text-white"

  return (
    <div className={`relative rounded-3xl p-6 flex flex-col overflow-hidden ${cardCls} ${highlight ? "shadow-xl shadow-violet-500/20 ring-2 ring-amber-300/50" : "shadow-md"}`}>
      {highlight && (
        <div className="absolute top-3 right-3 text-[9px] font-bold px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-300 to-pink-400 text-white tracking-widest uppercase shadow-md">
          Popular
        </div>
      )}
      <div className={`text-xs font-bold tracking-widest uppercase ${isDark ? "text-white/80" : "text-[#98a2b3]"}`}>{name}</div>
      {positioning && <div className="mt-2"><PlanPositioningBadge label={positioning} /></div>}
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="text-4xl font-bold">{price}</span>
        <span className={`text-xs font-semibold ${isDark ? "text-white/70" : "text-[#98a2b3]"}`}>{period}</span>
      </div>
      <p className={`mt-2 text-xs ${isDark ? "text-white/85" : "text-[#615a8a]"}`}>{tagline}</p>
      <ul className="mt-4 flex flex-col gap-2 text-xs">
        {features.map((f, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className={`h-4 w-4 rounded-full ${
              f.pro
                ? "bg-gradient-to-br from-amber-300 to-pink-400 text-white"
                : isDark
                  ? "bg-white/15 text-white"
                  : "bg-emerald-100 text-emerald-700"
            } flex items-center justify-center shrink-0 mt-0.5`}>
              <Check size={10} strokeWidth={3} />
            </span>
            <span className={isDark ? "text-white" : "text-[#2f2b54]"}>{f.label}</span>
          </li>
        ))}
      </ul>
      <Link
        to={ctaTo}
        className={`mt-5 w-full inline-flex items-center justify-center gap-2 h-11 rounded-full font-bold text-sm transition ${
          theme === "light"
            ? "bg-[#f0eaff] text-[#2f2b54] hover:bg-[#e6dcff]"
            : "bg-white text-[#2f2b54] hover:bg-white/90"
        }`}
      >
        {ctaLabel}
      </Link>
    </div>
  )
}

// =====================================================================
// MAIN
// =====================================================================
export default function LandingPageMobile({ catalog, catalogError }: { catalog: PublicPlanCatalog | null; catalogError: boolean }) {
  return (
    <div className="w-full font-sans text-[#2f2b54] bg-[#fdfbff] overflow-x-hidden">
      {/* ============== HEADER ============== */}
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-white/90 border-b border-white/40">
        <div className="px-4 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <img src="/wecollably.svg" alt="" className="h-7 w-7" />
            <BrandWordmark className="text-base font-bold gradient-brand-text" />
          </Link>
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="text-xs font-semibold text-[#2f2b54] px-3 h-8 inline-flex items-center rounded-full hover:bg-[#f0eaff] transition"
            >
              Login
            </Link>
            <Link
              to="/register"
              className="text-xs font-bold text-white px-3 h-8 inline-flex items-center gap-1 rounded-full gradient-brand shadow-sm"
            >
              Start free
            </Link>
          </div>
        </div>
        <nav aria-label="Page sections" className="flex items-center gap-5 overflow-x-auto px-5 pb-2 text-[11px] font-semibold text-[#615a8a] whitespace-nowrap">
          <a href="#how" className="hover:text-[#2f2b54]">How it works</a>
          <a href="#features" className="hover:text-[#2f2b54]">Features</a>
          <a href="#pricing" className="hover:text-[#2f2b54]">Plans</a>
          <a href="#faq" className="hover:text-[#2f2b54]">FAQ</a>
          <Link to="/for-business" className="hover:text-[#2f2b54]">For Business</Link>
        </nav>
      </header>

      {/* ============== HERO ============== */}
      <section className="relative pt-10 pb-12 overflow-hidden">
        <div className="absolute -top-20 -left-20 w-72 h-72 rounded-full bg-pink-300 blur-3xl opacity-30 pointer-events-none" />
        <div className="absolute top-1/2 -right-24 w-72 h-72 rounded-full bg-violet-300 blur-3xl opacity-30 pointer-events-none" />

        <div className="relative px-5 text-center">
          <Pill className="bg-white/70 backdrop-blur border border-pink-200 text-[#bf2d99] mb-4">
            <Sparkles size={12} /> Built for creators
          </Pill>
          <h1 className="text-4xl font-bold leading-[1.1] tracking-tight">
            Turn brand outreach into{" "}
            <span className="gradient-brand-text">a clear workflow.</span>
          </h1>
          <p className="mt-4 text-base text-[#615a8a] leading-relaxed">
            Find brand contacts, prepare a personal pitch, and manage messages and replies in one place.
          </p>
          <div className="mt-7 flex flex-col gap-2.5">
            <Link
              to="/register"
              className="inline-flex items-center justify-center gap-2 gradient-brand text-white h-13 px-6 py-3.5 rounded-full font-bold text-base shadow-lg shadow-fuchsia-500/20"
            >
              Start free — no card needed <ArrowRight size={18} />
            </Link>
            <a
              href="#pricing"
              className="inline-flex items-center justify-center gap-2 h-12 px-6 rounded-full font-bold text-[#2f2b54] bg-white/80 border border-[#e9e3ff]"
            >
              See pricing
            </a>
          </div>
        </div>
      </section>

      {/* ============== STATS STRIP ============== */}
      <section className="px-5">
        <div className="rounded-3xl bg-gradient-to-br from-[#2f2b54] via-[#3a3469] to-[#5e51a8] text-white px-4 py-6 grid grid-cols-3 gap-3 shadow-xl shadow-violet-500/10">
          {[
            { v: "Discover", l: "Brands and contacts" },
            { v: "Write", l: "Personalized pitches" },
            { v: "Manage", l: "Replies in one inbox" },
          ].map((s, i) => (
            <div key={i} className="text-center">
              <div className="text-lg font-bold bg-gradient-to-br from-amber-200 to-pink-300 bg-clip-text text-transparent">
                {s.v}
              </div>
              <div className="mt-1 text-[10px] font-semibold text-white/70 uppercase tracking-wide leading-tight">
                {s.l}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ============== HOW IT WORKS ============== */}
      <section id="how" className="scroll-mt-28 py-14 px-5">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#f0eaff] text-[#5e51a8] mb-3">
            <Zap size={12} /> How it works
          </Pill>
          <h2 className="text-2xl font-bold tracking-tight leading-tight">
            Get your outreach ready in <span className="gradient-brand-text">three steps</span>
          </h2>
        </div>

        {/* Steps com setas conectoras verticais entre eles */}
        <div className="mt-10 flex flex-col items-center gap-6">
          <StepRow step="01" title="Find a brand" desc="Search brand profiles and review available contact details and email-status signals." tint="from-pink-400 to-rose-500">
            <MiniBrandsPreview />
          </StepRow>
          <StepConnector />
          <StepRow step="02" title="Write and send" desc="Start with a saved template or write manually. Plus and Max can also create an editable AI draft. Preview the email before sending from your WeCollably™ address." tint="from-amber-400 to-orange-500">
            <MiniTemplatePreview />
          </StepRow>
          <StepConnector />
          <StepRow step="03" title="Keep the thread organized" desc="Manage sent messages and replies in the inbox. Plus and Max include follow-up schedules that stop for a contact after a reply." tint="from-violet-400 to-fuchsia-500">
            <MiniTimelinePreview />
          </StepRow>
        </div>
      </section>

      {/* ============== KEY FEATURES ============== */}
      <section id="features" className="scroll-mt-28 py-14 px-5 bg-white">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-3">
            <Star size={12} /> Tools for creator outreach
          </Pill>
          <h2 className="text-2xl font-bold tracking-tight leading-tight">
            Research, write and <span className="gradient-brand-text">manage outreach</span>
          </h2>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3">
          {[
            { icon: Users, label: "Brand discovery", desc: "Search brand profiles and filter by niche or reported reply activity." },
            { icon: ShieldCheck, label: "Email status", desc: "Review provider-reported delivery or bounce signals when available." },
            { icon: Wand2, label: "AI pitch editor · Plus and Max", desc: "Generate a starting point, then edit and preview the message yourself." },
            { icon: Layers, label: "Templates and drafts", desc: "Save reusable messages and return to unfinished drafts." },
            { icon: Inbox, label: "One organized inbox", desc: "Search conversations, use categories and bulk actions, and keep every reply with its original thread." },
            { icon: Repeat, label: "Follow-ups · Plus and Max", desc: "Schedule up to three follow-ups per contact; a reply stops the remaining steps." },
            { icon: Eye, label: "Open signals", desc: "Open tracking depends on image loading and can be affected by email privacy settings." },
            { icon: Zap, label: "Optional app alerts", desc: "Enable push notifications on supported devices and choose which alerts to receive." },
            { icon: AtSign, label: "Your WeCollably™ email", desc: "Choose a suggested or custom @wecollably.com address. Change it twice; previous addresses stay linked to your account. Sign in with either email." },
            { icon: BadgeCheck, label: "Official Business contacts", desc: "Messages to a brand’s WeCollably™ Business inbox stay in-platform and don’t use your Creator email allowance." },
            { icon: Eye, label: "Creator profile and Featured Work", desc: "Present your bio, social accounts and public video or post links on your creator profile." },
          ].map((f, i) => {
            const Icon = f.icon
            return (
              <div key={i} className="rounded-2xl border border-[#efe7ff] bg-[#fdfbff] p-4">
                <div className="h-9 w-9 rounded-xl gradient-brand text-white flex items-center justify-center shadow-md">
                  <Icon size={16} />
                </div>
                <div className="mt-3 text-sm font-bold leading-tight">{f.label}</div>
                <div className="mt-1 text-xs text-[#615a8a] leading-snug">{f.desc}</div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ============== PRODUCT WORKFLOW ============== */}
      <section className="py-14 px-5 bg-gradient-to-b from-white to-[#fff0f7]">
        <div className="text-center max-w-md mx-auto mb-7">
          <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-3"><Inbox size={12} /> One workspace</Pill>
          <h2 className="text-2xl font-bold tracking-tight leading-tight">
            The outreach loop, <span className="gradient-brand-text">in one place</span>
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3">
          {[
            { title: "Find and compare", text: "Explore brands, contact options and reported reply activity." },
            { title: "Prepare your message", text: "Use your own writing or an AI draft; preview and edit before sending." },
            { title: "Track conversations", text: "Use inbox search, categories, drafts and conversation history to stay organized." },
            { title: "Choose how to follow up", text: "Eligible plans add scheduled follow-ups. Optional push notifications work on supported devices after permission is granted." },
          ].map((item) => (
            <article key={item.title} className="rounded-2xl border border-[#efe7ff] bg-white p-4">
              <h3 className="text-sm font-bold">{item.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-[#615a8a]">{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ============== PRICING ============== */}
      <section id="pricing" className="scroll-mt-28 py-14 px-5 bg-white">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-3">
            <Crown size={12} /> Pricing
          </Pill>
          <h2 className="text-2xl font-bold tracking-tight leading-tight">
            Start free. Upgrade when <span className="gradient-brand-text">the brands roll in.</span>
          </h2>
          <p className="mt-3 text-sm text-[#615a8a]">No credit card required.</p>
        </div>

        {catalog ? (
          <>
            <div className="mt-8 flex flex-col gap-4">
              {(["free", "pro", "plus", "max"] as PlanName[]).map((key) => {
                const plan = catalog.plans[key]
                return <PricingCard
                  key={key}
                  name={plan.name}
                  price={formatPlanPrice(plan)}
                  period={key === "free" ? "/ forever" : "/ month"}
                  positioning={plan.positioning}
                  tagline={plan.tagline}
                  features={getPlanHighlights(key, plan).map((feature) => ({ label: feature.label, pro: feature.premium }))}
                  ctaLabel={key === "free" ? "Start free" : `Start ${plan.name}`}
                  ctaTo="/register"
                  theme={key === "free" ? "light" : key === "pro" ? "violet" : key === "plus" ? "max" : "premium"}
                  highlight={key === "plus"}
                />
              })}
            </div>
            <Link to="/plans" className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[#dcd4ee] bg-white px-4 text-xs font-bold text-[#5e51a8] shadow-sm transition hover:bg-[#faf8ff]">
              Compare all plan features <ArrowRight size={14} />
            </Link>
            <p className="mt-4 text-center text-[10px] text-[#89839a]">Paid plans renew on your billing date · Free renews on the 1st · Cancel anytime</p>
          </>
        ) : (
          <p className="mt-8 rounded-2xl border border-[#efe7ff] bg-[#fdfbff] p-5 text-center text-sm text-[#615a8a]">
            {catalogError ? "Pricing details are temporarily unavailable." : "Loading current plan details…"}
          </p>
        )}
      </section>

      {/* ============== FAQ ============== */}
      <section id="faq" className="scroll-mt-28 py-14 px-5 bg-white">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#f0eaff] text-[#5e51a8] mb-3"><Mail size={12} /> FAQ</Pill>
          <h2 className="text-2xl font-bold tracking-tight">A few useful <span className="gradient-brand-text">details</span></h2>
        </div>
        <div className="mt-6 space-y-3">
          {[
            ["Are brand emails guaranteed to work?", "We show available contact details and email-provider status when available. A reported delivery does not guarantee inbox placement or that the person read the message."],
            ["Do messages come from my Gmail?", "No. Pitches are sent from your suggested or custom @wecollably.com address. You can sign in with that address or your registration email; verification and password recovery stay on your external registration email. You can change your platform address twice, and previous addresses stay linked to your account."],
            ["Can I message a WeCollably™ Business brand without using my email allowance?", "Yes. Messages to an official WeCollably™ Business inbox stay inside the platform and are excluded from your Creator monthly email allowance."],
            ["What do the plan quotas count?", "The monthly allowance covers billable outgoing outreach and scheduled follow-ups. Manual replies and messages to official WeCollably™ Business inboxes do not use that Creator allowance."],
            ["Can I connect my social accounts?", "You can enter profile and social details manually today. Direct social account connections are not currently available from the creator profile."],
            ["Will I get push notifications?", "Only if you choose to enable them, grant browser/device permission and use a supported browser/device. Push is optional and can be changed in settings."],
          ].map(([question, answer]) => (
            <details key={question} className="group rounded-2xl border border-[#efe7ff] bg-[#fdfbff] px-4 py-3">
              <summary className="cursor-pointer list-none pr-5 text-sm font-bold marker:hidden">{question}</summary>
              <p className="mt-2 text-xs leading-relaxed text-[#615a8a]">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ============== FINAL CTA — sem bloco, ar livre com gradient text ============== */}
      <section className="relative py-20 px-5 overflow-hidden text-center">
        {/* Blobs decorativos suaves no fundo branco — sem card, só atmosfera */}
        <div className="absolute -top-24 -left-20 w-72 h-72 rounded-full bg-pink-300 blur-3xl opacity-30 pointer-events-none" />
        <div className="absolute -bottom-24 -right-20 w-72 h-72 rounded-full bg-violet-300 blur-3xl opacity-30 pointer-events-none" />

        <div className="relative">
          <Pill className="bg-white/70 backdrop-blur border border-pink-200 text-[#bf2d99] mb-5">
            <Sparkles size={12} /> Your creator era starts here
          </Pill>
          <h2 className="text-3xl font-bold leading-[1.1] tracking-tight text-[#2f2b54]">
            Ready to send a <span className="gradient-brand-text">better pitch?</span>
          </h2>
          <p className="mt-4 text-base text-[#615a8a] leading-relaxed">
            Set up your profile and prepare your first brand pitch.
          </p>
          <Link
            to="/register"
            className="mt-7 inline-flex items-center justify-center gap-2 gradient-brand text-white h-13 px-7 py-3.5 rounded-full font-bold text-base shadow-lg shadow-fuchsia-500/30 active:scale-[0.98] transition"
          >
            Create free account <ArrowRight size={18} />
          </Link>
          <div className="mt-3 text-[11px] text-[#98a2b3] font-semibold">No credit card · Cancel anytime</div>
        </div>
      </section>

      {/* ============== FOOTER ============== */}
      <footer className="bg-[#fdfbff] text-[#615a8a] py-8 px-5 border-t border-[#efe7ff]">
        <div className="flex items-center justify-center gap-2 mb-3">
          <img src="/wecollably.svg" alt="" className="h-6 w-6" />
          <BrandWordmark className="text-sm font-bold gradient-brand-text" />
        </div>
        <p className="text-center text-[11px]">
          © {new Date().getFullYear()} <BrandWordmark />. Built for creators.
        </p>
        <div className="mt-3 flex items-center justify-center gap-4 text-[11px]">
          <Link to="/login" className="hover:text-[#2f2b54] transition">Login</Link>
          <Link to="/privacy" className="hover:text-[#2f2b54] transition">Privacy</Link>
          <Link to="/terms" className="hover:text-[#2f2b54] transition">Terms</Link>
          <Link to="/for-business" className="hover:text-[#2f2b54] transition">For Business</Link>
          <a href="mailto:wecollably@gmail.com" className="hover:text-[#2f2b54] transition flex items-center gap-1">
            <Mail size={11} /> Contact
          </a>
        </div>
      </footer>
    </div>
  )
}
