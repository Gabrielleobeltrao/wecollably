import { useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { X } from "lucide-react"
import CollabMascot from "./CollabMascot"
import {
  API_ORIGIN,
  getCreatorManagerSettings,
  listCreatorManagerAssignmentRuns,
  listCreatorManagerAssignments,
  type AiTeamAssignment,
} from "../lib/api"

type ActivityEvent = {
  id?: string
  executionId: string
  assignmentId: string | null
  collabId: string | null
  eventType: "run_started" | "step" | "run_finished" | "entity_changed"
  executionStatus: "running" | "succeeded" | "partial" | "failed" | "blocked" | "skipped"
  entityType?: "inbox_conversation" | null
  entityId?: string | null
  changeType?: "categorized" | "uncategorized" | null
  entityLabel?: string | null
  createdAt: string
}

type HomeMessage = {
  id: string
  assignmentId: string | null
  collabKey: string
  name: string
  message: string
  href: string
  at: number
  preview?: boolean
}

type CategorizationBatch = {
  assignmentId: string
  conversationIds: Set<string>
  categoryLabels: Set<string>
}

const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000
const CATEGORY_MESSAGE_THRESHOLD = 3

function workflowName(assignment: AiTeamAssignment) {
  return assignment.workflowIdentity?.name || assignment.collabIdentity?.name || assignment.title
}

function workflowCollabKey(assignment: AiTeamAssignment) {
  return `workflow:${assignment.automationId}`
}

function summarizeWorkflowResult(assignment: AiTeamAssignment, resultSummary: string): Omit<HomeMessage, "id" | "assignmentId" | "at"> | null {
  if (assignment.automationId === "brand-discovery") {
    const match = /^Found (\d+) directory brands?/i.exec(resultSummary)
    const count = match ? Number(match[1]) : 0
    if (count < 1) return null
    return {
      collabKey: workflowCollabKey(assignment),
      name: workflowName(assignment),
      message: `I found ${count} brand matches ready for you to review.`,
      href: "/collabs",
    }
  }

  if (assignment.automationId === "inbox-reply" && /created or reused one Inbox Reply case/i.test(resultSummary)) {
    return {
      collabKey: workflowCollabKey(assignment),
      name: workflowName(assignment),
      message: "I opened a private chat for a brand message that needs your review.",
      href: "/collabs",
    }
  }

  if (assignment.automationId === "brand-opportunity" && /created or reused one Brand Opportunity case/i.test(resultSummary)) {
    return {
      collabKey: workflowCollabKey(assignment),
      name: workflowName(assignment),
      message: "A brand offer is ready for you to review in a private chat.",
      href: "/collabs",
    }
  }

  if (assignment.automationId === "outreach-followup") {
    const reminder = /A reminder is scheduled for ([^.]+?) at 9:00 AM/i.exec(resultSummary)
    if (reminder) {
      return {
        collabKey: workflowCollabKey(assignment),
        name: workflowName(assignment),
        message: `I set a follow-up reminder for ${reminder[1]}.`,
        href: "/collabs",
      }
    }
    if (/created or reused one .+ case/i.test(resultSummary)) {
      return {
        collabKey: workflowCollabKey(assignment),
        name: workflowName(assignment),
        message: "I opened a private chat to help plan a follow-up.",
        href: "/collabs",
      }
    }
  }

  return null
}

export default function HomeCollabMessage({ userId, previewDemo = false }: { userId: string; previewDemo?: boolean }) {
  const [activeAssignments, setActiveAssignments] = useState<AiTeamAssignment[]>([])
  const [message, setMessage] = useState<HomeMessage | null>(null)
  const [dismissedId, setDismissedId] = useState<string | null>(null)
  const batchesRef = useRef(new Map<string, CategorizationBatch>())
  const processedEventsRef = useRef(new Set<string>())

  useEffect(() => {
    let alive = true
    const refreshAssignments = async () => {
      try {
        const [assignmentsResult, settingsResult] = await Promise.all([
          listCreatorManagerAssignments(),
          getCreatorManagerSettings(),
        ])
        if (!alive) return
        const mayRun = settingsResult.settings.automationsEnabled && assignmentsResult.platformEnabled
        setActiveAssignments(mayRun ? assignmentsResult.assignments.filter((assignment) => assignment.status === "active") : [])
      } catch {
        if (alive) setActiveAssignments([])
      }
    }

    void refreshAssignments()
    window.addEventListener("wecollably:manager-workflows-updated", refreshAssignments)
    return () => {
      alive = false
      window.removeEventListener("wecollably:manager-workflows-updated", refreshAssignments)
    }
  }, [userId])

  useEffect(() => {
    if (!activeAssignments.length) return
    const activeById = new Map(activeAssignments.map((assignment) => [assignment.id, assignment]))
    const stream = new EventSource(`${API_ORIGIN}/ai-team/manager/activity`, { withCredentials: true })

    stream.onmessage = (incoming) => {
      try {
        const event = JSON.parse(incoming.data) as ActivityEvent
        const eventId = incoming.lastEventId || event.id
        if (eventId && processedEventsRef.current.has(eventId)) return
        if (eventId) {
          processedEventsRef.current.add(eventId)
          if (processedEventsRef.current.size > 200) processedEventsRef.current.clear()
        }

        // Old replay entries should not surface as fresh Home notifications.
        const createdAt = new Date(event.createdAt).getTime()
        if (!Number.isFinite(createdAt) || Date.now() - createdAt > RECENT_WINDOW_MS) return
        const previousBatch = batchesRef.current.get(event.executionId)
        const assignment = (event.assignmentId ? activeById.get(event.assignmentId) : undefined)
          || (previousBatch ? activeById.get(previousBatch.assignmentId) : undefined)
          || (event.collabId === "inbox-classifier" ? activeAssignments.find((item) => item.automationId === "inbox-auto-categorize") : undefined)
        if (!assignment) return

        if (assignment.automationId === "inbox-auto-categorize" && event.eventType === "entity_changed" && event.changeType === "categorized" && event.entityId) {
          const current = batchesRef.current.get(event.executionId) || {
            assignmentId: assignment.id,
            conversationIds: new Set<string>(),
            categoryLabels: new Set<string>(),
          }
          current.conversationIds.add(event.entityId)
          if (event.entityLabel) current.categoryLabels.add(event.entityLabel)
          batchesRef.current.set(event.executionId, current)
          return
        }

        if (event.eventType !== "run_finished" || !["succeeded", "partial"].includes(event.executionStatus)) return

        if (assignment.automationId === "inbox-auto-categorize") {
          const batch = batchesRef.current.get(event.executionId)
          batchesRef.current.delete(event.executionId)
          const count = batch?.conversationIds.size || 0
          if (count < CATEGORY_MESSAGE_THRESHOLD) return
          const categoryLabel = batch?.categoryLabels.size === 1 ? [...batch.categoryLabels][0] : null
          setMessage({
            id: event.executionId,
            assignmentId: assignment.id,
            collabKey: workflowCollabKey(assignment),
            name: workflowName(assignment),
            message: `I organized ${count}+ email conversations${categoryLabel ? ` in ${categoryLabel}` : " into inbox categories"}.`,
            href: "/inbox",
            at: createdAt,
          })
          setDismissedId(null)
          return
        }

        void listCreatorManagerAssignmentRuns(assignment.id, 8).then(({ runs }) => {
          const run = runs.find((item) => item.id === event.executionId)
          if (!run || run.status !== "succeeded" && run.status !== "partial") return
          const summary = summarizeWorkflowResult(assignment, run.resultSummary)
          if (!summary) return
          setMessage({ ...summary, id: event.executionId, assignmentId: assignment.id, at: createdAt })
          setDismissedId(null)
        }).catch(() => undefined)
      } catch {
        // Ignore malformed activity events and keep the stream open.
      }
    }

    return () => stream.close()
  }, [activeAssignments, userId])

  const canShowRealMessage = Boolean(message && message.assignmentId && activeAssignments.some((assignment) => assignment.id === message.assignmentId))
  const previewMessage: HomeMessage = {
    id: "demo-collab-message-preview",
    assignmentId: null,
    collabKey: "workflow:inbox-auto-categorize",
    name: "Prism",
    message: "I organized 4 email conversations into your inbox categories.",
    href: "/inbox",
    at: Date.now(),
    preview: true,
  }
  const visibleMessage = canShowRealMessage ? message : previewDemo ? previewMessage : null
  if (!visibleMessage || dismissedId === visibleMessage.id) return null

  return <div className="flex w-full items-center justify-end gap-2 sm:w-auto sm:max-w-[360px] sm:justify-end">
    <div className="relative min-w-0 flex-1 rounded-2xl rounded-br-sm bg-[#f4eff8] px-3 py-2.5 sm:flex-none">
      <div className="flex items-center gap-1.5">
        <span className="max-w-[110px] truncate text-[9px] font-extrabold text-[#66558f]">{visibleMessage.name}</span>
        {visibleMessage.preview
          ? <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-[#91879d]">Preview</span>
          : <span className="text-[9px] text-[#a29aaa]">· {Math.max(0, Math.floor((Date.now() - visibleMessage.at) / 60_000)) < 1 ? "now" : `${Math.floor((Date.now() - visibleMessage.at) / 60_000)}m ago`}</span>}
        <button type="button" aria-label="Dismiss Collab update" onClick={() => setDismissedId(visibleMessage.id)} className="ml-auto grid h-5 w-5 shrink-0 place-items-center rounded-full text-[#91879d] transition hover:bg-white/80 hover:text-[#514786]"><X size={11} /></button>
      </div>
      <Link to={visibleMessage.href} className="mt-0.5 block text-[11px] leading-4 text-[#514786] hover:underline">{visibleMessage.message}</Link>
    </div>
    <CollabMascot collabKey={visibleMessage.collabKey} name={visibleMessage.name} size={34} className="shrink-0" />
  </div>
}
