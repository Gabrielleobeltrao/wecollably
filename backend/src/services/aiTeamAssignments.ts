import mongoose from "mongoose"
import { AiTeamAssignment } from "../models/aiTeamAssignment.js"
import { getAiTeamCollabIdentity, type AiTeamCollabIdentity } from "./aiTeamCatalog.js"
import { getAiTeamChatWorkflowIdentity } from "./aiTeamChatScopes.js"

type AssignmentDefinition = {
  automationId: string
  collabId: string
  collabIds: string[]
  workflowIdentity: AiTeamCollabIdentity
  title: string
  trigger: "schedule" | "event"
  approvalMode: "automatic" | "review"
  enabled: (settings: any) => boolean
  intervalHours?: (settings: any) => number | null
  nextRunAt?: (settings: any) => Date | null
}

const DEFINITIONS: AssignmentDefinition[] = [
  {
    automationId: "max-inbox-auto-index", collabId: "inbox-classifier", collabIds: ["inbox-classifier"], title: "Prepare inbox search",
    workflowIdentity: getAiTeamChatWorkflowIdentity("workflow:max-inbox-auto-index")!,
    trigger: "schedule", approvalMode: "automatic",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.inboxAutoIndexEnabled === true && settings?.inboxReadEnabled === true && settings?.inboxAutoIndexUserDisabled !== true && Boolean(settings?.maxInboxDataEligibleSince),
    nextRunAt: (settings) => settings?.nextInboxAutoIndexAt ? new Date(settings.nextInboxAutoIndexAt) : null,
  },
  {
    automationId: "inbox-auto-categorize", collabId: "inbox-classifier", collabIds: [], title: "Organize inbox categories",
    workflowIdentity: getAiTeamChatWorkflowIdentity("workflow:inbox-auto-categorize")!,
    trigger: "event", approvalMode: "automatic",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.autoCategorizeEnabled === true && settings?.inboxReadEnabled === true && settings?.inboxCategoryWriteEnabled === true && Boolean(settings?.maxInboxDataEligibleSince),
  },
  {
    automationId: "inbox-reply", collabId: "inbox-classifier", collabIds: ["reply-draft-assistant"], title: "Inbox Reply",
    workflowIdentity: getAiTeamChatWorkflowIdentity("workflow:inbox-reply")!, trigger: "event", approvalMode: "review",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.inboxReplyWorkflowEnabled === true && settings?.inboxReadEnabled === true && Boolean(settings?.maxInboxDataEligibleSince),
  },
  {
    automationId: "brand-opportunity", collabId: "inbox-classifier", collabIds: ["creator-writing-manager", "pitch-writer"], title: "Brand Opportunity",
    workflowIdentity: getAiTeamChatWorkflowIdentity("workflow:brand-opportunity")!, trigger: "event", approvalMode: "review",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.brandOpportunityWorkflowEnabled === true && settings?.inboxReadEnabled === true && Boolean(settings?.maxInboxDataEligibleSince),
  },
  {
    automationId: "outreach-followup", collabId: "inbox-classifier", collabIds: ["follow-up-operations-manager", "follow-up-writer"], title: "Outreach Follow-up",
    workflowIdentity: getAiTeamChatWorkflowIdentity("workflow:outreach-followup")!, trigger: "event", approvalMode: "review",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.outreachFollowupWorkflowEnabled === true && settings?.inboxReadEnabled === true && Boolean(settings?.maxInboxDataEligibleSince),
  },
  {
    automationId: "brand-discovery", collabId: "brand-intelligence-manager", collabIds: ["brand-intelligence-manager", "creator-writing-manager", "pitch-writer", "brand-enrichment-specialist"], title: "Brand Outreach",
    workflowIdentity: getAiTeamChatWorkflowIdentity("workflow:brand-discovery")!, trigger: "schedule", approvalMode: "review",
    enabled: (settings) => settings?.automationsEnabled !== false && settings?.brandDiscoveryEnabled === true && settings?.brandSearchEnabled !== false && Boolean(settings?.brandDiscoveryCategories?.length || settings?.brandDiscoveryUseProfile),
    intervalHours: (settings) => [168, 336, 720].includes(Number(settings?.brandDiscoveryIntervalHours)) ? Number(settings.brandDiscoveryIntervalHours) : 168,
    nextRunAt: (settings) => settings?.brandDiscoveryNextRunAt ? new Date(settings.brandDiscoveryNextRunAt) : new Date(),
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

  // Remove durable assignments for workflows retired from the product.
  await AiTeamAssignment.deleteMany({
    userId: userObjectId,
    automationId: { $nin: DEFINITIONS.map((definition) => definition.automationId) },
  })

  return AiTeamAssignment.find({ userId: userObjectId }).sort({ title: 1 }).lean()
}

export function serializeAiTeamAssignment(row: any) {
  const collabId = String(row.collabId || "")
  const collabIdentity = getAiTeamCollabIdentity(collabId)
  const definition = DEFINITIONS.find((item) => item.automationId === String(row.automationId))
  const collabIdentities = (definition?.collabIds || [collabId])
    .map((agentId) => ({ agentId, identity: getAiTeamCollabIdentity(agentId) }))
    .filter((item): item is { agentId: string; identity: NonNullable<ReturnType<typeof getAiTeamCollabIdentity>> } => item.identity !== null)
  return {
    id: String(row._id),
    userId: String(row.userId),
    automationId: String(row.automationId),
    collabId,
    collabIdentity: definition ? (collabIdentities[0]?.identity || null) : collabIdentity,
    collabIdentities,
    workflowIdentity: definition?.workflowIdentity || null,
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

/** Creator-facing assignment endpoints must never expose internal admin jobs. */
export function isCreatorVisibleAssignment(automationId: string) {
  return automationId !== "max-inbox-auto-index"
}
