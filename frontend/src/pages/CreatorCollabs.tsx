import { useCallback, useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Activity, ArrowUpRight, CalendarClock, Check, ChevronDown, CircleAlert, Clock3, Inbox, LoaderCircle, MessageCircle, Pause, Play, RefreshCw, ShieldCheck, Sparkles } from "lucide-react"
import BrandLoadingLogo from "../components/BrandLoadingLogo"
import {
  API_ORIGIN,
  fetchCurrentUser,
  updateCreatorManagerPresencePreference,
  getCreatorManagerSettings,
  listCreatorManagerAssignmentRuns,
  listCreatorManagerAssignments,
  updateCreatorManagerAssignment,
  updateCreatorManagerSettings,
  type AiTeamAssignment,
  type AiTeamAssignmentRun,
  type AiTeamSettings,
} from "../lib/api"

type CollabsActivityEvent = {
  id: string
  executionId: string
  conversationId: string | null
  assignmentId: string | null
  sequence: number
  eventType: "run_started" | "step" | "run_finished" | "entity_changed"
  collabId: string | null
  collabName: string | null
  collabRole: "LEAD" | "MANAGER" | "SPECIALIST" | null
  stepKind: string | null
  toolName: string | null
  stepStatus: "succeeded" | "failed" | "skipped" | "blocked" | null
  executionStatus: string
  entityType?: "inbox_conversation" | null
  entityId?: string | null
  changeType?: "categorized" | "uncategorized" | null
  entityLabel?: string | null
  createdAt: string
}

type ManagerAccessUser = {
  role?: string
  plan?: string
  planExpiresAt?: string | null
  stripe?: {
    cancelAtPeriodEnd?: boolean
    currentPeriodEnd?: string | null
  } | null
}

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message.trim()) {
    return error.message
  }
  return fallback
}

function isManagerAccessDenied(error: unknown) {
  if (!error || typeof error !== "object") return false
  const value = error as { status?: unknown; code?: unknown }
  return value.status === 403 || value.code === "ai_max_plan_required" || value.code === "automatic_inbox_workflows_creator_only"
}

const COLLAB_CHAT_SCOPES = [
  { id: "creator-writing-manager", name: "Lia", title: "Brand outreach", description: "Find brands, prepare pitches, and use the existing send checks." },
  { id: "brand-intelligence-manager", name: "Clara", title: "Brand research", description: "Search the brand directory and review brand information. No outreach is sent here." },
  { id: "follow-up-operations-manager", name: "Renan", title: "Follow-ups", description: "Find eligible threads and prepare follow-up replies for review." },
  { id: "inbox-classifier", name: "Bia", title: "Inbox organization", description: "Search, read, and categorize inbox conversations. No send or delete actions." },
] as const

const WORKFLOW_DETAILS: Record<string, { description: string; impact: string; intervalOptions: number[] }> = {
  "max-inbox-auto-index": {
    description: "Reads small batches of inbox messages and saves reusable search metadata for your account.",
    impact: "Read-only. It does not send or change email.",
    intervalOptions: [],
  },
  "inbox-auto-categorize": {
    description: "Checks uncategorized conversations, then applies a matching category when one is available.",
    impact: "Requires inbox reading and category editing permission.",
    intervalOptions: [1, 6, 12, 24],
  },
  "inbox-digest": {
    description: "Summarizes new inbound conversations in your private Manager chat.",
    impact: "Read-only. A scheduled check with no new messages creates no execution log.",
    intervalOptions: [24, 168],
  },
  "inbound-triage": {
    description: "Reviews newly received conversations and flags items that need your decision.",
    impact: "Incoming messages that involve a deal, deliverable, deadline, link, or attachment are left for you to review.",
    intervalOptions: [],
  },
  "auto-reply": {
    description: "Can send only the narrow, pre-authorized acknowledgement for eligible no-obligation gifted product offers.",
    impact: "Requires inbox review and reply permissions. Any terms, content obligations, or uncertainty stay with you.",
    intervalOptions: [],
  },
}

function formatWhen(value: string | null, timezone = "UTC") {
  if (!value) return "Not scheduled"
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return "Not scheduled"
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(date)
  } catch {
    return date.toLocaleString()
  }
}

function formatInterval(hours: number | null) {
  if (!hours) return "Event triggered"
  if (hours === 1) return "Every hour"
  if (hours < 24) return `Every ${hours} hours`
  if (hours === 24) return "Daily"
  if (hours === 168) return "Weekly"
  return `Every ${hours} hours`
}

