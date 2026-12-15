import mongoose from "mongoose"
import { AiTeamActivityEvent } from "../models/aiTeamActivityEvent.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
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
      const updated: any = await AiTeamExecution.findOneAndUpdate(
        { _id: executionId, userId },
        { $inc: { activitySequence: 1 } },
        { new: true },
      ).select({ activitySequence: 1, assignmentId: 1 }).lean()
      if (!updated) return

      const collabId = safe?.agentId ? canonicalAiAgentId(safe.agentId) : null
      const identity = collabId ? getAiTeamCollabIdentity(collabId) : null
      const now = new Date()
      await AiTeamActivityEvent.create({
        userId,
        executionId,
        conversationId,
        assignmentId: updated.assignmentId || asObjectId(execution.assignmentId),
        sequence: Number(updated.activitySequence || 1),
        eventType,
        collabId,
        collabName: identity?.name || null,
        collabRole: identity?.role || null,
        stepKind: safe?.kind || null,
        toolName: safe?.toolName || null,
        stepStatus: safe?.status || null,
        executionStatus: ["running", "succeeded", "partial", "failed", "blocked", "skipped"].includes(status) ? status : "running",
        createdAt: now,
        expiresAt: new Date(now.getTime() + EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000),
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

    const updated: any = await AiTeamExecution.findOneAndUpdate(
      { _id: executionId, userId },
      { $inc: { activitySequence: 1 } },
      { new: true },
    ).select({ activitySequence: 1, conversationId: 1, assignmentId: 1, status: 1 }).lean()
    if (!updated) return

    const now = new Date()
    await AiTeamActivityEvent.create({
      userId,
      executionId,
      conversationId: updated.conversationId || null,
      assignmentId: updated.assignmentId || null,
      sequence: Number(updated.activitySequence || 1),
      eventType: "entity_changed",
      collabId,
      collabName: identity.name,
      collabRole: identity.role,
      stepKind: "tool",
      toolName: changeType === "categorized" ? "assign_creator_inbox_category" : "remove_creator_inbox_category",
      stepStatus: "succeeded",
      executionStatus: ["running", "succeeded", "partial"].includes(String(updated.status)) ? updated.status : "succeeded",
      entityType: "inbox_conversation",
      entityId,
      changeType,
      entityLabel: String(entityLabel || "").replace(/[\r\n\t<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || null,
      createdAt: now,
      expiresAt: new Date(now.getTime() + EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000),
    })
  } catch (error: any) {
    console.error("[ai-team] entity activity persistence failed:", String(error?.code || "activity_write_failed").slice(0, 100))
  }
}

export function serializeAiTeamActivityEvent(row: any) {
  return {
    id: String(row._id),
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
