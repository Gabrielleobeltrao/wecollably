import mongoose from "mongoose"
import { AiTeamAssignment } from "../models/aiTeamAssignment.js"
import { getAiTeamCollabIdentity } from "./aiTeamCatalog.js"

type AssignmentDefinition = {
  automationId: string
  collabId: string
  title: string
  trigger: "schedule" | "event"
  approvalMode: "automatic" | "review"
  enabled: (settings: any) => boolean
  intervalHours?: (settings: any) => number | null
  nextRunAt?: (settings: any) => Date | null
}

const DEFINITIONS: AssignmentDefinition[] = [
  {
    automationId: "max-inbox-auto-index", collabId: "inbox-classifier", title: "Prepare inbox search",
    trigger: "schedule", approvalMode: "automatic",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.inboxAutoIndexEnabled === true && settings?.inboxReadEnabled === true && settings?.inboxAutoIndexUserDisabled !== true,
    nextRunAt: (settings) => settings?.nextInboxAutoIndexAt ? new Date(settings.nextInboxAutoIndexAt) : null,
  },
  {
    automationId: "inbox-auto-categorize", collabId: "inbox-classifier", title: "Organize inbox categories",
    trigger: "schedule", approvalMode: "automatic",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.autoCategorizeEnabled === true && settings?.inboxReadEnabled === true && settings?.inboxCategoryWriteEnabled === true,
    intervalHours: (settings) => Number(settings?.autoCategorizeIntervalHours || 24),
    nextRunAt: (settings) => settings?.nextAutoCategorizeAt ? new Date(settings.nextAutoCategorizeAt) : null,
  },
  {
    automationId: "inbox-digest", collabId: "inbox-classifier", title: "Summarize new inbox messages",
    trigger: "schedule", approvalMode: "automatic",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.inboxDigestEnabled === true && settings?.inboxReadEnabled === true,
    intervalHours: (settings) => Number(settings?.inboxDigestIntervalHours || 168),
    nextRunAt: (settings) => settings?.nextInboxDigestAt ? new Date(settings.nextInboxDigestAt) : null,
  },
  {
    automationId: "inbound-triage", collabId: "inbox-classifier", title: "Review incoming messages",
    trigger: "event", approvalMode: "review",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.inboxReplyTriageEnabled === true && settings?.inboxReadEnabled === true,
  },
  {
    automationId: "auto-reply", collabId: "inbox-operations-manager", title: "Send eligible PR acknowledgements",
    trigger: "event", approvalMode: "automatic",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.inboxAutoReplyGiftOnlyEnabled === true && settings?.inboxReplyTriageEnabled === true && settings?.inboxReplyEnabled === true,
  },
]

/** Keep legacy Manager settings and their durable assignment records in sync. */
export async function syncAiTeamAssignmentsFromSettings(userId: string, settings: any, updatedByUserId?: string) {
  if (!mongoose.isValidObjectId(userId)) return []
  const userObjectId = new mongoose.Types.ObjectId(userId)
  const updatedBy = updatedByUserId && mongoose.isValidObjectId(updatedByUserId)
    ? new mongoose.Types.ObjectId(updatedByUserId)
    : userObjectId

  await Promise.all(DEFINITIONS.map((definition) => {
    const active = definition.enabled(settings)
    const nextRunAt = active && definition.nextRunAt ? definition.nextRunAt(settings) : null
    return AiTeamAssignment.updateOne(
      { userId: userObjectId, automationId: definition.automationId, assignmentKey: "default" },
      {
        $set: {
          collabId: definition.collabId,
          title: definition.title,
          trigger: definition.trigger,
          status: active ? "active" : "paused",
          approvalMode: definition.approvalMode,
          timezone: String(settings?.timezone || "UTC").slice(0, 80),
          intervalHours: definition.intervalHours ? definition.intervalHours(settings) : null,
          nextRunAt,
          updatedByUserId: updatedBy,
        },
        $setOnInsert: { userId: userObjectId, assignmentKey: "default" },
      },
      { upsert: true, runValidators: true, setDefaultsOnInsert: true },
    )
  }))

  return AiTeamAssignment.find({ userId: userObjectId }).sort({ title: 1 }).lean()
}

export function serializeAiTeamAssignment(row: any) {
  const collabId = String(row.collabId || "")
  const collabIdentity = getAiTeamCollabIdentity(collabId)
  return {
    id: String(row._id),
    userId: String(row.userId),
    automationId: String(row.automationId),
    collabId,
    collabIdentity,
    assignmentKey: String(row.assignmentKey || "default"),
    title: String(row.title || "Automation"),
    trigger: row.trigger,
    status: row.status,
    approvalMode: row.approvalMode,
    timezone: String(row.timezone || "UTC"),
    intervalHours: row.intervalHours == null ? null : Number(row.intervalHours),
    nextRunAt: row.nextRunAt || null,
    lastRunAt: row.lastRunAt || null,
    lastExecutionId: row.lastExecutionId ? String(row.lastExecutionId) : null,
    updatedAt: row.updatedAt || null,
  }
}
