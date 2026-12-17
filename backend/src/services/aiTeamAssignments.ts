import mongoose from "mongoose"
import { AiTeamAssignment } from "../models/aiTeamAssignment.js"
import { getAiTeamCollabIdentity, type AiTeamCollabIdentity } from "./aiTeamCatalog.js"
import { getAiTeamChatWorkflowIdentity } from "./aiTeamChatScopes.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { User } from "../models/user.js"
import { isActiveMaxCreatorPlan, isCreatorWorkspaceAccount } from "./creatorPlanEntitlement.js"
import { Brand } from "../models/brand.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"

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

const WORKFLOW_SETTING_FIELDS: Record<string, string[]> = {
  "inbox-auto-categorize": ["autoCategorizeCreateCategoriesEnabled"],
  "inbox-reply": ["inboxReplyResponseMode"],
  "brand-opportunity": ["brandOpportunityResponseMode", "brandOpportunityGuidance"],
  "outreach-followup": ["outOfOfficeFollowupSchedulingEnabled"],
  "brand-discovery": ["brandDiscoveryCategories", "brandDiscoveryUseProfile", "brandDiscoveryExcludeContacted", "brandDiscoveryMaxResults", "brandDiscoveryIntervalHours"],
}

const WORKFLOW_REQUIRED_PERMISSIONS: Record<string, string[]> = {
  "inbox-auto-categorize": ["inboxReadEnabled", "inboxCategoryWriteEnabled"],
  "inbox-reply": ["inboxReadEnabled"],
  "brand-opportunity": ["inboxReadEnabled"],
  "outreach-followup": ["inboxReadEnabled"],
  "brand-discovery": [],
}

