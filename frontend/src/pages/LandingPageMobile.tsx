import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import {
  ArrowRight, ArrowDown, Sparkles, Mail, Send, Repeat, ShieldCheck, Zap, Eye,
  Star, Check, Crown, MailCheck, Wand2, ChevronDown,
} from "lucide-react"

/**
 * Mobile-only landing page. Keeps essentials: hero, 3 steps, 4 key features,
 * pricing, testimonials carousel, final CTA. Desktop LP stays untouched in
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

// ---------- testimonials ----------
type Testimonial = {
  name: string
  initial: string
  niche: string
  quote: string
  bold?: string
  color: string
}
const TESTIMONIALS: Testimonial[] = [
  { name: "Camila R.", initial: "C", niche: "Beauty · 84k",     bold: "3 PR list spots",   quote: "I landed 3 PR list spots in my first month. Rare Beauty replied in 4 days. Game changer for someone who hates writing emails.",      color: "from-pink-400 to-rose-500" },
  { name: "Sofia M.",  initial: "S", niche: "Fashion · 32k",    bold: "weeks after",       quote: "The follow-up automation is unreal. I used to forget. Now I get replies weeks after my first pitch — feels like cheating.",            color: "from-violet-400 to-fuchsia-500" },
  { name: "Léa B.",    initial: "L", niche: "Lifestyle · 110k", bold: "6 hours a week",    quote: "Everything's in one place. No more 47 Gmail tabs. The templates alone saved me 6 hours a week.",                                     color: "from-amber-400 to-orange-500" },
  { name: "Maya T.",   initial: "M", niche: "Beauty · 56k",     bold: "90 seconds",        quote: "Multi-send to 5 contacts at once with a saved template — what took me an hour now takes 90 seconds. No more copy-paste hell.",         color: "from-cyan-400 to-sky-500" },
  { name: "Bruna V.",  initial: "B", niche: "Wellness · 28k",   bold: "verified badges",   quote: "I started getting opens within the same day. The verified badges on contacts saved me from pitching dead inboxes.",                     color: "from-emerald-400 to-teal-500" },
  { name: "Ana C.",    initial: "A", niche: "Fashion · 67k",    bold: "gets my voice",     quote: "The AI generator gets my voice. It knows my niche, my stats, my style. I edit 2 sentences and ship — not staring at blank drafts anymore.", color: "from-fuchsia-400 to-purple-500" },
]

function renderQuote(text: string, bold?: string): React.ReactNode {
  if (!bold) return text
  const idx = text.indexOf(bold)
  if (idx === -1) return text
  return (
    <>
      {text.slice(0, idx)}
      <strong>{bold}</strong>
      {text.slice(idx + bold.length)}
    </>
  )
}

/** Carrossel mobile — slide lateral, 1 card visível por vez, auto-rotate + manual.
 *  Loop infinito via módulo. Pausa em touch. */
function TestimonialsCarouselMobile() {
  const [activeIdx, setActiveIdx] = useState(0)
  const [paused, setPaused] = useState(false)
  const total = TESTIMONIALS.length

  useEffect(() => {
    if (paused) return
    const id = setInterval(() => setActiveIdx((i) => (i + 1) % total), 5000)
    return () => clearInterval(id)
  }, [paused, total])

  function distanceFrom(i: number): number {
    let d = i - activeIdx
    if (d > total / 2)  d -= total
    if (d < -total / 2) d += total
    return d
  }

  const goPrev = () => setActiveIdx((i) => (i - 1 + total) % total)
  const goNext = () => setActiveIdx((i) => (i + 1) % total)

  return (
    <div
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
    >
      {/* Track — altura fixa pra evitar reflow conforme o quote muda de tamanho */}
      <div className="relative h-[280px] overflow-hidden">
        {TESTIMONIALS.map((t, i) => {
          const d = distanceFrom(i)
          const tx = d * 110
          const op = d === 0 ? 1 : 0
          return (
            <div
              key={i}
              className="absolute inset-0 flex items-center justify-center px-2 transition-all duration-700 ease-out"
              style={{
                transform: `translateX(${tx}%)`,
                opacity: op,
                pointerEvents: d === 0 ? "auto" : "none",
              }}
            >
              <TestimonialCardMobile t={t} />
            </div>
          )
        })}
      </div>

      {/* Controles — dots + setas prev/next */}
      <div className="mt-5 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={goPrev}
          aria-label="Previous"
          className="h-10 w-10 rounded-full bg-white border border-[#efe7ff] text-[#5e51a8] shadow-md flex items-center justify-center active:scale-95 transition"
        >
          <ChevronDown size={16} className="rotate-90" />
        </button>

        <div className="flex items-center gap-1.5">
          {TESTIMONIALS.map((_, i) => {
            const isActive = i === activeIdx
            return (
              <button
                key={i}
                type="button"
                onClick={() => setActiveIdx(i)}
                aria-label={`Show testimonial ${i + 1}`}
                className={`rounded-full transition-all duration-300 ${
                  isActive
                    ? "w-5 h-1.5 bg-gradient-to-r from-[#5e51a8] to-[#bf2d99]"
                    : "w-1.5 h-1.5 bg-[#e9e3ff]"
                }`}
              />
            )
          })}
        </div>

        <button
          type="button"
          onClick={goNext}
          aria-label="Next"
          className="h-10 w-10 rounded-full bg-white border border-[#efe7ff] text-[#5e51a8] shadow-md flex items-center justify-center active:scale-95 transition"
        >
          <ChevronDown size={16} className="-rotate-90" />
        </button>
      </div>
    </div>
  )
}

