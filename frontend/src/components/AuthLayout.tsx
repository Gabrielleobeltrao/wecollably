import { Link } from "react-router-dom"
import { Sparkles, Heart, Mail } from "lucide-react"
import { BrandWordmark } from "./BrandIdentity"

// Painel esquerdo — marketing/branding. Some no mobile, aparece como split no lg+.
function GradientBlob({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute rounded-full blur-3xl opacity-60 mix-blend-multiply ${className}`}
    />
  )
}

type Props = {
  children: React.ReactNode
  // Texto-chave do painel esquerdo varia entre login/register.
  marketingTitle?: string
  marketingSubtitle?: string
}

export default function AuthLayout({
  children,
  marketingTitle  = "Land collabs with the brands you love.",
  marketingSubtitle = "The all-in-one outreach tool for creators. Verified PR contacts, polished pitches, smart follow-ups.",
}: Props) {
  return (
    <main className="min-h-dvh w-full grid lg:h-dvh lg:min-h-0 lg:grid-cols-2 lg:overflow-hidden bg-[#fdfbff]">
      {/* ===== LEFT — marketing panel (desktop only) ===== */}
      <aside className="hidden lg:flex lg:h-dvh lg:min-h-0 relative overflow-hidden flex-col justify-between p-12 text-white gradient-brand">
        <GradientBlob className="bg-pink-300 w-[420px] h-[420px] -top-32 -left-20" />
        <GradientBlob className="bg-violet-300 w-[480px] h-[480px] bottom-0 -right-32" />
        <GradientBlob className="bg-amber-200 w-[280px] h-[280px] top-1/3 left-1/3" />

        <Link to="/" className="relative inline-flex items-center gap-2 self-start">
          <img src="/wecollably-white.svg" alt="" className="h-9 w-9" />
          <BrandWordmark className="text-xl font-bold" trademarkColor="#ffffff" />
        </Link>

        <div className="relative max-w-md">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wide bg-white/15 backdrop-blur border border-white/20 mb-5">
            <Sparkles size={12} /> Your creator era starts here
          </div>
          <h2 className="text-3xl xl:text-4xl font-bold leading-[1.15] tracking-tight">
            {marketingTitle}
          </h2>
          <p className="mt-4 text-white/85 text-base leading-relaxed">
            {marketingSubtitle}
          </p>

          {/* Mini stats */}
          <div className="mt-8 grid grid-cols-3 gap-4">
            {[
              { v: "+1.5k", l: "Verified contacts" },
              { v: "500+",  l: "Brands" },
              { v: "3x",    l: "More replies" },
            ].map((s) => (
              <div key={s.l}>
                <div className="text-2xl font-bold bg-gradient-to-br from-amber-200 to-pink-200 bg-clip-text text-transparent">
                  {s.v}
                </div>
                <div className="text-[11px] font-semibold text-white/70 mt-0.5">{s.l}</div>
              </div>
            ))}
          </div>

          {/* Floating mini-cards (decorative) */}
          <div className="hidden xl:flex items-center gap-3 mt-10">
            <div className="rounded-2xl bg-white/15 backdrop-blur border border-white/20 p-3 text-xs font-bold flex items-center gap-2">
              <div className="h-6 w-6 rounded-full bg-gradient-to-br from-pink-400 to-rose-500 flex items-center justify-center">
                <Mail size={11} />
              </div>
              Added to PR list
            </div>
            <div className="rounded-2xl bg-white/15 backdrop-blur border border-white/20 p-3 text-xs font-bold flex items-center gap-2">
              <div className="h-6 w-6 rounded-full bg-gradient-to-br from-amber-300 to-orange-400 flex items-center justify-center">
                <Heart size={11} />
              </div>
              Brand replied
            </div>
          </div>
        </div>

        <div className="relative text-xs text-white/60">
          © {new Date().getFullYear()} <BrandWordmark /> · Built for creators
        </div>
      </aside>

      {/* ===== RIGHT — form panel ===== */}
      <section className="flex min-h-0 items-center justify-center overflow-x-hidden px-5 py-10 sm:px-10 lg:h-dvh lg:items-start lg:overflow-y-auto lg:overscroll-contain lg:p-12">
        <div className="my-auto w-full max-w-md">
          {/* Mobile logo (desktop has it on the left panel) */}
          <Link to="/" className="lg:hidden inline-flex items-center gap-2 mb-8">
            <img src="/wecollably.svg" alt="" className="h-9 w-9" />
            <BrandWordmark className="text-lg font-bold gradient-brand-text" />
          </Link>
          {children}
        </div>
      </section>
    </main>
  )
}
