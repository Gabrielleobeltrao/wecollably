import { ArrowLeft, ArrowRight, Crown } from "lucide-react"
import { Link, useNavigate } from "react-router-dom"
import PlanComparisonTable from "../components/PlanComparisonTable"
import { BrandWordmark } from "../components/BrandIdentity"
import { usePlanCatalog } from "../hooks/usePlanCatalog"
import { useSession } from "../lib/authClient"
import type { PlanName } from "../lib/api"

type PaidTier = Exclude<PlanName, "free">

export default function PlanComparisonPage() {
  const { catalog, error } = usePlanCatalog()
  const { data: session, isPending: sessionPending } = useSession()
  const navigate = useNavigate()
  const signedIn = Boolean(session?.user)

  function choosePaidPlan(plan: PaidTier) {
    navigate(`/HomeCreator?checkoutPlan=${plan}`)
  }

  return (
    <main className="min-h-screen bg-[#fdfbff] font-sans text-[#2f2b54]">
      <header className="sticky top-0 z-30 border-b border-[#eeeaf4] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 lg:px-10">
          <Link to="/" className="flex shrink-0 items-center gap-2" aria-label="WeCollably™ home">
            <img src="/wecollably.svg" alt="" className="h-8 w-8" />
            <BrandWordmark className="text-lg font-bold gradient-brand-text" />
          </Link>
          <div className="flex items-center gap-2">
            <Link to="/#pricing" className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#615a8a] transition hover:bg-[#f5f1fc] hover:text-[#2f2b54]">
              <ArrowLeft size={13} /> <span className="hidden sm:inline">Back to pricing</span><span className="sm:hidden">Back</span>
            </Link>
            <Link to="/register" className="inline-flex h-9 items-center gap-1.5 rounded-full gradient-brand px-4 text-xs font-bold text-white shadow-sm transition hover:opacity-90">
              Start free <ArrowRight size={13} />
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-10 sm:py-14 lg:px-10 lg:py-20">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fff0f7] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#bf2d99]">
            <Crown size={12} /> Plan comparison
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Every plan, side by side</h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-[#615a8a] sm:text-base">
            Compare email capacity, contact access, templates, AI writing and automation before choosing a plan.
          </p>
        </div>

        {catalog ? (
          <PlanComparisonTable
            catalog={catalog}
            signedIn={signedIn}
            sessionPending={sessionPending}
            onChoosePaidPlan={choosePaidPlan}
          />
        ) : (
          <div role={error ? "alert" : "status"} className="mx-auto mt-10 max-w-xl rounded-2xl border border-[#e9e3f3] bg-white p-6 text-center text-sm text-[#615a8a] shadow-sm">
            {error ? "Plan details are temporarily unavailable. Please try again shortly." : "Loading current plan details…"}
          </div>
        )}

        <div className="mt-8 flex flex-col items-center gap-3 text-center">
          <p className="text-xs text-[#89839a]">Plan limits and directory counts update from WeCollably™’s current configuration.</p>
          <Link to="/register" className="inline-flex h-11 items-center justify-center gap-2 rounded-full gradient-brand px-6 text-sm font-bold text-white shadow-md transition hover:opacity-90">
            Start free <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </main>
  )
}