/** Apply a creator-approved Hub workflow change using the same account settings source of truth. */
export async function applyAiTeamWorkflowChange(input: {
  userId: string
  automationId: string
  status?: "active" | "paused"
  settingsPatch?: Record<string, unknown>
  permissionChanges?: string[]
}) {
  const userId = String(input.userId || "")
  if (!mongoose.isValidObjectId(userId)) throw new Error("assignment_id_invalid")
  const definition = DEFINITIONS.find((item) => item.automationId === input.automationId && item.automationId !== "max-inbox-auto-index")
  if (!definition || !WORKFLOW_SETTING_FIELDS[definition.automationId]) throw new Error("assignment_automation_unsupported")
  const user: any = await User.findById(userId).select({ role: 1, plan: 1, stripe: 1, planExpiresAt: 1, planGrantedAt: 1 }).lean()
  if (!user || !isCreatorWorkspaceAccount(user)) throw new Error("automatic_inbox_workflows_creator_only")
  if (!isActiveMaxCreatorPlan(user)) throw new Error("ai_max_plan_required")

  const userObjectId = new mongoose.Types.ObjectId(userId)
  let current: any = await AiTeamSettings.findOne({ userId: userObjectId }).lean()
  if (!current) current = await AiTeamSettings.create({ userId: userObjectId })
  if (input.status === "active" && current.automationsEnabled === false) throw new Error("automations_globally_paused")
  const requiredPermissions = input.status === "active" ? (WORKFLOW_REQUIRED_PERMISSIONS[definition.automationId] || []) : []
  const consentedPermissionChanges = [...new Set(input.permissionChanges || [])]
  if (consentedPermissionChanges.some((key) => !requiredPermissions.includes(key))) throw new Error("workflow_permission_change_invalid")
  const patch: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input.settingsPatch || {})) {
    if (!WORKFLOW_SETTING_FIELDS[definition.automationId].includes(key)) throw new Error("workflow_setting_unsupported")
    if (key === "brandDiscoveryCategories") {
      if (!Array.isArray(value) || value.length > 12 || value.some((item) => typeof item !== "string" || item.trim().length > 80)) throw new Error("workflow_setting_invalid")
      const requested = [...new Set(value.map((item) => String(item).trim()).filter(Boolean))]
      const savedTags = await Brand.distinct("tags", creatorVisibleBrandFilter()) as string[]
      const tagsByKey = new Map((savedTags || []).map((tag) => [String(tag).trim().toLowerCase(), String(tag).trim()]))
      const resolved = requested.map((tag) => tagsByKey.get(tag.toLowerCase()))
      if (resolved.some((tag) => !tag)) throw new Error("brand_discovery_category_invalid")
      patch[key] = [...new Set(resolved as string[])]
    } else if (key === "brandOpportunityGuidance") {
      if (typeof value !== "string" || value.length > 1200) throw new Error("workflow_setting_invalid")
      patch[key] = value.trim()
    } else if (key === "inboxReplyResponseMode") {
      if (!["summarize", "prepare_draft"].includes(String(value))) throw new Error("workflow_setting_invalid")
      patch[key] = value
    } else if (key === "brandOpportunityResponseMode") {
      if (!["summarize", "prepare_options"].includes(String(value))) throw new Error("workflow_setting_invalid")
      patch[key] = value
    } else if (key === "brandDiscoveryMaxResults") {
      if (![3, 5, 10].includes(Number(value))) throw new Error("workflow_setting_invalid")
      patch[key] = Number(value)
    } else if (key === "brandDiscoveryIntervalHours") {
      if (![168, 336, 720].includes(Number(value))) throw new Error("workflow_setting_invalid")
      patch[key] = Number(value)
    } else if (typeof value === "boolean") patch[key] = value
    else throw new Error("workflow_setting_invalid")
  }
  if (input.status === "active" && definition.automationId === "brand-discovery") {
    const useProfile = patch.brandDiscoveryUseProfile ?? current.brandDiscoveryUseProfile !== false
    const categories = patch.brandDiscoveryCategories ?? current.brandDiscoveryCategories ?? []
    if (!current.brandSearchEnabled || (!useProfile && !categories.length)) throw new Error("brand_discovery_requires_matching_source")
  }
  if (input.status === "active" && WORKFLOW_REQUIRED_PERMISSIONS[definition.automationId]?.length) {
    if (!current.maxInboxDataEligibleSince) throw new Error("max_inbox_data_window_unavailable")
    for (const permission of requiredPermissions) {
      if (current[permission] !== true && !consentedPermissionChanges.includes(permission)) throw new Error("workflow_permission_required")
      if (consentedPermissionChanges.includes(permission)) patch[permission] = true
    }
  }
  if (input.status) {
    const settingField: Record<string, string> = {
      "inbox-auto-categorize": "autoCategorizeEnabled", "inbox-reply": "inboxReplyWorkflowEnabled",
      "brand-opportunity": "brandOpportunityWorkflowEnabled", "outreach-followup": "outreachFollowupWorkflowEnabled",
      "brand-discovery": "brandDiscoveryEnabled",
    }
    patch[settingField[definition.automationId]] = input.status === "active"
    if (definition.automationId === "brand-discovery") patch.brandDiscoveryNextRunAt = input.status === "active" ? new Date() : null
    if (definition.automationId === "inbox-auto-categorize") patch.nextAutoCategorizeAt = null
  }
  patch.lastUpdatedByUserId = userObjectId
  current = await AiTeamSettings.findOneAndUpdate({ userId: userObjectId }, { $set: patch }, { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }).lean()
  let rows: any[]
  try { rows = await syncAiTeamAssignmentsFromSettings(userId, current, userId) }
  catch (error) {
    // Account settings are the source of truth. A stale display assignment can
    // be reconciled on the next list refresh without rolling back a confirmed
    // and already-persisted creator preference.
    console.error("[ai-team] assignment reconciliation failed after settings save:", String((error as any)?.code || "assignment_reconcile_failed").slice(0, 100))
    rows = await AiTeamAssignment.find({ userId: userObjectId }).sort({ title: 1 }).lean() as any[]
  }
  if (["inbox-auto-categorize", "inbox-reply", "brand-opportunity", "outreach-followup"].includes(definition.automationId) && input.status === "active") {
    void import("./aiInboxCategorizationQueue.js").then((queue) => queue.wakeAiInboxCategorizationQueue(userId)).catch((error) => console.warn("[ai-team] inbox workflow queue wake failed:", String((error as any)?.code || "queue_wake_failed").slice(0, 100)))
  }
  const row = rows.find((item: any) => String(item.automationId) === definition.automationId)
  return { settings: current, assignment: row ? serializeAiTeamAssignment(row) : null }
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
