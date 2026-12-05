import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { gradientFromString, initialOf } from "../lib/brandAvatar"
import { DriftingSpotlight, FloatingDots, FloatingSparkles } from "../components/PlanAnimations"
import { useIsMobile } from "../lib/useIsMobile"
import LandingPageMobile from "./LandingPageMobile"
import {
  ArrowRight, Sparkles, Mail, Send, Repeat, Inbox, ShieldCheck, Layers, Zap, Users, AtSign, BadgeCheck,
  Check, ChevronDown, Crown, Heart, Instagram,
  Megaphone, Eye, Wand2, Calendar,
  MailCheck, AlertTriangle, HelpCircle, Activity,
} from "lucide-react"

// =====================================================================
// Brand logos — used in the marquee
// =====================================================================
const BRAND_LOGOS = [
  "Fashion-Nova-Logo.jpg",
  "kiko_logo_standard_K_42328-1-scaled 10.00.46 PM.jpg",
  "Logo_Rhode_Banner_Para_Blog_Tu_Maquillaje 5.21.00 PM.png",
  "Merit_Logo-1100x620.jpg",
  "OSEA_logo.webp",
  "prada-beauty-logo.webp",
  "Rare_beauty.png",
  "REM_Beauty_cosmetics_brand_logo.webp",
  "revolve__cover.jpeg",
  "shopify-social-thumbnail-logo.webp",
  "Sol_de_Janeiro_Logo.jpg",
  "t42togakoww38m2wro1o.avif",
  "unnamed_(1).jpg",
  "unnamed_.jpg",
  "unnamed.jpg",
  "Valentino-Logo.jpg",
  "versed_skin_logo.jpeg",
  "video-thumbnail.webp",
  "w768.png",
  "zv607obof5a.jpg",
]

// =====================================================================
// Scroll-reveal hook (IntersectionObserver) — fades + slides into view
// =====================================================================
function useReveal<T extends HTMLElement>(opts?: { threshold?: number; rootMargin?: string }) {
  const ref = useRef<T | null>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof window === "undefined" || !("IntersectionObserver" in window)) {
      setVisible(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            setVisible(true)
            io.disconnect()
            break
          }
        }
      },
      { threshold: opts?.threshold ?? 0.15, rootMargin: opts?.rootMargin ?? "0px 0px -50px 0px" },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [opts?.threshold, opts?.rootMargin])
  return { ref, visible }
}

// =====================================================================
// Small UI bits
// =====================================================================
function Reveal({
  children, delay = 0, as: As = "div", className = "",
}: { children: React.ReactNode; delay?: number; as?: any; className?: string }) {
  const { ref, visible } = useReveal<HTMLDivElement>()
  return (
    <As
      ref={ref as any}
      className={`transition-all duration-700 ease-out will-change-transform ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
      } ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </As>
  )
}

function GradientBlob({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute rounded-full blur-3xl opacity-60 mix-blend-multiply ${className}`}
    />
  )
}

