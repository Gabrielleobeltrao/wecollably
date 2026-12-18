import { useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight, Check, Compass, Inbox, MailCheck, MessageCircle, Search, ShieldCheck, Sparkles } from "lucide-react"
import CollabMascot from "./CollabMascot"

const TEAM = [
  {
    id: "general-manager",
    name: "Hub",
    role: "Your AI assistant",
    icon: Compass,
    label: "Start anywhere",
    description: "Your starting point for creator work across WeCollably. Tell Hub your goal and it can help plan the next step, use available tools, or suggest a focused Collab.",
    example: "I’m new to brand outreach. Help me find brands that fit and prepare my first pitch.",
    creatorControl: "You confirm workflow changes, choose the brand and contact, and approve pitches, negotiations and important replies.",
    color: "from-[#eee8ff] to-[#fbe8f3]",
    tint: "text-[#7656a6]",
    isWorkflow: false,
  },
  {
    id: "workflow:brand-discovery",
    name: "Pippa",
    role: "Brand Outreach",
    icon: Search,
    label: "Need brands to pitch?",
    description: "Finds directory brands that match your saved profile or chosen categories, then opens a private case explaining why each one could fit.",
    example: "Show me brands that make sense for my skincare content and audience.",
    creatorControl: "You choose which brand to contact, select the recipient, review the pitch and confirm every send.",
    color: "from-[#fbebf5] to-[#fff5eb]",
    tint: "text-[#bf2d99]",
    isWorkflow: true,
  },
  {
    id: "workflow:inbox-auto-categorize",
    name: "Prism",
    role: "Inbox Organizer",
    icon: Inbox,
    label: "Inbox feels hard to manage?",
    description: "Sorts eligible incoming brand emails into useful categories and passes saved context to the workflows that need it.",
    example: "A new brand message arrives; Prism classifies it and keeps it with the right kind of conversation.",
    creatorControl: "You decide whether it may create new categories. Your manually chosen labels stay untouched.",
    color: "from-[#f4ecff] to-[#fff0f7]",
    tint: "text-[#7957ac]",
    isWorkflow: true,
  },
  {
    id: "workflow:inbox-reply",
    name: "Raya",
    role: "Inbox Reply",
    icon: MessageCircle,
    label: "Not sure how to answer?",
    description: "Opens a separate chat when a brand's incoming email needs a thoughtful response and helps prepare a reply using the conversation context.",
    example: "A brand asks about your rates or availability; Raya creates a focused place to work through the response.",
    creatorControl: "You review and send the draft. A narrow public-handle answer can be sent only if you separately enable that permission.",
    color: "from-[#eaf8f7] to-[#f4f4ff]",
    tint: "text-[#278a89]",
    isWorkflow: true,
  },
  {
    id: "workflow:brand-opportunity",
    name: "Maven",
    role: "Brand Opportunity",
    icon: Sparkles,
    label: "Got an offer to evaluate?",
    description: "Pulls key details from a PR or paid-campaign offer and helps prepare questions or a counteroffer around compensation, deliverables and usage rights.",
    example: "A brand proposes a paid video and asks to reuse it. Maven helps you see what to consider before replying.",
    creatorControl: "You decide your price, what rights to grant, and whether to accept. You read the original terms and send the final response.",
    color: "from-[#fff3df] to-[#fff0f7]",
    tint: "text-[#d17a24]",
    isWorkflow: true,
  },
  {
    id: "workflow:outreach-followup",
    name: "Cadence",
    role: "Outreach Follow-up",
    icon: MailCheck,
    label: "A contact is away until later?",
    description: "Recognizes out-of-office messages and return dates, then creates a focused follow-up case or reminder for you.",
    example: "The brand says, “We’re back on September 3.” Cadence can prepare the next step around that date.",
    creatorControl: "You confirm ambiguous dates and control the timing. It does not send a follow-up without your approval.",
    color: "from-[#f0efff] to-[#eaf8f7]",
    tint: "text-[#6551a4]",
    isWorkflow: true,
  },
]

