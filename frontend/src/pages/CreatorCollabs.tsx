import { useCallback, useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Activity, ArrowUpRight, CalendarClock, Check, ChevronDown, CircleAlert, Clock3, Inbox, LoaderCircle, MessageCircle, Pause, Play, RefreshCw, Search, Settings2, ShieldCheck, Sparkles, X } from "lucide-react"
import BrandLoadingLogo from "../components/BrandLoadingLogo"
import CollabMascot from "../components/CollabMascot"
import Portal from "../components/Portal"
import { aiAgentDisplayName } from "../lib/aiAgentDisplay"
import {
  API_ORIGIN,
  fetchCurrentUser,
  updateCreatorManagerPresencePreference,
  getCreatorManagerSettings,
  listCreatorManagerCollabs,
  listCreatorManagerAssignmentRuns,
  listCreatorManagerAssignments,
  updateCreatorManagerAssignment,
  updateCreatorManagerSettings,
  listBrandTags,
  type AiTeamAssignment,
  type AiTeamAssignmentRun,
  type AiTeamCreatorManager,
  type AiTeamCollabIdentity,
  type AiTeamCreatorSpecialist,
  type AiTeamSettings,
} from "../lib/api"

type CollabsActivityEvent = {
  executionId: string
  assignmentId: string | null
  eventType: "run_started" | "step" | "run_finished" | "entity_changed"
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

type CreatorCollabDetail = {
  kind: "manager" | "specialist"
  collabId: string | null
  identity: AiTeamCollabIdentity
  description: string
  collaborators?: Array<{ agentId: string; identity: AiTeamCollabIdentity }>
}

function CollabAvatarStack({ items }: { items: Array<{ agentId: string; name: string }> }) {
  return <span className="flex shrink-0 items-center">
    {items.slice(0, 3).map((item, index) => <span key={item.agentId} title={item.name} style={{ zIndex: index + 1 }} className="-ml-3.5 grid h-8 w-8 shrink-0 place-items-center first:ml-0">
      <span style={index > 0 ? { filter: "drop-shadow(2.5px 0 0 #f8f5fc) drop-shadow(-2.5px 0 0 #f8f5fc) drop-shadow(0 2.5px 0 #f8f5fc) drop-shadow(0 -2.5px 0 #f8f5fc)" } : undefined}>
        <CollabMascot collabKey={item.agentId} name={item.name} size={29} />
      </span>
    </span>)}
  </span>
}

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string" && error.message.trim()) {
    return error.message
  }
  return fallback
}

type WorkflowActivationNotice = { assignmentId: string; message: string; action: "collabs" | "hub" | "workflow" | null; actionLabel?: string }

function workflowActivationRequirement(assignment: AiTeamAssignment, settings: AiTeamSettings | null, platformEnabled: boolean): WorkflowActivationNotice | null {
  if (!platformEnabled) return { assignmentId: assignment.id, message: "Workflows are temporarily paused by the WeCollab team.", action: null }
  if (!settings?.automationsEnabled) return { assignmentId: assignment.id, message: "Turn on All workflows in Collabs settings first.", action: "collabs", actionLabel: "Open Collabs settings" }
  if (["inbox-auto-categorize", "inbox-reply", "brand-opportunity", "outreach-followup"].includes(assignment.automationId)) {
    if (!settings.inboxReadEnabled || !settings.maxInboxDataEligibleSince) return { assignmentId: assignment.id, message: "Allow Hub to read inbox messages for your current Max period in Hub Settings.", action: "hub", actionLabel: "Open Hub settings" }
    if (assignment.automationId === "inbox-auto-categorize" && !settings.inboxCategoryWriteEnabled) return { assignmentId: assignment.id, message: "This workflow needs permission to apply email categories.", action: "workflow", actionLabel: "Configure workflow" }
  }
  if (assignment.automationId === "brand-discovery") {
    if (!settings.brandSearchEnabled) return { assignmentId: assignment.id, message: "Turn on brand search in Hub Settings before activating this workflow.", action: "hub", actionLabel: "Open Hub settings" }
    if (!settings.brandDiscoveryUseProfile && !settings.brandDiscoveryCategories?.length) return { assignmentId: assignment.id, message: "Choose to use your profile or select at least one category in this workflow's settings.", action: "workflow", actionLabel: "Configure workflow" }
  }
  return null
}

function workflowActivationError(error: unknown, assignment: AiTeamAssignment): WorkflowActivationNotice | null {
  const value = error && typeof error === "object" ? error as { code?: string; message?: string } : {}
  const code = value.code || value.message || ""
  if (code === "manager_auto_categorize_requires_permissions" || code === "manager_inbox_read_required" || code === "workflow_permission_required" || code === "max_inbox_data_window_unavailable") {
    return { assignmentId: assignment.id, message: assignment.automationId === "inbox-auto-categorize" && code === "manager_auto_categorize_requires_permissions" ? "Allow inbox reading and category changes in the settings before activating this workflow." : "Allow Hub to read inbox messages for your current Max period in Hub Settings.", action: assignment.automationId === "inbox-auto-categorize" && code === "manager_auto_categorize_requires_permissions" ? "workflow" : "hub", actionLabel: assignment.automationId === "inbox-auto-categorize" && code === "manager_auto_categorize_requires_permissions" ? "Configure workflow" : "Open Hub settings" }
  }
  if (code === "brand_discovery_requires_matching_source") return { assignmentId: assignment.id, message: "Choose to use your profile or select at least one category in this workflow's settings.", action: "workflow", actionLabel: "Configure workflow" }
  if (code === "brand_discovery_search_disabled") return { assignmentId: assignment.id, message: "Turn on brand search in Hub Settings before activating this workflow.", action: "hub", actionLabel: "Open Hub settings" }
  return null
}

function isManagerAccessDenied(error: unknown) {
  if (!error || typeof error !== "object") return false
  const value = error as { status?: unknown; code?: unknown }
  return value.status === 403 || value.code === "ai_max_plan_required" || value.code === "automatic_inbox_workflows_creator_only"
}

function openWorkflowChat(assignment: AiTeamAssignment) {
  const scopeId = assignment.automationId ? `workflow:${assignment.automationId}` : null
  window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", {
    detail: scopeId ? {
      collabId: scopeId,
      collabIdentity: workflowIdentity(assignment),
      newConversation: true,
    } : {},
  }))
}

const WORKFLOW_DETAILS: Record<string, { description: string; impact: string; intervalOptions: number[] }> = {
  "inbox-auto-categorize": {
    description: "Eligible conversations are processed one at a time. The workflow reuses a fitting category and leaves the conversation uncategorized when none fits, unless you allow it to create a reusable category within your account limit.",
    impact: "Triggered by inbound email. AI-owned labels can refresh after a reply; manual categories stay untouched.",
    intervalOptions: [],
  },
  "inbox-reply": {
    description: "Creates a private, separate chat when an inbound email needs a reply. Simple public profile questions may be answered automatically only when you enable the separate auto-reply permission.",
    impact: "Triggered by incoming email routing. Replies involving private details or judgment stay with you for review.",
    intervalOptions: [],
  },
  "brand-opportunity": {
    description: "Summarizes brand offers in a separate chat for each brand or one shared opportunity chat, based on your preference. Helps prepare replies and negotiation options for your review.",
    impact: "Triggered when incoming email looks like a collaboration opportunity. You approve every decision and outgoing email.",
    intervalOptions: [],
  },
  "outreach-followup": {
    description: "Creates a separate follow-up chat when an email includes a return date or out-of-office note. Optional reminders are private to you.",
    impact: "Triggered by incoming email containing a return date. It never sends a follow-up email without your approval.",
    intervalOptions: [],
  },
  "brand-discovery": {
    description: "On your chosen schedule, finds directory brands that match categories you select or your saved profile niche and bio. It opens a private case with the reasons for each match.",
    impact: "Every recommendation is review-only. You choose which brand to contact, review recipients and pitch, and confirm each send in the existing composer.",
    intervalOptions: [168, 336, 720],
  },
}

const WORKFLOW_COLLAB_IDENTITIES: Record<string, Pick<AiTeamCollabIdentity, "name" | "role" | "specialty" | "avatar">> = {
  "inbox-auto-categorize": { name: "Prism", role: "WORKFLOW", specialty: "Keeps conversation categories accurate as messages change", avatar: { initials: "PR", palette: "teal" } },
  "inbox-reply": { name: "Raya", role: "WORKFLOW", specialty: "Prepares safe replies to direct inbox questions", avatar: { initials: "RA", palette: "teal" } },
  "brand-opportunity": { name: "Maven", role: "WORKFLOW", specialty: "Reviews offers and prepares negotiation options", avatar: { initials: "MA", palette: "amber" } },
  "outreach-followup": { name: "Cadence", role: "WORKFLOW", specialty: "Tracks return dates and prepares reviewable follow-ups", avatar: { initials: "CA", palette: "rose" } },
  "brand-discovery": { name: "Pippa", role: "WORKFLOW", specialty: "Finds compatible brands and coordinates creator-approved outreach", avatar: { initials: "PI", palette: "rose" } },
}

function specialistIdentity(specialist: AiTeamCreatorSpecialist): AiTeamCollabIdentity {
  const agentId = specialist.id.replace(/^specialist:/, "")
  return { ...specialist.identity, name: aiAgentDisplayName(agentId, specialist.identity.name || specialist.title) }
}

