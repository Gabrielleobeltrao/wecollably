import { useEffect, useMemo, useState, type LucideIcon } from "react"
import {
  ArrowLeft, BellRing, CheckCircle2, ChevronDown, Clock3, Eye, EyeOff,
  Inbox, MessageSquareText, Search, Send, ShieldCheck, Sparkles, UserRound,
  Workflow, Zap,
} from "lucide-react"
import { useNavigate } from "react-router-dom"
import Toast from "../../../components/Toast"
import { isAdmin } from "../../../lib/api"
import { getAITeamAgent } from "../../../lib/aiTeamMockData"

type TriggerKind = "Event" | "Schedule" | "Manual"
type TriggerFilter = "All triggers" | "Event-based" | "Time-based" | "On request"
type AutomationState = "Available" | "Admin only"
type RouteStepKind = "Trigger" | "Check" | "Manager" | "Specialist" | "Wait" | "Action" | "Review" | "Outcome"
type AutomationRouteStep = {
  kind: RouteStepKind
  title: string
  detail: string
  agentId?: string
  planned?: boolean
  branch?: { continueLabel: string; stopLabel: string }
}
type Automation = {
  id: string
  name: string
  category: string
  description: string
  trigger: string
  triggerKind: TriggerKind
  conditions: string[]
  actions: string[]
  routeSummary: string
  route: AutomationRouteStep[]
  guardrail: string
  access: string
  cadence: string
  lastRun: string
  runs: number
  state: AutomationState
  icon: LucideIcon
  accent: string
  result: string
}