export default function LandingCollabsSection() {
  const [selectedId, setSelectedId] = useState(TEAM[0].id)
  const selected = TEAM.find((member) => member.id === selectedId) || TEAM[0]
  const SelectedIcon = selected.icon

  return (
    <section id="collabs" className="scroll-mt-20 relative overflow-hidden bg-gradient-to-b from-[#f7f2fc] via-white to-[#fff7f3] py-11 sm:scroll-mt-24 sm:py-20 lg:py-28">
      <div aria-hidden className="pointer-events-none absolute -left-28 top-16 h-80 w-80 rounded-full bg-[#e8d9ff]/60 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-24 bottom-0 h-96 w-96 rounded-full bg-[#ffd9e8]/45 blur-3xl" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-5 lg:px-10">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#e8dcf2] bg-white/80 px-3.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[.14em] text-[#76558f] shadow-sm">
            <Sparkles size={13} className="text-[#bf2d99]" /> Meet your AI creator team
          </span>
          <h2 className="mt-4 text-2xl font-extrabold leading-tight tracking-tight text-[#2f2b54] sm:mt-5 sm:text-4xl lg:text-5xl">
            One creator team. <span className="gradient-brand-text">The right Collab for every step.</span>
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-xs leading-5 text-[#615a8a] sm:mt-4 sm:text-base sm:leading-7">
            Select a teammate to see what it handles, when it helps, and where you stay in control.
          </p>
        </div>

        <div className="mt-6 grid gap-3 sm:mt-9 sm:gap-4 lg:mt-12 lg:grid-cols-[minmax(250px,350px)_minmax(0,1fr)] lg:gap-5">
          <nav aria-label="Choose a Collab" className="grid grid-cols-3 gap-2 lg:flex lg:flex-col lg:overflow-visible lg:pb-0">
            {TEAM.map((member) => {
              const Icon = member.icon
              const active = member.id === selected.id
              return (
                <button
                  key={member.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedId(member.id)}
                  className={`flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border p-2 text-center transition-all duration-200 sm:flex-row sm:gap-3 sm:p-3 sm:text-left lg:min-w-0 lg:p-4 ${active ? "border-[#bca9d8] bg-white shadow-lg shadow-[#6c548e]/10 ring-1 ring-[#bca9d8]/40" : "border-[#eee7f3] bg-white/65 hover:border-[#d9c8e6] hover:bg-white"}`}
                >
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-[13px] bg-gradient-to-br sm:h-11 sm:w-11 sm:rounded-[15px] ${member.color}`}>
                    <CollabMascot collabKey={member.id} name={member.name} size={31} className="sm:hidden" />
                    <CollabMascot collabKey={member.id} name={member.name} size={36} className="hidden sm:block" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-extrabold text-[#2f2b54]">{member.name}</span>
                    <span className="mt-0.5 block truncate text-[10px] font-semibold text-[#817790]">{member.role}</span>
                  </span>
                  <span className={`hidden h-7 w-7 shrink-0 place-items-center rounded-full transition lg:grid ${active ? "bg-[#f1eafa] text-[#6b5294]" : "text-[#c0b8c9]"}`}><ArrowRight size={13} /></span>
                </button>
              )
            })}
          </nav>

          <article key={selected.id} aria-live="polite" className="landing-collab-panel relative overflow-hidden rounded-[28px] border border-[#ebe4f0] bg-white shadow-xl shadow-[#4b3862]/[0.07]">
            <div className={`relative overflow-hidden bg-gradient-to-br ${selected.id === "general-manager" ? "from-[#2c2548] via-[#4b3d70] to-[#7655a0]" : "from-[#fbf8fd] via-white to-[#fff7f4]"} px-4 py-4 sm:px-8 sm:py-8`}>
              {selected.id === "general-manager" && <div aria-hidden className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full bg-[#bf2d99]/30 blur-3xl" />}
              <div className="relative flex items-start gap-3 sm:items-center sm:gap-6">
                <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-[18px] border shadow-sm sm:h-28 sm:w-28 sm:rounded-[28px] ${selected.id === "general-manager" ? "border-white/15 bg-white/10" : `border-white bg-gradient-to-br ${selected.color}`}`}>
                  <CollabMascot collabKey={selected.id} name={selected.name} size={44} className="sm:hidden" />
                  <CollabMascot collabKey={selected.id} name={selected.name} size={76} className="hidden sm:block" />
                </div>
                <div className="min-w-0">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[8px] font-extrabold uppercase tracking-[.1em] sm:text-[9px] sm:tracking-[.12em] ${selected.id === "general-manager" ? "border border-white/15 bg-white/10 text-white/75" : "bg-[#f3eef8] text-[#755991]"}`}>
                    {selected.isWorkflow ? <><SelectedIcon size={11} /> Max workflow</> : <><Compass size={11} /> Your starting point</>}
                  </span>
                  <h3 className={`mt-2 text-xl font-extrabold leading-tight sm:text-3xl ${selected.id === "general-manager" ? "text-white" : "text-[#2f2b54]"}`}>
                    {selected.name}<span className={`ml-1.5 text-xs font-semibold sm:ml-2 sm:text-base ${selected.id === "general-manager" ? "text-white/70" : "text-[#817790]"}`}>{selected.role}</span>
                  </h3>
                  <p className={`mt-2 max-w-2xl text-xs leading-5 sm:text-sm sm:leading-6 ${selected.id === "general-manager" ? "text-white/85" : "text-[#69627c]"}`}>{selected.description}</p>
                </div>
              </div>
            </div>

            <div className="grid gap-3 p-4 sm:gap-4 sm:p-7 lg:grid-cols-2">
              <section className="rounded-2xl border border-[#eee8f3] bg-[#fcfbfe] p-3.5 sm:p-5">
                <p className="flex items-center gap-2 text-[9px] font-extrabold uppercase tracking-[.14em] text-[#8c809d]"><SelectedIcon size={13} className={selected.tint} /> When this Collab helps</p>
                <p className="mt-3 text-sm font-semibold leading-6 text-[#514786]">{selected.label}</p>
                <div className="mt-3 rounded-xl border border-[#eee8f3] bg-white px-3.5 py-3 text-[11px] leading-5 text-[#6f6980] shadow-sm">“{selected.example}”</div>
              </section>

              <section className="rounded-2xl border border-[#e7e1ef] bg-gradient-to-br from-[#f8f5fc] to-white p-3.5 sm:p-5">
                <p className="flex items-center gap-2 text-[9px] font-extrabold uppercase tracking-[.14em] text-[#8c809d]"><ShieldCheck size={13} className="text-[#7761a2]" /> What stays in your hands</p>
                <p className="mt-3 text-sm font-semibold leading-6 text-[#514786]">{selected.creatorControl}</p>
                <div className="mt-4 flex items-start gap-2 border-t border-[#e9e2ef] pt-3 text-[10px] leading-4 text-[#847b90]">
                  <Check size={13} className="mt-0.5 shrink-0 text-[#9779b6]" /> Every workflow is optional, configured by you, and visible in its own chat and history.
                </div>
              </section>
            </div>
          </article>
        </div>

        <div className="mt-4 flex flex-col gap-3 rounded-[24px] border border-[#e9deef] bg-white/90 p-4 shadow-sm sm:mt-5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-7 sm:py-5">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#fff0d8] to-[#ffe4f2] text-[#a34a82]"><ShieldCheck size={19} /></span>
            <div>
              <h3 className="text-sm font-extrabold text-[#2f2b54]">Your creator business. Your decisions.</h3>
              <p className="mt-1 max-w-3xl text-[11px] leading-5 text-[#77718f]">Collabs research, organize and prepare. You choose brands, review pitches, decide on pricing and usage rights, and approve important replies or sends.</p>
            </div>
          </div>
          <Link to="#pricing" className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full gradient-brand px-5 text-xs font-bold text-white shadow-sm transition hover:opacity-90">
            Explore Max <ArrowRight size={14} />
          </Link>
        </div>
        <p className="mt-2 text-center text-[10px] leading-4 text-[#9890a2] sm:mt-3 sm:text-[9px]">Collab workflows are available with Max and run only when enabled and configured. Brand recommendations are suggestions, not guaranteed partnerships.</p>
      </div>
    </section>
  )
}