/** Card de testimonial no mobile — sempre featured (gradient escuro). */
function TestimonialCardMobile({ t }: { t: Testimonial }) {
  return (
    <div
      className="relative rounded-3xl overflow-hidden w-full max-w-[340px] shadow-xl shadow-fuchsia-500/20"
      style={{ minHeight: "240px" }}
    >
      <div
        className="absolute inset-0"
        style={{ background: "linear-gradient(135deg, #2f2b54 0%, #5e51a8 50%, #bf2d99 100%)" }}
      />
      <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-amber-300/20 blur-3xl" />

      <div className="relative p-6 text-white flex flex-col h-full min-h-[240px]">
        <div className="flex gap-0.5 mb-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Star key={i} size={14} className="fill-amber-300 text-amber-300" />
          ))}
        </div>
        <p className="text-[15px] leading-relaxed font-medium flex-1">
          "{renderQuote(t.quote, t.bold)}"
        </p>
        <div className="mt-4 flex items-center gap-3">
          <div className={`h-11 w-11 rounded-full bg-gradient-to-br ${t.color} text-white flex items-center justify-center font-bold shrink-0 ring-2 ring-white/30`}>
            {t.initial}
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm truncate">{t.name}</div>
            <div className="text-xs text-white/70 truncate">{t.niche}</div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------- pricing card ----------