const STARTER_AUTOMATIONS: Automation[] = [
  {
    id: "inbox-organizer", name: "Inbox organizer", category: "Inbox", description: "Classify new conversations and suggest the right inbox category.",
    trigger: "When a new brand message arrives", triggerKind: "Event", conditions: ["Only process new messages", "Skip conversations already handled"],
    actions: ["Read the new message", "Suggest a category and priority", "Apply labels when the creator enables auto-organization"],
    routeSummary: "Inbox Operations Manager → Inbox Classifier → category suggestion",
    route: [
      { kind: "Trigger", title: "New message arrives", detail: "An inbound brand message creates one workflow event." },
      { kind: "Check", title: "Check account and event", detail: "Confirm creator opt-in, account eligibility, message ownership, and that this event has not already been handled." },
      { kind: "Manager", title: "Route to Inbox Operations", detail: "The fixed workflow sends inbox classification to this department manager.", agentId: "inbox-operations-manager" },
      { kind: "Specialist", title: "Classify the message", detail: "Identify its intent, suggested category, and priority from the authorized message content.", agentId: "inbox-classifier" },
      { kind: "Action", title: "Apply organization settings", detail: "Apply the suggested category only when the creator has enabled auto-organization; otherwise save a suggestion for review.", planned: true },
      { kind: "Outcome", title: "Record the result", detail: "Save the classification and stop. This workflow never sends a reply." },
    ],
    guardrail: "Internal organization only. It never sends a message.", access: "Eligible creator accounts · user opt-in", cadence: "Event-based", lastRun: "8 minutes ago", runs: 42,
    state: "Available", icon: Inbox, accent: "violet", result: "Updated inbox labels",
  },
  {
    id: "brand-discovery", name: "Brand discovery", category: "Discovery", description: "Find brands that fit a creator’s profile, audience, and outreach preferences.",
    trigger: "On the creator’s schedule", triggerKind: "Schedule", conditions: ["Creator has enabled brand discovery", "Exclude brands already contacted", "Use available directory and contact data"],
    actions: ["Match brands to creator preferences", "Rank matches with reasons", "Save suggestions to the creator’s opportunity list"],
    routeSummary: "Brand Intelligence Manager → Brand Researcher → Creator Fit Analyst",
    route: [
      { kind: "Trigger", title: "Creator schedule starts a search", detail: "Run at the creator-selected interval and local time, or when they choose Search now." },
      { kind: "Check", title: "Check consent and search scope", detail: "Confirm discovery is enabled, required creator preferences exist, and previously contacted brands are excluded." },
      { kind: "Manager", title: "Route to Brand Intelligence", detail: "The fixed workflow assigns directory research and matching to this department.", agentId: "brand-intelligence-manager" },
      { kind: "Specialist", title: "Find eligible brands", detail: "Search the available brand directory and return records that meet the creator’s filters.", agentId: "brand-researcher" },
      { kind: "Specialist", title: "Rank creator fit", detail: "Compare available brand details with the creator’s profile and explain each match.", agentId: "creator-fit-analyst" },
      { kind: "Outcome", title: "Save recommendations", detail: "Add ranked matches to the opportunity list. Creating or sending a pitch is a separate creator action." },
    ],
    guardrail: "Discovery only. No pitch or email is sent.", access: "Plan eligibility · creator opt-in", cadence: "Weekly · Monday at 9:00 AM", lastRun: "Yesterday", runs: 18,
    state: "Available", icon: Search, accent: "pink", result: "Saved 4 brand matches",
  },
  {
    id: "pitch-draft", name: "Personalized pitch draft", category: "Outreach", description: "Prepare a brand-specific pitch from a creator-selected opportunity.",
    trigger: "When the creator selects Create pitch", triggerKind: "Manual", conditions: ["A brand and contact are selected", "Creator profile has enough matching details"],
    actions: ["Build a personalized subject and message", "Save as a draft in the inbox composer"],
    routeSummary: "Direct route → Pitch Writer → unsent draft",
    route: [
      { kind: "Trigger", title: "Creator selects a brand and contact", detail: "The workflow starts from an explicit Create pitch action." },
      { kind: "Check", title: "Check eligibility and context", detail: "Verify the contact is available to this plan and the creator profile has enough relevant details to write a truthful pitch." },
      { kind: "Specialist", title: "Draft the personalized pitch", detail: "This is a narrow, predefined task, so it routes directly to the writing specialist rather than asking the General Manager to choose a workflow.", agentId: "pitch-writer" },
      { kind: "Check", title: "Validate the draft", detail: "Check required fields and remove unsupported claims before returning the subject and body." },
      { kind: "Outcome", title: "Open an unsent draft", detail: "Place the message in the composer for the creator to edit and send. No email is sent by this workflow." },
    ],
    guardrail: "The creator reviews and sends it. External sends count toward the creator’s email allowance.", access: "Creator initiated · eligible plan", cadence: "On demand", lastRun: "Yesterday", runs: 27,
    state: "Available", icon: Sparkles, accent: "orange", result: "Created a pitch draft",
  },
  {
    id: "follow-up-draft", name: "No-reply follow-up", category: "Outreach", description: "Prepare a follow-up when a sent pitch has no reply after the selected delay.",
    trigger: "After the configured reply window expires without a response", triggerKind: "Schedule", conditions: ["Follow-ups are enabled by the creator", "Conversation is still unanswered", "Delay and message are configured"],
    actions: ["Check the conversation status", "Prepare the approved follow-up text", "Add it as a draft or send only under explicit user authorization"],
    routeSummary: "Wait for reply window → Follow-up Specialist → creator review",
    route: [
      { kind: "Trigger", title: "A pitch is sent with follow-up enabled", detail: "The send event records the creator’s selected reply window and follow-up settings." },
      { kind: "Wait", title: "Wait for the configured interval", detail: "Do not draft before the reply window expires. The creator can choose a preset or custom delay." },
      { kind: "Check", title: "Re-check the conversation", detail: "Confirm no reply arrived, the thread is still eligible, follow-up remains enabled, and the event is not duplicated.", branch: { continueLabel: "No reply · continue", stopLabel: "Reply found · stop" } },
      { kind: "Specialist", title: "Prepare the follow-up", detail: "Use the approved creator text or template to prepare the next message.", agentId: "follow-up-specialist" },
      { kind: "Review", title: "Wait for creator review", detail: "Create an unsent draft. Automatic sending requires a separate explicit authorization and is not connected in this preview.", planned: true },
      { kind: "Outcome", title: "Save the draft or stop", detail: "Keep the message in the conversation for the creator to review; record skipped runs with a reason." },
    ],
    guardrail: "Draft and auto-send are separate settings. Auto-send is off by default.", access: "Plan eligibility · creator opt-in", cadence: "4 days after a pitch · creator-configurable delay", lastRun: "2 days ago", runs: 9,
    state: "Available", icon: Clock3, accent: "blue", result: "Waiting for the reply window",
  },
  {
    id: "reply-draft", name: "Incoming reply assistant", category: "Inbox", description: "Summarize a brand reply and prepare a suggested response for the creator.",
    trigger: "When a brand reply arrives", triggerKind: "Event", conditions: ["Conversation belongs to the creator", "Reply is not a duplicate event"],
    actions: ["Summarize the incoming message", "Draft a contextual response", "Notify the creator for review"],
    routeSummary: "Inbox Operations Manager → Reply Draft Assistant → creator review",
    route: [
      { kind: "Trigger", title: "A brand reply arrives", detail: "An inbound reply event is linked to its existing conversation." },
      { kind: "Check", title: "Verify conversation and access", detail: "Confirm ownership, creator opt-in, authorized message scope, and event deduplication." },
      { kind: "Manager", title: "Route to Inbox Operations", detail: "The fixed workflow assigns reply assistance to the inbox department.", agentId: "inbox-operations-manager" },
      { kind: "Specialist", title: "Summarize and draft a response", detail: "Prepare a concise summary and a contextual reply using the conversation history.", agentId: "reply-draft-assistant" },
      { kind: "Review", title: "Notify the creator", detail: "Place the suggested reply in the conversation and wait for the creator to review it." },
      { kind: "Outcome", title: "Leave sending to the creator", detail: "Record the draft and review status. No automatic reply is sent." },
    ],
    guardrail: "A person reviews every response before it is sent.", access: "Eligible creator accounts · user opt-in", cadence: "Event-based", lastRun: "32 minutes ago", runs: 13,
    state: "Available", icon: MessageSquareText, accent: "teal", result: "Draft ready for review",
  },
  {
    id: "auto-reply", name: "Rule-based auto-reply", category: "Email actions", description: "Send a response automatically only for cases the creator has explicitly allowed.",
    trigger: "When an incoming message matches creator rules", triggerKind: "Event", conditions: ["Creator explicitly enables auto-send", "Message matches an allowed rule", "Daily sending limits are available"],
    actions: ["Select an approved reply template", "Send from the creator’s connected address", "Record the message in the conversation log"],
    routeSummary: "Inbox Operations → policy gate → approved reply → send (not wired)",
    route: [
      { kind: "Trigger", title: "An incoming message matches a rule", detail: "Start only after a creator-defined rule matches an inbound message." },
      { kind: "Check", title: "Run every safety gate", detail: "Check global availability, creator authorization, rule scope, sender access, deduplication, plan eligibility, and sending limits." },
      { kind: "Manager", title: "Route through Inbox Operations", detail: "The proposed fixed route sends matching messages to the inbox operations manager.", agentId: "inbox-operations-manager", planned: true },
      { kind: "Check", title: "Select an approved response", detail: "Use only a creator-approved template; if no approved response matches, stop and request human review.", planned: true },
      { kind: "Action", title: "Send and record", detail: "The outbound email action is not connected. This preview must not send a real message.", planned: true },
      { kind: "Outcome", title: "Log or request review", detail: "Once implemented, record the decision and final delivery status; stop safely on any failed check.", planned: true },
    ],
    guardrail: "Kept admin-only until the creator opt-in and sending safeguards are implemented.", access: "Restricted · explicit creator authorization", cadence: "Event-based · strict limits", lastRun: "Not run", runs: 0,
    state: "Admin only", icon: Send, accent: "rose", result: "Requires authorization",
  },
]