function formatDuration(milliseconds: number) {
  if (milliseconds < 1000) return `${milliseconds} ms`
  return `${(milliseconds / 1000).toFixed(1)} s`
}

function statusLabel(status: AiTeamAssignmentRun["status"]) {
  return status.replaceAll("_", " ")
}

function statusColor(status: AiTeamAssignmentRun["status"]) {
  if (status === "succeeded") return "border-emerald-200 bg-emerald-50 text-emerald-700"
  if (status === "running") return "border-sky-200 bg-sky-50 text-sky-700"
  if (status === "failed" || status === "blocked") return "border-rose-200 bg-rose-50 text-rose-700"
  return "border-[#e9e5ef] bg-[#f8f6fb] text-[#77718f]"
}

function collabPalette(palette?: string) {
  if (palette === "teal") return "from-[#62c7ba] to-[#328f8b]"
  if (palette === "amber") return "from-[#f7bd4a] to-[#e47a37]"
  if (palette === "rose") return "from-[#e16aa7] to-[#a94a9f]"
  return "from-[#7968c1] to-[#51458f]"
}

export default function CreatorCollabs() {
  const [settings, setSettings] = useState<AiTeamSettings | null>(null)
  const [assignments, setAssignments] = useState<AiTeamAssignment[]>([])
  const [platformEnabled, setPlatformEnabled] = useState(true)
  const [presenceEnabled, setPresenceEnabled] = useState(true)
  const [unreadReviewAlerts, setUnreadReviewAlerts] = useState<{ conversationId: string | null; count: number }>({ conversationId: null, count: 0 })
  const [activityEvents, setActivityEvents] = useState<CollabsActivityEvent[]>([])
  const [activityConnection, setActivityConnection] = useState<"connecting" | "live" | "reconnecting">("connecting")
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState("")
  const [accessDenied, setAccessDenied] = useState(false)
  const [savingMaster, setSavingMaster] = useState(false)
  const [savingPresence, setSavingPresence] = useState(false)
  const [savingAssignmentId, setSavingAssignmentId] = useState<string | null>(null)
  const [expandedRuns, setExpandedRuns] = useState<string[]>([])
  const [runsByAssignment, setRunsByAssignment] = useState<Record<string, AiTeamAssignmentRun[]>>({})
  const [loadingRunsId, setLoadingRunsId] = useState<string | null>(null)

  const refresh = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true)
    else setLoading(true)
    setError("")
    setAccessDenied(false)
    try {
      const user = await fetchCurrentUser({ globalLoading: false, timeoutMs: 12_000 }) as ManagerAccessUser | null
      if (!user || user.role !== "Creator" || String(user.plan || "").toLowerCase() !== "max") {
        setAccessDenied(true)
        return
      }
      const expiresAt = user.planExpiresAt ? new Date(user.planExpiresAt).getTime() : null
      const periodEnd = user.stripe?.cancelAtPeriodEnd === true && user.stripe?.currentPeriodEnd
        ? new Date(user.stripe.currentPeriodEnd).getTime()
        : null
      if ((expiresAt != null && (!Number.isFinite(expiresAt) || expiresAt <= Date.now()))
        || (periodEnd != null && (!Number.isFinite(periodEnd) || periodEnd <= Date.now()))) {
        setAccessDenied(true)
        return
      }
      const [settingsResult, assignmentResult] = await Promise.all([
        getCreatorManagerSettings(),
        listCreatorManagerAssignments(),
      ])
      setSettings(settingsResult.settings)
      setPresenceEnabled(settingsResult.settings.collabsPresenceEnabled !== false)
      setAssignments(assignmentResult.assignments)
      setPlatformEnabled(assignmentResult.platformEnabled)
      setUnreadReviewAlerts(assignmentResult.unreadReviewAlerts)
    } catch (cause: unknown) {
      if (isManagerAccessDenied(cause)) {
        setAccessDenied(true)
      } else {
        setError(errorMessage(cause, "Could not load your Collabs workspace."))
      }
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  useEffect(() => {
    if (loading || accessDenied) return
    const stream = new EventSource(`${API_ORIGIN}/ai-team/manager/activity`, { withCredentials: true })
    stream.onopen = () => setActivityConnection("live")
    stream.onerror = () => setActivityConnection("reconnecting")
    stream.onmessage = (message) => {
      try {
        const event = JSON.parse(message.data) as CollabsActivityEvent
        setActivityEvents((current) => [event, ...current.filter((item) => item.id !== event.id)].slice(0, 40))
        if (event.assignmentId && (event.eventType === "run_started" || event.eventType === "step")) {
          setAssignments((current) => current.map((assignment) => assignment.id === event.assignmentId
            ? { ...assignment, lastRunAt: event.createdAt, lastExecutionId: event.executionId }
            : assignment))
        }
      } catch {
        // Ignore a malformed event and allow EventSource to continue.
      }
    }
    return () => stream.close()
  }, [loading, accessDenied])

  const sortedAssignments = useMemo(() => [...assignments].sort((left, right) => {
    const order = ["inbox-auto-categorize", "inbound-triage", "max-inbox-auto-index", "inbox-digest", "auto-reply"]
    return order.indexOf(left.automationId) - order.indexOf(right.automationId)
  }), [assignments])

  async function toggleMaster() {
    if (!settings || savingMaster) return
    const next = !settings.automationsEnabled
    setSavingMaster(true)
    setError("")
    try {
      const result = await updateCreatorManagerSettings({ automationsEnabled: next })
      setSettings(result.settings)
      const current = await listCreatorManagerAssignments()
      setAssignments(current.assignments)
      setPlatformEnabled(current.platformEnabled)
      setUnreadReviewAlerts(current.unreadReviewAlerts)
    } catch (cause: unknown) {
      setError(errorMessage(cause, "Could not update the automation pause."))
    } finally {
      setSavingMaster(false)
    }
  }

  async function togglePresence() {
    if (savingPresence || !settings) return
    setSavingPresence(true)
    setError("")
    try {
      const result = await updateCreatorManagerPresencePreference(!presenceEnabled)
      setPresenceEnabled(result.collabsPresenceEnabled)
    } catch (cause: unknown) {
      setError(errorMessage(cause, "Could not update the Inbox presence setting."))
    } finally {
      setSavingPresence(false)
    }
  }

  async function updateAssignment(assignment: AiTeamAssignment, patch: { status?: "active" | "paused"; intervalHours?: number }) {
    if (savingAssignmentId) return
    setSavingAssignmentId(assignment.id)
    setError("")
    try {
      const result = await updateCreatorManagerAssignment(assignment.id, {
        status: patch.status || assignment.status,
        ...(patch.intervalHours !== undefined ? { intervalHours: patch.intervalHours } : {}),
      })
      setAssignments(result.assignments)
    } catch (cause: unknown) {
      setError(errorMessage(cause, "Could not update this workflow."))
    } finally {
      setSavingAssignmentId(null)
    }
  }

  async function toggleRuns(assignment: AiTeamAssignment) {
    const expanded = expandedRuns.includes(assignment.id)
    if (expanded) {
      setExpandedRuns((current) => current.filter((id) => id !== assignment.id))
      return
    }
    setExpandedRuns((current) => [...current, assignment.id])
    if (runsByAssignment[assignment.id]) return
    setLoadingRunsId(assignment.id)
    try {
      const result = await listCreatorManagerAssignmentRuns(assignment.id, 8)
      setRunsByAssignment((current) => ({ ...current, [assignment.id]: result.runs }))
    } catch (cause: unknown) {
      setError(errorMessage(cause, "Could not load workflow history."))
    } finally {
      setLoadingRunsId(null)
    }
  }

  if (loading) return <main role="status" aria-label="Loading Collabs workspace" className="flex min-h-full items-center justify-center bg-[#fbfaff]"><BrandLoadingLogo className="h-14 w-14" /></main>

  if (accessDenied) return <main className="min-h-full bg-[#fbfaff] px-4 py-10 sm:px-7"><section className="mx-auto max-w-2xl rounded-[28px] border border-[#e8e2f0] bg-white p-6 text-center shadow-sm sm:p-10"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#f2edfb] text-[#5e51a8]"><Sparkles size={25} /></span><h1 className="mt-4 text-xl font-extrabold text-[#2f2b54]">Collabs is part of Creator Max</h1><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[#77718f]">Upgrade to Max to configure account-scoped inbox workflows, review their history, and pause them whenever you need.</p><div className="mt-5 flex flex-wrap justify-center gap-2"><Link to="/plans" className="inline-flex h-10 items-center gap-2 rounded-full gradient-brand px-5 text-xs font-bold text-white">Explore plans <ArrowUpRight size={14} /></Link><Link to="/HomeCreator" className="inline-flex h-10 items-center rounded-full border border-[#e5dfed] px-5 text-xs font-bold text-[#5e51a8]">Back to home</Link></div></section></main>

  return <main className="min-h-full bg-[#fbfaff] px-3 pb-8 pt-4 text-[#2f2b54] sm:px-6 sm:pt-6 lg:px-8">
    <div className="mx-auto w-full max-w-[1440px]">
      <header className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0"><div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.16em] text-[#8679aa]"><Sparkles size={13} /> Creator Max workspace</div><h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Your Collabs</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-[#77718f]">Configure the inbox workflows your account has enabled. Each run stays tied to your account and its permissions.</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" onClick={() => window.dispatchEvent(new Event("wecollably:open-manager-chat"))} className="inline-flex h-10 w-fit items-center gap-2 rounded-full gradient-brand px-4 text-xs font-bold text-white transition hover:opacity-90"><MessageCircle size={14} /> Open Manager chat</button><button type="button" onClick={() => void refresh(true)} disabled={refreshing} className="inline-flex h-10 w-fit items-center gap-2 rounded-full border border-[#e4ddef] bg-white px-4 text-xs font-bold text-[#5e51a8] transition hover:bg-[#f8f5fc] disabled:opacity-60"><RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Refresh</button></div>
      </header>

      {error && <div role="alert" className="mb-4 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-5 text-rose-700"><CircleAlert size={15} className="mt-0.5 shrink-0" />{error}</div>}

      <section className="mb-5 rounded-[24px] border border-[#e7e1ef] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3"><span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${settings?.automationsEnabled && platformEnabled ? "bg-gradient-to-br from-[#f2c14b] via-[#e64f9c] to-[#6952b4] text-white" : "bg-[#f0edf5] text-[#918aa1]"}`}><Pause size={19} /></span><div className="min-w-0"><h2 className="text-sm font-extrabold">Pause all workflows</h2><p className="mt-1 max-w-3xl text-xs leading-5 text-[#77718f]">This stops new scheduled and event-triggered inbox work for your account. It does not close Manager chat or change its settings. A task already in progress may finish.</p></div></div>
          <button type="button" role="switch" aria-checked={settings?.automationsEnabled === true} aria-label="Enable all Collabs workflows" onClick={() => void toggleMaster()} disabled={savingMaster || !settings} className={`relative inline-flex h-8 w-[58px] shrink-0 items-center rounded-full p-1 transition ${settings?.automationsEnabled ? "bg-[#5e51a8]" : "bg-[#d4d0dc]"} disabled:cursor-wait disabled:opacity-60`}><span className={`grid h-6 w-6 place-items-center rounded-full bg-white text-[#5e51a8] shadow-sm transition-transform ${settings?.automationsEnabled ? "translate-x-[26px]" : "translate-x-0"}`}>{savingMaster ? <LoaderCircle size={13} className="animate-spin" /> : settings?.automationsEnabled ? <Play size={12} fill="currentColor" /> : <Pause size={12} />}</span></button>
        </div>
        {!platformEnabled && <p role="status" className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">The platform has temporarily paused background workflows. Your settings are saved and will take effect when they are re-enabled.</p>}
        <div className="mt-4 flex flex-col gap-3 border-t border-[#eee9f4] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0"><h3 className="text-xs font-extrabold">Show Collabs presence in Inbox</h3><p className="mt-1 max-w-3xl text-[11px] leading-5 text-[#77718f]">Show a temporary visual cue when a Collab changes an inbox category. This does not pause or change the workflow itself.</p></div>
          <button type="button" role="switch" aria-checked={presenceEnabled} aria-label="Show Collabs presence indicators in Inbox" onClick={() => void togglePresence()} disabled={savingPresence || !settings} className={`relative inline-flex h-8 w-[58px] shrink-0 items-center rounded-full p-1 transition ${presenceEnabled ? "bg-[#5e51a8]" : "bg-[#d4d0dc]"} disabled:cursor-wait disabled:opacity-60`}><span className={`grid h-6 w-6 place-items-center rounded-full bg-white text-[#5e51a8] shadow-sm transition-transform ${presenceEnabled ? "translate-x-[26px]" : "translate-x-0"}`}>{savingPresence ? <LoaderCircle size={13} className="animate-spin" /> : presenceEnabled ? <Check size={12} /> : <Pause size={12} />}</span></button>
        </div>
      </section>

      <section className="mb-5 flex flex-col gap-3 rounded-[20px] border border-[#e7e1ef] bg-white px-4 py-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${unreadReviewAlerts.count ? "bg-[#f4eafb] text-[#ab3d9f]" : "bg-[#f3f1f7] text-[#827a94]"}`}><MessageCircle size={16} /></span>
          <div className="min-w-0"><h2 className="text-xs font-extrabold">Inbox review alerts</h2><p className="mt-0.5 text-[11px] leading-5 text-[#77718f]">{unreadReviewAlerts.count ? `${unreadReviewAlerts.count} unread alert${unreadReviewAlerts.count === 1 ? "" : "s"} from messages the Manager left for your review.` : "No unread alerts. Messages that need a decision stay in your private Manager chat."}</p></div>
        </div>
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail: { conversationId: unreadReviewAlerts.conversationId } }))} className="inline-flex h-9 shrink-0 items-center justify-center gap-2 self-start rounded-full border border-[#e3dced] px-3.5 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#f8f5fc] sm:self-center"><MessageCircle size={13} /> Open review chat <ArrowUpRight size={12} /></button>
      </section>

      <section aria-live="polite" aria-relevant="additions text" className="mb-6 rounded-[22px] border border-[#e7e1ef] bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div><h2 className="text-sm font-extrabold">Live Collabs activity</h2><p className="mt-0.5 text-[11px] text-[#89839a]">Persisted workflow and Manager events from this account.</p></div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#e6e0ee] bg-[#fbfaff] px-2.5 py-1 text-[9px] font-bold text-[#77718f]"><span className={`h-1.5 w-1.5 rounded-full ${activityConnection === "live" ? "bg-emerald-500" : "bg-amber-500"} ${activityConnection === "live" ? "motion-safe:animate-pulse" : ""}`} />{activityConnection === "live" ? "Live" : activityConnection === "reconnecting" ? "Reconnecting" : "Connecting"}</span>
        </div>
        {activityEvents.length ? <ol className="space-y-1.5">
          {activityEvents.slice(0, 8).map((event) => {
            const isEntityChange = event.eventType === "entity_changed"
            const isRunning = event.eventType === "run_started" || (event.eventType === "step" && event.executionStatus === "running")
            const title = event.eventType === "run_started"
              ? "A Collabs run started"
              : event.eventType === "run_finished"
                ? `Run ${event.executionStatus.replaceAll("_", " ")}`
                : isEntityChange
                  ? event.changeType === "categorized"
                    ? `Inbox conversation categorized${event.entityLabel ? ` · ${event.entityLabel}` : ""}`
                    : "Inbox category removed"
                : `${event.collabName || "Collab"}${event.toolName ? ` · ${event.toolName.replaceAll("_", " ")}` : event.collabRole ? ` · ${event.collabRole.toLowerCase()}` : ""} ${event.stepStatus || "updated"}`
            return <li key={event.id} className="flex min-w-0 items-center gap-2.5 rounded-xl bg-[#fbfaff] px-3 py-2">
              <span className={`h-2 w-2 shrink-0 rounded-full ${event.executionStatus === "failed" || event.stepStatus === "failed" ? "bg-rose-500" : event.eventType === "run_finished" ? "bg-emerald-500" : isEntityChange ? "bg-teal-500" : "bg-[#8c6ac1]"} ${isRunning ? "motion-safe:animate-pulse" : ""}`} />
              <span className="min-w-0 flex-1 truncate text-[10px] font-semibold text-[#5c5474]">{title}</span>
              <time className="shrink-0 text-[9px] text-[#9690a4]">{formatWhen(event.createdAt)}</time>
            </li>
          })}
        </ol> : <p className="rounded-xl bg-[#fbfaff] px-3 py-3 text-[10px] leading-5 text-[#89839a]">{activityConnection === "live" ? "No Collabs activity has been recorded for this account yet." : "Connecting to account-scoped activity…"}</p>}
      </section>

      <section className="mb-6 rounded-[24px] border border-[#e7e1ef] bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex items-end justify-between gap-3"><div><h2 className="text-sm font-extrabold">Focused Collab chats</h2><p className="mt-1 text-[11px] leading-5 text-[#89839a]">Each chat keeps its own history and is limited by server-side action rules. Use the main Manager chat for requests across other areas.</p></div><span className="shrink-0 rounded-full bg-[#f5f1fa] px-2.5 py-1 text-[9px] font-bold text-[#6b5a99]">One thread per Collab</span></div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {COLLAB_CHAT_SCOPES.map((scope) => <button key={scope.id} type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail: { collabId: scope.id } }))} className="group min-w-0 rounded-2xl border border-[#eee9f4] bg-[#fcfbfe] p-3 text-left transition hover:border-[#d8cce8] hover:bg-[#f8f5fc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]">
            <span className="flex items-center justify-between gap-2"><span className="text-xs font-extrabold text-[#4e4570]">{scope.name} · {scope.title}</span><MessageCircle size={14} className="shrink-0 text-[#7764ae] transition group-hover:translate-x-0.5" /></span>
            <span className="mt-1 block text-[10px] leading-5 text-[#77718f]">{scope.description}</span>
            <span className="mt-2 inline-flex text-[9px] font-bold text-[#66558f]">Open focused chat <ArrowUpRight size={11} className="ml-1" /></span>
          </button>)}
        </div>
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-extrabold">Workflow assignments</h2><p className="mt-0.5 text-xs text-[#89839a]">The Manager chat and these recurring workflows have separate controls.</p></div><span className="inline-flex items-center gap-1.5 rounded-full border border-[#e6e0ee] bg-white px-3 py-1.5 text-[10px] font-bold text-[#77718f]"><ShieldCheck size={12} /> Account scoped</span></div>

      {sortedAssignments.length === 0 ? <section className="rounded-[24px] border border-dashed border-[#dcd5e8] bg-white px-5 py-12 text-center"><Inbox size={24} className="mx-auto text-[#9a90b2]" /><h3 className="mt-3 text-sm font-bold">No workflow assignments yet</h3><p className="mt-1 text-xs text-[#89839a]">Available workflows appear here when their account permissions are configured.</p></section> : <div className="grid gap-3 xl:grid-cols-2">
        {sortedAssignments.map((assignment) => {
          const details = WORKFLOW_DETAILS[assignment.automationId] || { description: "Account-scoped Collabs workflow.", impact: "The server checks plan, ownership, and permission before each run.", intervalOptions: [] }
          const identity = assignment.collabIdentity
          const runsOpen = expandedRuns.includes(assignment.id)
          const isSaving = savingAssignmentId === assignment.id
          const isActive = assignment.status === "active"
          const canPauseOrResume = settings?.automationsEnabled === true && platformEnabled
          return <article key={assignment.id} className="min-w-0 overflow-hidden rounded-[24px] border border-[#e7e1ef] bg-white shadow-sm">
            <div className="p-4 sm:p-5">
              <div className="flex min-w-0 items-start gap-3">
                <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br ${collabPalette(identity?.avatar.palette)} text-xs font-extrabold text-white shadow-sm`} aria-hidden="true">{identity?.avatar.initials || "WC"}</span>
                <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-extrabold">{assignment.title}</h3><span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold capitalize ${isActive && settings?.automationsEnabled && platformEnabled ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-[#e9e5ef] bg-[#f8f6fb] text-[#77718f]"}`}>{isActive && settings?.automationsEnabled && platformEnabled ? "active" : "paused"}</span></div><p className="mt-1 truncate text-[11px] font-semibold text-[#66558f]">{identity ? `${identity.name} — ${identity.role.toLowerCase()} · ${identity.specialty}` : assignment.collabId}</p></div>
                <button type="button" role="switch" aria-checked={isActive} aria-label={`${isActive ? "Pause" : "Resume"} ${assignment.title}`} onClick={() => void updateAssignment(assignment, { status: isActive ? "paused" : "active" })} disabled={isSaving || !canPauseOrResume} className={`relative inline-flex h-7 w-[50px] shrink-0 items-center rounded-full p-1 transition ${isActive ? "bg-[#5e51a8]" : "bg-[#d4d0dc]"} disabled:cursor-not-allowed disabled:opacity-50`}><span className={`grid h-5 w-5 place-items-center rounded-full bg-white text-[#5e51a8] shadow-sm transition-transform ${isActive ? "translate-x-[22px]" : "translate-x-0"}`}>{isSaving ? <LoaderCircle size={12} className="animate-spin" /> : isActive ? <Check size={12} /> : <Pause size={11} />}</span></button>
              </div>
              <p className="mt-4 text-xs leading-5 text-[#6f6980]">{details.description}</p>
              <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-5 text-[#8a839a]"><ShieldCheck size={12} className="mt-0.5 shrink-0" />{details.impact}</p>

              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div className="min-w-0 rounded-xl bg-[#f8f6fb] px-3 py-2.5"><span className="flex items-center gap-1 text-[8px] font-extrabold uppercase tracking-wide text-[#9a93a8]"><Activity size={10} /> Trigger</span><span className="mt-1 block truncate text-[10px] font-bold capitalize text-[#514786]">{assignment.trigger}</span></div>
                <div className="min-w-0 rounded-xl bg-[#f8f6fb] px-3 py-2.5"><span className="flex items-center gap-1 text-[8px] font-extrabold uppercase tracking-wide text-[#9a93a8]"><Clock3 size={10} /> Schedule</span>{details.intervalOptions.length ? <select aria-label={`${assignment.title} interval`} value={assignment.intervalHours || details.intervalOptions[0]} onChange={(event) => void updateAssignment(assignment, { intervalHours: Number(event.target.value) })} disabled={isSaving} className="mt-1 block w-full truncate bg-transparent text-[10px] font-bold text-[#514786] outline-none disabled:opacity-50">{details.intervalOptions.map((hours) => <option key={hours} value={hours}>{formatInterval(hours)}</option>)}</select> : <span className="mt-1 block truncate text-[10px] font-bold text-[#514786]">{formatInterval(assignment.intervalHours)}</span>}</div>
                <div className="col-span-2 min-w-0 rounded-xl bg-[#f8f6fb] px-3 py-2.5 sm:col-span-1"><span className="flex items-center gap-1 text-[8px] font-extrabold uppercase tracking-wide text-[#9a93a8]"><CalendarClock size={10} /> Next run</span><span className="mt-1 block truncate text-[10px] font-bold text-[#514786]">{formatWhen(assignment.nextRunAt, assignment.timezone)}</span></div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0edf5] pt-3"><span className="text-[9px] text-[#9690a4]">Last run: {formatWhen(assignment.lastRunAt, assignment.timezone)}</span><button type="button" onClick={() => void toggleRuns(assignment)} aria-expanded={runsOpen} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10px] font-bold text-[#66558f] transition hover:bg-[#f7f4fb]">{loadingRunsId === assignment.id ? <LoaderCircle size={12} className="animate-spin" /> : <Activity size={12} />}{runsOpen ? "Hide recent runs" : "Recent runs"}<ChevronDown size={12} className={`transition-transform ${runsOpen ? "rotate-180" : ""}`} /></button></div>

              {runsOpen && <div className="mt-3 border-t border-[#f0edf5] pt-3">
                {loadingRunsId === assignment.id ? <p role="status" className="py-4 text-center text-[10px] text-[#89839a]">Loading account history…</p> : (runsByAssignment[assignment.id] || []).length ? <ol className="space-y-2">{runsByAssignment[assignment.id].map((run) => <li key={run.id} className="rounded-xl border border-[#eeeaf4] bg-[#fcfbfe] px-3 py-2.5"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] font-bold text-[#514786]">{formatWhen(run.startedAt, assignment.timezone)}</span><span className={`rounded-full border px-2 py-0.5 text-[8px] font-bold capitalize ${statusColor(run.status)}`}>{statusLabel(run.status)}</span></div><p className="mt-1 text-[10px] leading-5 text-[#77718f]">{run.resultSummary || (run.errorCode ? `Workflow ended with ${run.errorCode}.` : "No summary was recorded for this run.")}</p><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[8px] font-semibold text-[#9690a4]"><span>{formatDuration(run.durationMs)}</span><span>{(run.inputTokens + run.outputTokens).toLocaleString()} tokens</span>{run.estimatedCostUsd != null && <span>${run.estimatedCostUsd.toFixed(5)} estimated</span>}</div></li>)}</ol> : <p className="rounded-xl bg-[#f8f6fb] px-3 py-4 text-center text-[10px] leading-5 text-[#89839a]">There are no recorded runs for this workflow yet.</p>}
              </div>}
            </div>
          </article>
        })}
      </div>}

      <p className="mt-5 text-[10px] leading-5 text-[#9690a4]">Only persisted execution records are shown here. The list is scoped to your own account; Manager chat history and conversations remain separate.</p>
    </div>
  </main>
}
