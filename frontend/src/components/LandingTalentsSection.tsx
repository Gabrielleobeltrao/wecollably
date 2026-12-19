import { ArrowRight, BadgeCheck, BriefcaseBusiness, Handshake, Sparkles } from "lucide-react"

export default function LandingTalentsSection() {
  return <section id="talents" className="scroll-mt-20 px-4 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
    <div className="relative mx-auto max-w-7xl overflow-hidden rounded-[28px] border border-[#e6d9eb] bg-white shadow-xl shadow-[#4b3862]/[0.07]">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-[#f5c84b]/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-[#bf2d99]/10 blur-3xl" />
      <div className="relative grid gap-8 p-5 sm:p-8 lg:grid-cols-[1.1fr_.9fr] lg:items-center lg:gap-12 lg:p-12">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f1dfae] bg-[#fffaf0] px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[.14em] text-[#9b7430]"><Sparkles size={12} /> Coming soon · WeCollably Talents</span>
          <h2 className="mt-4 max-w-2xl text-2xl font-extrabold leading-tight tracking-tight text-[#302b4e] sm:text-3xl lg:text-4xl">A dedicated partner for your next <span className="gradient-brand-text">brand opportunity.</span></h2>
          <p className="mt-3 max-w-2xl text-xs leading-6 text-[#716a82] sm:text-sm sm:leading-7">WeCollably Talents is being built for selected creators who want a hands-on relationship with a WeCollably talent manager. Together, they can discover PR and paid partnership opportunities, coordinate conversations, and keep each campaign moving.</p>
          <p className="mt-3 max-w-2xl text-[10px] leading-5 text-[#8a8296]">This is a managed service, separate from self-serve plans. Eligibility, representation details, and any commercial terms are discussed directly with each creator.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
          {[
            { icon: BriefcaseBusiness, title: "A real person in your corner", body: "Work with a talent manager who helps coordinate opportunities around your creator business." },
            { icon: Handshake, title: "PR and paid partnerships", body: "Get support organizing brand outreach, incoming offers, and campaign next steps." },
            { icon: BadgeCheck, title: "Clear progress, your identity", body: "Your creator account stays yours, with a dedicated view of the work being coordinated for you." },
          ].map(({ icon: Icon, title, body }) => <article key={title} className="flex items-start gap-3 rounded-2xl border border-[#eee8f3] bg-[#fdfcff]/90 p-3.5 sm:p-4">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#f7eaf2] to-[#f6eddb] text-[#88547e]"><Icon size={16} /></span>
            <div><h3 className="text-[11px] font-extrabold text-[#443d59]">{title}</h3><p className="mt-1 text-[10px] leading-4 text-[#81798d]">{body}</p></div>
          </article>)}
        </div>
      </div>
      <div className="relative flex flex-wrap items-center justify-between gap-2 border-t border-[#eee8f3] bg-[#fcfbfe] px-5 py-3.5 sm:px-8 lg:px-12">
        <p className="text-[9px] leading-4 text-[#91899d]">WeCollably Talents is in development. There is no public application or self-service signup yet.</p>
        <a href="#faq" className="inline-flex items-center gap-1.5 text-[10px] font-extrabold text-[#715d9b] hover:text-[#9d4385]">Explore the platform <ArrowRight size={12} /></a>
      </div>
    </div>
  </section>
}