function hubIdentity(identity: AiTeamCollabIdentity | null): AiTeamCollabIdentity {
  return identity
    ? { ...identity, name: "Hub", title: "Your Assistant", role: "LEAD" }
    : {
        name: "Hub",
        title: "Your Assistant",
        role: "LEAD",
        specialty: "Routes requests across your enabled Collabs",
        avatar: { initials: "HB", palette: "violet" },
      }
}

function assignmentCollaborators(assignment: AiTeamAssignment) {
  const rows = assignment.collabIdentities?.length
    ? assignment.collabIdentities
    : assignment.collabIdentity
      ? [{ agentId: assignment.collabId, identity: assignment.collabIdentity }]
      : []
  return rows.map(({ agentId, identity }) => ({
    agentId,
    identity: { ...identity, name: aiAgentDisplayName(agentId, identity.name) },
  }))
}

function workflowIdentity(assignment: AiTeamAssignment): AiTeamCollabIdentity {
  const canonical = WORKFLOW_COLLAB_IDENTITIES[assignment.automationId]
  const existing = assignment.workflowIdentity || {
    name: assignment.title,
    role: "WORKFLOW" as const,
    specialty: "Account workflow",
    avatar: { initials: "WF", palette: "violet" as const },
  }
  return canonical
    ? { ...existing, ...canonical, title: assignment.title }
    : { ...existing, title: assignment.title }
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

export default function CreatorCollabs() {
  const [settings, setSettings] = useState<AiTeamSettings | null>(null)
  const hubVisualAgentId = settings?.hubVisualAgentId || "general-manager"
  const hubVisualName = aiAgentDisplayName(hubVisualAgentId)
  const [assignments, setAssignments] = useState<AiTeamAssignment[]>([])
  const [managerIdentity, setManagerIdentity] = useState<AiTeamCollabIdentity | null>(null)
  const [areaManagers, setAreaManagers] = useState<AiTeamCreatorManager[]>([])
  const [specialists, setSpecialists] = useState<AiTeamCreatorSpecialist[]>([])
  const [brandCategoryOptions, setBrandCategoryOptions] = useState<Array<{ id: string; amount: number }>>([])
  const [platformEnabled, setPlatformEnabled] = useState(true)
  const [presenceEnabled, setPresenceEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState("")
  const [workflowActivationNotice, setWorkflowActivationNotice] = useState<WorkflowActivationNotice | null>(null)
  const [accessDenied, setAccessDenied] = useState(false)
  const [savingMaster, setSavingMaster] = useState(false)
  const [savingPresence, setSavingPresence] = useState(false)
  const [savingWorkflowSettingsId, setSavingWorkflowSettingsId] = useState<string | null>(null)
  const [savingAssignmentId, setSavingAssignmentId] = useState<string | null>(null)
  const [workflowSettingsId, setWorkflowSettingsId] = useState<string | null>(null)
  const [workflowDetailId, setWorkflowDetailId] = useState<string | null>(null)
  const [creatorCollabDetail, setCreatorCollabDetail] = useState<CreatorCollabDetail | null>(null)
  const [generalSettingsOpen, setGeneralSettingsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [collabFilter, setCollabFilter] = useState<"all" | "team" | "specialists" | "workflows">("all")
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
      if (!user || !["creator", "adm"].includes(String(user.role || "").toLowerCase()) || String(user.plan || "").toLowerCase() !== "max") {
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
      const [settingsResult, assignmentResult, collabResult, brandTags] = await Promise.all([
        getCreatorManagerSettings(),
        listCreatorManagerAssignments(),
        listCreatorManagerCollabs(),
        listBrandTags({ top: 300 }).catch(() => []),
      ])
      setSettings(settingsResult.settings)
      setPresenceEnabled(settingsResult.settings.collabsPresenceEnabled !== false)
      setAssignments(assignmentResult.assignments)
      setPlatformEnabled(assignmentResult.platformEnabled)
      setManagerIdentity(collabResult.manager)
      setAreaManagers(collabResult.managers || [])
      setSpecialists(collabResult.specialists)
      setBrandCategoryOptions(brandTags)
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
    const reloadAfterHubChange = () => { void refresh() }
    window.addEventListener("wecollably:manager-workflows-updated", reloadAfterHubChange)
    return () => window.removeEventListener("wecollably:manager-workflows-updated", reloadAfterHubChange)
  }, [refresh])

  useEffect(() => {
    if (loading || accessDenied) return
    const stream = new EventSource(`${API_ORIGIN}/ai-team/manager/activity`, { withCredentials: true })
    stream.onmessage = (message) => {
      try {
        const event = JSON.parse(message.data) as CollabsActivityEvent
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
    const order = ["inbox-auto-categorize"]
    return order.indexOf(left.automationId) - order.indexOf(right.automationId)
  }), [assignments])
  const filteredAssignments = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    if (!term) return sortedAssignments
    return sortedAssignments.filter((assignment) => {
      const details = WORKFLOW_DETAILS[assignment.automationId]
      const collaborators = assignmentCollaborators(assignment).map(({ identity }) => `${identity.name} ${identity.role} ${identity.specialty}`).join(" ")
      const identity = workflowIdentity(assignment)
      return [assignment.title, assignment.automationId, identity.name, identity.specialty, details?.description, details?.impact, collaborators]
        .filter(Boolean).join(" ").toLowerCase().includes(term)
    })
  }, [sortedAssignments, searchQuery])
  const filteredSpecialists = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    if (!term) return specialists
    return specialists.filter((specialist) => {
      const identity = specialistIdentity(specialist)
      return [specialist.title, specialist.description, identity.name, identity.specialty]
        .filter(Boolean).join(" ").toLowerCase().includes(term)
    })
  }, [specialists, searchQuery])
  const managerMatchesSearch = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    return !term || ["coordinators", "hub", "assistant", "general manager", managerIdentity?.name, managerIdentity?.specialty]
      .filter(Boolean).join(" ").toLowerCase().includes(term)
  }, [managerIdentity, searchQuery])
  const filteredAreaManagers = useMemo(() => {
    const term = searchQuery.trim().toLowerCase()
    if (!term) return areaManagers
    return areaManagers.filter((manager) => [manager.title, manager.description, manager.identity.name, manager.identity.specialty].filter(Boolean).join(" ").toLowerCase().includes(term))
  }, [areaManagers, searchQuery])
  const workflowSettingsAssignment = workflowSettingsId
    ? assignments.find((assignment) => assignment.id === workflowSettingsId) || null
    : null
  const workflowDetailAssignment = workflowDetailId
    ? assignments.find((assignment) => assignment.id === workflowDetailId) || null
    : null
  const workflowDetailDetails = workflowDetailAssignment
    ? WORKFLOW_DETAILS[workflowDetailAssignment.automationId] || { description: "Account-scoped Collabs workflow.", impact: "The server checks plan, ownership, and permission before each run.", intervalOptions: [] }
    : null
  const workflowDetailCollaborators = workflowDetailAssignment ? assignmentCollaborators(workflowDetailAssignment) : []
  const workflowDetailRunsOpen = workflowDetailAssignment ? expandedRuns.includes(workflowDetailAssignment.id) : false

  function openManagerDetails() {
    const identity = hubIdentity(managerIdentity)
    setCreatorCollabDetail({
      kind: "manager",
      collabId: null,
      identity,
      description: "Hub is your general entry point for open-ended requests. It interprets what you need, then can bring in the relevant enabled specialists or workflows to help complete it.",
    })
  }

  function openAreaManagerDetails(manager: AiTeamCreatorManager) {
    const collaborators = manager.collaborators.map(({ agentId, identity }) => ({
      agentId,
      identity: { ...identity, name: aiAgentDisplayName(agentId, identity.name) },
    }))
    setCreatorCollabDetail({ kind: "manager", collabId: manager.id, identity: { ...manager.identity, title: manager.title }, description: manager.description, collaborators })
  }

  function openSpecialistDetails(specialist: AiTeamCreatorSpecialist) {
    setCreatorCollabDetail({
      kind: "specialist",
      collabId: specialist.id,
      identity: specialistIdentity(specialist),
      description: specialist.description,
    })
  }

  function openCreatorCollabChat() {
    if (!creatorCollabDetail) return
    const detail = creatorCollabDetail.kind === "manager"
      ? creatorCollabDetail.collabId
        ? { collabId: creatorCollabDetail.collabId, collabIdentity: creatorCollabDetail.identity, newConversation: true }
        : { newConversation: true, collabIdentity: creatorCollabDetail.identity }
      : { collabId: creatorCollabDetail.collabId, collabIdentity: creatorCollabDetail.identity, newConversation: true }
    setCreatorCollabDetail(null)
    window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail }))
  }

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
    if (patch.status === "active") {
      const requirement = workflowActivationRequirement(assignment, settings, platformEnabled)
      if (requirement) {
        setWorkflowActivationNotice(requirement)
        return
      }
    }
    setSavingAssignmentId(assignment.id)
    setWorkflowActivationNotice(null)
    setError("")
    try {
      const result = await updateCreatorManagerAssignment(assignment.id, {
        status: patch.status || assignment.status,
        ...(patch.intervalHours !== undefined ? { intervalHours: patch.intervalHours } : {}),
      })
      setAssignments(result.assignments)
    } catch (cause: unknown) {
      const notice = patch.status === "active" ? workflowActivationError(cause, assignment) : null
      if (notice) setWorkflowActivationNotice(notice)
      else setError(errorMessage(cause, "Could not update this workflow."))
    } finally {
      setSavingAssignmentId(null)
    }
  }

  function openWorkflowActivationSettings(assignment: AiTeamAssignment) {
    const notice = workflowActivationNotice?.assignmentId === assignment.id ? workflowActivationNotice : workflowActivationRequirement(assignment, settings, platformEnabled)
    if (!notice?.action) return
    setWorkflowActivationNotice(null)
    if (notice.action === "collabs") setGeneralSettingsOpen(true)
    else if (notice.action === "workflow") setWorkflowSettingsId(assignment.id)
    else window.dispatchEvent(new Event("wecollably:open-hub-settings"))
  }

  async function saveWorkflowPreferences(patch: Partial<AiTeamSettings>) {
    const assignment = workflowSettingsAssignment
    if (!assignment || savingWorkflowSettingsId) return
    setSavingWorkflowSettingsId(assignment.id)
    setError("")
    const payload: Partial<AiTeamSettings> = { ...patch }
    if (patch.inboxCategoryWriteEnabled === false) payload.autoCategorizeEnabled = false
    try {
      const result = await updateCreatorManagerSettings(payload)
      setSettings(result.settings)
      setAssignments(result.assignments)
    } catch (cause: unknown) {
      setError(errorMessage(cause, "Could not save workflow settings."))
    } finally {
      setSavingWorkflowSettingsId(null)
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

  return <main className="min-h-full bg-[#fbfaff] px-4 pb-8 pt-10 text-[#2f2b54] lg:px-10">
    <div className="mx-auto w-full max-w-[1440px]">
      <header className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0"><h1 className="text-2xl font-black tracking-tight">Collabs</h1><p className="mt-1 max-w-2xl text-sm leading-6 text-[#77718f]">Choose the right AI partner: start with Manager for open-ended requests, pick a specialist for one task, or manage an automated workflow.</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setGeneralSettingsOpen(true)} title="Collabs settings" aria-label="Collabs settings" className="grid h-10 w-10 place-items-center rounded-full border border-[#e4ddef] bg-white text-[#5e51a8] transition hover:bg-[#f8f5fc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><Settings2 size={16} /></button><button type="button" onClick={() => void refresh(true)} disabled={refreshing} className="inline-flex h-10 w-fit items-center gap-2 rounded-full border border-[#e4ddef] bg-white px-4 text-xs font-bold text-[#5e51a8] transition hover:bg-[#f8f5fc] disabled:opacity-60"><RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Refresh</button></div>
      </header>

      {error && <div role="alert" className="mb-4 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-5 text-rose-700"><CircleAlert size={15} className="mt-0.5 shrink-0" />{error}</div>}

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative block min-w-0 flex-1">
          <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9690a4]" />
          <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} type="search" aria-label="Search Collabs" placeholder="Search by name or what they help with" className="h-11 w-full rounded-xl border border-[#e7e1ef] bg-white pl-10 pr-4 text-xs text-[#514786] outline-none transition placeholder:text-[#aaa4b5] focus:border-[#b8a9d1] focus:ring-2 focus:ring-[#b8a9d1]/20" />
        </label>
        <div role="group" aria-label="Filter Collabs" className="flex h-10 shrink-0 items-center gap-1 rounded-xl border border-[#e7e1ef] bg-white p-1">
          {[{ id: "all", label: "All" }, { id: "team", label: "Coordinators" }, { id: "specialists", label: "Specialists" }, { id: "workflows", label: "Workflows" }].map((item) => <button key={item.id} type="button" aria-pressed={collabFilter === item.id} onClick={() => setCollabFilter(item.id as typeof collabFilter)} className={`h-8 rounded-lg px-3 text-[10px] font-bold transition ${collabFilter === item.id ? "bg-[#eee9f6] text-[#51417a]" : "text-[#89839a] hover:bg-[#faf8fc] hover:text-[#51417a]"}`}>{item.label}</button>)}
        </div>
      </div>

      {(collabFilter === "all" || collabFilter === "team") && managerMatchesSearch && <article className="mb-4 flex flex-col gap-4 rounded-[24px] border border-[#e4dcef] bg-gradient-to-r from-white via-[#fcfaff] to-[#f6f1fb] p-4 shadow-sm transition hover:border-[#d8cce9] hover:shadow-md sm:p-5">
        <button type="button" onClick={openManagerDetails} aria-label="View Hub details" className="flex min-w-0 items-center gap-3.5 rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]">
          <CollabMascot collabKey={hubVisualAgentId} name={hubVisualName} size={48} />
          <div className="min-w-0"><h2 className="flex min-w-0 items-baseline gap-1.5 text-base font-extrabold text-[#2f2b54]"><span className="shrink-0">{hubVisualName === "Hub" ? "Hub" : `Hub · ${hubVisualName}`}</span><span className="truncate text-xs font-semibold text-[#77718f]">- Your Assistant</span></h2><p className="mt-1 max-w-2xl text-xs leading-5 text-[#77718f]">Your starting point for anything. Hub brings in the right team members or workflows.</p></div>
        </button>
        <div className="flex items-center justify-between gap-3 border-t border-[#eee8f4] pt-3 sm:pl-[62px]">
          <span className="text-[9px] font-bold uppercase tracking-[.12em] text-[#9690a4]">Assistant</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => window.dispatchEvent(new Event("wecollably:open-hub-settings"))} className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#ded5eb] bg-white px-3 text-xs font-bold text-[#514a66] transition hover:border-[#c8b8dc] hover:bg-[#f4effa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><Settings2 size={14} /> Settings</button>
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail: { newConversation: true, collabIdentity: hubIdentity(managerIdentity) } }))} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#66558f] px-4 text-xs font-bold text-white transition hover:bg-[#58467f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><MessageCircle size={14} /> Chat with {hubVisualName === "Hub" ? "Hub" : hubVisualName}</button>
          </div>
        </div>
      </article>}

      {(collabFilter === "all" || collabFilter === "workflows") && <section className="mb-7" aria-labelledby="creator-workflows-title">
        <div className="mb-3 flex items-end justify-between gap-3"><div><h2 id="creator-workflows-title" className="text-base font-extrabold text-[#2f2b54]">Workflows</h2><p className="mt-0.5 text-[11px] text-[#89839a]">Automations that run on a schedule or when an event happens.</p></div><span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-bold text-[#837a98]">{filteredAssignments.length}</span></div>
      {sortedAssignments.length === 0 ? <section className="rounded-[24px] border border-dashed border-[#dcd5e8] bg-white px-5 py-12 text-center"><Inbox size={24} className="mx-auto text-[#9a90b2]" /><h3 className="mt-3 text-sm font-bold">No workflows available</h3><p className="mt-1 text-xs text-[#89839a]">Workflows appear here when their account permissions are configured.</p></section>
        : filteredAssignments.length === 0 ? <section className="rounded-[24px] border border-dashed border-[#dcd5e8] bg-white px-5 py-10 text-center"><Search size={21} className="mx-auto text-[#9a90b2]" /><h3 className="mt-2 text-sm font-bold">No matching workflows</h3><p className="mt-1 text-xs text-[#89839a]">Try another workflow name, trigger, or collaborator.</p></section>
        : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {filteredAssignments.map((assignment) => {
          const collabIdentities = assignmentCollaborators(assignment)
          const workflowCollab = workflowIdentity(assignment)
          const isSaving = savingAssignmentId === assignment.id
          const isActive = assignment.status === "active"
          const isInboundCategorization = assignment.automationId === "inbox-auto-categorize"
          return <article key={assignment.id} className="flex min-w-0 flex-col overflow-hidden rounded-[22px] border border-[#e7e1ef] bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-[#d8cce9] hover:shadow-md">
            <button type="button" onClick={() => setWorkflowDetailId(assignment.id)} aria-label={`View details for ${workflowCollab.name}`} className="flex flex-1 flex-col p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#806ac0] sm:p-5">
              <div className="flex min-w-0 items-start gap-3">
                <CollabMascot collabKey={`workflow:${assignment.automationId}`} name={workflowCollab.name} size={40} />
                <div className="min-w-0 flex-1"><h3 className="flex min-w-0 items-baseline gap-1.5 text-sm font-extrabold text-[#2f2b54]"><span className="shrink-0">{workflowCollab.name}</span><span className="min-w-0 truncate text-[11px] font-semibold text-[#77718f]">- {workflowCollab.title || assignment.title}</span></h3><p className="mt-1 line-clamp-2 min-h-8 text-[11px] leading-4 text-[#77718f]">{workflowCollab.specialty || assignment.title}</p></div>
              </div>
              <div className="mt-3 flex min-w-0 items-center gap-2.5 rounded-xl border border-[#e9e2f2] bg-[#f8f5fc] px-2.5 py-2">
                {collabIdentities.length > 0 ? <>
                  <CollabAvatarStack items={collabIdentities.map(({ agentId, identity }) => ({ agentId, name: identity.name }))} />
                  <span className="min-w-0 flex-1"><span className="block text-[8px] font-extrabold uppercase tracking-[.1em] text-[#7764a2]">Works with</span><span className="block truncate text-[9px] font-semibold text-[#514786]">{collabIdentities.map(({ identity }) => identity.name).join(", ")}</span></span>
                </> : <span className="text-[9px] text-[#89839a]">No collaborators assigned</span>}
              </div>
              <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#f0edf5] pt-3 text-[9px] font-semibold text-[#89839a]">
                <span className="truncate">{isInboundCategorization ? "Inbound email · FIFO queue" : assignment.trigger === "event" ? "Event triggered" : formatInterval(assignment.intervalHours)}</span>
                <span className="inline-flex min-w-0 shrink items-center gap-1 text-[#66558f]"><span className="shrink-0 text-[#9690a4]">Workflow</span><span className="truncate">· {assignment.title}</span><ArrowUpRight size={12} /></span>
              </div>
            </button>
            <div className="flex items-center justify-between gap-2 border-t border-[#f0edf5] bg-[#fcfbfe] px-4 py-2.5 sm:px-5">
              <span className="flex min-w-0 items-center gap-1.5 truncate text-[9px] text-[#9690a4]"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${isActive && settings?.automationsEnabled && platformEnabled ? "bg-emerald-500" : "bg-[#aaa4b5]"}`} /><span className="shrink-0 font-semibold text-[#77718f]">{isActive && settings?.automationsEnabled && platformEnabled ? "Active" : "Paused"}</span><span className="truncate">· Last run: {formatWhen(assignment.lastRunAt, assignment.timezone)}</span></span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" title={`Configure ${workflowCollab.name}`} aria-label={`Configure ${workflowCollab.name}`} onClick={() => setWorkflowSettingsId(assignment.id)} className="grid h-8 w-8 place-items-center rounded-xl border border-[#e8e2f0] bg-white text-[#7764ae] transition hover:border-[#d5c9e5] hover:bg-[#f5f1fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><Settings2 size={14} /></button>
                <button type="button" title={`Open ${workflowCollab.name} workflow chat`} aria-label={`Open ${workflowCollab.name} workflow chat`} onClick={() => openWorkflowChat(assignment)} className="grid h-8 w-8 place-items-center rounded-xl border border-[#e8e2f0] bg-white text-[#7764ae] transition hover:border-[#d5c9e5] hover:bg-[#f5f1fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><MessageCircle size={14} /></button>
                <button type="button" role="switch" aria-checked={isActive} aria-label={`${isActive ? "Pause" : "Resume"} ${assignment.title}`} onClick={() => void updateAssignment(assignment, { status: isActive ? "paused" : "active" })} disabled={isSaving} className={`relative inline-flex h-7 w-[50px] shrink-0 items-center rounded-full p-1 transition ${isActive ? "bg-[#5e51a8]" : "bg-[#d4d0dc]"} disabled:cursor-wait disabled:opacity-50`}><span className={`grid h-5 w-5 place-items-center rounded-full bg-white text-[#5e51a8] shadow-sm transition-transform ${isActive ? "translate-x-[22px]" : "translate-x-0"}`}>{isSaving ? <LoaderCircle size={12} className="animate-spin" /> : isActive ? <Check size={12} /> : <Pause size={11} />}</span></button>
              </div>
            </div>
            {workflowActivationNotice?.assignmentId === assignment.id && <div role="status" className="flex items-start gap-2 border-t border-amber-100 bg-amber-50 px-4 py-2.5 text-[10px] leading-4 text-amber-900 sm:px-5"><CircleAlert size={13} className="mt-0.5 shrink-0"/><span className="min-w-0 flex-1">{workflowActivationNotice.message}</span>{workflowActivationNotice.action && <button type="button" onClick={() => openWorkflowActivationSettings(assignment)} className="shrink-0 font-bold text-[#5e51a8] underline underline-offset-2">{workflowActivationNotice.actionLabel}</button>}</div>}
          </article>
        })}
      </div>}
      </section>}
      {(collabFilter === "all" || collabFilter === "team") && <section className="mb-7" aria-labelledby="creator-team-managers-title">
        <div className="mb-2 flex items-end justify-between gap-3"><div><h2 id="creator-team-managers-title" className="text-base font-extrabold text-[#2f2b54]">Coordinators</h2><p className="mt-0.5 text-[11px] text-[#89839a]">Chat with a coordinator for a specific part of your account.</p></div><span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-bold text-[#837a98]">{filteredAreaManagers.length}</span></div>
        {filteredAreaManagers.length === 0 ? <section className="rounded-[22px] border border-dashed border-[#dcd5e8] bg-white px-5 py-8 text-center"><Search size={20} className="mx-auto text-[#9a90b2]" /><h3 className="mt-2 text-xs font-bold">No matching team members</h3><p className="mt-1 text-[10px] text-[#89839a]">Try another name or task.</p></section>
          : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">{filteredAreaManagers.map((manager) => {
            const identity = { ...manager.identity, title: manager.title }
            const collaborators = manager.collaborators.map(({ agentId, identity: teammate }) => ({ agentId, identity: { ...teammate, name: aiAgentDisplayName(agentId, teammate.name) } }))
            return <article key={manager.id} className="flex min-w-0 flex-col rounded-[22px] border border-[#e7e1ef] bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-[#d8cce9] hover:shadow-md sm:p-5">
              <button type="button" onClick={() => openAreaManagerDetails(manager)} aria-label={`View ${identity.name} details`} className="flex min-w-0 flex-1 items-start gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><CollabMascot collabKey={manager.id} name={identity.name} size={40} /><span className="min-w-0 flex-1"><span className="flex min-w-0 items-baseline gap-1.5 text-sm font-extrabold text-[#2f2b54]"><span className="shrink-0">{identity.name}</span><span className="min-w-0 truncate text-[11px] font-semibold text-[#77718f]">- {manager.title}</span></span><span className="mt-1 line-clamp-2 min-h-10 text-[11px] leading-5 text-[#77718f]">{manager.description}</span></span></button>
              {collaborators.length > 0 && <div className="mt-3 flex min-w-0 items-center gap-2.5 rounded-xl border border-[#e9e2f2] bg-[#f8f5fc] px-2.5 py-2">
                <CollabAvatarStack items={collaborators.map(({ agentId, identity: teammate }) => ({ agentId, name: teammate.name }))} />
                <span className="min-w-0 flex-1"><span className="block text-[8px] font-extrabold uppercase tracking-[.1em] text-[#7764a2]">Works with</span><span className="block truncate text-[9px] font-semibold text-[#514786]">{collaborators.map(({ identity: teammate }) => teammate.name).join(", ")}</span></span>
              </div>}
              <div className="mt-auto flex items-center justify-between gap-2 pt-2"><span className="text-[9px] font-bold uppercase tracking-[.12em] text-[#9690a4]">Team</span><button type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail: { collabId: manager.id, collabIdentity: identity, newConversation: true } }))} className="inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-[#e6dff0] bg-[#faf8fc] px-3 text-[11px] font-bold text-[#66558f] transition hover:border-[#d1c4e2] hover:bg-[#f4effa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><MessageCircle size={13} /> Chat with {identity.name}</button></div>
            </article>
          })}</div>}
      </section>}

      {(collabFilter === "all" || collabFilter === "specialists") && <section className="mb-7" aria-labelledby="creator-specialists-title">
        <div className="mb-2 flex items-end justify-between gap-3"><div><h2 id="creator-specialists-title" className="text-base font-extrabold text-[#2f2b54]">Specialists</h2><p className="mt-0.5 text-[11px] text-[#89839a]">Choose one for a focused task. Each chat stays within that specialty.</p></div><span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-bold text-[#837a98]">{filteredSpecialists.length}</span></div>
        {filteredSpecialists.length === 0 ? <section className="rounded-[22px] border border-dashed border-[#dcd5e8] bg-white px-5 py-8 text-center"><Search size={20} className="mx-auto text-[#9a90b2]" /><h3 className="mt-2 text-xs font-bold">No matching specialists</h3><p className="mt-1 text-[10px] text-[#89839a]">Try another name or task.</p></section>
          : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">{filteredSpecialists.map((specialist) => {
            const identity = specialistIdentity(specialist)
            return <article key={specialist.id} className="flex min-w-0 flex-col rounded-[22px] border border-[#e7e1ef] bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-[#d8cce9] hover:shadow-md sm:p-5">
            <button type="button" onClick={() => openSpecialistDetails(specialist)} aria-label={`View ${identity.name} details`} className="flex min-w-0 flex-1 items-start gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><CollabMascot collabKey={specialist.id} name={identity.name} size={40} /><span className="min-w-0 flex-1"><span className="flex min-w-0 items-baseline gap-1.5 text-sm font-extrabold text-[#2f2b54]"><span className="shrink-0">{identity.name}</span><span className="min-w-0 truncate text-[11px] font-semibold text-[#77718f]">- {identity.title || specialist.title}</span></span><span className="mt-1 line-clamp-2 min-h-10 text-[11px] leading-5 text-[#77718f]">{identity.specialty || specialist.description}</span></span></button>
            <div className="mt-auto flex items-center justify-between gap-2 pt-2"><span className="text-[9px] font-bold uppercase tracking-[.12em] text-[#9690a4]">Specialist</span><button type="button" onClick={() => window.dispatchEvent(new CustomEvent("wecollably:open-manager-chat", { detail: { collabId: specialist.id, collabIdentity: identity, newConversation: true } }))} className="inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-[#e6dff0] bg-[#faf8fc] px-3 text-[11px] font-bold text-[#66558f] transition hover:border-[#d1c4e2] hover:bg-[#f4effa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><MessageCircle size={13} /> Chat with {identity.name}</button></div>
            </article>
          })}</div>}
      </section>}



    </div>

    {creatorCollabDetail && <Portal>
      <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#211d36]/55 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreatorCollabDetail(null) }}>
        <section role="dialog" aria-modal="true" aria-labelledby="creator-collab-detail-title" onMouseDown={(event) => event.stopPropagation()} className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[26px] border border-[#e8e2f0] bg-white shadow-2xl">
          <header className="flex items-center gap-3 border-b border-[#eee9f4] bg-gradient-to-r from-[#f8f5fc] via-white to-[#fbf9fe] px-4 py-4 sm:px-6">
            <CollabMascot collabKey={creatorCollabDetail.collabId || "general-manager"} name={creatorCollabDetail.identity.name} size={44} />
            <div className="min-w-0 flex-1">
              <p className="text-[9px] font-extrabold uppercase tracking-[.14em] text-[#8679aa]">{creatorCollabDetail.kind === "manager" ? creatorCollabDetail.collabId ? "Coordinators" : "Your assistant" : "Specialist details"}</p>
              <h2 id="creator-collab-detail-title" className="truncate text-base font-extrabold text-[#2f2b54]">{creatorCollabDetail.identity.name}<span className="ml-1.5 text-xs font-semibold text-[#77718f]">- {creatorCollabDetail.identity.title || (creatorCollabDetail.kind === "manager" ? "Hub" : "Specialist")}</span></h2>
              <p className="truncate text-[11px] text-[#77718f]">{creatorCollabDetail.identity.specialty}</p>
            </div>
            <button type="button" onClick={() => setCreatorCollabDetail(null)} aria-label="Close Collab details" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#8a839a] transition hover:bg-[#f0edf5]"><X size={16} /></button>
          </header>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
            <section className="rounded-2xl border border-[#eee9f4] bg-[#fcfbfe] p-4 sm:p-5">
              <div className="flex items-center gap-2 text-[#66558f]"><Sparkles size={15} /><h3 className="text-xs font-extrabold">What this Collab does</h3></div>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-[#6f6980]">{creatorCollabDetail.description}</p>
            </section>

            {creatorCollabDetail.collaborators && creatorCollabDetail.collaborators.length > 0 && <section className="rounded-2xl border border-[#eee9f4] p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-xs font-extrabold text-[#514786]">Works with</h3><p className="mt-1 text-[10px] text-[#89839a]">Specialists and tools that support this coordinator.</p></div><span className="rounded-full bg-[#f2edfb] px-2.5 py-1 text-[9px] font-bold text-[#66558f]">{creatorCollabDetail.collaborators.length} {creatorCollabDetail.collaborators.length === 1 ? "collaborator" : "collaborators"}</span></div>
              <div className="grid gap-2 sm:grid-cols-2">{creatorCollabDetail.collaborators.map(({ agentId, identity }) => <div key={agentId} className="flex min-w-0 items-center gap-3 rounded-xl border border-[#eee9f4] bg-[#fcfbfe] p-3"><CollabMascot collabKey={agentId} name={identity.name} size={36} /><span className="min-w-0"><span className="block truncate text-[11px] font-bold text-[#514786]">{identity.name}</span><span className="mt-0.5 block truncate text-[9px] text-[#89839a]">{identity.role.toLowerCase()} · {identity.specialty}</span></span></div>)}</div>
            </section>}

            <section className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#eee9f4] p-4">
                <p className="text-[9px] font-extrabold uppercase tracking-[.12em] text-[#9690a4]">Role</p>
                <p className="mt-1.5 text-xs font-bold capitalize text-[#514786]">{creatorCollabDetail.kind === "manager" ? creatorCollabDetail.collabId ? "Team coordinator" : "Your assistant" : "Specialist"}</p>
                <p className="mt-1 text-[10px] leading-5 text-[#89839a]">{creatorCollabDetail.kind === "manager" ? creatorCollabDetail.collabId ? "Coordinates requests and tools for this part of your account." : "A starting point for requests that may span different parts of your account." : "A focused partner for the specialty shown above."}</p>
              </div>
              <div className="rounded-2xl border border-[#e8e0f2] bg-gradient-to-br from-[#f8f5fc] to-white p-4">
                <p className="text-[9px] font-extrabold uppercase tracking-[.12em] text-[#8679aa]">Working approach</p>
                <p className="mt-1.5 text-xs font-bold text-[#514786]">{creatorCollabDetail.kind === "manager" ? creatorCollabDetail.collabId ? "Works within this area" : "Routes requests across Collabs" : "Stays focused on this specialty"}</p>
                <p className="mt-1 text-[10px] leading-5 text-[#89839a]">{creatorCollabDetail.kind === "manager" ? creatorCollabDetail.collabId ? "For requests outside this area, open Hub and describe what you need there." : `${specialists.length} specialists and ${assignments.length} workflows are currently available in your Collabs workspace.` : "For a request outside this scope, open Hub and describe what you need there."}</p>
              </div>
            </section>
          </div>

          <footer className="flex flex-col gap-2 border-t border-[#eee9f4] bg-[#fcfbfe] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-[10px] leading-5 text-[#89839a]">Your conversation stays in your private Manager chat history.</p>
            <div className="flex shrink-0 items-center justify-end gap-2">
              <button type="button" onClick={() => setCreatorCollabDetail(null)} className="h-9 rounded-full border border-[#e5deed] bg-white px-4 text-[11px] font-bold text-[#66558f] transition hover:bg-[#f8f5fc]">Close</button>
              <button type="button" onClick={openCreatorCollabChat} className="inline-flex h-9 items-center gap-2 rounded-full bg-[#5e51a8] px-4 text-[11px] font-bold text-white transition hover:bg-[#50438f]"><MessageCircle size={13} /> Chat with {creatorCollabDetail.identity.name}</button>
            </div>
          </footer>
        </section>
      </div>
    </Portal>}

    {workflowDetailAssignment && workflowDetailDetails && <Portal>
      <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#211d36]/55 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setWorkflowDetailId(null) }}>
        <section role="dialog" aria-modal="true" aria-labelledby="workflow-detail-title" onMouseDown={(event) => event.stopPropagation()} className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[26px] border border-[#e8e2f0] bg-white shadow-2xl">
          <header className="flex items-center gap-3 border-b border-[#eee9f4] bg-gradient-to-r from-[#f8f5fc] via-white to-[#fbf9fe] px-4 py-4 sm:px-6">
            <CollabMascot collabKey={`workflow:${workflowDetailAssignment.automationId}`} name={workflowIdentity(workflowDetailAssignment).name} size={44} />
            <div className="min-w-0 flex-1">
              <p className="text-[9px] font-extrabold uppercase tracking-[.14em] text-[#8679aa]">Workflow details</p>
              <h2 id="workflow-detail-title" className="truncate text-base font-extrabold text-[#2f2b54]">{workflowIdentity(workflowDetailAssignment).name}</h2>
              <p className="truncate text-[11px] text-[#77718f]">{workflowDetailAssignment.title}</p>
            </div>
            <span className={`hidden shrink-0 rounded-full border px-2.5 py-1 text-[9px] font-bold capitalize sm:inline-flex ${workflowDetailAssignment.status === "active" && settings?.automationsEnabled && platformEnabled ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-[#e9e5ef] bg-white text-[#77718f]"}`}>{workflowDetailAssignment.status === "active" && settings?.automationsEnabled && platformEnabled ? "Active" : "Paused"}</span>
            <button type="button" onClick={() => setWorkflowDetailId(null)} aria-label="Close workflow details" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#8a839a] transition hover:bg-[#f0edf5]"><X size={16} /></button>
          </header>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
            <section className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
              <div className="rounded-2xl border border-[#eee9f4] bg-[#fcfbfe] p-4 sm:p-5">
                <h3 className="text-xs font-extrabold text-[#514786]">What it does</h3>
                <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-[#6f6980]">{workflowDetailDetails.description}</p>
              </div>
              <div className="rounded-2xl border border-[#e8e0f2] bg-gradient-to-br from-[#f8f5fc] to-white p-4 sm:p-5">
                <div className="flex items-center gap-2 text-[#66558f]"><ShieldCheck size={15} /><h3 className="text-xs font-extrabold">Safety and impact</h3></div>
                <p className="mt-2 text-xs leading-6 text-[#6f6980]">{workflowDetailDetails.impact}</p>
              </div>
            </section>

            <section className="rounded-2xl border border-[#eee9f4] p-4 sm:p-5">
              <div className="mb-3 flex items-center gap-2"><Activity size={15} className="text-[#7764ae]" /><h3 className="text-xs font-extrabold text-[#514786]">Trigger and schedule</h3></div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl bg-[#f8f6fb] p-3"><p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wide text-[#9690a4]"><Sparkles size={12} /> Trigger</p><p className="mt-1.5 text-[11px] font-semibold text-[#514786]">{workflowDetailAssignment.trigger === "event" ? "New inbox event" : "Scheduled run"}</p></div>
                <div className="rounded-xl bg-[#f8f6fb] p-3"><p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wide text-[#9690a4]"><CalendarClock size={12} /> Cadence</p><p className="mt-1.5 text-[11px] font-semibold text-[#514786]">{workflowDetailAssignment.automationId === "inbox-auto-categorize" ? "FIFO queue · one at a time" : workflowDetailAssignment.trigger === "event" ? "Whenever the event occurs" : formatInterval(workflowDetailAssignment.intervalHours)}</p></div>
                <div className="rounded-xl bg-[#f8f6fb] p-3"><p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wide text-[#9690a4]"><Clock3 size={12} /> Next run</p><p className="mt-1.5 text-[11px] font-semibold text-[#514786]">{workflowDetailAssignment.trigger === "event" ? "Waiting for event" : formatWhen(workflowDetailAssignment.nextRunAt, workflowDetailAssignment.timezone)}</p></div>
                <div className="rounded-xl bg-[#f8f6fb] p-3"><p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wide text-[#9690a4]"><ShieldCheck size={12} /> Approval</p><p className="mt-1.5 text-[11px] font-semibold text-[#514786]">{workflowDetailAssignment.approvalMode === "review" ? "Needs your review" : "Automatic within rules"}</p></div>
              </div>
              <p className="mt-3 text-[10px] text-[#89839a]">Last run: {formatWhen(workflowDetailAssignment.lastRunAt, workflowDetailAssignment.timezone)} <span className="mx-1.5 text-[#d1c9dc]">·</span> Time zone: {workflowDetailAssignment.timezone || "UTC"}</p>
            </section>

            <section className="rounded-2xl border border-[#eee9f4] p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-xs font-extrabold text-[#514786]">Works with</h3><p className="mt-1 text-[10px] text-[#89839a]">Agents and specialists assigned to this workflow.</p></div><span className="rounded-full bg-[#f2edfb] px-2.5 py-1 text-[9px] font-bold text-[#66558f]">{workflowDetailCollaborators.length} {workflowDetailCollaborators.length === 1 ? "collaborator" : "collaborators"}</span></div>
              {workflowDetailCollaborators.length ? <div className="grid gap-2 sm:grid-cols-2">{workflowDetailCollaborators.map(({ agentId, identity }) => <div key={agentId} className="flex min-w-0 items-center gap-3 rounded-xl border border-[#eee9f4] bg-[#fcfbfe] p-3"><CollabMascot collabKey={agentId} name={identity.name} size={36} /><span className="min-w-0"><span className="block truncate text-[11px] font-bold text-[#514786]">{identity.name}</span><span className="mt-0.5 block truncate text-[9px] text-[#89839a]">{identity.role.toLowerCase()} · {identity.specialty}</span></span></div>)}</div> : <p className="rounded-xl bg-[#fcfbfe] px-3 py-4 text-[11px] text-[#89839a]">No additional agents are assigned to this workflow.</p>}
            </section>

            <section className="rounded-2xl border border-[#eee9f4] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><Activity size={15} className="text-[#7764ae]" /><div><h3 className="text-xs font-extrabold text-[#514786]">Recent runs</h3><p className="mt-1 text-[10px] text-[#89839a]">Latest activity recorded for this workflow.</p></div></div><button type="button" onClick={() => void toggleRuns(workflowDetailAssignment)} disabled={loadingRunsId === workflowDetailAssignment.id} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#e5deed] bg-white px-3 text-[10px] font-bold text-[#66558f] transition hover:bg-[#f8f5fc] disabled:opacity-60">{loadingRunsId === workflowDetailAssignment.id ? <LoaderCircle size={13} className="animate-spin" /> : null}{workflowDetailRunsOpen ? "Hide history" : "Load history"}<ChevronDown size={13} className={`transition-transform ${workflowDetailRunsOpen ? "rotate-180" : ""}`} /></button></div>
              {workflowDetailRunsOpen && <div className="mt-3 space-y-2">{(runsByAssignment[workflowDetailAssignment.id] || []).length ? (runsByAssignment[workflowDetailAssignment.id] || []).map((run) => <article key={run.id} className="rounded-xl border border-[#eee9f4] bg-[#fcfbfe] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><span className={`rounded-full border px-2 py-0.5 text-[9px] font-bold capitalize ${statusColor(run.status)}`}>{statusLabel(run.status)}</span><span className="text-[9px] text-[#89839a]">{formatWhen(run.startedAt, workflowDetailAssignment.timezone)}</span></div><span className="inline-flex items-center gap-1 text-[9px] font-semibold text-[#89839a]"><Clock3 size={11} />{formatDuration(run.durationMs)}</span></div><p className="mt-2 text-[11px] leading-5 text-[#6f6980]">{run.resultSummary || "No summary was recorded."}</p><p className="mt-2 text-[9px] text-[#9690a4]">{run.inputTokens + run.outputTokens} tokens{run.estimatedCostUsd != null ? ` · $${run.estimatedCostUsd.toFixed(4)}` : ""}{run.errorCode ? ` · ${run.errorCode}` : ""}</p></article>) : <p className="rounded-xl bg-[#fcfbfe] px-3 py-4 text-[11px] text-[#89839a]">No recent runs have been recorded.</p>}</div>}
            </section>
          </div>

          {workflowActivationNotice?.assignmentId === workflowDetailAssignment.id && <div role="status" className="mx-4 mb-3 flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2.5 text-[10px] leading-4 text-amber-900 sm:mx-6"><CircleAlert size={13} className="mt-0.5 shrink-0"/><span className="min-w-0 flex-1">{workflowActivationNotice.message}</span>{workflowActivationNotice.action && <button type="button" onClick={() => openWorkflowActivationSettings(workflowDetailAssignment)} className="shrink-0 font-bold text-[#5e51a8] underline underline-offset-2">{workflowActivationNotice.actionLabel}</button>}</div>}
          <footer className="flex flex-col gap-3 border-t border-[#eee9f4] bg-[#fcfbfe] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" title="Workflow settings" aria-label="Open workflow settings" onClick={() => { setWorkflowDetailId(null); setWorkflowSettingsId(workflowDetailAssignment.id) }} className="grid h-9 w-9 place-items-center rounded-xl border border-[#e8e2f0] bg-white text-[#7764ae] transition hover:border-[#d5c9e5] hover:bg-[#f5f1fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><Settings2 size={15} /></button>
              <button type="button" title={`Open ${workflowIdentity(workflowDetailAssignment).name} workflow chat`} aria-label="Open this workflow's chat" onClick={() => { setWorkflowDetailId(null); openWorkflowChat(workflowDetailAssignment) }} className="grid h-9 w-9 place-items-center rounded-xl border border-[#e8e2f0] bg-white text-[#7764ae] transition hover:border-[#d5c9e5] hover:bg-[#f5f1fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1]"><MessageCircle size={15} /></button>
              <button type="button" onClick={() => void updateAssignment(workflowDetailAssignment, { status: workflowDetailAssignment.status === "active" ? "paused" : "active" })} disabled={Boolean(savingAssignmentId)} className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#e8e2f0] bg-white px-3 text-[10px] font-bold text-[#66558f] transition hover:border-[#d5c9e5] hover:bg-[#f5f1fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b7a8d1] disabled:cursor-wait disabled:opacity-50">
                {savingAssignmentId === workflowDetailAssignment.id ? <LoaderCircle size={14} className="animate-spin" /> : workflowDetailAssignment.status === "active" ? <Pause size={14} /> : <Play size={14} />}
                {workflowDetailAssignment.status === "active" ? "Pause workflow" : "Resume workflow"}
              </button>
            </div>
            <button type="button" onClick={() => setWorkflowDetailId(null)} className="h-9 self-end rounded-full bg-[#5e51a8] px-4 text-[11px] font-bold text-white transition hover:bg-[#50438f] sm:self-auto">Done</button>
          </footer>
        </section>
      </div>
    </Portal>}

    {generalSettingsOpen && settings && <Portal>
      <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#211d36]/50 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingMaster && !savingPresence) setGeneralSettingsOpen(false) }}>
        <section role="dialog" aria-modal="true" aria-labelledby="collabs-settings-title" onMouseDown={(event) => event.stopPropagation()} className="w-full max-w-xl overflow-hidden rounded-[26px] border border-[#e8e2f0] bg-white shadow-2xl">
          <header className="flex items-start gap-3 border-b border-[#eee9f4] bg-gradient-to-r from-[#f8f5fc] via-white to-[#fbf9fe] px-4 py-4 sm:px-6">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#f2edfb] text-[#66558f]"><Settings2 size={17} /></span>
            <div className="min-w-0 flex-1"><p className="text-[9px] font-extrabold uppercase tracking-[.14em] text-[#8679aa]">Account controls</p><h2 id="collabs-settings-title" className="mt-0.5 text-base font-extrabold text-[#2f2b54]">Collabs settings</h2><p className="mt-0.5 text-[11px] text-[#77718f]">General controls for your account workflows.</p></div>
            <button type="button" onClick={() => setGeneralSettingsOpen(false)} disabled={Boolean(savingMaster || savingPresence)} aria-label="Close Collabs settings" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#8a839a] transition hover:bg-[#f0edf5] disabled:opacity-50"><X size={16} /></button>
          </header>
          <div className="space-y-3 p-4 sm:p-6">
            <section className="flex items-center gap-4 rounded-2xl border border-[#eee9f4] bg-[#fcfbfe] p-4">
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-xs font-extrabold text-[#514786]">All workflows</h3><span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${settings.automationsEnabled && platformEnabled ? "bg-emerald-50 text-emerald-700" : "bg-[#f0edf5] text-[#77718f]"}`}>{!platformEnabled ? "Paused by platform" : settings.automationsEnabled ? "Enabled" : "Paused"}</span></div><p className="mt-1 text-[10px] leading-5 text-[#77718f]">Pause or resume scheduled and event-triggered workflows for this account. A run already in progress may finish; Manager chat stays available.</p>{!platformEnabled && <p role="status" className="mt-1 text-[10px] font-semibold text-amber-700">The platform has temporarily paused background workflows. Your preference will apply when they are re-enabled.</p>}</div>
              <button type="button" role="switch" aria-checked={settings.automationsEnabled === true} aria-label="Enable all Collabs workflows" onClick={() => void toggleMaster()} disabled={savingMaster} className={`relative inline-flex h-8 w-[58px] shrink-0 items-center rounded-full p-1 transition ${settings.automationsEnabled ? "bg-[#5e51a8]" : "bg-[#d4d0dc]"} disabled:cursor-wait disabled:opacity-60`}><span className={`grid h-6 w-6 place-items-center rounded-full bg-white text-[#5e51a8] shadow-sm transition-transform ${settings.automationsEnabled ? "translate-x-[26px]" : "translate-x-0"}`}>{savingMaster ? <LoaderCircle size={13} className="animate-spin" /> : settings.automationsEnabled ? <Play size={12} fill="currentColor" /> : <Pause size={12} />}</span></button>
            </section>
            <section className="flex items-center gap-4 rounded-2xl border border-[#eee9f4] p-4">
              <div className="min-w-0 flex-1"><h3 className="text-xs font-extrabold text-[#514786]">Collabs presence in Inbox</h3><p className="mt-1 text-[10px] leading-5 text-[#77718f]">Show a temporary visual cue when a Collab changes an inbox category.</p></div>
              <button type="button" role="switch" aria-checked={presenceEnabled} aria-label="Show Collabs presence indicators in Inbox" onClick={() => void togglePresence()} disabled={savingPresence} className={`relative inline-flex h-8 w-[58px] shrink-0 items-center rounded-full p-1 transition ${presenceEnabled ? "bg-[#5e51a8]" : "bg-[#d4d0dc]"} disabled:cursor-wait disabled:opacity-60`}><span className={`grid h-6 w-6 place-items-center rounded-full bg-white text-[#5e51a8] shadow-sm transition-transform ${presenceEnabled ? "translate-x-[26px]" : "translate-x-0"}`}>{savingPresence ? <LoaderCircle size={13} className="animate-spin" /> : presenceEnabled ? <Check size={12} /> : <Pause size={12} />}</span></button>
            </section>
          </div>
          <footer className="flex justify-end border-t border-[#eee9f4] bg-[#fcfbfe] px-4 py-3 sm:px-6"><button type="button" onClick={() => setGeneralSettingsOpen(false)} disabled={Boolean(savingMaster || savingPresence)} className="h-9 rounded-full bg-[#5e51a8] px-4 text-[11px] font-bold text-white transition hover:bg-[#50438f] disabled:opacity-50">Done</button></footer>
        </section>
      </div>
    </Portal>}

    {workflowSettingsAssignment && settings && <Portal>
      <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-[#211d36]/50 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !savingWorkflowSettingsId && !savingAssignmentId) setWorkflowSettingsId(null) }}>
        <section role="dialog" aria-modal="true" aria-labelledby="workflow-settings-title" onMouseDown={(event) => event.stopPropagation()} className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[26px] border border-[#e8e2f0] bg-white shadow-2xl">
          <header className="flex items-start gap-3 border-b border-[#eee9f4] bg-gradient-to-r from-[#f8f5fc] via-white to-[#fbf9fe] px-4 py-4 sm:px-6">
            <CollabMascot collabKey={`workflow:${workflowSettingsAssignment.automationId}`} name={workflowIdentity(workflowSettingsAssignment).name} size={40} />
            <div className="min-w-0 flex-1"><p className="text-[9px] font-extrabold uppercase tracking-[.14em] text-[#8679aa]">Workflow settings</p><h2 id="workflow-settings-title" className="mt-0.5 text-base font-extrabold text-[#2f2b54]">{workflowIdentity(workflowSettingsAssignment).name}</h2><p className="mt-0.5 text-[11px] text-[#77718f]">{workflowSettingsAssignment.title}</p></div>
            <button type="button" onClick={() => setWorkflowSettingsId(null)} disabled={Boolean(savingWorkflowSettingsId || savingAssignmentId)} aria-label="Close workflow settings" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#8a839a] transition hover:bg-[#f0edf5] disabled:opacity-50"><X size={16} /></button>
          </header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
            <section className="rounded-2xl border border-[#eee9f4] bg-[#fcfbfe] p-4">
              <div className="flex items-center justify-between gap-3"><h3 className="text-xs font-extrabold text-[#514786]">How this workflow behaves</h3><span className={`rounded-full border px-2.5 py-1 text-[9px] font-bold capitalize ${workflowSettingsAssignment.status === "active" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-[#e9e5ef] bg-white text-[#77718f]"}`}>{workflowSettingsAssignment.status}</span></div>
              {workflowSettingsAssignment.automationId === "inbox-auto-categorize" && <p className="mt-2 text-xs leading-5 text-[#6f6980]">New inbound messages and replies received during your current Max period enter a FIFO queue. The classifier reuses a fitting category; if none fits, it leaves the email uncategorized unless category creation is enabled. Older messages from before Max are not read or categorized. Manually assigned categories stay untouched.</p>}
              <div className="mt-3 flex flex-wrap gap-2 text-[9px] font-semibold text-[#817a92]"><span className="rounded-full bg-white px-2.5 py-1">{workflowSettingsAssignment.trigger === "event" ? "Event triggered" : "Scheduled"}</span><span className="rounded-full bg-white px-2.5 py-1">{workflowSettingsAssignment.approvalMode === "review" ? "Requires your review" : "Automatic within its rules"}</span></div>
            </section>

            <section className="rounded-2xl border border-[#eee9f4] p-4">
              <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-xs font-extrabold text-[#514786]">Workflow preferences</h3><p className="mt-1 text-[10px] leading-5 text-[#89839a]">Choose how much help you want. Changes save automatically.</p></div>{savingWorkflowSettingsId === workflowSettingsAssignment.id && <LoaderCircle size={15} className="animate-spin text-[#7764ae]" />}</div>

              {workflowSettingsAssignment.automationId === "inbox-auto-categorize" && <div className="space-y-3">
                <label className="flex items-start gap-3 rounded-xl bg-[#fcfbfe] p-3.5"><input type="checkbox" className="mt-0.5 accent-[#6658a8]" checked={settings.inboxCategoryWriteEnabled} disabled={Boolean(savingWorkflowSettingsId) || !settings.inboxReadEnabled} onChange={(event) => void saveWorkflowPreferences({ inboxCategoryWriteEnabled: event.target.checked })} /><span><span className="block text-[11px] font-bold text-[#514786]">Allow category changes</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">The workflow can apply a category to eligible conversations. Your manually chosen categories remain untouched.</span></span></label>
                <label className="flex items-start gap-3 rounded-xl bg-[#fcfbfe] p-3.5"><input type="checkbox" className="mt-0.5 accent-[#6658a8]" checked={settings.autoCategorizeCreateCategoriesEnabled} disabled={Boolean(savingWorkflowSettingsId) || !settings.inboxCategoryWriteEnabled} onChange={(event) => void saveWorkflowPreferences({ autoCategorizeCreateCategoriesEnabled: event.target.checked })} /><span><span className="block text-[11px] font-bold text-[#514786]">Allow creation of new categories</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">When enabled, the classifier can create a useful, reusable category if none of your existing ones fits. When off, it uses a fitting existing category or leaves the email uncategorized. Unclear cases stay uncategorized either way.</span></span></label>
                <p className="rounded-xl border border-[#eee9f4] px-3.5 py-3 text-[10px] leading-5 text-[#89839a]">Only new messages and eligible messages from your current Max period enter the queue. Older messages are not processed.</p>
              </div>}

              {workflowSettingsAssignment.automationId === "inbox-reply" && <div className="space-y-3">
                <label className="block rounded-xl bg-[#fcfbfe] p-3.5"><span className="block text-[11px] font-bold text-[#514786]">Default assistance</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">Choose whether the workflow should focus on understanding the email or also help prepare a response in its private chat.</span><select className="mt-2 h-9 w-full rounded-lg border border-[#e8e2f0] bg-white px-3 text-[11px] text-[#514786] outline-none focus:border-[#9b8ac7]" value={settings.inboxReplyResponseMode} disabled={Boolean(savingWorkflowSettingsId)} onChange={(event) => void saveWorkflowPreferences({ inboxReplyResponseMode: event.target.value as AiTeamSettings["inboxReplyResponseMode"] })}><option value="summarize">Summarize and ask what I want to do</option><option value="prepare_draft">Prepare a reply draft when I ask</option></select></label>
                <label className="flex items-start gap-3 rounded-xl bg-[#fcfbfe] p-3.5"><input type="checkbox" className="mt-0.5 accent-[#6658a8]" checked={settings.inboxReplyEnabled} disabled={Boolean(savingWorkflowSettingsId) || !settings.inboxReadEnabled} onChange={(event) => void saveWorkflowPreferences({ inboxReplyEnabled: event.target.checked })} /><span><span className="block text-[11px] font-bold text-[#514786]">Allow sending after I approve in chat</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">This allows the Manager to send only after your explicit instruction or confirmation. It does not authorize general automatic sending.</span></span></label>
                <label className="flex items-start gap-3 rounded-xl bg-[#fcfbfe] p-3.5"><input type="checkbox" className="mt-0.5 accent-[#6658a8]" checked={settings.autoReplyPublicSocialEnabled} disabled={Boolean(savingWorkflowSettingsId) || !settings.inboxReadEnabled || !settings.inboxReplyWorkflowEnabled || !settings.inboxReplyEnabled} onChange={(event) => void saveWorkflowPreferences({ autoReplyPublicSocialEnabled: event.target.checked })} /><span><span className="block text-[11px] font-bold text-[#514786]">Auto-handle clear, low-risk requests using public profile information</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">This is limited to a request for a connected public social handle already saved on your profile. Other questions, personal details, or unclear emails go to your private chat for review.</span></span></label>
              </div>}

              {workflowSettingsAssignment.automationId === "brand-opportunity" && <div className="space-y-3">
                <label className="block rounded-xl bg-[#fcfbfe] p-3.5"><span className="block text-[11px] font-bold text-[#514786]">Default help for an opportunity</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">Choose whether each case should begin with a summary or also prepare response options when you ask.</span><select className="mt-2 h-9 w-full rounded-lg border border-[#e8e2f0] bg-white px-3 text-[11px] text-[#514786] outline-none focus:border-[#9b8ac7]" value={settings.brandOpportunityResponseMode} disabled={Boolean(savingWorkflowSettingsId)} onChange={(event) => void saveWorkflowPreferences({ brandOpportunityResponseMode: event.target.value as AiTeamSettings["brandOpportunityResponseMode"] })}><option value="summarize">Summarize the offer and wait for my direction</option><option value="prepare_options">Prepare reply or negotiation options when I ask</option></select></label>
                <label className="block rounded-xl bg-[#fcfbfe] p-3.5"><span className="block text-[11px] font-bold text-[#514786]">Where Maven should organize opportunities</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">Choose whether new offers from the same brand share a chat or all offers appear together.</span><select className="mt-2 h-9 w-full rounded-lg border border-[#e8e2f0] bg-white px-3 text-[11px] text-[#514786] outline-none focus:border-[#9b8ac7]" value={settings.brandOpportunityChatMode} disabled={Boolean(savingWorkflowSettingsId)} onChange={(event) => void saveWorkflowPreferences({ brandOpportunityChatMode: event.target.value as AiTeamSettings["brandOpportunityChatMode"] })}><option value="per_brand">A separate chat for each brand</option><option value="single_chat">One chat for all brand opportunities</option></select></label>
                <label className="block rounded-xl bg-[#fcfbfe] p-3.5"><span className="block text-[11px] font-bold text-[#514786]">My deal guidance <span className="font-normal text-[#9690a4]">· optional</span></span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">Add general preferences such as your usual minimum rate, preferred deliverables, or deal breakers. You can change these any time.</span><textarea rows={4} maxLength={1200} className="mt-2 w-full resize-y rounded-lg border border-[#e8e2f0] bg-white px-3 py-2.5 text-[11px] leading-5 text-[#514786] outline-none placeholder:text-[#b2acbd] focus:border-[#9b8ac7]" value={settings.brandOpportunityGuidance} disabled={Boolean(savingWorkflowSettingsId)} placeholder="For example: I prefer paid video campaigns, and I review usage rights separately." onChange={(event) => setSettings((current) => current ? { ...current, brandOpportunityGuidance: event.target.value } : current)} onBlur={(event) => void saveWorkflowPreferences({ brandOpportunityGuidance: event.target.value })} /><span className="mt-1 block text-right text-[9px] text-[#a09aaa]">{settings.brandOpportunityGuidance.length}/1200</span></label>
                <p className="rounded-xl border border-[#eee9f4] px-3.5 py-3 text-[10px] leading-5 text-[#89839a]">Guidance helps prepare options; it never authorizes acceptance, negotiation, a signature, granting usage rights, or sending.</p>
              </div>}

              {workflowSettingsAssignment.automationId === "outreach-followup" && <div className="space-y-3">
                <label className="flex items-start gap-3 rounded-xl bg-[#fcfbfe] p-3.5"><input type="checkbox" className="mt-0.5 accent-[#6658a8]" checked={settings.outOfOfficeFollowupSchedulingEnabled} disabled={Boolean(savingWorkflowSettingsId) || !settings.inboxReadEnabled || !settings.outreachFollowupWorkflowEnabled} onChange={(event) => void saveWorkflowPreferences({ outOfOfficeFollowupSchedulingEnabled: event.target.checked })} /><span><span className="block text-[11px] font-bold text-[#514786]">Remind me when an explicit return date arrives</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">The reminder appears in this private workflow chat using your account time zone. If the year is unclear, it will not be scheduled automatically.</span></span></label>
                <div className="rounded-xl border border-[#eee9f4] px-3.5 py-3"><p className="text-[11px] font-bold text-[#514786]">What happens at the reminder?</p><p className="mt-1 text-[10px] leading-5 text-[#89839a]">The workflow asks whether you want a follow-up draft. It never sends an email on the reminder date.</p></div>
              </div>}

              {workflowSettingsAssignment.automationId === "brand-discovery" && <div className="space-y-3">
                <div className="rounded-xl bg-[#fcfbfe] p-3.5"><p className="text-[11px] font-bold text-[#514786]">Brand categories</p><p className="mt-1 text-[10px] leading-5 text-[#89839a]">Choose up to six directory categories. We match these against brands’ saved tags.</p><div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">{brandCategoryOptions.map((category) => { const selected = settings.brandDiscoveryCategories.includes(category.id); return <button key={category.id} type="button" disabled={Boolean(savingWorkflowSettingsId)} aria-pressed={selected} onClick={() => { const next = selected ? settings.brandDiscoveryCategories.filter((value) => value !== category.id) : [...settings.brandDiscoveryCategories, category.id].slice(0, 6); void saveWorkflowPreferences({ brandDiscoveryCategories: next }) }} className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${selected ? "border-[#8e7bb4] bg-[#f1ecf8] text-[#514786]" : "border-[#e8e2f0] bg-white text-[#77718f] hover:bg-[#f8f5fc]"}`}>{category.id}<span className="ml-1 opacity-60">{category.amount}</span></button> })}{brandCategoryOptions.length === 0 && <span className="text-[10px] text-[#89839a]">Brand categories are temporarily unavailable.</span>}</div></div>
                <label className="flex items-start gap-3 rounded-xl bg-[#fcfbfe] p-3.5"><input type="checkbox" className="mt-0.5 accent-[#6658a8]" checked={settings.brandDiscoveryUseProfile} disabled={Boolean(savingWorkflowSettingsId)} onChange={(event) => void saveWorkflowPreferences({ brandDiscoveryUseProfile: event.target.checked })} /><span><span className="block text-[11px] font-bold text-[#514786]">Also match my saved niche and bio</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">Uses the niche and bio in your creator profile as search terms. It does not infer audience demographics or promise a fit.</span></span></label>
                <label className="flex items-start gap-3 rounded-xl bg-[#fcfbfe] p-3.5"><input type="checkbox" className="mt-0.5 accent-[#6658a8]" checked={settings.brandDiscoveryExcludeContacted} disabled={Boolean(savingWorkflowSettingsId)} onChange={(event) => void saveWorkflowPreferences({ brandDiscoveryExcludeContacted: event.target.checked })} /><span><span className="block text-[11px] font-bold text-[#514786]">Hide brands I already contacted successfully</span><span className="mt-1 block text-[10px] leading-5 text-[#89839a]">Uses sent or delivered WeCollab outreach for this account.</span></span></label>
                <div className="grid gap-3 sm:grid-cols-2"><label className="block rounded-xl bg-[#fcfbfe] p-3.5"><span className="block text-[11px] font-bold text-[#514786]">Suggestions per search</span><select className="mt-2 h-9 w-full rounded-lg border border-[#e8e2f0] bg-white px-3 text-[11px] text-[#514786] outline-none focus:border-[#9b8ac7]" value={settings.brandDiscoveryMaxResults} disabled={Boolean(savingWorkflowSettingsId)} onChange={(event) => void saveWorkflowPreferences({ brandDiscoveryMaxResults: Number(event.target.value) as AiTeamSettings["brandDiscoveryMaxResults"] })}><option value={3}>3 brands</option><option value={5}>5 brands</option><option value={10}>10 brands</option></select></label><label className="block rounded-xl bg-[#fcfbfe] p-3.5"><span className="block text-[11px] font-bold text-[#514786]">Search schedule</span><select className="mt-2 h-9 w-full rounded-lg border border-[#e8e2f0] bg-white px-3 text-[11px] text-[#514786] outline-none focus:border-[#9b8ac7]" value={settings.brandDiscoveryIntervalHours} disabled={Boolean(savingWorkflowSettingsId)} onChange={(event) => void saveWorkflowPreferences({ brandDiscoveryIntervalHours: Number(event.target.value) as AiTeamSettings["brandDiscoveryIntervalHours"] })}><option value={168}>Weekly</option><option value={336}>Every two weeks</option><option value={720}>Monthly</option></select></label></div>
                <p className="rounded-xl border border-[#eee9f4] px-3.5 py-3 text-[10px] leading-5 text-[#89839a]">Each scheduled search creates a private chat with its matching reasons. You choose each brand, review the recipient and pitch, and confirm every email in the existing composer. Nothing is sent automatically.</p>
              </div>}
            </section>

            <p className="text-[10px] leading-5 text-[#9690a4]">Changes save immediately. The workflow card switch controls whether this workflow may run; the account-wide pause still takes precedence.</p>
          </div>
          <footer className="flex justify-end border-t border-[#eee9f4] bg-[#fcfbfe] px-4 py-3 sm:px-6"><button type="button" onClick={() => setWorkflowSettingsId(null)} disabled={Boolean(savingWorkflowSettingsId || savingAssignmentId)} className="h-9 rounded-full bg-[#5e51a8] px-4 text-[11px] font-bold text-white transition hover:bg-[#50438f] disabled:opacity-50">Done</button></footer>
        </section>
      </div>
    </Portal>}
  </main>
}
