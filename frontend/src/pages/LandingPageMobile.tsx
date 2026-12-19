import { useState } from "react"
import { Link } from "react-router-dom"
import PlanPositioningBadge from "../components/PlanPositioningBadge"
import { BrandWordmark } from "../components/BrandIdentity"
import LandingCollabsSection from "../components/LandingCollabsSection"
import LandingTalentsSection from "../components/LandingTalentsSection"
import {
  ArrowRight, Sparkles, Mail, Repeat, Zap, Inbox, Users, Wand2,
  Check, Crown, Menu, X,
} from "lucide-react"
import { getLandingPlanHighlights, getLandingPlanTagline, formatPlanPrice } from "../lib/planPresentation"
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

// ---------- pricing card ----------
type PlanRow = { label: string; pro?: boolean; highlight?: boolean }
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
      {theme === "premium" && <div className="absolute right-3 top-3 rounded-full border border-white/20 bg-white/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">Hub + Collabs</div>}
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
              f.pro || f.highlight
                ? "bg-gradient-to-br from-amber-300 to-pink-400 text-white"
                : isDark
                  ? "bg-white/15 text-white"
                  : "bg-emerald-100 text-emerald-700"
            } flex items-center justify-center shrink-0 mt-0.5`}>
              <Check size={10} strokeWidth={3} />
            </span>
            <span className={`${isDark ? "text-white" : "text-[#2f2b54]"} ${f.highlight ? "font-semibold" : ""}`}>{f.label}</span>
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState<PlanName>("max")

  return (
    <div className="w-full font-sans text-[#2f2b54] bg-[#fdfbff] overflow-x-hidden">
      {/* ============== HEADER ============== */}
      <header className="sticky top-0 z-50 border-b border-[#eee8f3] bg-white/95 backdrop-blur-xl">
        <div className="relative mx-auto flex h-14 max-w-2xl items-center justify-between gap-3 px-4">
          <Link to="/" className="flex items-center gap-2">
            <img src="/wecollably.svg" alt="" className="h-7 w-7" />
            <BrandWordmark className="text-[15px] font-bold gradient-brand-text" />
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/register"
              className="inline-flex h-9 items-center gap-1 rounded-full gradient-brand px-3.5 text-[11px] font-bold text-white shadow-sm"
            >
              Start free
            </Link>
            <button type="button" aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen((open) => !open)} className="grid h-9 w-9 place-items-center rounded-full border border-[#eee8f3] bg-white text-[#514786] transition hover:bg-[#f8f5fc]">
              {mobileMenuOpen ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
          {mobileMenuOpen && <nav aria-label="Page sections" className="absolute left-3 right-3 top-[calc(100%+8px)] z-50 grid gap-1 rounded-2xl border border-[#eee8f3] bg-white p-2 shadow-xl shadow-[#443453]/10">
            {[["Meet the Collabs", "#collabs"], ["WeCollably Talents", "#talents"], ["How it works", "#how"], ["Features", "#features"], ["Plans", "#pricing"], ["FAQ", "#faq"]].map(([label, href]) => <a key={href} href={href} onClick={() => setMobileMenuOpen(false)} className="rounded-xl px-3 py-3 text-sm font-semibold text-[#514786] hover:bg-[#f8f5fc]">{label}</a>)}
            <Link to="/for-business" onClick={() => setMobileMenuOpen(false)} className="rounded-xl px-3 py-3 text-sm font-semibold text-[#514786] hover:bg-[#f8f5fc]">For Business</Link>
            <Link to="/login" onClick={() => setMobileMenuOpen(false)} className="rounded-xl px-3 py-3 text-sm font-semibold text-[#514786] hover:bg-[#f8f5fc]">Login</Link>
          </nav>}
        </div>
      </header>

      {/* ============== HERO ============== */}
      <section className="relative overflow-hidden px-4 pb-10 pt-8">
        <div className="absolute -top-20 -left-20 w-72 h-72 rounded-full bg-pink-300 blur-3xl opacity-30 pointer-events-none" />
        <div className="absolute top-1/2 -right-24 w-72 h-72 rounded-full bg-violet-300 blur-3xl opacity-30 pointer-events-none" />

        <div className="relative mx-auto max-w-xl text-center">
          <Pill className="mb-4 border border-pink-200 bg-white/80 text-[10px] text-[#bf2d99]">
            <Sparkles size={12} /> AI teammates for creator growth
          </Pill>
          <h1 className="text-[2rem] font-extrabold leading-[1.08] tracking-tight sm:text-4xl">
            Meet your Collabs.{" "}
            <span className="gradient-brand-text">Make your next brand move.</span>
          </h1>
          <p className="mx-auto mt-4 max-w-md text-[14px] leading-6 text-[#615a8a] sm:text-base">
            Find brands that fit, prepare a pitch for PR or paid work, and handle replies with a team that keeps you in control.
          </p>
          <div className="mx-auto mt-6 grid max-w-sm grid-cols-1 gap-2.5">
            <Link
              to="/register"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full gradient-brand px-5 py-3 text-sm font-bold text-white shadow-lg shadow-fuchsia-500/20"
            >
              Start free <ArrowRight size={16} />
            </Link>
            <a
              href="#collabs"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#e9e3ff] bg-white/85 px-5 text-sm font-bold text-[#514786]"
            >
              Explore the team <ArrowRight size={14} />
            </a>
          </div>
          <p className="mt-3 text-[11px] font-medium text-[#9a91a5]">Free to start · no card required</p>
        </div>
      </section>

      <LandingCollabsSection />
      <LandingTalentsSection />

      {/* ============== HOW IT WORKS ============== */}
      <section id="how" className="scroll-mt-20 px-4 py-9">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#f0eaff] text-[#5e51a8] mb-3">
            <Zap size={12} /> How it works
          </Pill>
          <h2 className="text-[1.65rem] font-extrabold tracking-tight leading-tight">
            From brand search to <span className="gradient-brand-text">a confident reply.</span>
          </h2>
          <p className="mt-2 text-sm leading-5 text-[#756d88]">One clear workflow, supported by tools and teammates.</p>
        </div>

        <div className="mx-auto mt-6 grid max-w-xl gap-2.5">
          {[
            { step: "01", title: "Find your fit", desc: "Search the brand directory or let Brand Outreach surface profile matches.", tint: "from-pink-400 to-rose-500" },
            { step: "02", title: "Make the pitch yours", desc: "Start from a template or an editable AI draft, then review before sending.", tint: "from-amber-400 to-orange-500" },
            { step: "03", title: "Keep the conversation moving", desc: "Organize replies in one inbox and choose how to follow up.", tint: "from-violet-400 to-fuchsia-500" },
          ].map((item) => (
            <article key={item.step} className="flex items-start gap-3 rounded-2xl border border-[#eee7f3] bg-white p-4 shadow-sm">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${item.tint} text-xs font-extrabold text-white`}>{item.step}</span>
              <div><h3 className="text-sm font-bold text-[#342e53]">{item.title}</h3><p className="mt-1 text-xs leading-5 text-[#756d88]">{item.desc}</p></div>
            </article>
          ))}
        </div>
      </section>

      {/* ============== KEY FEATURES ============== */}
      <section id="features" className="scroll-mt-20 bg-white px-4 py-9">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-3">
            <Sparkles size={12} /> Tools for creator outreach
          </Pill>
          <h2 className="text-[1.65rem] font-extrabold tracking-tight leading-tight">
            Everything works <span className="gradient-brand-text">in one place.</span>
          </h2>
          <p className="mt-2 text-sm leading-5 text-[#756d88]">The essentials around your Collabs, without jumping between tools.</p>
        </div>

        <div className="mx-auto mt-6 grid max-w-xl grid-cols-2 gap-2.5">
          {[
            { icon: Users, label: "Brand directory", desc: "Search brands, contact options and profile-fit signals." },
            { icon: Wand2, label: "Pitch studio", desc: "Templates, drafts and editable AI writing on Plus and Max." },
            { icon: Inbox, label: "Shared inbox", desc: "Keep replies, drafts and categories together in one thread." },
            { icon: Repeat, label: "Follow-up control", desc: "Plus and Max schedules stop for a contact when they reply." },
          ].map((f, i) => {
            const Icon = f.icon
            return (
              <div key={i} className="rounded-2xl border border-[#eee7f3] bg-[#fdfbff] p-3.5">
                <div className="grid h-9 w-9 place-items-center rounded-xl gradient-brand text-white shadow-sm">
                  <Icon size={16} />
                </div>
                <div className="mt-3 text-[12px] font-bold leading-tight">{f.label}</div>
                <div className="mt-1.5 text-[11px] leading-4 text-[#756d88]">{f.desc}</div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ============== PRICING ============== */}
      <section id="pricing" className="scroll-mt-20 py-10 px-4 bg-white">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-3">
            <Crown size={12} /> Pricing
          </Pill>
          <h2 className="text-[1.4rem] font-bold tracking-tight leading-tight">
            Start free. Choose how much of your outreach <span className="gradient-brand-text">you want to automate.</span>
          </h2>
          <p className="mt-2 text-xs leading-5 text-[#615a8a]">Plus adds AI writing and follow-ups. Max adds Hub and optional Collab workflows. No credit card required to start.</p>
        </div>

        {catalog ? (
          <>
            <div className="mt-5 grid grid-cols-4 gap-1 rounded-2xl border border-[#eee7f3] bg-[#f8f5fc] p-1" role="group" aria-label="Choose a plan">
              {(["free", "pro", "plus", "max"] as PlanName[]).map((key) => {
                const plan = catalog.plans[key]
                const active = selectedPlan === key
                return <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedPlan(key)}
                  className={`min-h-11 rounded-xl px-1 text-[11px] font-bold transition ${active ? "bg-white text-[#514786] shadow-sm ring-1 ring-[#e7def0]" : "text-[#817790] hover:bg-white/70"}`}
                >{plan.name}</button>
              })}
            </div>
            {(() => {
              const key = selectedPlan
              const plan = catalog.plans[key]
              return <div className="mt-3" key={key}>
                <PricingCard
                  name={plan.name}
                  price={formatPlanPrice(plan)}
                  period={key === "free" ? "/ forever" : "/ month"}
                  positioning={plan.positioning}
                  tagline={getLandingPlanTagline(key)}
                  features={getLandingPlanHighlights(key, plan).map((feature) => ({ label: feature.label, pro: feature.premium, highlight: feature.highlight }))}
                  ctaLabel={key === "free" ? "Start free" : `Start ${plan.name}`}
                  ctaTo="/register"
                  theme={key === "free" ? "light" : key === "pro" ? "violet" : key === "plus" ? "max" : "premium"}
                  highlight={key === "plus"}
                />
              </div>
            })()}
            <Link to="/plans" className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[#dcd4ee] bg-white px-4 text-xs font-bold text-[#5e51a8] shadow-sm transition hover:bg-[#faf8ff]">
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
      <section id="faq" className="scroll-mt-20 py-10 px-4 bg-white">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#f0eaff] text-[#5e51a8] mb-3"><Mail size={12} /> FAQ</Pill>
          <h2 className="text-[1.4rem] font-bold tracking-tight">A few useful <span className="gradient-brand-text">details</span></h2>
        </div>
        <div className="mt-6 space-y-3">
          {[
            ["What are Collabs, and which plan includes them?", "Collabs are AI teammates and optional workflows for brand discovery, inbox organization, reply preparation, offer review and follow-up planning. Plus includes AI pitch writing and follow-up schedules; Max adds Hub and opt-in Collab workflows. Each workflow must be enabled and configured before it runs."],
            ["Will a Collab contact a brand or accept an offer for me?", "You choose the brand and contact, review pitches, and confirm sends. You control pricing, deliverables, usage rights and important replies."],
            ["Do messages come from my Gmail?", "No. Pitches are sent from your suggested or custom @wecollably.com address. Verification and password recovery stay on your registration email."],
            ["What do the plan quotas count?", "The monthly allowance covers billable outgoing outreach and scheduled follow-ups. Manual replies and messages to official WeCollably™ Business inboxes do not use that Creator allowance."],
            ["Are brand emails guaranteed to work?", "We show available contact details and email-provider status when available. A reported delivery does not guarantee inbox placement or that the person read the message."],
          ].map(([question, answer]) => (
            <details key={question} className="group rounded-2xl border border-[#efe7ff] bg-[#fdfbff] px-4 py-3">
              <summary className="cursor-pointer list-none pr-5 text-sm font-bold marker:hidden">{question}</summary>
              <p className="mt-2 text-xs leading-relaxed text-[#615a8a]">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ============== FINAL CTA — sem bloco, ar livre com gradient text ============== */}
      <section className="relative py-14 px-4 overflow-hidden text-center">
        {/* Blobs decorativos suaves no fundo branco — sem card, só atmosfera */}
        <div className="absolute -top-24 -left-20 w-72 h-72 rounded-full bg-pink-300 blur-3xl opacity-30 pointer-events-none" />
        <div className="absolute -bottom-24 -right-20 w-72 h-72 rounded-full bg-violet-300 blur-3xl opacity-30 pointer-events-none" />

        <div className="relative">
          <Pill className="bg-white/70 backdrop-blur border border-pink-200 text-[#bf2d99] mb-5">
            <Sparkles size={12} /> Your creator era starts here
          </Pill>
          <h2 className="text-[1.7rem] font-bold leading-[1.1] tracking-tight text-[#2f2b54]">
            Ready to pursue your next <span className="gradient-brand-text">PR or paid partnership?</span>
          </h2>
          <p className="mt-3 text-sm text-[#615a8a] leading-relaxed">
            Find brands that fit, prepare a stronger pitch and keep conversations moving with your Collabs.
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