function Pill({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wide ${className}`}>
      {children}
    </span>
  )
}

function BrandLogo({ filename }: { filename: string }) {
  return (
    <div className="h-14 w-32 rounded-2xl bg-white border border-[#efe7ff] shrink-0 overflow-hidden shadow-sm">
      <img
        src={`/brands/${filename}`}
        alt=""
        className="h-full w-full object-cover"
        draggable={false}
        loading="lazy"
      />
    </div>
  )
}

// =====================================================================
// Hero mockup — floating inbox-style preview
// =====================================================================
function HeroMockup() {
  return (
    <div className="relative w-full max-w-md mx-auto">
      {/* glow */}
      <div className="absolute -inset-8 bg-gradient-to-br from-pink-300/40 via-fuchsia-300/30 to-violet-300/40 blur-3xl rounded-full" />

      {/* main card */}
      <div className="relative animate-floatY rounded-[28px] bg-white/90 backdrop-blur-xl border border-white/60 shadow-2xl shadow-fuchsia-500/10 p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-full gradient-brand flex items-center justify-center text-white">
              <Mail size={14} />
            </div>
            <div className="text-[13px] font-bold text-[#2f2b54]">Your inbox</div>
          </div>
          <Pill className="bg-emerald-50 text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Inbox preview
          </Pill>
        </div>

        <div className="flex flex-col gap-2.5">
          {[
            // brand cadastrada → foto real
            { brand: "Rare Beauty",     img: "/landing/rare-beauty.webp",         preview: "Love your vibe — sending you our PR list…", unread: true },
            { brand: "Maison Margiela", img: "/landing/maison-margiela.webp",     preview: "Hi! Let's chat about a Replica collab ✨", unread: true },
            { brand: "Hourglass",       img: "/landing/hourglass-cosmetics.webp", preview: "Forwarded to our PR team — stay tuned!", unread: true },
            // sender não cadastrado → círculo colorido com inicial (hash do nome)
            { brand: "ana@bloomdaily.com", img: null, preview: "You: Hi! I'm a creator focused on clean…", unread: false },
          ].map((row, i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded-2xl bg-white px-3 py-2.5 border border-[#f1eaff]"
            >
              <div
                className={`h-9 w-9 rounded-full shrink-0 overflow-hidden flex items-center justify-center ${
                  row.img ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(row.brand)}`
                }`}
              >
                {row.img ? (
                  <img src={row.img} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-white text-xs font-bold">{initialOf(row.brand)}</span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className={`text-[12px] truncate ${row.unread ? "font-bold text-[#2f2b54]" : "font-semibold text-[#64748b]"}`}>
                    {row.brand}
                  </div>
                  {row.unread && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gradient-to-br from-pink-50 to-violet-50 border border-pink-100 text-[#bf2d99] uppercase tracking-wider">
                      Reply
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#64748b] truncate mt-0.5">{row.preview}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-col gap-2 text-[10px] text-[#77718f]">
          <span className="flex items-center gap-1.5">
            <Repeat size={11} className="text-[#6f6aa1]" />
            Follow-ups stay connected to the conversation
          </span>
          <span className="flex items-center gap-1.5 rounded-xl bg-[#f6f2fb] px-2.5 py-2 font-semibold text-[#655393]">
            <ShieldCheck size={12} className="shrink-0 text-[#7b68ad]" />
            Official WeCollably Business inboxes don’t use your Creator email allowance
          </span>
        </div>
      </div>

      {/* floating mini-cards */}
      <div className="hidden sm:block absolute -left-10 top-12 animate-floatY [animation-delay:1s] rounded-2xl bg-white shadow-xl border border-white/60 p-3 text-[11px] font-bold text-[#2f2b54]">
        <div className="flex items-center gap-2">
          <div className="h-6 w-6 rounded-full bg-gradient-to-br from-pink-400 to-rose-500 flex items-center justify-center text-white">
            <Mail size={11} />
          </div>
          Added to PR list
        </div>
      </div>
      <div className="hidden sm:block absolute -right-6 bottom-16 animate-floatY [animation-delay:2s] rounded-2xl bg-white shadow-xl border border-white/60 p-3">
        <div className="flex items-center gap-2 text-[11px] font-bold text-[#2f2b54]">
          <div className="h-6 w-6 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700">
            <Check size={12} strokeWidth={3} />
          </div>
          Sent in 30s
        </div>
      </div>
    </div>
  )
}

// =====================================================================
// MOCKUPS — JSX recreations of the actual app screens
// (kept in sync with the current design system; no PNGs to rot)
// =====================================================================
// =====================================================================
// "How it works" — step card + 3 mini-previews ilustrativos.
// Cada preview é uma representação simples e abstrata da tela real.
// =====================================================================
function StepCard({
  step, title, desc, tint, children,
}: {
  step: string
  title: string
  desc: string
  tint: string
  children: React.ReactNode
}) {
  return (
    <div className="relative flex flex-col items-center text-center px-2">
      {/* Mini preview com chip do step flutuante */}
      <div className="relative w-full max-w-[260px] mx-auto">
        <div className={`absolute -top-2 -left-2 z-10 text-[10px] font-bold rounded-full px-2 py-0.5 bg-gradient-to-br ${tint} text-white shadow-md`}>
          {step}
        </div>
        <div className="rounded-2xl border border-[#efe7ff] bg-white shadow-lg shadow-fuchsia-500/5 overflow-hidden">
          {children}
        </div>
      </div>
      <h3 className="mt-5 text-lg lg:text-xl font-bold leading-tight">{title}</h3>
      <p className="mt-2 text-sm text-[#615a8a] leading-relaxed max-w-xs">{desc}</p>
    </div>
  )
}

/** Mini preview do Step 1 — lista de brands com avatar + verified badge. */
function MiniBrandsPreview() {
  const brands = [
    { name: "Glow Recipe",     niche: "K-beauty",  color: "from-pink-400 to-rose-500",       verified: true },
    { name: "Rare Beauty",     niche: "Makeup",    color: "from-rose-400 to-fuchsia-500",    verified: true },
    { name: "Sol de Janeiro",  niche: "Body care", color: "from-amber-400 to-orange-500",    verified: false },
  ]
  return (
    <div className="p-3 flex flex-col gap-1.5 text-left">
      {brands.map((b, i) => (
        <div key={i} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-[#fafbff] transition">
          <div className={`h-7 w-7 rounded-full bg-gradient-to-br ${b.color} text-white flex items-center justify-center font-bold text-xs shrink-0`}>
            {b.name.charAt(0)}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-bold text-[#2f2b54] truncate flex items-center gap-1">
              {b.name}
              {b.verified && (
                <MailCheck size={9} className="text-emerald-500 shrink-0" />
              )}
            </div>
            <div className="text-[9px] text-[#98a2b3]">{b.niche}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Mini preview do Step 2 — editor de template com vars. */
function MiniTemplatePreview() {
  return (
    <div className="p-3 text-left">
      {/* "Subject" line */}
      <div className="rounded-lg border border-[#e6e8ec] bg-[#fafbff] px-2 py-1.5 mb-1.5">
        <div className="text-[8px] font-bold text-[#98a2b3] uppercase tracking-wider">Subject</div>
        <div className="text-[10px] font-semibold text-[#2f2b54] truncate">Loved your latest drop ✨</div>
      </div>
      {/* Body com vars destacadas */}
      <div className="rounded-lg border border-[#e6e8ec] bg-white px-2 py-1.5 min-h-[70px]">
        <div className="text-[10px] text-[#2f2b54] leading-relaxed">
          Hi <span className="bg-[#f0eaff] text-[#5e51a8] rounded px-1 font-semibold">{`{{firstName}}`}</span>,
          <br />
          Loving the new launch! I'd love to feature it across my <span className="bg-[#f0eaff] text-[#5e51a8] rounded px-1 font-semibold">{`{{platform}}`}</span>…
        </div>
      </div>
      {/* CTA mini */}
      <div className="mt-2 flex items-center gap-1.5">
        <div className="text-[8px] font-bold rounded-full px-2 py-0.5 bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] text-white inline-flex items-center gap-0.5">
          <Send size={8} /> Send
        </div>
        <div className="text-[8px] text-[#98a2b3]">3 contacts</div>
      </div>
    </div>
  )
}

/** Mini preview do Step 3 — timeline com initial + follow-up + reply. */
function MiniTimelinePreview() {
  return (
    <div className="p-3 text-left">
      <div className="relative pl-4 space-y-2.5 before:absolute before:left-1 before:top-2 before:bottom-2 before:w-0.5 before:bg-gradient-to-b before:from-[#5e51a8] before:via-pink-300 before:to-emerald-400">
        <div className="relative">
          <div className="absolute -left-3 top-1 w-2 h-2 rounded-full bg-[#5e51a8] ring-2 ring-white" />
          <div className="text-[10px] font-bold text-[#2f2b54]">Initial pitch</div>
          <div className="text-[9px] text-[#98a2b3]">Mon, 9:14 AM</div>
        </div>
        <div className="relative">
          <div className="absolute -left-3 top-1 w-2 h-2 rounded-full bg-pink-400 ring-2 ring-white" />
          <div className="text-[10px] font-bold text-[#2f2b54]">Follow-up #1</div>
          <div className="text-[9px] text-[#98a2b3]">Thu, 9:14 AM</div>
        </div>
        <div className="relative">
          <div className="absolute -left-3 top-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white" />
          <div className="text-[10px] font-bold text-emerald-700 inline-flex items-center gap-0.5">
            ✓ Reply received
          </div>
          <div className="text-[9px] text-[#98a2b3]">+2 days</div>
        </div>
      </div>
    </div>
  )
}

// =====================================================================
// FAQ accordion
// =====================================================================
function FAQItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-2xl border border-[#efe7ff] bg-white overflow-hidden">
      <button
        onClick={() => setOpen((p) => !p)}
        className="w-full flex items-center justify-between text-left px-5 py-4 hover:bg-[#faf7ff] transition"
      >
        <span className="text-sm font-bold text-[#2f2b54]">{q}</span>
        <ChevronDown
          size={16}
          className={`text-[#6f6aa1] transition-transform duration-300 ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div
        className={`grid transition-all duration-300 ease-in-out ${
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          <p className="px-5 pb-5 text-[13px] text-[#615a8a] leading-relaxed">{a}</p>
        </div>
      </div>
    </div>
  )
}

// =====================================================================
// Feature showcase (tabbed) — replaces 4 individual spotlight sections.
// Each tab swaps the description + sub-feature list + mockup, keeping the
// page short while still showing depth on the 4 marquee features.
// =====================================================================
type ShowcaseTab = "campaigns" | "ai" | "followups" | "validation"
const SHOWCASE_TABS: Array<{
  id: ShowcaseTab
  label: string
  icon: typeof Megaphone
  badge?: string         // optional — só mostra quando há um plano exclusivo
  badgeCls?: string
}> = [
  { id: "campaigns",  label: "Campaigns",        icon: Megaphone, badge: "MAX",  badgeCls: "bg-gradient-to-r from-[#1a1834] to-[#5e51a8] text-white" },
  { id: "ai",         label: "AI Generator",     icon: Wand2 },
  { id: "followups",  label: "Follow-ups",       icon: Repeat,    badge: "PLUS", badgeCls: "bg-gradient-to-r from-amber-300 to-pink-400 text-white" },
  { id: "validation", label: "Email validation", icon: MailCheck },
]

// Mapeia hash → tab pra deep-linking (header links #campaigns etc. ainda funcionam)
const HASH_TO_TAB: Record<string, ShowcaseTab> = {
  "#campaigns":  "campaigns",
  "#ai-generator": "ai",
  "#followups":  "followups",
  "#validation": "validation",
}

// =====================================================================
// Page
// =====================================================================
export default function LandingPage() {
  const isMobile = useIsMobile()
  if (isMobile) return <LandingPageMobile />
  return <LandingPageDesktop />
}

function LandingPageDesktop() {
  const [activeShowcase, setActiveShowcase] = useState<ShowcaseTab>("campaigns")

  // Deep-link: lê o hash no mount e sempre que mudar pra setar a tab certa.
  useEffect(() => {
    function syncFromHash() {
      const t = HASH_TO_TAB[window.location.hash]
      if (t) setActiveShowcase(t)
    }
    syncFromHash()
    window.addEventListener("hashchange", syncFromHash)
    return () => window.removeEventListener("hashchange", syncFromHash)
  }, [])

  return (
    <div className="w-full font-sans text-[#2f2b54] bg-[#fdfbff] overflow-x-hidden">
      {/* ============== HEADER ============== */}
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-white/70 border-b border-white/40">
        <div className="max-w-7xl mx-auto px-5 lg:px-10 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <img src="/wecollably.svg" alt="" className="h-8 w-8" />
            <span className="text-lg font-bold gradient-brand-text">WeCollably</span>
          </Link>
          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-[#615a8a]">
            <a href="#how" className="hover:text-[#2f2b54] transition">How it works</a>
            <a href="#features" className="hover:text-[#2f2b54] transition">Features</a>
            <a href="#campaigns" className="hover:text-[#2f2b54] transition">Campaigns</a>
            <a href="#pricing" className="hover:text-[#2f2b54] transition">Pricing</a>
            <a href="#faq" className="hover:text-[#2f2b54] transition">FAQ</a>
            <Link to="/for-business" className="hover:text-[#2f2b54] transition">For Business</Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="inline-flex text-sm font-semibold text-[#2f2b54] px-3 sm:px-4 h-9 items-center rounded-full hover:bg-[#f0eaff] transition"
            >
              Login
            </Link>
            <Link
              to="/register"
              className="text-sm font-bold text-white px-4 h-9 inline-flex items-center gap-1.5 rounded-full gradient-brand hover:opacity-90 transition shadow-sm"
            >
              Start free <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </header>

      {/* ============== HERO ============== */}
      <section className="relative pt-12 pb-20 lg:pt-20 lg:pb-32 overflow-hidden">
        <GradientBlob className="bg-pink-300 w-[420px] h-[420px] -top-20 -left-20" />
        <GradientBlob className="bg-violet-300 w-[480px] h-[480px] top-1/3 -right-32" />
        <GradientBlob className="bg-amber-200 w-[300px] h-[300px] bottom-0 left-1/3" />

        <div className="relative max-w-7xl mx-auto px-5 lg:px-10 grid lg:grid-cols-12 gap-12 items-center">
          <Reveal className="lg:col-span-7" delay={0}>
            <Pill className="bg-white/70 backdrop-blur border border-pink-200 text-[#bf2d99] mb-5">
              <Sparkles size={12} /> Built for creator outreach
            </Pill>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.05] tracking-tight">
              Turn brand outreach into{" "}
              <span className="gradient-brand-text">a clear workflow.</span>
            </h1>
            <p className="mt-5 text-base sm:text-lg text-[#615a8a] max-w-2xl leading-relaxed">
              Find brands and their contact details, write a personal pitch, then manage every reply in one place. WeCollably keeps your outreach, drafts and follow-up schedule organized as you grow.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 gradient-brand text-white px-6 h-12 rounded-full font-bold hover:opacity-90 transition shadow-lg shadow-fuchsia-500/20"
              >
                Start free — no card needed <ArrowRight size={16} />
              </Link>
              <a
                href="#how"
                className="inline-flex items-center gap-2 px-6 h-12 rounded-full font-bold text-[#2f2b54] bg-white/80 border border-[#e9e3ff] hover:bg-white transition"
              >
                See how it works
              </a>
            </div>
          </Reveal>

          <Reveal className="lg:col-span-5" delay={150}>
            <HeroMockup />
          </Reveal>
        </div>
      </section>

      {/* ============== STATS STRIP ============== */}
      <section className="relative">
        <div className="max-w-7xl mx-auto px-5 lg:px-10">
          <Reveal>
            <div className="rounded-3xl bg-gradient-to-br from-[#2f2b54] via-[#3a3469] to-[#5e51a8] text-white px-6 py-8 lg:px-10 lg:py-10 grid grid-cols-2 lg:grid-cols-4 gap-6 shadow-xl shadow-violet-500/10">
              {[
                { v: "Discover", l: "Brands and PR contacts" },
                { v: "Personalize", l: "Pitches, templates and drafts" },
                { v: "Manage", l: "Replies in one inbox" },
                { v: "Follow up", l: "Scheduled outreach when your plan includes it" },
              ].map((s, i) => (
                <div key={i} className="text-center">
                  <div className="text-3xl lg:text-4xl font-bold bg-gradient-to-br from-amber-200 to-pink-300 bg-clip-text text-transparent">
                    {s.v}
                  </div>
                  <div className="text-xs lg:text-sm font-semibold text-white/70 mt-1">{s.l}</div>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============== BRANDS MARQUEE ============== */}
      <section className="py-16 lg:py-24">
        <Reveal>
          <p className="text-center text-xs font-bold tracking-widest text-[#98a2b3] uppercase mb-8">
            Pitch the brands you already follow
          </p>
        </Reveal>
        <div className="relative">
          <div className="absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[#fdfbff] to-transparent z-10" />
          <div className="absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-[#fdfbff] to-transparent z-10" />
          <div className="overflow-hidden">
            <div className="flex gap-5 whitespace-nowrap animate-scroll-left">
              {[...BRAND_LOGOS, ...BRAND_LOGOS].map((logo, i) => (
                <BrandLogo key={`m1-${i}`} filename={logo} />
              ))}
            </div>
          </div>
          <div className="overflow-hidden mt-5">
            <div className="flex gap-5 whitespace-nowrap animate-scroll-right">
              {[...BRAND_LOGOS, ...BRAND_LOGOS].map((logo, i) => (
                <BrandLogo key={`m2-${i}`} filename={logo} />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ============== HOW IT WORKS ============== */}
      <section id="how" className="relative py-16 lg:py-24 overflow-hidden">
        {/* Blobs decorativos de fundo — rompem o "branco chapado" */}
        <div className="absolute -top-20 -right-20 w-72 h-72 rounded-full bg-gradient-to-br from-pink-200/40 to-amber-200/30 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-20 -left-20 w-72 h-72 rounded-full bg-gradient-to-br from-violet-200/40 to-fuchsia-200/30 blur-3xl pointer-events-none" />

        <div className="relative max-w-7xl mx-auto px-5 lg:px-10">
          <Reveal className="text-center max-w-2xl mx-auto">
            <Pill className="bg-[#f0eaff] text-[#5e51a8] mb-4">
              <Zap size={12} /> How it works
            </Pill>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
              Get your outreach ready in <span className="gradient-brand-text">three steps</span>
            </h2>
            <p className="mt-3 text-[#615a8a]">
              Move from brand research to a polished pitch and a trackable conversation without juggling separate tools.
            </p>
          </Reveal>

          {/* Timeline com mini-mockup por step + chip de número no topo. */}
          <div className="mt-14 grid md:grid-cols-3 gap-10 md:gap-6 relative">
            {/* Setas conectoras — desktop only. Posicionadas nos limites das colunas,
                alinhadas verticalmente ao centro do mini-mockup (~60px). */}
            <div aria-hidden className="hidden md:flex pointer-events-none absolute top-[60px] left-1/3 -translate-x-1/2 z-20 h-10 w-10 rounded-full bg-white border-2 border-[#efe7ff] text-[#5e51a8] items-center justify-center shadow-lg shadow-fuchsia-500/10">
              <ArrowRight size={18} strokeWidth={2.5} />
            </div>
            <div aria-hidden className="hidden md:flex pointer-events-none absolute top-[60px] left-2/3 -translate-x-1/2 z-20 h-10 w-10 rounded-full bg-white border-2 border-[#efe7ff] text-[#5e51a8] items-center justify-center shadow-lg shadow-fuchsia-500/10">
              <ArrowRight size={18} strokeWidth={2.5} />
            </div>
            {/* Step 1 — Pick a brand */}
            <Reveal>
              <StepCard step="01" title="Find a brand" desc="Browse brand profiles, search by niche and review available contact details and email status." tint="from-pink-400 to-rose-500">
                <MiniBrandsPreview />
              </StepCard>
            </Reveal>
            {/* Step 2 — Send pitch */}
            <Reveal delay={100}>
              <StepCard step="02" title="Write and send" desc="Start from a saved template or AI draft, personalize the details, preview it and send from your WeCollably address." tint="from-amber-400 to-orange-500">
                <MiniTemplatePreview />
              </StepCard>
            </Reveal>
            {/* Step 3 — Follow-ups */}
            <Reveal delay={200}>
              <StepCard step="03" title="Keep the thread organized" desc="Track replies in your inbox. Plus and Max include follow-up schedules that stop when a reply arrives." tint="from-violet-400 to-fuchsia-500">
                <MiniTimelinePreview />
              </StepCard>
            </Reveal>
          </div>

        </div>
      </section>

      {/* ============== FEATURES GRID ============== */}
      <section id="features" className="relative py-20 lg:py-32 bg-white overflow-hidden">
        {/* Blob decorativo de fundo — rompe o "branco chapado" */}
        <div className="absolute top-1/3 -right-32 w-96 h-96 rounded-full bg-gradient-to-br from-fuchsia-100 to-amber-100 opacity-40 blur-3xl pointer-events-none" />
        <div className="absolute bottom-1/4 -left-32 w-80 h-80 rounded-full bg-gradient-to-br from-violet-100 to-pink-100 opacity-40 blur-3xl pointer-events-none" />
        <div className="relative max-w-7xl mx-auto px-5 lg:px-10">
          <Reveal className="text-center max-w-2xl mx-auto">
            <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-4">
              <Heart size={12} /> Features you'll love
            </Pill>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
              Everything you need to <span className="gradient-brand-text">go pro</span>
            </h2>
            <p className="mt-4 text-[#615a8a]">
              Research, writing, sending and follow-up tools live in the same creator workspace.
            </p>
          </Reveal>

          <div className="mt-14 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              { icon: Users, title: "Brand discovery", desc: "Search and filter brand profiles by niche and review contact options and reported reply activity.", tint: "from-emerald-100 to-teal-100", iconBg: "bg-emerald-500" },
              { icon: ShieldCheck, title: "Email status", desc: "Review delivery and bounce signals reported by the email provider. A status is not an inbox-placement guarantee.", tint: "from-indigo-100 to-violet-100", iconBg: "bg-indigo-500" },
              { icon: Wand2, title: "AI pitch editor", desc: "Generate a starting draft from your brief, personalize profile variables, edit the message and preview formatted email.", tint: "from-pink-100 to-rose-100", iconBg: "bg-pink-500" },
              { icon: Layers, title: "Templates and drafts", desc: "Save reusable pitches, return to drafts and review your subject and message before sending.", tint: "from-violet-100 to-fuchsia-100", iconBg: "bg-violet-500" },
              { icon: Send, title: "Multi-send", desc: "Select multiple contacts at the same brand and send a personalized message to each.", tint: "from-amber-100 to-orange-100", iconBg: "bg-orange-500" },
              { icon: Inbox, title: "One organized inbox", desc: "Search conversations, use categories and bulk actions, and keep every reply with its original thread.", tint: "from-sky-100 to-blue-100", iconBg: "bg-sky-500" },
              { icon: Repeat, title: "Follow-ups · Plus and Max", desc: "Schedule up to three follow-ups per contact. Replies stop the remaining steps; open-based steps depend on a best-effort pixel signal.", tint: "from-fuchsia-100 to-pink-100", iconBg: "bg-fuchsia-500" },
              { icon: Calendar, title: "Campaigns · Max", desc: "Set a sending schedule, review the calendar and pause, resume or remove contacts individually.", tint: "from-amber-100 to-orange-100", iconBg: "bg-orange-500" },
              { icon: Zap, title: "Optional app notifications", desc: "Install the site on supported devices and opt into push alerts for the notification types you choose.", tint: "from-violet-100 to-pink-100", iconBg: "bg-violet-500" },
              { icon: AtSign, title: "Choose your WeCollably email", desc: "Pick a suggested or custom @wecollably.com address for brands. You can change it twice; previous addresses stay linked to your account. Sign in with either email.", tint: "from-cyan-100 to-sky-100", iconBg: "bg-cyan-600" },
              { icon: BadgeCheck, title: "Official Business contacts", desc: "Messages to a brand’s WeCollably Business inbox stay in-platform and don’t use your Creator email allowance.", tint: "from-emerald-100 to-teal-100", iconBg: "bg-emerald-600" },
              { icon: Eye, title: "Creator profile and Featured Work", desc: "Present your bio, social accounts and public video or post links on your always-available creator profile.", tint: "from-rose-100 to-pink-100", iconBg: "bg-rose-500" },
            ].map((f: any, i) => (
              <Reveal key={f.title} delay={i * 60}>
                <div className="group relative rounded-3xl border border-[#efe7ff] bg-white p-6 hover:shadow-xl hover:shadow-fuchsia-500/5 hover:-translate-y-1 transition-all duration-300 overflow-hidden">
                  <div className={`absolute -top-10 -right-10 w-32 h-32 rounded-full bg-gradient-to-br ${f.tint} opacity-60 blur-2xl group-hover:opacity-100 transition`} />
                  {f.badge && (
                    <span className={`absolute top-4 right-4 text-[9px] font-bold uppercase tracking-wider rounded-full px-2 py-0.5 ${
                      f.badge === "MAX"
                        ? "bg-gradient-to-r from-[#1a1834] to-[#5e51a8] text-white"
                        : f.badge === "PLUS"
                          ? "bg-gradient-to-r from-amber-300 to-pink-400 text-white"
                          : f.badge === "PRO"
                            ? "bg-[#e9e3ff] text-[#5e51a8] border border-[#d4c5fc]"
                            : "bg-[#f0eaff] text-[#5e51a8]"
                    }`}>
                      {f.badge}
                    </span>
                  )}
                  <div className={`relative h-11 w-11 rounded-2xl ${f.iconBg} text-white flex items-center justify-center shadow-lg`}>
                    <f.icon size={20} />
                  </div>
                  <h3 className="relative mt-4 text-lg font-bold">{f.title}</h3>
                  <p className="relative mt-1.5 text-sm text-[#615a8a] leading-relaxed">{f.desc}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ============== FEATURE SHOWCASE (tabbed) ==============
            Substitui as 4 seções "Spotlight" individuais por UMA tabbed.
            Mesmo conteúdo (descrição + sub-features + mockup), 1/4 do scroll.
            Hash anchors (#campaigns, #ai-generator, #followups, #validation)
            ainda funcionam — useEffect lê o hash e seleciona a tab.        */}
      <section id="showcase" className="relative py-20 lg:py-32 overflow-hidden bg-gradient-to-br from-[#faf7ff] via-white to-[#fff1f8]">
        <div className="max-w-7xl mx-auto px-5 lg:px-10">
          {/* Hidden anchors pros links do header continuarem funcionando */}
          <span id="campaigns"   className="block -mt-20 pt-20" aria-hidden />
          <span id="ai-generator" className="block -mt-20 pt-20" aria-hidden />
          <span id="followups"   className="block -mt-20 pt-20" aria-hidden />
          <span id="validation"  className="block -mt-20 pt-20" aria-hidden />

          <Reveal className="text-center max-w-2xl mx-auto">
            <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-4">
              <Sparkles size={12} /> Take a closer look
            </Pill>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
              See how each piece <span className="gradient-brand-text">actually works</span>
            </h2>
            <p className="mt-4 text-[#615a8a]">
              Pick what you want to explore — we'll show you the real thing.
            </p>
          </Reveal>

          {/* Tab nav — scrollable em mobile com fade nas pontas */}
          <Reveal>
            <div className="mt-10 flex items-center justify-center gap-2 flex-wrap">
              {SHOWCASE_TABS.map((tab) => {
                const Icon = tab.icon
                const active = activeShowcase === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveShowcase(tab.id)}
                    className={`inline-flex items-center gap-2 px-4 h-10 rounded-full text-sm font-bold transition ${
                      active
                        ? "bg-gradient-to-r from-[#2f2b54] to-[#bf2d99] text-white shadow-lg shadow-fuchsia-500/20"
                        : "bg-white border border-[#efe7ff] text-[#5e51a8] hover:border-[#bf2d99]/40"
                    }`}
                  >
                    <Icon size={14} /> {tab.label}
                    {tab.badge && (
                      <span className={`text-[8px] font-bold rounded-full px-1.5 py-0.5 ${
                        active ? "bg-white/20 text-white" : tab.badgeCls
                      }`}>
                        {tab.badge}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </Reveal>

          {/* Active panel — key={activeShowcase} dispara re-mount (Reveal anima de novo) */}
          <div key={activeShowcase} className="mt-10 lg:mt-14">

            {/* ============== Campaigns panel ============== */}
            {activeShowcase === "campaigns" && (
              <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
                <Reveal>
                  <h3 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                    Campaigns with <span className="gradient-brand-text">clear controls</span>
                  </h3>
                  <p className="mt-3 text-[#615a8a] text-base">
                    Build a campaign, choose its contacts and schedule, then monitor progress from one page.
                    Pause, resume or remove individual contacts as your conversations change.
                  </p>
                  <div className="mt-6 space-y-4">
                    {[
                      { icon: Calendar, title: "Plan the cadence", desc: "Choose campaign send days, timing and pacing, then review the schedule before launch." },
                      { icon: Repeat, title: "Control each contact", desc: "Pause, resume or remove a contact individually while keeping the rest of the campaign organized." },
                      { icon: Inbox, title: "Keep replies in context", desc: "Replies appear in the creator inbox and stop that contact's pending follow-ups." },
                      { icon: Eye, title: "Open signal is optional", desc: "When an email client loads the tracking pixel, an open can inform an opened-without-reply step. Image blocking and privacy tools can affect this signal." },
                    ].map((mf, i) => (
                      <div key={i} className="flex items-start gap-3">
                        <div className="h-9 w-9 rounded-xl bg-white border border-[#e9e3ff] text-[#5e51a8] flex items-center justify-center shrink-0 shadow-sm">
                          <mf.icon size={16} />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-[#2f2b54]">{mf.title}</div>
                          <p className="text-[13px] text-[#615a8a] leading-relaxed mt-0.5">{mf.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Reveal>
                <Reveal delay={120}>
                  <div className="relative">
                    <div className="absolute -inset-4 bg-gradient-to-br from-fuchsia-300/30 via-pink-300/20 to-amber-200/30 blur-3xl rounded-3xl" />
                    <div className="relative rounded-3xl bg-white border border-[#efe7ff] shadow-2xl shadow-fuchsia-500/10 overflow-hidden">
                      <div className="px-5 py-4 border-b border-[#f0f2f6] flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full bg-red-400" />
                        <div className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                        <span className="ml-3 text-[11px] font-bold text-[#64748b]">/campaigns</span>
                      </div>
                      <div className="p-5">
                        <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-3">
                          Campaign schedule preview
                        </div>
                        <div className="grid grid-cols-7 gap-1.5">
                          {Array.from({ length: 28 }).map((_, i) => {
                            const isWeekend = i % 7 === 5 || i % 7 === 6
                            const intensity = isWeekend ? 0 : ((i * 37) % 8) + 1
                            const bg = intensity === 0 ? "bg-[#f8f9fb]"
                              : intensity < 3 ? "bg-[#f0eaff]"
                              : intensity < 6 ? "bg-gradient-to-br from-[#e9d8fd] to-[#f3c4f0]"
                              : "bg-gradient-to-br from-[#bf2d99] to-[#5e51a8]"
                            return (
                              <div key={i} className={`aspect-square rounded-md ${bg} flex items-center justify-center text-[8px] font-bold ${intensity >= 6 ? "text-white" : "text-[#98a2b3]"}`}>
                                {intensity || ""}
                              </div>
                            )
                          })}
                        </div>
                        <div className="mt-5 pt-4 border-t border-[#f0f2f6]">
                          <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-2">Campaign brands · 6</div>
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              { label: "ja***@brandA.com",  cls: "text-emerald-700 bg-emerald-50 border-emerald-200", icon: "✓",  cy: "C1" },
                              { label: "pr***@brandB.com",  cls: "text-[#bf2d99] bg-[#fdf2fa] border-[#fbd0e8]",       icon: "↩",  cy: "C1" },
                              { label: "ma***@brandC.com",  cls: "text-[#5e51a8] bg-[#f7f3ff] border-[#e9e3ff]",       icon: "",   cy: "C1" },
                              { label: "ho***@brandD.com",  cls: "text-emerald-700 bg-emerald-50 border-emerald-200", icon: "✓",  cy: "C2" },
                              { label: "co***@brandE.com",  cls: "text-[#5e51a8] bg-[#f7f3ff] border-[#e9e3ff]",       icon: "",   cy: "C2" },
                            ].map((p, i) => (
                              <span key={i} className={`text-[10px] font-medium border rounded-md px-1.5 py-0.5 inline-flex items-center gap-1 ${p.cls}`}>
                                {p.icon}{p.label}
                                <span className="opacity-70 font-bold">·{p.cy}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </Reveal>
              </div>
            )}

            {/* ============== AI Generator panel ============== */}
            {activeShowcase === "ai" && (
              <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
                <Reveal>
                  <h3 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                    Stop staring at <span className="gradient-brand-text">blank drafts</span>
                  </h3>
                  <p className="mt-3 text-[#615a8a] text-base">
                    Describe your goal and choose a tone, length and format. The AI drafts a subject and body for you to review, edit and preview before sending.
                  </p>
                  <div className="mt-6 space-y-4">
                    {[
                      { icon: Sparkles, title: "Start with your brief", desc: "Use your goal, selected tone and available profile or brand context to shape a first draft." },
                      { icon: Layers,   title: "Edit before sending", desc: "Save reusable templates or keep a draft. You stay in control of the final message." },
                      { icon: Zap,      title: "Credit-metered",            desc: "1 credit ≈ 100 tokens. Free gets 15/month, Pro 30, Plus 100, Max 300. Renews monthly." },
                    ].map((mf, i) => (
                      <div key={i} className="flex items-start gap-3">
                        <div className="h-9 w-9 rounded-xl bg-white border border-[#e9e3ff] text-[#5e51a8] flex items-center justify-center shrink-0 shadow-sm">
                          <mf.icon size={16} />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-[#2f2b54]">{mf.title}</div>
                          <p className="text-[13px] text-[#615a8a] leading-relaxed mt-0.5">{mf.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Reveal>
                <Reveal delay={120}>
                  <div className="relative">
                    <div className="absolute -inset-4 bg-gradient-to-br from-violet-300/30 via-fuchsia-300/20 to-purple-200/30 blur-3xl rounded-3xl" />
                    <div className="relative rounded-[24px] bg-white border border-[#e6e8ec] shadow-2xl shadow-violet-500/10 overflow-hidden">
                      <div className="flex items-center justify-between px-5 py-4 border-b border-[#e6e8ec] gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <Sparkles size={16} className="text-[#5e51a8] shrink-0" />
                          <h4 className="text-sm font-bold text-[#2f2b54] truncate">Generate initial template</h4>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider rounded-full px-2 py-1 bg-[#f0eaff] text-[#5e51a8] border border-[#e9e3ff]">
                            <Sparkles size={9} /> 87/100
                          </span>
                          <div className="w-7 h-7 rounded-full flex items-center justify-center text-[#64748b]">
                            <span className="text-base leading-none">×</span>
                          </div>
                        </div>
                      </div>
                      <div className="p-5 flex flex-col gap-4">
                        <div className="grid grid-cols-3 gap-2.5">
                          {[
                            { label: "TONE",     val: "Friendly",    selected: true },
                            { label: "LENGTH",   val: "Medium",      selected: true },
                            { label: "GOAL",     val: "Paid collab", selected: true },
                            { label: "LANGUAGE", val: "English",     selected: true },
                            { label: "FORMAT",   val: "Auto",        selected: false },
                            { label: "EMOJI",    val: "Light",       selected: true },
                          ].map((c) => (
                            <div key={c.label} className={`rounded-xl border bg-white px-2.5 py-2 ${c.selected ? "border-[#5e51a8]/30" : "border-[#e6e8ec]"}`}>
                              <div className="text-[8px] font-bold uppercase tracking-wider text-[#98a2b3]">{c.label}</div>
                              <div className={`mt-0.5 text-[10px] font-semibold flex items-center justify-between ${c.selected ? "text-[#2f2b54]" : "text-[#98a2b3]"}`}>
                                <span className="truncate">{c.val}</span>
                                <ChevronDown size={10} className="text-[#cbd5e1] shrink-0" />
                              </div>
                            </div>
                          ))}
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[#2f2b54] uppercase tracking-wide mb-1.5 block">Describe your template</label>
                          <div className="rounded-2xl border border-[#e6e8ec] bg-white px-3 py-2.5 text-[11px] text-[#2f2b54] leading-relaxed min-h-[64px]">
                            First outreach to beauty brands — mention my 32k IG audience and offer to send a media kit.
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[9px] text-[#98a2b3]">
                            <span>The result fills the editor — you can refine it before saving.</span>
                            <span>96/800</span>
                          </div>
                        </div>
                      </div>
                      <div className="px-5 py-3 border-t border-[#e6e8ec] flex items-center justify-end gap-2">
                        <button type="button" className="h-9 px-3.5 rounded-full text-[11px] font-bold text-[#64748b]">Cancel</button>
                        <button type="button" className="h-9 px-4 rounded-full bg-gradient-to-r from-[#5e51a8] to-[#bf2d99] text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-sm shadow-fuchsia-500/30">
                          <Sparkles size={11} /> Generate
                        </button>
                      </div>
                    </div>
                  </div>
                </Reveal>
              </div>
            )}

            {/* ============== Follow-ups panel ============== */}
            {activeShowcase === "followups" && (
              <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
                <Reveal>
                  <h3 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                    The replies are <span className="gradient-brand-text">in the follow-up</span>
                  </h3>
                  <p className="mt-3 text-[#615a8a] text-base">
                    Most brand inboxes are buried. One ping isn't enough — but ten is spam. We sit in
                    the sweet spot: a configurable cadence that keeps your thread warm, stops the second
                    the brand replies, and switches tactics when you get an open without a response.
                  </p>
                  <div className="mt-6 space-y-4">
                    {[
                      { icon: Repeat,   title: "Multi-step auto sequence",   desc: "Configure up to 3 follow-ups per contact, with a 3–30 day delay between steps." },
                      { icon: Eye,      title: "Opened-but-no-reply (ONR)",  desc: "An open signal may select a different follow-up when the recipient's email client loads the tracking pixel." },
                      { icon: Inbox,    title: "Stop after a reply", desc: "When a reply is registered, the remaining follow-ups for that contact stop." },
                      { icon: Calendar, title: "Keep the conversation together", desc: "Follow-ups remain connected to the original outreach thread for context." },
                    ].map((mf, i) => (
                      <div key={i} className="flex items-start gap-3">
                        <div className="h-9 w-9 rounded-xl bg-white border border-pink-200 text-[#bf2d99] flex items-center justify-center shrink-0 shadow-sm">
                          <mf.icon size={16} />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-[#2f2b54]">{mf.title}</div>
                          <p className="text-[13px] text-[#615a8a] leading-relaxed mt-0.5">{mf.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Reveal>
                <Reveal delay={120}>
                  <div className="relative">
                    <div className="absolute -inset-4 bg-gradient-to-br from-pink-300/30 via-rose-300/20 to-fuchsia-200/30 blur-3xl rounded-3xl" />
                    <div className="relative rounded-3xl bg-white border border-[#efe7ff] shadow-2xl shadow-pink-500/10 overflow-hidden">
                      <div className="px-5 py-4 border-b border-[#f0f2f6] flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="h-7 w-7 rounded-full bg-gradient-to-br from-pink-500 to-rose-500 text-white flex items-center justify-center shrink-0">
                            <Repeat size={13} />
                          </div>
                          <span className="text-[11px] font-bold text-[#2f2b54]">Thread · ja***@brandA.com</span>
                        </div>
                        <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-1.5 py-0.5">Open</span>
                      </div>
                      <div className="p-5">
                        <div className="relative pl-4 space-y-4 before:absolute before:left-1 before:top-2 before:bottom-2 before:w-0.5 before:bg-gradient-to-b before:from-[#e9e3ff] before:via-pink-200 before:to-cyan-200">
                          <div className="relative">
                            <div className="absolute -left-3 top-1.5 w-2.5 h-2.5 rounded-full bg-[#5e51a8] ring-2 ring-white" />
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[11px] font-bold text-[#2f2b54]">Initial pitch</span>
                              <span className="text-[10px] text-[#98a2b3]">Mon, 9:14 AM</span>
                            </div>
                            <p className="text-[11px] text-[#615a8a] mt-0.5">Hi Jane, I'd love to collab on your upcoming launch…</p>
                          </div>
                          <div className="relative">
                            <div className="absolute -left-3 top-1.5 w-2.5 h-2.5 rounded-full bg-pink-400 ring-2 ring-white" />
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[11px] font-bold text-[#2f2b54]">Follow-up #1</span>
                              <span className="text-[10px] text-[#98a2b3]">Thu, 9:14 AM</span>
                            </div>
                            <p className="text-[11px] text-[#615a8a] mt-0.5">Just bumping this in case it got buried — would love to hear your thoughts.</p>
                          </div>
                          <div className="relative">
                            <div className="absolute -left-3 top-1.5 w-2.5 h-2.5 rounded-full bg-cyan-400 ring-2 ring-white" />
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-700">
                                <Eye size={10} /> Open detected · ONR fires
                              </span>
                              <span className="text-[10px] text-[#98a2b3]">+2d</span>
                            </div>
                            <p className="text-[11px] text-[#615a8a] mt-0.5">Different angle — "I noticed you might have seen my note. Here's a shorter version…"</p>
                          </div>
                        </div>
                        <div className="mt-4 pt-3 border-t border-dashed border-[#f0f2f6] text-[10px] text-[#98a2b3] flex items-center gap-1.5">
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          Brand replies → all remaining follow-ups cancelled automatically.
                        </div>
                      </div>
                    </div>
                  </div>
                </Reveal>
              </div>
            )}

            {/* ============== Validation panel ============== */}
            {activeShowcase === "validation" && (
              <div className="grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
                <Reveal>
                  <h3 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                    Understand the <span className="gradient-brand-text">email status</span>
                  </h3>
                  <p className="mt-3 text-[#615a8a] text-base">
                    Email status is based on events reported by the delivery provider. It can help you spot a reported delivery or bounce, but it cannot guarantee inbox placement or that a person read the message.
                  </p>
                  <div className="mt-6 space-y-4">
                    {[
                      { icon: MailCheck,     title: "Provider-reported status", desc: "See delivery events reported by the email provider, with the event time where available." },
                      { icon: AlertTriangle, title: "Bounce signals", desc: "Reported bounces and complaints are surfaced so you can avoid contacts the system has marked as invalid." },
                      { icon: HelpCircle,    title: "Honest 'unknown' state",  desc: "Never sent to that contact? You see a neutral badge — no false 'verified' label. We only claim what we can prove." },
                      { icon: Activity,      title: "Status can change", desc: "Provider events update the status over time. A delivered event is not a guarantee of inbox placement." },
                    ].map((mf, i) => (
                      <div key={i} className="flex items-start gap-3">
                        <div className="h-9 w-9 rounded-xl bg-white border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0 shadow-sm">
                          <mf.icon size={16} />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-[#2f2b54]">{mf.title}</div>
                          <p className="text-[13px] text-[#615a8a] leading-relaxed mt-0.5">{mf.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Reveal>
                <Reveal delay={120}>
                  <div className="relative">
                    <div className="absolute -inset-4 bg-gradient-to-br from-emerald-200/40 via-teal-200/30 to-violet-200/30 blur-3xl rounded-3xl" />
                    <div className="relative rounded-3xl bg-white border border-[#efe7ff] shadow-2xl shadow-emerald-500/10 overflow-hidden">
                      <div className="px-5 py-4 border-b border-[#f0f2f6] flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-pink-500 to-rose-500 text-white flex items-center justify-center font-bold shrink-0">G</div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-bold text-[#2f2b54]">Glow Recipe</div>
                          <div className="text-[11px] text-[#98a2b3]">Skincare · K-beauty</div>
                        </div>
                      </div>
                      <div className="p-5">
                        <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider mb-3">Contacts</div>
                        <div className="flex flex-wrap gap-2">
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold border-2 bg-white text-[#2f2b54] border-[#e6e8ec]">
                            <span className="text-[10px] font-bold rounded px-1.5 py-0.5 gradient-brand text-white">PRO</span>
                            sa***@glowrecipe.com
                            <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-100 text-emerald-700 ring-2 ring-emerald-200">
                              <MailCheck size={9} strokeWidth={2.5} />
                            </span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold border-2 bg-white text-[#2f2b54] border-[#e6e8ec]">
                            ma***@glowrecipe.com
                            <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#f0f2f6] text-[#98a2b3] ring-2 ring-[#e6e8ec]">
                              <HelpCircle size={9} strokeWidth={2.5} />
                            </span>
                          </div>
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold border-2 bg-red-50/50 text-[#2f2b54]/60 border-red-200 line-through">
                            in***@glowrecipe.com
                            <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-100 text-red-600 ring-2 ring-red-200 no-underline">
                              <AlertTriangle size={9} strokeWidth={2.5} />
                            </span>
                          </div>
                        </div>
                        <div className="mt-6 ml-2 relative">
                          <div className="w-fit rounded-xl border border-[#e6e8ec] bg-white shadow-xl shadow-black/10 px-3 py-2 max-w-[240px]">
                            <div className="text-[11px] font-bold text-emerald-700 mb-0.5">Delivered</div>
                            <div className="text-[11px] text-[#64748b] leading-relaxed">Last delivered 3 days ago (Jun 1, 2026)</div>
                            <div className="absolute -top-1.5 left-6 w-3 h-3 bg-white border-l border-t border-[#e6e8ec] rotate-45" />
                          </div>
                        </div>
                        <div className="mt-4 pt-3 border-t border-[#f0f2f6] flex items-center gap-3 flex-wrap text-[10px] text-[#64748b]">
                          <span className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />provider reported delivered</span>
                          <span className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-full bg-[#cbd5e1]" />not yet verified</span>
                          <span className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-full bg-red-500" />bounced (hidden from picker)</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </Reveal>
              </div>
            )}
          </div>

          {/* Footer-info da tab — plano + nota. Badge só aparece quando há
              um plano exclusivo (não mostra pra AI nem Validation). */}
          <div className="mt-10 text-center text-xs text-[#615a8a] flex items-center justify-center gap-2 flex-wrap">
            {SHOWCASE_TABS.find(t => t.id === activeShowcase)?.badge && (
              <span className={`text-[9px] font-bold uppercase tracking-wider rounded-full px-2 py-0.5 ${
                SHOWCASE_TABS.find(t => t.id === activeShowcase)?.badgeCls || ""
              }`}>
                {SHOWCASE_TABS.find(t => t.id === activeShowcase)?.badge}
              </span>
            )}
            {activeShowcase === "campaigns"  && <span>Campaigns are exclusive to the <strong>Max</strong> plan.</span>}
            {activeShowcase === "ai"         && <span>Tell the AI your tone and goal — it writes the subject + body for you in seconds.</span>}
            {activeShowcase === "followups"  && <span>Auto follow-ups & ONR unlock on <strong>Plus</strong> (and included in <strong>Max</strong>).</span>}
            {activeShowcase === "validation" && <span>Bounced contacts are auto-hidden — no extra setup, no wasted sends.</span>}
          </div>
        </div>
      </section>


      {/* ============== PRICING ============== */}
      <section id="pricing" className="py-20 lg:py-32 bg-white">
        <div className="max-w-7xl mx-auto px-5 lg:px-10">
          <Reveal className="text-center max-w-2xl mx-auto">
            <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-4">
              <Crown size={12} /> Pricing
            </Pill>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
              Start free. Upgrade when <span className="gradient-brand-text">the brands roll in.</span>
            </h2>
            <p className="mt-4 text-[#615a8a]">
              No credit card required. Cancel anytime.
            </p>
          </Reveal>

          <div className="mt-14 grid md:grid-cols-2 lg:grid-cols-4 gap-5 max-w-7xl mx-auto">
            {/* ============== FREE ============== */}
            <Reveal>
              <div className="h-full rounded-3xl border border-[#efe7ff] bg-white p-6 flex flex-col">
                <div className="text-xs font-bold tracking-widest uppercase text-[#98a2b3]">Free</div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-4xl font-bold">$0</span>
                  <span className="text-xs font-semibold text-[#98a2b3]">/ forever</span>
                </div>
                <p className="mt-2 text-xs text-[#615a8a]">Try it out, land your first replies.</p>
                <ul className="mt-5 flex flex-col gap-2 text-xs">
                  {[
                    "15 outreach emails / month",
                    "15 AI credits / month",
                    "2 templates",
                    "Standard contacts",
                    "All-in-one inbox",
                  ].map((f, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="h-4 w-4 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                        <Check size={10} strokeWidth={3} />
                      </span>
                      <span className="text-[#2f2b54]">{f}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-6">
                  <Link
                    to="/register"
                    className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-full bg-[#f0eaff] text-[#2f2b54] font-bold text-sm hover:bg-[#e6dcff] transition"
                  >
                    Get started
                  </Link>
                </div>
              </div>
            </Reveal>

            {/* ============== PRO ============== */}
            <Reveal delay={60}>
              <div className="relative h-full rounded-3xl bg-[linear-gradient(135deg,#2f2b54_0%,#5e51a8_50%,#8b6fc2_100%)] p-6 text-white overflow-hidden flex flex-col shadow-xl shadow-violet-500/15">
                <DriftingSpotlight />
                <div className="relative z-10 flex flex-col flex-1">
                  <div className="text-xs font-bold tracking-widest uppercase text-white/80">Pro</div>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-4xl font-bold">$9.99</span>
                    <span className="text-xs font-semibold text-white/70">/ month</span>
                  </div>
                  <p className="mt-2 text-xs text-white/85">Step up your outreach with PRO contacts.</p>
                  <ul className="mt-5 flex flex-col gap-2 text-xs">
                    <li className="flex items-start gap-2">
                      <span className="h-4 w-4 rounded-full bg-gradient-to-br from-amber-300 to-pink-400 text-white flex items-center justify-center shrink-0 mt-0.5">
                        <Check size={10} strokeWidth={3} />
                      </span>
                      <span>
                        <span className="font-bold text-[9px] tracking-widest uppercase mr-1 px-1.5 py-0.5 rounded bg-gradient-to-r from-amber-300 to-pink-400 text-white">PRO</span>
                        contacts unlocked
                      </span>
                    </li>
                    {[
                      "100 outreach emails / month",
                      "30 AI credits / month",
                      "5 templates",
                      "All-in-one inbox",
                    ].map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="h-4 w-4 rounded-full bg-white/15 backdrop-blur flex items-center justify-center shrink-0 mt-0.5">
                          <Check size={10} strokeWidth={3} />
                        </span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto pt-6">
                    <Link
                      to="/register"
                      className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-full bg-white text-[#2f2b54] font-bold text-sm hover:opacity-90 transition"
                    >
                      Start with Pro
                    </Link>
                  </div>
                </div>
              </div>
            </Reveal>

            {/* ============== PLUS ============== */}
            <Reveal delay={120}>
              <div className="relative h-full rounded-3xl bg-[linear-gradient(120deg,#2f2b54_0%,#5e51a8_30%,#bf2d99_70%,#e87428_100%)] bg-[length:180%_180%] animate-[plan-shimmer_8s_ease-in-out_infinite] p-6 text-white overflow-hidden flex flex-col shadow-2xl shadow-fuchsia-500/20">
                <FloatingDots />
                <div className="absolute top-3 right-3 z-10">
                  <Pill className="bg-gradient-to-r from-amber-300 to-pink-300 text-[#2f2b54] text-[9px]">
                    <Crown size={10} /> Most popular
                  </Pill>
                </div>
                <div className="relative z-10 flex flex-col flex-1">
                  <div className="text-xs font-bold tracking-widest uppercase text-white/70">Plus</div>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-4xl font-bold">$29.99</span>
                    <span className="text-xs font-semibold text-white/70">/ month</span>
                  </div>
                  <p className="mt-2 text-xs text-white/80">Automated follow-ups unlock.</p>
                  <ul className="mt-5 flex flex-col gap-2 text-xs">
                    <li className="flex items-start gap-2">
                      <span className="h-4 w-4 rounded-full bg-gradient-to-br from-amber-300 to-pink-300 text-[#2f2b54] flex items-center justify-center shrink-0 mt-0.5">
                        <Check size={10} strokeWidth={3} />
                      </span>
                      <span><strong>Auto follow-ups</strong> + ONR</span>
                    </li>
                    {[
                      "300 outreach emails / month",
                      "100 AI credits / month",
                      "10 templates",
                      "PRO contacts unlocked",
                      "Opened-but-no-reply (ONR)",
                    ].map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="h-4 w-4 rounded-full bg-white/15 backdrop-blur flex items-center justify-center shrink-0 mt-0.5">
                          <Check size={10} strokeWidth={3} />
                        </span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto pt-6">
                    <Link
                      to="/register"
                      className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-full bg-white text-[#2f2b54] font-bold text-sm hover:opacity-90 transition"
                    >
                      Go Plus <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              </div>
            </Reveal>

            {/* ============== MAX ============== */}
            <Reveal delay={180}>
              <div className="relative h-full rounded-3xl bg-[linear-gradient(135deg,#2f2b54_0%,#5e51a8_25%,#bf2d99_55%,#e87428_80%,#f3bf3f_100%)] bg-[length:200%_200%] animate-[plan-shimmer_5s_ease-in-out_infinite] p-6 text-white overflow-hidden flex flex-col shadow-2xl shadow-indigo-500/20 border border-white/10">
                <FloatingSparkles />
                <div className="absolute top-3 right-3 z-10">
                  <Pill className="bg-white/15 backdrop-blur text-white text-[9px] border border-white/20">
                    <Sparkles size={10} /> Best value
                  </Pill>
                </div>
                <div className="relative z-10 flex flex-col flex-1">
                  <div className="text-xs font-bold tracking-widest uppercase text-white/70">Max</div>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-4xl font-bold drop-shadow-[0_2px_6px_rgba(0,0,0,0.25)]">$59.99</span>
                    <span className="text-xs font-semibold text-white/70">/ month</span>
                  </div>
                  <p className="mt-2 text-xs text-white/85">Campaigns + follow-ups at power-creator scale.</p>
                  <ul className="mt-5 flex flex-col gap-2 text-xs">
                    <li className="flex items-start gap-2">
                      <span className="h-4 w-4 rounded-full bg-gradient-to-br from-amber-300 to-pink-300 text-[#2f2b54] flex items-center justify-center shrink-0 mt-0.5">
                        <Check size={10} strokeWidth={3} />
                      </span>
                      <span><strong>Campaigns</strong> + follow-ups</span>
                    </li>
                    {[
                      "700 outreach emails / month",
                      "300 AI credits / month",
                      "25 templates",
                      "PRO contacts unlocked",
                      "Auto follow-ups + ONR",
                    ].map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="h-4 w-4 rounded-full bg-white/20 backdrop-blur flex items-center justify-center shrink-0 mt-0.5">
                          <Check size={10} strokeWidth={3} />
                        </span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto pt-6">
                    <Link
                      to="/register"
                      className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-full bg-white text-[#2f2b54] font-bold text-sm hover:opacity-90 transition"
                    >
                      Get Max <ArrowRight size={14} />
                    </Link>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
          <p className="mt-6 text-center text-[11px] text-[#98a2b3]">
            Paid plans renew on your billing date · Free renews on the 1st · Cancel anytime
          </p>
        </div>
      </section>

      {/* ============== OUTREACH WORKFLOW ============== */}
      <section className="relative py-20 lg:py-28 bg-gradient-to-b from-white to-[#fff0f7] overflow-hidden">
        <div className="max-w-7xl mx-auto px-5 lg:px-10">
          <Reveal className="text-center max-w-2xl mx-auto">
            <Pill className="bg-[#fff0f7] text-[#bf2d99] mb-4">
              <Inbox size={12} /> One workspace
            </Pill>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
              From first search to <span className="gradient-brand-text">the next reply</span>
            </h2>
            <p className="mt-4 text-[#615a8a]">Keep the practical parts of creator outreach connected, without promising a brand reply.</p>
          </Reveal>
          <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { icon: ShieldCheck, title: "Find the right contact", text: "Browse brand details, contact options and available email-status signals." },
              { icon: Wand2, title: "Prepare a personal pitch", text: "Use a template or AI draft, then edit and preview the email before sending." },
              { icon: Inbox, title: "Manage the conversation", text: "Search and organize sent messages and replies in the inbox, with drafts and categories." },
              { icon: Calendar, title: "Follow up with control", text: "Use plan-based follow-up schedules and campaigns, with contact-level controls." },
            ].map((item, i) => (
              <Reveal key={item.title} delay={i * 60}>
                <div className="h-full rounded-3xl border border-[#efe7ff] bg-white p-6 shadow-sm">
                  <div className="h-11 w-11 rounded-2xl gradient-brand text-white flex items-center justify-center"><item.icon size={20} /></div>
                  <h3 className="mt-4 font-bold text-[#2f2b54]">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#615a8a]">{item.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
          <p className="mt-5 text-center text-xs text-[#8b83a8]">Optional app installation and push notifications depend on your device, browser and notification settings.</p>
        </div>
      </section>

      {/* ============== FAQ ============== */}
      <section id="faq" className="py-20 lg:py-32 bg-white">
        <div className="max-w-3xl mx-auto px-5 lg:px-10">
          <Reveal className="text-center mb-12">
            <Pill className="bg-[#f0eaff] text-[#5e51a8] mb-4">
              <Mail size={12} /> Questions, answered
            </Pill>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
              Things creators <span className="gradient-brand-text">always ask</span>
            </h2>
          </Reveal>

          <Reveal>
            <div className="flex flex-col gap-3">
              {[
                {
                  q: "Do I need a big audience to start?",
                  a: "No. Brands work with creators of all sizes — what matters is the quality of your pitch and the alignment with their brand. WeCollably gives you the tools to look polished from day one.",
                },
                {
                  q: "Are the contacts really verified?",
                  a: "The directory shows contact details and email-status signals when available. Status reflects provider-reported events; it is not a guarantee that a message will reach the inbox or be read.",
                },
                {
                  q: "How does sending work? Do emails come from my address?",
                  a: "Pitches are sent from your suggested or custom @wecollably.com address, not from a connected Gmail or Outlook account. You can sign in with that address or your registration email. You can change your platform address twice; previous addresses stay linked to your account. Verification and password recovery stay on your external registration email.",
                },
                {
                  q: "Can I message a WeCollably Business brand without using my email allowance?",
                  a: "Yes. Messages to an official WeCollably Business inbox stay inside the platform and are excluded from your Creator monthly email allowance. The brand’s contact card shows which inboxes are available to your plan.",
                },
                {
                  q: "Can I cancel my paid plan anytime?",
                  a: "You can manage an eligible paid subscription from Billing & Payments. Gifted or administrator-granted access may have different controls and does not necessarily have a Stripe customer portal.",
                },
                {
                  q: "Will I look spammy with follow-ups?",
                  a: "Follow-up schedules are configurable on eligible plans and stop for a contact when a reply is received. Open-based steps depend on email image loading and can be missed or misreported by email privacy features.",
                },
                {
                  q: "Which plan includes follow-ups and campaigns?",
                  a: "Plus includes automated follow-ups and opened-without-reply steps. Max includes those features plus campaign scheduling. Features and limits are shown on the current pricing cards and may change.",
                },
                {
                  q: "What do the email limits count?",
                  a: "The monthly allowance covers billable outgoing outreach and scheduled follow-ups. Manual replies and messages to official WeCollably Business inboxes do not use that Creator allowance.",
                },
                {
                  q: "Can I connect Instagram, TikTok or YouTube now?",
                  a: "Social handles and profile details can be entered manually. Direct platform connections are not currently available in the creator profile; they will appear when the integrations are ready for use.",
                },
                {
                  q: "Are app notifications required?",
                  a: "No. App installation and push notifications are optional. Availability depends on your browser and device, and you control notification permission in the device or browser settings.",
                },
              ].map((f) => (
                <FAQItem key={f.q} q={f.q} a={f.a} />
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============== FINAL CTA ============== */}
      <section className="relative py-20 lg:py-28 overflow-hidden">
        <GradientBlob className="bg-pink-300 w-[420px] h-[420px] -top-32 left-1/4" />
        <GradientBlob className="bg-violet-300 w-[420px] h-[420px] bottom-0 right-1/4" />

        <Reveal className="relative max-w-4xl mx-auto px-5 lg:px-10">
          <div className="relative rounded-[36px] overflow-hidden p-10 lg:p-16 text-center text-white gradient-brand shadow-2xl shadow-fuchsia-500/20">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.25),transparent_60%)]" />
            <div className="relative">
              <Pill className="bg-white/15 backdrop-blur text-white mb-5 border border-white/20">
                <Sparkles size={12} /> Your creator era starts here
              </Pill>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight">
                Ready to land the collab?
              </h2>
              <p className="mt-4 text-white/85 max-w-xl mx-auto">
                Set up your profile and prepare a personalized first pitch for a brand you want to contact.
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 bg-white text-[#2f2b54] px-7 h-12 rounded-full font-bold hover:opacity-90 transition shadow-xl"
                >
                  Create free account <ArrowRight size={16} />
                </Link>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 border border-white/40 text-white px-7 h-12 rounded-full font-bold hover:bg-white/10 transition"
                >
                  I already have one
                </Link>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* ============== FOOTER ============== */}
      <footer className="border-t border-[#efe7ff] bg-white">
        <div className="max-w-7xl mx-auto px-5 lg:px-10 py-10 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <img src="/wecollably.svg" alt="" className="h-6 w-6" />
            <span className="text-sm font-bold gradient-brand-text">WeCollably</span>
            <span className="text-xs text-[#98a2b3] ml-2">© {new Date().getFullYear()}</span>
          </div>
          <div className="flex items-center gap-5 text-xs font-semibold text-[#615a8a]">
            <Link to="/privacy" className="hover:text-[#2f2b54] transition">Privacy</Link>
            <Link to="/terms"   className="hover:text-[#2f2b54] transition">Terms</Link>
            <a
              href="https://www.instagram.com/wecollably/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram"
              className="h-8 w-8 rounded-full gradient-brand text-white inline-flex items-center justify-center hover:opacity-90 transition"
            >
              <Instagram size={14} />
            </a>
          </div>
        </div>
      </footer>

      {/* ============== KEYFRAMES ============== */}
      <style>{`
        @keyframes scroll-left {
          0%   { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        @keyframes scroll-right {
          0%   { transform: translateX(-50%); }
          100% { transform: translateX(0); }
        }
        .animate-scroll-left  { display: flex; width: max-content; animation: scroll-left 60s linear infinite; }
        .animate-scroll-right { display: flex; width: max-content; animation: scroll-right 60s linear infinite; }

        @keyframes floatY {
          0%, 100% { transform: translateY(0); }
          50%      { transform: translateY(-12px); }
        }
        .animate-floatY { animation: floatY 6s ease-in-out infinite; }

        @keyframes cardSwap {
          0%   { opacity: 0; transform: scale(0.995); }
          100% { opacity: 1; transform: scale(1);     }
        }
        .animate-cardSwap {
          animation: cardSwap 1200ms ease-in-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .animate-scroll-left, .animate-scroll-right, .animate-floatY, .animate-cardSwap {
            animation: none !important;
          }
        }
      `}</style>
    </div>
  )
}