const SAMPLE_RUNS = [
  { time: "Today · 10:42 AM", name: "Inbox organizer", user: "Creator account", trigger: "New brand reply", result: "Category suggested", status: "Completed" },
  { time: "Today · 9:00 AM", name: "Brand discovery", user: "Creator account", trigger: "Weekly schedule", result: "4 matches saved", status: "Completed" },
  { time: "Yesterday · 4:18 PM", name: "Incoming reply assistant", user: "Creator account", trigger: "New brand reply", result: "Draft awaits review", status: "Needs review" },
  { time: "Yesterday · 11:06 AM", name: "No-reply follow-up", user: "Creator account", trigger: "Reply window reached", result: "Skipped · follow-up disabled", status: "Skipped" },
  { time: "Dec 4 · 9:00 AM", name: "Brand discovery", user: "Creator account", trigger: "Weekly schedule", result: "3 matches saved", status: "Completed" },
]

const ACCENT_STYLES: Record<string, { icon: string; badge: string; line: string }> = {
  violet: { icon: "bg-[#f3effb] text-[#66558f]", badge: "bg-[#f4f0fa] text-[#66558f]", line: "bg-[#7765ad]" },
  pink: { icon: "bg-[#fff0f7] text-[#b43b88]", badge: "bg-[#fff0f7] text-[#b43b88]", line: "bg-[#c14b99]" },
  orange: { icon: "bg-[#fff4e9] text-[#bd6c26]", badge: "bg-[#fff4e9] text-[#bd6c26]", line: "bg-[#dc8b3a]" },
  blue: { icon: "bg-[#eef5ff] text-[#4b72a6]", badge: "bg-[#eef5ff] text-[#4b72a6]", line: "bg-[#6589ba]" },
  teal: { icon: "bg-[#eaf8f5] text-[#3b8677]", badge: "bg-[#eaf8f5] text-[#3b8677]", line: "bg-[#58a396]" },
  rose: { icon: "bg-[#fff0f1] text-[#b44f61]", badge: "bg-[#fff0f1] text-[#b44f61]", line: "bg-[#c86677]" },
}

