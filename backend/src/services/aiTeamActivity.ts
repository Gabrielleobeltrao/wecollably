import mongoose from "mongoose"
import { AiTeamActivityEvent } from "../models/aiTeamActivityEvent.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { canonicalAiAgentId, getAiTeamCollabIdentity } from "./aiTeamCatalog.js"

const EVENT_RETENTION_DAYS = 90

function asObjectId(value: unknown) {
  const text = String(value || "")
  return mongoose.isValidObjectId(text) ? new mongoose.Types.ObjectId(text) : null
}

function safeStep(step: any) {
  const value = step?.toObject ? step.toObject() : step || {}
  return {
    agentId: String(value.agentId || "").slice(0, 80),
    agentName: String(value.agentName || "Collab").slice(0, 100),
    kind: ["manager", "department_manager", "specialist", "workflow", "tool", "policy"].includes(value.kind) ? value.kind : "tool",
    status: ["succeeded", "failed", "skipped", "blocked"].includes(value.status) ? value.status : "succeeded",
    toolName: value.toolName ? String(value.toolName).slice(0, 100) : null,
  }
}

type ActivityEventInput = {
  userId: mongoose.Types.ObjectId
  executionId: mongoose.Types.ObjectId
  conversationId?: mongoose.Types.ObjectId | null
  assignmentId?: mongoose.Types.ObjectId | null
  eventType: "run_started" | "step" | "run_finished" | "entity_changed"
  collabId?: string | null
  collabName?: string | null
  collabRole?: "LEAD" | "MANAGER" | "SPECIALIST" | null
  stepKind?: "manager" | "department_manager" | "specialist" | "workflow" | "tool" | "policy" | null
  toolName?: string | null
  stepStatus?: "succeeded" | "failed" | "skipped" | "blocked" | null
  executionStatus: "running" | "succeeded" | "partial" | "failed" | "blocked" | "skipped"
  entityType?: "inbox_conversation" | null
  entityId?: mongoose.Types.ObjectId | null
  changeType?: "categorized" | "uncategorized" | null
  entityLabel?: string | null
}

/**
 * Append an event with a monotonic cursor shared by all processes for one
 * account. The cursor increment and event insert commit together; a client
 * can safely resume with `streamSequence` without relying on ObjectId order.
 */
async function appendActivityEvent(input: ActivityEventInput) {
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      const execution: any = await AiTeamExecution.findOneAndUpdate(
        { _id: input.executionId, userId: input.userId },
        { $inc: { activitySequence: 1 } },
        { new: true, session },
      ).select({ activitySequence: 1, assignmentId: 1, conversationId: 1 }).lean()
      if (!execution) return

      const settings: any = await AiTeamSettings.findOneAndUpdate(
        { userId: input.userId },
        { $inc: { collabsActivitySequence: 1 }, $setOnInsert: { userId: input.userId } },
        { new: true, upsert: true, setDefaultsOnInsert: true, session },
      ).select({ collabsActivitySequence: 1 }).lean()
      const now = new Date()
      await AiTeamActivityEvent.create([{
        ...input,
        conversationId: input.conversationId || execution.conversationId || null,
        assignmentId: input.assignmentId || execution.assignmentId || null,
        sequence: Number(execution.activitySequence || 1),
        streamSequence: Number(settings?.collabsActivitySequence || 1),
        createdAt: now,
        expiresAt: new Date(now.getTime() + EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000),
      }], { session })
    })
  } finally {
    await session.endSession()
  }
}

export type AiTeamActivityCursor = {
  sequence: number
  replay?: { highWater: number; offset: number }
}

/** Parse numeric live cursors and resumable initial-history cursors. */
export function parseAiTeamActivityCursor(value: unknown): AiTeamActivityCursor | null {
  const text = String(value || "").trim()
  const liveMatch = /^(\d+)$/.exec(text)
  if (liveMatch) {
    const sequence = Number(liveMatch[1])
    return Number.isSafeInteger(sequence) && sequence >= 0 ? { sequence } : null
  }

  const replayMatch = /^history:(\d+):(\d+):([a-f\d]{24})$/i.exec(text)
  if (replayMatch) {
    const highWater = Number(replayMatch[1])
    const offset = Number(replayMatch[2])
    return Number.isSafeInteger(highWater) && highWater >= 0 && Number.isSafeInteger(offset) && offset >= 0
      ? { sequence: highWater, replay: { highWater, offset } }
      : null
  }

  // Cursor format emitted before replay became resumable. Restart that small
  // history window to avoid skipping entries if the old stream disconnected
  // while the replay was still in flight.
  const previousReplayMatch = /^history:(\d+):([a-f\d]{24})$/i.exec(text)
  if (previousReplayMatch) {
    const highWater = Number(previousReplayMatch[1])
    return Number.isSafeInteger(highWater) && highWater >= 0
      ? { sequence: highWater, replay: { highWater, offset: -1 } }
      : null
  }

  return null
}

export function makeAiTeamActivityHistoryEventId(highWater: number, offset: number, eventId: unknown) {
  return `history:${Math.max(0, Math.floor(highWater))}:${Math.max(0, Math.floor(offset))}:${String(eventId || "")}`
}