type PlanRow = { label: string; pro?: boolean }
function PricingCard({
  name, price, period, tagline, features, ctaLabel, ctaTo, highlight = false, theme = "light",
}: {
  name: string
  price: string
  period: string
  tagline: string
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
    theme === "max"     ? "bg-[linear-gradient(135deg,#1a1834_0%,#3a2d6b_50%,#5e51a8_100%)] text-white" :
                          "bg-[linear-gradient(135deg,#3a1d4a_0%,#7a2d8a_50%,#c44569_100%)] text-white"

  return (
    <div className={`relative rounded-3xl p-6 flex flex-col overflow-hidden ${cardCls} ${highlight ? "shadow-xl shadow-violet-500/20 ring-2 ring-amber-300/50" : "shadow-md"}`}>
      {highlight && (
        <div className="absolute top-3 right-3 text-[9px] font-bold px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-300 to-pink-400 text-white tracking-widest uppercase shadow-md">
          Popular
        </div>
      )}
      <div className={`text-xs font-bold tracking-widest uppercase ${isDark ? "text-white/80" : "text-[#98a2b3]"}`}>{name}</div>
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
export default function LandingPageMobile() {
  return (
    <div className="w-full font-sans text-[#2f2b54] bg-[#fdfbff] overflow-x-hidden">
      {/* ============== HEADER ============== */}
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-white/80 border-b border-white/40">
        <div className="px-4 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <img src="/wecollably.svg" alt="" className="h-7 w-7" />
            <span className="text-base font-bold gradient-brand-text">WeCollably</span>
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
            Land collabs with the brands{" "}
            <span className="gradient-brand-text">you actually love.</span>
          </h1>
          <p className="mt-4 text-base text-[#615a8a] leading-relaxed">
            Find verified PR contacts, send polished pitches, and let smart follow-ups close it for you.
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
            { v: "+1.5k", l: "Contacts" },
            { v: "+500",  l: "Brands" },
            { v: "3x",    l: "Replies" },
          ].map((s, i) => (
            <div key={i} className="text-center">
              <div className="text-2xl font-bold bg-gradient-to-br from-amber-200 to-pink-300 bg-clip-text text-transparent">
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
      <section className="py-14 px-5">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#f0eaff] text-[#5e51a8] mb-3">
            <Zap size={12} /> How it works
          </Pill>
          <h2 className="text-2xl font-bold tracking-tight leading-tight">
            Land your first collab in <span className="gradient-brand-text">three steps</span>
          </h2>
        </div>

        {/* Steps com setas conectoras verticais entre eles */}
        <div className="mt-10 flex flex-col items-center gap-6">
          <StepRow step="01" title="Pick a brand" desc="Browse hundreds of brands with verified PR & marketing emails." tint="from-pink-400 to-rose-500">
            <MiniBrandsPreview />
          </StepRow>
          <StepConnector />
          <StepRow step="02" title="Send a polished pitch" desc="Use templates with dynamic variables. Send to multiple contacts at once." tint="from-amber-400 to-orange-500">
            <MiniTemplatePreview />
          </StepRow>
          <StepConnector />
          <StepRow step="03" title="Let follow-ups close it" desc="Set the cadence once. Brand replies? Follow-ups stop automatically." tint="from-violet-400 to-fuchsia-500">
            <MiniTimelinePreview />
          </StepRow>
        </div>
      </section>

      {/* ============== KEY FEATURES ============== */}
      <section className="py-14 px-5 bg-white">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-3">
            <Star size={12} /> Why creators love it
          </Pill>
          <h2 className="text-2xl font-bold tracking-tight leading-tight">
            Everything you need to <span className="gradient-brand-text">close collabs</span>
          </h2>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3">
          {[
            { icon: ShieldCheck, label: "Verified contacts", desc: "Real PR emails, kept fresh." },
            { icon: Wand2,       label: "AI templates",      desc: "Pitches that sound like you." },
            { icon: Repeat,      label: "Smart follow-ups",  desc: "Stop on reply, automatically." },
            { icon: Eye,         label: "Open tracking",     desc: "See who's reading your pitch." },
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

      {/* ============== TESTIMONIALS — carrossel com slide ============== */}
      <section className="py-14 px-5 bg-gradient-to-b from-white to-[#fff0f7]">
        <div className="text-center max-w-md mx-auto mb-2">
          <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-3">
            <Star size={12} /> Real creators, real wins
          </Pill>
          <h2 className="text-2xl font-bold tracking-tight leading-tight">
            Loved by <span className="gradient-brand-text">creators like you</span>
          </h2>
        </div>
        <TestimonialsCarouselMobile />
      </section>

      {/* ============== PRICING ============== */}
      <section id="pricing" className="py-14 px-5 bg-white">
        <div className="text-center max-w-md mx-auto">
          <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-3">
            <Crown size={12} /> Pricing
          </Pill>
          <h2 className="text-2xl font-bold tracking-tight leading-tight">
            Start free. Upgrade when <span className="gradient-brand-text">the brands roll in.</span>
          </h2>
          <p className="mt-3 text-sm text-[#615a8a]">No credit card required.</p>
        </div>

        <div className="mt-8 flex flex-col gap-4">
          <PricingCard
            name="Free"
            price="$0"
            period="/ forever"
            tagline="Try it out, land your first replies."
            features={[
              { label: "15 contacts / month" },
              { label: "15 AI credits / month" },
              { label: "2 templates" },
              { label: "All-in-one inbox" },
            ]}
            ctaLabel="Get started"
            ctaTo="/register"
            theme="light"
          />
          <PricingCard
            name="Pro"
            price="$9.99"
            period="/ month"
            tagline="Step up your outreach with PRO contacts."
            features={[
              { label: "PRO contacts unlocked", pro: true },
              { label: "100 contacts / month" },
              { label: "30 AI credits / month" },
              { label: "5 templates" },
            ]}
            ctaLabel="Start Pro"
            ctaTo="/register"
            theme="violet"
            highlight
          />
          <PricingCard
            name="Max"
            price="$29.99"
            period="/ month"
            tagline="For creators sending high volume."
            features={[
              { label: "PRO contacts unlocked", pro: true },
              { label: "300 contacts / month" },
              { label: "100 AI credits / month" },
              { label: "Campaigns" },
            ]}
            ctaLabel="Go Max"
            ctaTo="/register"
            theme="max"
          />
          <PricingCard
            name="Premium"
            price="$59.99"
            period="/ month"
            tagline="Maximum volume, all features included."
            features={[
              { label: "PRO contacts unlocked", pro: true },
              { label: "700 contacts / month" },
              { label: "300 AI credits / month" },
              { label: "Everything in Max" },
            ]}
            ctaLabel="Go Premium"
            ctaTo="/register"
            theme="premium"
          />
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
            Ready to land the <span className="gradient-brand-text">collab?</span>
          </h2>
          <p className="mt-4 text-base text-[#615a8a] leading-relaxed">
            Write your first pitch in 5 minutes and watch the replies roll in.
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
          <span className="text-sm font-bold gradient-brand-text">WeCollably</span>
        </div>
        <p className="text-center text-[11px]">
          © {new Date().getFullYear()} WeCollably. Built for creators.
        </p>
        <div className="mt-3 flex items-center justify-center gap-4 text-[11px]">
          <Link to="/login" className="hover:text-[#2f2b54] transition">Login</Link>
          <a href="mailto:hello@wecollably.com" className="hover:text-[#2f2b54] transition flex items-center gap-1">
            <Mail size={11} /> Contact
          </a>
        </div>
      </footer>
    </div>
  )
}