export default function AIAutomations() {
  const navigate = useNavigate()
  const [authorized, setAuthorized] = useState(false)
  const [automations, setAutomations] = useState(STARTER_AUTOMATIONS)
  const [selectedId, setSelectedId] = useState(STARTER_AUTOMATIONS[1].id)
  const [detailOpen, setDetailOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<"catalog" | "history">("catalog")
  const [categoryFilter, setCategoryFilter] = useState("All automations")
  const [triggerFilter, setTriggerFilter] = useState<TriggerFilter>("All triggers")
  const [search, setSearch] = useState("")
  const [toast, setToast] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null)

  useEffect(() => {
    let alive = true
    void isAdmin().then((ok) => {
      if (!alive) return
      if (!ok) navigate("/HomeCreator", { replace: true })
      else setAuthorized(true)
    }).catch(() => { if (alive) navigate("/HomeCreator", { replace: true }) })
    return () => { alive = false }
  }, [navigate])

  const selected = automations.find((item) => item.id === selectedId) || automations[0]
  const visibleAutomations = useMemo(() => automations.filter((item) => {
    const matchesCategory = categoryFilter === "All automations" || item.category === categoryFilter
    const matchesTrigger = triggerFilter === "All triggers"
      || (triggerFilter === "Event-based" && item.triggerKind === "Event")
      || (triggerFilter === "Time-based" && item.triggerKind === "Schedule")
      || (triggerFilter === "On request" && item.triggerKind === "Manual")
    const matchesSearch = `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(search.toLowerCase())
    return matchesCategory && matchesTrigger && matchesSearch
  }), [automations, categoryFilter, triggerFilter, search])
  const availableCount = automations.filter((item) => item.state === "Available").length
  const adminOnlyCount = automations.length - availableCount
  const approvalCount = automations.filter((item) => /review|approval|authorization/i.test(item.guardrail)).length

  function toggleAutomation(item: Automation) {
    const nextState: AutomationState = item.state === "Available" ? "Admin only" : "Available"
    setAutomations((items) => items.map((entry) => entry.id === item.id ? { ...entry, state: nextState } : entry))
    setToast({ type: "info", message: `${item.name}: ${nextState === "Available" ? "available to creators" : "admin-only"} in this preview. Creator opt-in remains separate.` })
  }

  if (!authorized) return <main className="flex w-full items-center justify-center px-4 py-16 text-xs font-medium text-[#98a2b3]">Loading automation studio…</main>

  return <main className="flex w-full min-w-0 flex-col px-4 pb-12 lg:px-10">
    <Toast open={!!toast} type={toast?.type} message={toast?.message || ""} onClose={() => setToast(null)} />
    <div className="w-full py-6 sm:py-8">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#f3effb] text-[#66558f]"><Workflow size={21} /></span>
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-bold text-[#2f2b54] sm:text-2xl">{activeTab === "history" ? "Automation run history" : detailOpen ? "Automation details" : "Automation Catalog"}</h1><span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-amber-800">Configuration preview</span></div><p className="mt-1 max-w-3xl text-xs leading-5 text-[#64748b]">{activeTab === "history" ? "Review illustrative runs and their outcomes." : detailOpen && selected ? `Review the trigger, rules, route, and actions for ${selected.name}.` : "Review code-defined workflows and control which ones are available to creators."}</p></div>
        </div>
        <span className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#e7e2ef] bg-white px-3 text-[9px] font-bold text-[#66558f]"><Workflow size={12} /> Code-defined workflows</span>
      </header>

      <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#e7e2ef] bg-white px-3.5 py-3 shadow-sm sm:px-4">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[#66558f]" />
        <p className="text-[10px] leading-5 text-[#6f6980] sm:text-[11px]">Workflows are defined and reviewed in code. These preview switches represent platform availability: an admin can keep a workflow internal or make it available to creators. Creator opt-in, schedules, and runtime execution are separate and are not connected yet.</p>
      </div>

      <section className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <Metric label="Available automations" value={String(automations.length)} detail="In the product catalog" icon={Workflow} />
        <Metric label="Available to creators" value={String(availableCount)} detail="Platform release preview" icon={Eye} />
        <Metric label="Admin-only" value={String(adminOnlyCount)} detail="Hidden from creator settings" icon={EyeOff} />
        <Metric label="Approval checkpoints" value={String(approvalCount)} detail="Review before external actions" icon={ShieldCheck} />
      </section>

      <section className="mb-5 rounded-2xl border border-[#e7e2ef] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-sm font-bold text-[#302b4e]">How an automation runs</h2><p className="mt-1 max-w-2xl text-[10px] leading-4 text-[#89839a]">Each trigger starts a predefined workflow. Managers and specialists follow its route; checks can stop it safely, but do not invent a new sequence.</p></div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f5f2fa] px-2.5 py-1.5 text-[9px] font-bold text-[#66558f]"><Workflow size={11} /> Trigger · fixed route · outcome</span>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-5">
          <FlowStep number="01" title="Trigger" text="Event, schedule, or user action" icon={BellRing} />
          <FlowStep number="02" title="Eligibility" text="Opt-in, plan, scope, and limits" icon={ShieldCheck} />
          <FlowStep number="03" title="Fixed route" text="Department manager or direct specialist" icon={Workflow} highlight />
          <FlowStep number="04" title="Wait / act" text="Timer, re-check, and approved tools" icon={Clock3} />
          <FlowStep number="05" title="Outcome" text="Save, notify, request review, or stop" icon={CheckCircle2} />
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-[#e8e4ee] bg-white p-1 shadow-sm">
          <button type="button" onClick={() => { setActiveTab("catalog"); setDetailOpen(false) }} className={`rounded-full px-3 py-2 text-[10px] font-bold transition ${activeTab === "catalog" ? "bg-[#302b4e] text-white" : "text-[#77718f] hover:bg-[#f7f5fa]"}`}>Automation catalog</button>
          <button type="button" onClick={() => { setActiveTab("history"); setDetailOpen(false) }} className={`rounded-full px-3 py-2 text-[10px] font-bold transition ${activeTab === "history" ? "bg-[#302b4e] text-white" : "text-[#77718f] hover:bg-[#f7f5fa]"}`}>Run history <span className="ml-1 text-[9px] opacity-70">sample</span></button>
        </div>
        <span className="text-[9px] font-medium text-[#9690a4]">Admin sets platform availability · creators control their own opt-in</span>
      </div>

      {activeTab === "catalog" ? detailOpen && selected ? <AutomationDetail item={selected} onBack={() => setDetailOpen(false)} onToggle={() => toggleAutomation(selected)} /> : <section className="min-w-0 rounded-2xl border border-[#e7e2ef] bg-white p-3.5 shadow-sm sm:p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <label className="relative min-w-[180px] flex-1"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a39bae]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search automations" className="h-9 w-full rounded-xl border border-[#e9e5ef] bg-[#fcfbfd] pl-8 pr-3 text-[10px] text-[#302b4e] outline-none focus:border-[#aa9bc9]" /></label>
          <label className="relative"><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="h-9 appearance-none rounded-xl border border-[#e9e5ef] bg-white pl-3 pr-8 text-[10px] font-semibold text-[#635d73] outline-none focus:border-[#aa9bc9]"><option>All automations</option>{[...new Set(automations.map((item) => item.category))].map((category) => <option key={category}>{category}</option>)}</select><ChevronDown size={12} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#918aa0]" /></label>
          <label className="relative"><select value={triggerFilter} onChange={(event) => setTriggerFilter(event.target.value as TriggerFilter)} className="h-9 appearance-none rounded-xl border border-[#e9e5ef] bg-white pl-3 pr-8 text-[10px] font-semibold text-[#635d73] outline-none focus:border-[#aa9bc9]">{(["All triggers", "Event-based", "Time-based", "On request"] as TriggerFilter[]).map((trigger) => <option key={trigger}>{trigger}</option>)}</select><ChevronDown size={12} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#918aa0]" /></label>
        </div>
        <div className="mb-3 flex items-center justify-between text-[9px] text-[#9891a5]"><span>{visibleAutomations.length} automations</span><span>Open a card for its trigger, rules, route, and workflow</span></div>
        {visibleAutomations.length ? <div className="grid min-w-0 gap-3 md:grid-cols-2">{visibleAutomations.map((item) => <AutomationCard key={item.id} item={item} onOpen={() => { setSelectedId(item.id); setDetailOpen(true) }} onToggle={() => toggleAutomation(item)} />)}</div> : <div className="rounded-xl border border-dashed border-[#ded8e8] px-5 py-10 text-center text-xs text-[#9690a4]">No automations match this filter.</div>}
      </section> : <RunHistory />}
    </div>
  </main>
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: LucideIcon }) {
  return <article className="min-w-0 rounded-2xl border border-[#e7e2ef] bg-white p-3.5 shadow-sm sm:p-4"><div className="flex items-center justify-between gap-2"><p className="truncate text-[9px] font-bold uppercase tracking-wide text-[#89839a]">{label}</p><Icon size={14} className="shrink-0 text-[#7665aa]" /></div><p className="mt-2 text-2xl font-extrabold leading-none text-[#302b4e]">{value}</p><p className="mt-1.5 text-[9px] leading-4 text-[#9891a5]">{detail}</p></article>
}

function FlowStep({ number, title, text, icon: Icon, highlight = false }: { number: string; title: string; text: string; icon: LucideIcon; highlight?: boolean }) {
  return <div className={`relative min-w-0 rounded-xl border p-3 ${highlight ? "border-[#d6ccea] bg-[#f8f5fc]" : "border-[#eeeaf3] bg-[#fcfbfd]"}`}>
    <div className="flex items-center justify-between gap-2"><span className="text-[8px] font-extrabold tracking-wider text-[#aaa3b4]">{number}</span><Icon size={13} className={highlight ? "text-[#66558f]" : "text-[#9088a0]"} /></div>
    <p className="mt-2 text-[10px] font-extrabold text-[#39334f]">{title}</p><p className="mt-1 text-[9px] leading-4 text-[#89839a]">{text}</p>
  </div>
}

function AutomationCard({ item, onOpen, onToggle }: { item: Automation; onOpen: () => void; onToggle: () => void }) {
  const Icon = item.icon
  const accent = ACCENT_STYLES[item.accent] || ACCENT_STYLES.violet
  return <article className="flex min-w-0 rounded-2xl border border-[#ece8f1] bg-white p-4 transition hover:border-[#d8cfea] hover:shadow-md">
    <button type="button" onClick={onOpen} aria-label={`Open ${item.name} specifications`} className="min-w-0 flex-1 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-[#9b88c3] focus-visible:ring-offset-2">
      <span className="flex min-w-0 items-start gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${accent.icon}`}><Icon size={17} /></span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5"><span className="text-[11px] font-bold text-[#39334f]">{item.name}</span><span className={`rounded-full px-1.5 py-0.5 text-[8px] font-bold ${accent.badge}`}>{item.category}</span></span>
          <span className="mt-1.5 block min-h-[32px] text-[9px] leading-4 text-[#89839a]">{item.description}</span>
        </span>
      </span>
      <span className="mt-3 block rounded-xl bg-[#faf9fc] px-3 py-2.5"><span className="flex items-start gap-2 text-[9px] font-semibold leading-4 text-[#5e5870]"><TriggerIcon kind={item.triggerKind} /><span><span className="mr-1 text-[#9690a4]">Trigger</span>{item.trigger}</span></span><span className="mt-1.5 block pl-[18px] text-[8px] leading-4 text-[#89839a]">{item.cadence}</span><span className="mt-2 flex items-start gap-1.5 border-t border-[#eeebf3] pt-2 text-[8px] font-semibold leading-4 text-[#66558f]"><Workflow size={10} className="mt-0.5 shrink-0" /><span><span className="text-[#9690a4]">Fixed route · </span>{item.routeSummary}</span></span></span>
      <span className="mt-3 flex items-center justify-between gap-2">
        <span className={`rounded-full px-2 py-1 text-[8px] font-bold ${item.state === "Available" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{item.state === "Available" ? "Available to creators" : "Admin only"}</span>
        <span className="inline-flex items-center gap-1 text-[9px] font-bold text-[#66558f]">View specifications <ArrowLeft className="rotate-180" size={12} /></span>
      </span>
    </button>
    <button type="button" onClick={onToggle} aria-label={`${item.state === "Available" ? "Hide" : "Make available"} ${item.name} for creators`} aria-pressed={item.state === "Available"} className={`relative ml-2 mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${item.state === "Available" ? "bg-[#685791]" : "bg-[#d8d3df]"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-all ${item.state === "Available" ? "left-[18px]" : "left-0.5"}`} /></button>
  </article>
}

function TriggerIcon({ kind }: { kind: TriggerKind }) {
  const Icon = kind === "Schedule" ? Clock3 : kind === "Manual" ? UserRound : Zap
  return <Icon size={10} />
}

function AutomationDetail({ item, onBack, onToggle }: { item: Automation; onBack: () => void; onToggle: () => void }) {
  const Icon = item.icon
  const accent = ACCENT_STYLES[item.accent] || ACCENT_STYLES.violet
  const Trigger = item.triggerKind === "Schedule" ? Clock3 : item.triggerKind === "Manual" ? UserRound : Zap
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e7e2ef] bg-white shadow-sm">
    <header className="border-b border-[#f0edf5] p-4 sm:p-5">
      <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 text-[9px] font-bold text-[#716a83] hover:text-[#493d70]"><ArrowLeft size={13} /> Back to automation catalog</button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3"><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${accent.icon}`}><Icon size={18} /></span><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-extrabold text-[#302b4e]">{item.name}</h2><span className={`rounded-full px-2 py-1 text-[8px] font-bold ${item.state === "Available" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{item.state === "Available" ? "Available to creators" : "Admin only"}</span></div><p className="mt-1 text-[10px] leading-4 text-[#89839a]">{item.description}</p></div></div>
        <button type="button" onClick={onToggle} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#e7e2ef] px-3 text-[9px] font-bold text-[#615779] hover:bg-[#faf8fc]">{item.state === "Available" ? <EyeOff size={12} /> : <Eye size={12} />}{item.state === "Available" ? "Keep admin-only" : "Make available"}</button>
      </div>
    </header>
    <div className="grid gap-4 p-4 sm:p-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(240px,.65fr)]">
      <div className="min-w-0 space-y-4">
        <AutomationRoute item={item} />
        <div className="grid gap-3 sm:grid-cols-2"><SpecList title="Rules and eligibility" items={item.conditions} icon={ShieldCheck} /><SpecList title="Actions and outputs" items={item.actions} icon={Icon} /></div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5"><p className="text-[9px] font-bold text-amber-900">Safety / approval rule</p><p className="mt-1 text-[9px] leading-4 text-amber-900/75">{item.guardrail}</p></div>
      </div>
      <aside className="space-y-2.5">
        <PolicyCard label="Trigger" value={item.trigger} icon={Trigger} />
        <PolicyCard label="Cadence" value={item.cadence} icon={Clock3} />
        {item.triggerKind === "Schedule" && <ScheduleControlsPreview item={item} />}
        <PolicyCard label="Who can use it" value={item.access} icon={UserRound} />
        <PolicyCard label="Platform availability" value={item.state === "Available" ? "Available to creators, subject to their opt-in and plan eligibility" : "Admin-only preview; hidden from creator settings"} icon={item.state === "Available" ? Eye : EyeOff} />
        <PolicyCard label="Expected outcome" value={item.result} icon={CheckCircle2} />
        <PolicyCard label="Sample activity" value={`${item.lastRun} · ${item.runs} illustrative runs`} icon={CheckCircle2} />
        <div className="rounded-xl border border-[#e7e2ef] bg-white p-3"><div className="flex items-center gap-1.5 text-[9px] font-bold text-[#514a66]"><ShieldCheck size={12} className="text-[#66558f]" /> Before external actions</div><p className="mt-1.5 text-[9px] leading-4 text-[#817b90]">The workflow must re-check opt-in, permissions, sender access, duplicate events, and applicable usage limits immediately before acting.</p></div>
      </aside>
    </div>
  </section>
}

const ROUTE_STEP_ICONS: Record<RouteStepKind, LucideIcon> = {
  Trigger: BellRing,
  Check: ShieldCheck,
  Manager: Workflow,
  Specialist: Sparkles,
  Wait: Clock3,
  Action: Zap,
  Review: Eye,
  Outcome: CheckCircle2,
}

function AutomationRoute({ item }: { item: Automation }) {
  return <section className="rounded-xl border border-[#e7e2ef] bg-[#faf9fc] p-3.5 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h3 className="flex items-center gap-1.5 text-[10px] font-extrabold text-[#514a66]"><Workflow size={14} className="text-[#66558f]" /> Fixed workflow sequence</h3><p className="mt-1 text-[9px] leading-4 text-[#89839a]">{item.routeSummary}</p></div>
      <span className="shrink-0 rounded-full border border-[#e4ddef] bg-white px-2 py-1 text-[7px] font-bold uppercase tracking-wide text-[#71658d]">Route design</span>
    </div>
    <div className="mt-3 rounded-lg border border-[#e8dff0] bg-white px-3 py-2 text-[8px] leading-4 text-[#817b90]">This is the intended sequence, not a live run. Trigger listeners, timers, AI workers, and product actions are not connected in this preview. Agent names refer to the AI Team catalog.</div>
    <ol className="mt-3 space-y-2.5">
      {item.route.map((step, index) => <RouteStep key={`${item.id}-${index}`} step={step} index={index} isLast={index === item.route.length - 1} />)}
    </ol>
  </section>
}

function RouteStep({ step, index, isLast }: { step: AutomationRouteStep; index: number; isLast: boolean }) {
  const StepIcon = ROUTE_STEP_ICONS[step.kind]
  const agent = step.agentId ? getAITeamAgent(step.agentId) : null
  return <li className="relative flex min-w-0 gap-2.5">
    <div className="relative flex w-6 shrink-0 justify-center">
      {!isLast && <span aria-hidden="true" className="absolute bottom-[-12px] top-6 w-px bg-[#ddd5e9]" />}
      <span className="relative z-[1] grid h-6 w-6 place-items-center rounded-full border border-[#ddd5e9] bg-[#f6f2fa] text-[7px] font-extrabold text-[#66558f]">{String(index + 1).padStart(2, "0")}</span>
    </div>
    <div className="min-w-0 flex-1 rounded-lg border border-[#eeeaf3] bg-white p-2.5 sm:px-3">
      <div className="flex flex-wrap items-center gap-1.5"><span className="inline-flex items-center gap-1 rounded-full bg-[#f7f5fa] px-1.5 py-1 text-[7px] font-extrabold uppercase tracking-wide text-[#827b91]"><StepIcon size={9} />{step.kind}</span><h4 className="min-w-0 flex-1 text-[9px] font-bold text-[#514a66]">{step.title}</h4>{step.planned && <span className="rounded-full bg-amber-50 px-1.5 py-1 text-[7px] font-bold text-amber-800">Not wired</span>}</div>
      <p className="mt-1.5 text-[8px] leading-4 text-[#817b90]">{step.detail}</p>
      {agent && <div className="mt-2 flex min-w-0 items-center gap-2 rounded-lg bg-[#faf9fc] px-2 py-1.5">
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gradient-to-br ${agent.color} text-[7px] font-extrabold text-white`}>{agent.initials}</span>
        <span className="min-w-0"><span className="block truncate text-[8px] font-bold text-[#514a66]">{agent.name}</span><span className="block truncate text-[7px] text-[#9690a4]">{agent.kind} · {agent.department}</span></span>
        <span className="ml-auto shrink-0 text-[7px] font-semibold text-[#a19aaa]">Catalog entry</span>
      </div>}
      {step.branch && <div className="mt-2 flex flex-wrap gap-1.5"><span className="rounded-full border border-emerald-100 bg-emerald-50 px-2 py-1 text-[7px] font-semibold text-emerald-700">{step.branch.continueLabel}</span><span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-[7px] font-semibold text-slate-600">{step.branch.stopLabel}</span></div>}
    </div>
  </li>
}

function ScheduleControlsPreview({ item }: { item: Automation }) {
  const isFollowUp = item.id === "follow-up-draft"
  const options = isFollowUp
    ? ["2 days", "3 days", "4 days", "7 days", "Custom interval"]
    : ["Daily", "Every 3 days", "Weekly", "Every 2 weeks", "Custom interval"]
  const [interval, setInterval] = useState(isFollowUp ? "4 days" : "Weekly")
  const [customEvery, setCustomEvery] = useState("10")
  const [customUnit, setCustomUnit] = useState("days")

  return <section className="rounded-xl border border-[#dcd4ec] bg-[#faf8fd] p-3">
    <div className="flex items-start justify-between gap-2"><div><h3 className="text-[9px] font-extrabold text-[#514a66]">Creator timing controls</h3><p className="mt-0.5 text-[8px] leading-4 text-[#89839a]">The creator can adjust this timing.</p></div><span className="shrink-0 rounded-full bg-white px-2 py-1 text-[7px] font-bold uppercase tracking-wide text-[#817697]">Preview</span></div>
    <label className="mt-3 block text-[8px] font-bold text-[#766f86]">{isFollowUp ? "Wait for a reply" : "Search frequency"}<select value={interval} onChange={(event) => setInterval(event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e7e2ef] bg-white px-2.5 text-[9px] font-semibold text-[#514a66] outline-none focus:border-[#aa9bc9]">{options.map((option) => <option key={option}>{option}</option>)}</select></label>
    {interval === "Custom interval" && <div className="mt-2 grid grid-cols-[.7fr_1fr] gap-2"><label className="text-[8px] font-bold text-[#766f86]">Every<input type="number" min="1" max="90" value={customEvery} onChange={(event) => setCustomEvery(event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e7e2ef] bg-white px-2.5 text-[9px] font-semibold text-[#514a66] outline-none focus:border-[#aa9bc9]" /></label><label className="text-[8px] font-bold text-[#766f86]">Unit<select value={customUnit} onChange={(event) => setCustomUnit(event.target.value)} className="mt-1 h-9 w-full rounded-xl border border-[#e7e2ef] bg-white px-2.5 text-[9px] font-semibold text-[#514a66] outline-none focus:border-[#aa9bc9]"><option>hours</option><option>days</option><option>weeks</option></select></label></div>}
    {!isFollowUp && <div className="mt-2 grid grid-cols-2 gap-2"><label className="text-[8px] font-bold text-[#766f86]">Run time<input type="time" defaultValue="09:00" className="mt-1 h-9 w-full rounded-xl border border-[#e7e2ef] bg-white px-2 text-[9px] font-semibold text-[#514a66] outline-none focus:border-[#aa9bc9]" /></label><div className="text-[8px] font-bold text-[#766f86]">Timezone<span className="mt-1 flex h-9 items-center rounded-xl border border-[#e7e2ef] bg-white px-2 text-[8px] font-semibold text-[#514a66]">Creator local time</span></div></div>}
    <p className="mt-2 text-[8px] leading-4 text-[#9992a7]">Illustrative controls only. The schedule is not saved or executed.</p>
  </section>
}

function SpecList({ title, items, icon: Icon }: { title: string; items: string[]; icon: LucideIcon }) {
  return <section className="rounded-xl border border-[#eeeaf3] bg-white p-3.5"><h3 className="flex items-center gap-1.5 text-[9px] font-extrabold text-[#514a66]"><Icon size={12} className="text-[#7665aa]" />{title}</h3><ul className="mt-2 space-y-1.5">{items.map((item) => <li key={item} className="flex gap-2 text-[9px] leading-4 text-[#817b90]"><span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-[#9a8bb8]" />{item}</li>)}</ul></section>
}

function PolicyCard({ label, value, icon: Icon }: { label: string; value: string; icon: LucideIcon }) {
  return <div className="rounded-xl border border-[#eeeaf3] bg-white p-3"><div className="flex items-center gap-1.5 text-[8px] font-bold uppercase tracking-wide text-[#9690a4]"><Icon size={11} /> {label}</div><p className="mt-1.5 text-[9px] font-semibold leading-4 text-[#514a66]">{value}</p></div>
}

function RunHistory() {
  return <section className="overflow-hidden rounded-2xl border border-[#e7e2ef] bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0edf5] px-4 py-3.5"><div><h2 className="text-sm font-bold text-[#302b4e]">Automation run history</h2><p className="mt-1 text-[10px] text-[#89839a]">Sample traces showing the trigger, outcome, and review state.</p></div><span className="rounded-full bg-amber-50 px-2 py-1 text-[8px] font-bold text-amber-800">Illustrative data</span></div>
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left"><thead><tr className="bg-[#faf9fc] text-[8px] font-bold uppercase tracking-wide text-[#9891a5]"><th className="px-4 py-3">Time</th><th className="px-4 py-3">Automation</th><th className="px-4 py-3">Trigger</th><th className="px-4 py-3">Result</th><th className="px-4 py-3">Status</th></tr></thead><tbody className="divide-y divide-[#f2eff6]">{SAMPLE_RUNS.map((run) => <tr key={`${run.time}-${run.name}`} className="text-[9px] text-[#625c72]"><td className="whitespace-nowrap px-4 py-3">{run.time}</td><td className="px-4 py-3"><p className="font-bold text-[#413a55]">{run.name}</p><p className="mt-0.5 text-[8px] text-[#9a94a8]">{run.user}</p></td><td className="px-4 py-3">{run.trigger}</td><td className="px-4 py-3">{run.result}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[8px] font-bold ${run.status === "Completed" ? "bg-emerald-50 text-emerald-700" : run.status === "Needs review" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{run.status}</span></td></tr>)}</tbody></table></div>
    <p className="border-t border-[#f0edf5] px-4 py-3 text-[9px] text-[#9891a5]">Run details will include the exact event, eligibility checks, tool calls, approval, and final outcome once runtime logging is connected.</p>
  </section>
}