/**
 * Persist real execution changes as an account-scoped event stream. The
 * existing execution document remains the full trace; these events contain
 * only identity/status/tool labels, never prompts, email contents, or model
 * reasoning. Event write failures cannot fail the underlying workflow.
 */
export function trackAiTeamExecutionActivity(execution: any, options: { recordStart?: boolean } = {}) {
  if (!execution?._id || !asObjectId(execution.userId) || !Array.isArray(execution.steps)) return () => Promise.resolve()

  const userId = asObjectId(execution.userId)!
  const executionId = asObjectId(execution._id)!
  const conversationId = asObjectId(execution.conversationId)
  let queue = Promise.resolve()
  let finishedStatus: string | null = null

  const enqueue = (eventType: "run_started" | "step" | "run_finished", status: string, step?: any) => {
    queue = queue.then(async () => {
      const safe = step ? safeStep(step) : null
      const collabId = safe?.agentId ? canonicalAiAgentId(safe.agentId) : null
      const identity = collabId ? getAiTeamCollabIdentity(collabId) : null
      const allowedStatus: ActivityEventInput["executionStatus"] = ["running", "succeeded", "partial", "failed", "blocked", "skipped"].includes(status)
        ? status as ActivityEventInput["executionStatus"]
        : "running"
      await appendActivityEvent({
        userId,
        executionId,
        conversationId,
        eventType,
        collabId,
        collabName: identity?.name || null,
        collabRole: identity?.role === "WORKFLOW" ? null : identity?.role || null,
        stepKind: safe?.kind || null,
        toolName: safe?.toolName || null,
        stepStatus: safe?.status || null,
        executionStatus: allowedStatus,
      })
    }).catch((error: any) => {
      console.error("[ai-team] activity event persistence failed:", String(error?.code || "activity_write_failed").slice(0, 100))
    })
  }

  if (options.recordStart !== false) enqueue("run_started", "running")

  const steps = execution.steps
  const originalPush = steps.push.bind(steps)
  Object.defineProperty(steps, "push", {
    configurable: true,
    value: (...newSteps: any[]) => {
      const result = originalPush(...newSteps)
      for (const step of newSteps) enqueue("step", String(execution.status || "running"), step)
      return result
    },
  })

  const originalSave = execution.save.bind(execution)
  Object.defineProperty(execution, "save", {
    configurable: true,
    value: async (...args: any[]) => {
      await queue
      const saved = await originalSave(...args)
      const status = String(saved?.status || execution.status || "running")
      if (status !== "running" && status !== finishedStatus) {
        finishedStatus = status
        enqueue("run_finished", status)
        await queue
      }
      return saved
    },
  })

  return () => queue
}

/** Persist a real, successful entity mutation for Collabs presence. The
 * account and execution must match; payloads intentionally exclude email
 * subjects, addresses, and message content. Persistence is best-effort so it
 * can never roll back or fail an already completed inbox action. */
export async function recordAiTeamEntityActivity({
  userId: rawUserId,
  executionId: rawExecutionId,
  collabId: rawCollabId,
  entityId: rawEntityId,
  changeType,
  entityLabel,
}: {
  userId: string
  executionId: string
  collabId: string
  entityId: string
  changeType: "categorized" | "uncategorized"
  entityLabel?: string | null
}) {
  try {
    const userId = asObjectId(rawUserId)
    const executionId = asObjectId(rawExecutionId)
    const entityId = asObjectId(rawEntityId)
    const collabId = canonicalAiAgentId(String(rawCollabId || ""))
    const identity = getAiTeamCollabIdentity(collabId)
    if (!userId || !executionId || !entityId || !identity || !["inbox-classifier", "inbox-operations-manager"].includes(collabId)) return

    await appendActivityEvent({
      userId,
      executionId,
      conversationId: null,
      eventType: "entity_changed",
      collabId,
      collabName: identity.name,
      collabRole: identity.role === "WORKFLOW" ? null : identity.role,
      stepKind: "tool",
      toolName: changeType === "categorized" ? "assign_creator_inbox_category" : "remove_creator_inbox_category",
      stepStatus: "succeeded",
      executionStatus: "succeeded",
      entityType: "inbox_conversation",
      entityId,
      changeType,
      entityLabel: String(entityLabel || "").replace(/[\r\n\t<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || null,
    })
  } catch (error: any) {
    console.error("[ai-team] entity activity persistence failed:", String(error?.code || "activity_write_failed").slice(0, 100))
  }
}

export function serializeAiTeamActivityEvent(row: any) {
  return {
    id: String(row._id),
    streamSequence: Number(row.streamSequence || 0),
    executionId: String(row.executionId),
    conversationId: row.conversationId ? String(row.conversationId) : null,
    assignmentId: row.assignmentId ? String(row.assignmentId) : null,
    sequence: Number(row.sequence || 0),
    eventType: row.eventType,
    collabId: row.collabId || null,
    collabName: row.collabName || null,
    collabRole: row.collabRole || null,
    stepKind: row.stepKind || null,
    toolName: row.toolName || null,
    stepStatus: row.stepStatus || null,
    executionStatus: row.executionStatus,
    entityType: row.entityType || null,
    entityId: row.entityId ? String(row.entityId) : null,
    changeType: row.changeType || null,
    entityLabel: row.entityLabel || null,
    createdAt: row.createdAt || null,
  }
}
