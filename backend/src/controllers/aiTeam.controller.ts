import { Request, Response } from "express"
import mongoose from "mongoose"
import { User, hasFollowups, hasOpenedNoReply } from "../models/user.js"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { AiTeamActivityEvent } from "../models/aiTeamActivityEvent.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { AiTeamPlatformControl } from "../models/aiTeamPlatformControl.js"
import { AiTeamAssignment } from "../models/aiTeamAssignment.js"
import { AiEmailAnalysis } from "../models/aiEmailAnalysis.js"
import { Conversation } from "../models/conversation.js"
import { InboxCategory } from "../models/inboxCategory.js"
import { Message } from "../models/message.js"
import { Brand } from "../models/brand.js"
import { AI_AGENT_MODEL_CONFIG, AI_MANAGER_HANDOFF_AGENT_IDS, AI_TEAM_AGENT_TAGS, AI_TEAM_AGENTS, AI_TEAM_AUTOMATION_TAGS, AI_TEAM_AUTOMATIONS, AI_TEAM_COLLAB_IDENTITIES, AI_TEAM_DEPARTMENTS, AI_TEAM_TOOL_TAGS, AI_TEAM_TOOLS, canonicalAiAgentId, getAiAgentInputContract, getAiAgentModelConfig, getAiTeamCollabIdentity } from "../services/aiTeamCatalog.js"
import { AiTeamError, analyzeCreatorInboundReplyMetadata, appendAutomationMessage, createAutomationExecution, createScheduledDigest, decideCreatorUsernameChange, ensureMaxInboxAutoIndexSettings, executeCreatorManagerRequest, getAiTeamSettings, getAiTeamUser, isActiveMaxInboxPlan, isActiveMaxCreatorPlan, loadNewInboundForDigest, loadUncategorizedInboxSince, runMaxInboxAutoIndexBatch, classifyAndOrganizeInbox, sanitizeManagerEmailHtml } from "../services/aiTeamManager.js"
import { getAiCreditsStatus } from "../services/aiCredits.js"
import { isVoyageConfigured, isVoyageVectorSearchConfigured } from "../services/voyageEmbeddings.js"
import { AiProviderUsage } from "../models/aiProviderUsage.js"
import { recordAiProviderUsage } from "../services/aiProviderUsage.js"
import { invalidateInboxSummary } from "../services/inboxSummary.js"
import { archiveConversationHandler, deleteConversationHandler, replyToConversationHandler, restoreConversationHandler, setConversationCategoryHandler, trashConversationHandler } from "./inbox.controller.js"
import { sendCustomEmailHandler } from "./outreach.controller.js"
import { getAiTeamPlatformControl } from "../services/aiTeamPlatformControl.js"
import { serializeAiTeamAssignment, syncAiTeamAssignmentsFromSettings } from "../services/aiTeamAssignments.js"
import { recordAiTeamEntityActivity, serializeAiTeamActivityEvent, trackAiTeamExecutionActivity } from "../services/aiTeamActivity.js"
import { aiTeamChatScopeAllowsInboxOperation, aiTeamChatScopeAllowsPendingAction, isAiTeamChatScopeId } from "../services/aiTeamChatScopes.js"

const MINUTE = 60_000
const CATEGORIES_LIMIT = 40
const MAX_AUTO_INDEX_BATCHES_PER_TICK = Math.max(1, Math.min(100, Math.floor(Number(process.env.MAX_INBOX_AUTO_INDEX_BATCHES_PER_TICK) || 25)))
const MAX_AUTO_INDEX_BATCHES_PER_ACCOUNT_TICK = Math.max(1, Math.min(20, Math.floor(Number(process.env.MAX_INBOX_AUTO_INDEX_BATCHES_PER_ACCOUNT_TICK) || 5)))
const AUTO_INDEX_LEASE_MS = 10 * MINUTE
const AUTO_INDEX_INTERVAL_MS = 5 * MINUTE
const EMPTY_AUTO_CATEGORIZATION_EXECUTION = {
  automationId: "inbox-auto-categorize",
  intent: "inbox_auto_categorization",
  status: "succeeded",
  resultSummary: { $in: [
    "No new uncategorized inbound conversations were found.",
    "No uncategorized inbound conversations were found.",
  ] },
  model: { $in: [null, ""] },
  inputTokens: 0,
  outputTokens: 0,
  creditsCharged: 0,
}
const REAL_AI_EXECUTIONS_FILTER = { $nor: [EMPTY_AUTO_CATEGORIZATION_EXECUTION] }

function uid(req: Request) { return String((req.user as any)?._id || "") }

// The conversational Manager and its settings are a Max entitlement. Admin
// users in the Creator workspace still use their own account's plan and data.
async function guardCreatorManager(req: Request, res: Response) {
  if (!["Creator", "Adm"].includes(String((req.user as any)?.role || ""))) {
    res.status(403).json({ error: "creator_manager_only" })
    return false
  }
  if (!isActiveMaxInboxPlan(req.user)) {
    res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
    return false
  }
  if ((req.user as any)?.managerChatEnabledByAdmin === false) {
    res.status(403).json({ error: "manager_chat_disabled_for_account" })
    return false
  }
  const platformControl = await getAiTeamPlatformControl()
  if (platformControl?.managerChatEnabled === false) {
    res.status(503).json({ error: "manager_chat_temporarily_unavailable" })
    return false
  }
  return true
}

function safeUserMessage(error: any) {
  const code = String(error?.code || "")
  if (code === "ai_category_limit_reached") return "You’ve reached the inbox category limit. Remove a category before creating another."
  if (code === "ai_category_name_invalid") return "Use a category name between 2 and 40 characters."
  if (code === "ai_plan_required" || code === "ai_max_plan_required") return "The WeCollably Manager chat is included with Max."
  if (code === "ai_credits_exhausted") return "You’ve used your AI credits for this billing period. Your credits reset with your plan cycle."
  if (code === "ai_not_configured") return "The AI service is not configured yet. No inbox changes were made."
  if (code === "template_limit_reached") return "You’ve reached the template limit for your plan. No template was saved."
  if (code === "signature_feature_plan_required") return "Email signatures are available on Pro and above. No signature was changed."
  if (code === "template_feature_plan_required") return "Your current plan does not include this follow-up template type. No template was changed."
  if (code === "manager_template_changed") return "That template changed or was removed before confirmation. No action was applied. Please refresh the template list and try again."
  if (code === "ai_provider_rate_limited") return "The AI service is busy. Wait a moment, then try again. No inbox changes were made."
  if (code === "ai_provider_timeout") return "The inbox review took too long. No inbox changes were made; please try again."
  return "I couldn’t finish that request. No inbox changes were made. Please try again."
}

function serializeMessage(message: any, execution?: any) {
  const retiredFitResult = message.metadata?.kind === "brand_recommendations"
  return {
    id: String(message._id),
    role: message.role,
    content: retiredFitResult && message.role === "assistant"
      ? "This older brand-fit result was retired. Brand-fit recommendations are unavailable until richer creator and brand data can support them; you can still search the directory using specific terms."
      : String(message.content || ""),
    executionId: message.executionId ? String(message.executionId) : null,
    metadata: !retiredFitResult && message.metadata && typeof message.metadata === "object" ? message.metadata : null,
    execution: execution ? serializeChatExecution(execution) : null,
    model: message.model || null,
    inputTokens: Number(message.inputTokens || 0),
    outputTokens: Number(message.outputTokens || 0),
    creditsCharged: Number(message.creditsCharged || 0),
    estimatedCostUsd: message.estimatedCostUsd == null ? null : Number(message.estimatedCostUsd),
    createdAt: new Date(message.createdAt || Date.now()).toISOString(),
  }
}

function serializeChatExecution(row: any) {
  return {
    id: String(row._id), status: row.status, intent: row.intent,
    resultSummary: String(row.resultSummary || ""), model: row.model || null,
    inputTokens: Number(row.inputTokens || 0), outputTokens: Number(row.outputTokens || 0),
    creditsCharged: Number(row.creditsCharged || 0), estimatedCostUsd: row.estimatedCostUsd == null ? null : Number(row.estimatedCostUsd),
    durationMs: Number(row.durationMs || 0),
    steps: serializeExecutionSteps(row),
  }
}

function serializeExecutionSteps(execution: any) {
  const steps: any[] = Array.isArray(execution?.steps) ? execution.steps : []
  const inboxWorkflowIntents = new Set([
    "inbox_indexing", "max_inbox_auto_index", "inbox_auto_categorization", "inbox_digest",
    "search_inbox", "create_inbox_category",
  ])
  const inboxWorkflowAutomations = new Set([
    "max-inbox-auto-index", "inbox-auto-categorize", "inbox-digest",
  ])
  const isInboxWorkflow = inboxWorkflowIntents.has(String(execution?.intent || ""))
    || inboxWorkflowAutomations.has(String(execution?.automationId || ""))

  return steps.flatMap((step) => {
    const value = step?.toObject ? step.toObject() : step
    // Historical traces may contain the retired heuristic fit scorer. It is
    // no longer a catalog agent or supported step, so keep it out of the UI.
    if (value?.agentId === "creator-fit-analyst" || value?.toolName === "score_brand_fit") return []
    const hasModelCall = Boolean(String(value?.model || "").trim())
    // Older inbox traces wrote zero-duration Manager/department rows to stand
    // in for deterministic code paths. Hide those placeholders; keep real
    // model calls and the actual read/write tool operations.
    // Creator Experience Manager was another catalog-only layer; its old
    // zero-duration entries were not separate model calls either.
    if (value?.kind === "department_manager" && value?.agentId === "creator-experience-manager" && !hasModelCall) return []
    if (isInboxWorkflow && !hasModelCall && (
      (value?.kind === "manager" && value?.agentId === "general-manager")
      || (value?.kind === "department_manager" && value?.agentId === "inbox-operations-manager")
    )) return []
    // Older catalog entries logged deterministic workflow services as zero-model
    // department managers. Remove the old account placeholder and normalize
    // the remaining service traces so the log never implies an LLM call.
    if (value?.agentId === "creator-account-manager" && value?.kind === "department_manager" && !hasModelCall) return []
    const workflowServiceNames: Record<string, string> = {
      "platform-knowledge-service": "Platform Knowledge Retrieval",
      "creator-account-service": "Creator Account Tools",
      "creator-writing-manager": "Brand Outreach Workflow",
      "brand-intelligence-manager": "Brand Directory Workflow",
      "inbox-operations-manager": "Inbox Workflow Service",
    }
    if (workflowServiceNames[String(value?.agentId || "")] && !hasModelCall && value?.kind === "department_manager") {
      return [{ ...value, kind: "workflow", agentName: workflowServiceNames[String(value.agentId)] }]
    }
    const agentId = canonicalAiAgentId(String(value?.agentId || ""))
    if (agentId === value?.agentId) {
      const currentServiceName = workflowServiceNames[agentId]
      return [currentServiceName ? { ...value, agentName: currentServiceName } : value]
    }
    const agentName = agentId === "pitch-writer" ? "Pitch Writer"
      : agentId === "follow-up-writer" ? "Follow-up Writer"
      : agentId === "general-manager" ? "General Manager"
      : value?.agentName
    return [{ ...value, agentId, agentName }]
  }).map((step) => {
    const collabIdentity = getAiTeamCollabIdentity(String(step?.agentId || ""))
    return collabIdentity ? { ...step, collabIdentity } : step
  })
}

function serializeConversation(conversation: any, includeMessages = false, executions: Map<string, any> = new Map()) {
  const messages: any[] = Array.isArray(conversation.messages) ? conversation.messages : []
  const last = messages[messages.length - 1]
  return {
    id: String(conversation._id),
    title: String(conversation.title || "New conversation"),
    collabId: isAiTeamChatScopeId(conversation.collabId) ? conversation.collabId : null,
    updatedAt: new Date(conversation.updatedAt || conversation.createdAt || Date.now()).toISOString(),
    preview: last?.metadata?.kind === "brand_recommendations"
      ? "Older brand-fit result retired; search the directory with specific terms."
      : String(last?.content || ""),
    unreadCount: Math.max(0, Number(conversation.unreadCount || 0)),
    messages: includeMessages ? messages.map((message) => serializeMessage(message, executions.get(String(message.executionId || "")))) : undefined,
  }
}

async function replayManagerRequest({ res, userId, conversationId, requestId, user }: {
  res: Response
  userId: string
  conversationId: string
  requestId: string
  user: any
}) {
  const existing: any = await AiTeamExecution.findOne({
    userId: new mongoose.Types.ObjectId(userId), clientRequestId: requestId,
  }).lean()
  if (!existing) return false
  if (String(existing.conversationId) !== conversationId) {
    res.status(409).json({ error: "manager_request_id_conflict" })
    return true
  }
  const conversation: any = await AiTeamConversation.findOne({
    _id: conversationId, userId: new mongoose.Types.ObjectId(userId),
  }).lean()
  const message = conversation?.messages?.find((item: any) => String(item.executionId || "") === String(existing._id))
  if (!message) {
    res.status(409).json({ error: "manager_request_in_progress" })
    return true
  }
  res.json({
    conversationId,
    message: serializeMessage(message, existing),
    execution: serializeExecution(existing),
    credits: Number(existing.creditsCharged || 0) > 0 ? getAiCreditsStatus(user) : null,
    errorCode: existing.errorCode || null,
  })
  return true
}

export async function getCreatorManagerSettings(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  const userId = uid(req)
  const [initialSettingsResult, user] = await Promise.all([getAiTeamSettings(userId), getAiTeamUser(userId)])
  let initialSettings: any = initialSettingsResult
  if (!user) return res.status(404).json({ error: "user_not_found" })
  const canAutoIndexInbox = isActiveMaxCreatorPlan(user)
  const isCreatorAccount = String((user as any).role || "").toLowerCase() === "creator"
  if (!isCreatorAccount && (initialSettings?.inboxAutoIndexEnabled || initialSettings?.autoCategorizeEnabled || initialSettings?.inboxDigestEnabled || initialSettings?.inboxReplyTriageEnabled || initialSettings?.inboxAutoReplyGiftOnlyEnabled || initialSettings?.inboxAutoSharePrimaryAddressEnabled)) {
    initialSettings = await AiTeamSettings.findOneAndUpdate(
      { userId: new mongoose.Types.ObjectId(userId) },
      { $set: { inboxAutoIndexEnabled: false, autoCategorizeEnabled: false, inboxDigestEnabled: false, inboxReplyTriageEnabled: false, inboxAutoReplyGiftOnlyEnabled: false, inboxAutoSharePrimaryAddressEnabled: false, inboxAutoIndexUserDisabled: true }, $unset: { inboxAutoIndexLeaseId: 1, inboxAutoIndexLeaseUntil: 1 } },
      { new: true },
    ).lean()
  }
  const settings: any = canAutoIndexInbox
    ? await ensureMaxInboxAutoIndexSettings(userId, user)
    : initialSettings
  const indexedCount = await AiEmailAnalysis.countDocuments({ userId: new mongoose.Types.ObjectId(userId) })
  const assignmentSettings = canAutoIndexInbox && isCreatorAccount
    ? settings
    : { ...settings, inboxAutoIndexEnabled: false, autoCategorizeEnabled: false, inboxDigestEnabled: false, inboxReplyTriageEnabled: false, inboxAutoReplyGiftOnlyEnabled: false }
  const assignments = await syncAiTeamAssignmentsFromSettings(userId, assignmentSettings, userId)
  return res.json({
    settings: {
      inboxReadEnabled: settings?.inboxReadEnabled === true,
      automationsEnabled: isCreatorAccount && settings?.automationsEnabled !== false,
      collabsPresenceEnabled: settings?.collabsPresenceEnabled !== false,
      inboxEmbeddingEnabled: settings?.inboxEmbeddingEnabled === true,
      inboxAutoIndexEnabled: isCreatorAccount && settings?.inboxAutoIndexEnabled === true,
      inboxAutoIndexIndexedCount: Math.max(indexedCount, Number(settings?.inboxAutoIndexIndexedCount || 0)),
      inboxCategoryWriteEnabled: settings?.inboxCategoryWriteEnabled === true,
      inboxReplyEnabled: settings?.inboxReplyEnabled === true,
      inboxComposeEnabled: settings?.inboxComposeEnabled === true,
      inboxReplyTriageEnabled: isCreatorAccount && settings?.inboxReplyTriageEnabled === true,
      inboxAutoReplyGiftOnlyEnabled: isCreatorAccount && settings?.inboxAutoReplyGiftOnlyEnabled === true,
      inboxAutoSharePrimaryAddressEnabled: isCreatorAccount && settings?.inboxAutoSharePrimaryAddressEnabled === true,
      inboxArchiveEnabled: settings?.inboxArchiveEnabled === true,
      inboxTrashEnabled: settings?.inboxTrashEnabled === true,
      inboxPermanentDeleteEnabled: settings?.inboxPermanentDeleteEnabled === true,
      autoCategorizeEnabled: isCreatorAccount && settings?.autoCategorizeEnabled === true,
      autoCategorizeIntervalHours: Number(settings?.autoCategorizeIntervalHours || 24),
      inboxDigestEnabled: isCreatorAccount && settings?.inboxDigestEnabled === true,
      inboxDigestIntervalHours: Number(settings?.inboxDigestIntervalHours || 168),
      brandOutreachMode: ["manual", "approval", "send_on_request", "custom"].includes(String(settings?.brandOutreachMode)) ? settings.brandOutreachMode : "approval",
      brandSearchEnabled: settings?.brandSearchEnabled !== false,
      brandPitchDraftEnabled: settings?.brandPitchDraftEnabled !== false,
      brandFollowupDraftEnabled: settings?.brandFollowupDraftEnabled !== false,
      brandOpenedNoReplyDraftEnabled: settings?.brandOpenedNoReplyDraftEnabled !== false,
      brandChatSendEnabled: settings?.brandChatSendEnabled === true,
      timezone: String(settings?.timezone || (user as any).timezone || "UTC"),
    },
    plan: String((user as any).plan || "free"),
    canUseAI: isActiveMaxInboxPlan(user),
    canAutoIndexInbox,
    inboxAutoIndexPaused: settings?.inboxAutoIndexUserDisabled === true || !canAutoIndexInbox,
    voyageConfigured: isVoyageConfigured(),
    voyageVectorSearchConfigured: isVoyageVectorSearchConfigured(),
    credits: getAiCreditsStatus(user),
    assignments: assignments.map(serializeAiTeamAssignment),
    modelsByAgent: AI_AGENT_MODEL_CONFIG,
    categoriesLimit: CATEGORIES_LIMIT,
  })
}

export async function getCreatorManagerPresencePreference(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  const settings: any = await AiTeamSettings.findOne({ userId: new mongoose.Types.ObjectId(uid(req)) })
    .select({ collabsPresenceEnabled: 1 }).lean()
  return res.json({ collabsPresenceEnabled: settings?.collabsPresenceEnabled !== false })
}

export async function updateCreatorManagerPresencePreference(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  if (typeof req.body?.collabsPresenceEnabled !== "boolean") {
    return res.status(400).json({ error: "collabs_presence_preference_invalid" })
  }
  const settings: any = await AiTeamSettings.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(uid(req)) },
    { $set: { collabsPresenceEnabled: req.body.collabsPresenceEnabled, lastUpdatedByUserId: new mongoose.Types.ObjectId(uid(req)) } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).select({ collabsPresenceEnabled: 1 }).lean()
  return res.json({ collabsPresenceEnabled: settings?.collabsPresenceEnabled !== false })
}

const MAX_MANAGER_AUDIO_DURATION_MS = 3 * 60 * 1000
const MANAGER_AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/flac": "flac",
  "audio/m4a": "m4a",
  "audio/mp3": "mp3",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/webm": "webm",
  "audio/x-m4a": "m4a",
  "audio/x-wav": "wav",
}

/** Transcribe a short creator recording into editable chat text; audio is never persisted. */
export async function transcribeCreatorManagerAudio(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return

  const file = (req as Request & { file?: Express.Multer.File }).file
  if (!file?.buffer?.length) return res.status(400).json({ error: "manager_audio_required" })

  const mime = String(file.mimetype || "").toLowerCase().split(";")[0].trim()
  const extension = MANAGER_AUDIO_EXTENSIONS[mime]
  if (!extension) return res.status(415).json({ error: "manager_audio_format_unsupported" })

  const durationMs = Number(req.body?.durationMs)
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_MANAGER_AUDIO_DURATION_MS) {
    return res.status(400).json({ error: "manager_audio_duration_invalid", maxDurationMs: MAX_MANAGER_AUDIO_DURATION_MS })
  }

  const apiKey = process.env.OPENAI_API_KEY?.trim()
  if (!apiKey) return res.status(503).json({ error: "ai_not_configured" })
  const providerStartedAt = Date.now()

  const form = new FormData()
  const bytes = new Uint8Array(file.buffer.byteLength)
  bytes.set(file.buffer)
  form.append("file", new Blob([bytes.buffer], { type: mime }), `manager-voice.${extension}`)
  form.append("model", "gpt-transcribe")
  form.append("response_format", "json")
  form.append("prompt", "Transcribe accurately in the language spoken. Do not translate. Product terms may include WeCollably, Creator, Manager, inbox, bio, TikTok, Instagram, and YouTube.")

  let providerResponse: globalThis.Response
  try {
    providerResponse = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(90_000),
    })
  } catch (error: any) {
    return res.status(503).json({ error: error?.name === "TimeoutError" ? "ai_provider_timeout" : "ai_provider_unavailable" })
  }

  if (!providerResponse.ok) {
    // Never log audio, transcript, or provider response content.
    console.error("[ai-team-transcription] OpenAI request failed", providerResponse.status)
    return res.status(providerResponse.status === 429 ? 429 : 502).json({ error: providerResponse.status === 429 ? "ai_provider_rate_limited" : "manager_audio_transcription_failed" })
  }

  const payload: any = await providerResponse.json().catch(() => null)
  await recordAiProviderUsage({
    userId: uid(req),
    provider: "openai",
    operation: "manager_voice_transcription",
    model: "gpt-transcribe",
    unit: "minute",
    quantity: Math.min(MAX_MANAGER_AUDIO_DURATION_MS, Math.round(durationMs)) / 60_000,
    durationMs: Math.max(0, Date.now() - providerStartedAt),
  })
  const text = String(payload?.text || "").trim()
  if (!text) return res.status(502).json({ error: "manager_audio_transcription_empty" })
  const languages = Array.isArray(payload?.languages)
    ? payload.languages.map((item: any) => String(item?.code || "").trim().toLowerCase()).filter(Boolean).slice(0, 4)
    : []

  return res.json({ text, languages, durationMs: Math.min(MAX_MANAGER_AUDIO_DURATION_MS, Math.round(durationMs)) })
}

export async function updateCreatorManagerSettings(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  const userId = uid(req)
  const user = await User.findById(userId).select({ role: 1, plan: 1, timezone: 1, aiCreditsUsage: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  const body = req.body || {}
  const isCreatorAccount = String(user.role || "").toLowerCase() === "creator"
  const existing: any = isActiveMaxCreatorPlan(user)
    ? await ensureMaxInboxAutoIndexSettings(userId, user)
    : await getAiTeamSettings(userId)
  const boolField = (key: string, fallback: boolean) => body[key] === undefined ? fallback : body[key] === true
  const inboxReadEnabled = boolField("inboxReadEnabled", existing?.inboxReadEnabled === true)
  const automationsEnabled = boolField("automationsEnabled", existing?.automationsEnabled !== false)
  const collabsPresenceEnabled = boolField("collabsPresenceEnabled", existing?.collabsPresenceEnabled !== false)
  let inboxEmbeddingEnabled = boolField("inboxEmbeddingEnabled", existing?.inboxEmbeddingEnabled === true)
  let inboxAutoIndexEnabled = existing?.inboxAutoIndexEnabled === true
  let inboxAutoIndexUserDisabled = existing?.inboxAutoIndexUserDisabled === true
  const activeMaxPlan = isActiveMaxCreatorPlan(user)
  if (activeMaxPlan && body.inboxAutoIndexEnabled !== undefined) {
    inboxAutoIndexEnabled = body.inboxAutoIndexEnabled === true
    inboxAutoIndexUserDisabled = !inboxAutoIndexEnabled
  } else if (!activeMaxPlan && existing?.inboxAutoIndexEnabled === true && body.inboxAutoIndexEnabled === false) {
    // A downgraded Max user can explicitly opt out of resuming on a future upgrade.
    inboxAutoIndexEnabled = false
    inboxAutoIndexUserDisabled = true
  } else if (!activeMaxPlan) {
    // Preserve an existing Max preference while the plan is paused/downgraded.
    inboxAutoIndexEnabled = existing?.inboxAutoIndexEnabled === true
  }
  let inboxCategoryWriteEnabled = boolField("inboxCategoryWriteEnabled", existing?.inboxCategoryWriteEnabled === true)
  let inboxReplyEnabled = boolField("inboxReplyEnabled", existing?.inboxReplyEnabled === true)
  let inboxComposeEnabled = boolField("inboxComposeEnabled", existing?.inboxComposeEnabled === true)
  let inboxReplyTriageEnabled = boolField("inboxReplyTriageEnabled", existing?.inboxReplyTriageEnabled === true)
  let inboxAutoReplyGiftOnlyEnabled = boolField("inboxAutoReplyGiftOnlyEnabled", existing?.inboxAutoReplyGiftOnlyEnabled === true)
  let inboxAutoSharePrimaryAddressEnabled = boolField("inboxAutoSharePrimaryAddressEnabled", existing?.inboxAutoSharePrimaryAddressEnabled === true)
  let inboxArchiveEnabled = boolField("inboxArchiveEnabled", existing?.inboxArchiveEnabled === true)
  let inboxTrashEnabled = boolField("inboxTrashEnabled", existing?.inboxTrashEnabled === true)
  let inboxPermanentDeleteEnabled = boolField("inboxPermanentDeleteEnabled", existing?.inboxPermanentDeleteEnabled === true)
  let autoCategorizeEnabled = boolField("autoCategorizeEnabled", existing?.autoCategorizeEnabled === true)
  let inboxDigestEnabled = boolField("inboxDigestEnabled", existing?.inboxDigestEnabled === true)
  const requestedBrandMode = String(body.brandOutreachMode ?? existing?.brandOutreachMode ?? "approval")
  if (!["manual", "approval", "send_on_request", "custom"].includes(requestedBrandMode)) {
    return res.status(400).json({ error: "manager_brand_outreach_mode_invalid" })
  }
  let brandOutreachMode = requestedBrandMode as "manual" | "approval" | "send_on_request" | "custom"
  const presetDefaults = brandOutreachMode === "manual"
    ? { search: true, pitch: false, followup: false, openedNoReply: false, chatSend: false }
    : { search: true, pitch: true, followup: true, openedNoReply: true, chatSend: brandOutreachMode === "send_on_request" }
  const brandSearchEnabled = boolField("brandSearchEnabled", existing?.brandSearchEnabled ?? presetDefaults.search)
  const brandPitchDraftEnabled = boolField("brandPitchDraftEnabled", existing?.brandPitchDraftEnabled ?? presetDefaults.pitch)
  const brandFollowupDraftEnabled = boolField("brandFollowupDraftEnabled", existing?.brandFollowupDraftEnabled ?? presetDefaults.followup)
  const brandOpenedNoReplyDraftEnabled = boolField("brandOpenedNoReplyDraftEnabled", existing?.brandOpenedNoReplyDraftEnabled ?? presetDefaults.openedNoReply)
  const brandChatSendEnabled = boolField("brandChatSendEnabled", existing?.brandChatSendEnabled ?? presetDefaults.chatSend)
  if (brandChatSendEnabled && !brandPitchDraftEnabled) {
    return res.status(400).json({ error: "manager_chat_send_requires_pitch_writer" })
  }
  const matchesManualPreset = brandSearchEnabled && !brandPitchDraftEnabled && !brandFollowupDraftEnabled && !brandOpenedNoReplyDraftEnabled
  const matchesApprovalPreset = brandSearchEnabled && brandPitchDraftEnabled && brandFollowupDraftEnabled && brandOpenedNoReplyDraftEnabled
  const matchesSendOnRequestPreset = matchesApprovalPreset && brandChatSendEnabled
  if ((brandOutreachMode === "manual" && (!matchesManualPreset || brandChatSendEnabled))
    || (brandOutreachMode === "approval" && (!matchesApprovalPreset || brandChatSendEnabled))
    || (brandOutreachMode === "send_on_request" && !matchesSendOnRequestPreset)) {
    brandOutreachMode = "custom"
  }
  if (!isCreatorAccount) {
    if (body.automationsEnabled === true) return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
    if (body.inboxAutoIndexEnabled === true || body.autoCategorizeEnabled === true || body.inboxDigestEnabled === true || body.inboxReplyTriageEnabled === true || body.inboxAutoReplyGiftOnlyEnabled === true || body.inboxAutoSharePrimaryAddressEnabled === true) {
      return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
    }
    inboxAutoIndexEnabled = false
    autoCategorizeEnabled = false
    inboxDigestEnabled = false
    inboxReplyTriageEnabled = false
    inboxAutoReplyGiftOnlyEnabled = false
    inboxAutoSharePrimaryAddressEnabled = false
  }
  const autoInterval = Number(body.autoCategorizeIntervalHours ?? existing?.autoCategorizeIntervalHours ?? 24)
  const digestInterval = Number(body.inboxDigestIntervalHours ?? existing?.inboxDigestIntervalHours ?? 168)
  const timezone = String(body.timezone ?? existing?.timezone ?? user.timezone ?? "UTC").trim().slice(0, 80)
  if (![1, 6, 12, 24].includes(autoInterval)) return res.status(400).json({ error: "manager_auto_interval_invalid" })
  if (![24, 168].includes(digestInterval)) return res.status(400).json({ error: "manager_digest_interval_invalid" })
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }) }
  catch { return res.status(400).json({ error: "manager_timezone_invalid" }) }
  if (!inboxReadEnabled) {
    inboxCategoryWriteEnabled = false
    inboxEmbeddingEnabled = false
    inboxAutoIndexEnabled = false
    inboxReplyEnabled = false
    inboxComposeEnabled = false
    inboxReplyTriageEnabled = false
    inboxAutoReplyGiftOnlyEnabled = false
    inboxAutoSharePrimaryAddressEnabled = false
    inboxArchiveEnabled = false
    inboxTrashEnabled = false
    inboxPermanentDeleteEnabled = false
    if (activeMaxPlan || existing?.inboxAutoIndexEnabled === true) {
      inboxAutoIndexUserDisabled = true
    }
  }
  if (inboxAutoIndexEnabled && !activeMaxPlan) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  if (autoCategorizeEnabled && (!inboxReadEnabled || !inboxCategoryWriteEnabled)) return res.status(400).json({ error: "manager_auto_categorize_requires_permissions" })
  if (inboxDigestEnabled && !inboxReadEnabled) return res.status(400).json({ error: "manager_digest_requires_inbox_read" })
  if ((autoCategorizeEnabled || inboxDigestEnabled) && !activeMaxPlan) {
    return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  }
  if ((inboxReplyTriageEnabled || inboxAutoReplyGiftOnlyEnabled || inboxAutoSharePrimaryAddressEnabled) && !activeMaxPlan) {
    return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  }
  if (automationsEnabled && !activeMaxPlan && body.automationsEnabled === true) {
    return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  }
  if ((inboxReplyTriageEnabled || inboxAutoReplyGiftOnlyEnabled || inboxAutoSharePrimaryAddressEnabled) && !inboxReadEnabled) {
    return res.status(400).json({ error: "manager_inbox_triage_requires_read_permission" })
  }
  if (inboxAutoReplyGiftOnlyEnabled && (!inboxReplyTriageEnabled || !inboxReplyEnabled)) {
    return res.status(400).json({ error: "manager_safe_pr_reply_requires_triage_and_reply_permissions" })
  }
  if (inboxAutoSharePrimaryAddressEnabled && !inboxAutoReplyGiftOnlyEnabled) {
    return res.status(400).json({ error: "manager_address_sharing_requires_safe_pr_replies" })
  }
  if (!inboxReadEnabled) { autoCategorizeEnabled = false; inboxDigestEnabled = false }

  const now = Date.now()
  const wasAutoCategorizeEnabled = existing?.autoCategorizeEnabled === true
  const autoCategorizeIntervalChanged = Number(existing?.autoCategorizeIntervalHours || 24) !== autoInterval
  const nextAutoCategorizeAt = autoCategorizeEnabled
    ? wasAutoCategorizeEnabled && !autoCategorizeIntervalChanged && existing?.nextAutoCategorizeAt
      ? new Date(existing.nextAutoCategorizeAt)
      : new Date(now)
    : null
  const nextInboxDigestAt = inboxDigestEnabled ? new Date(now + digestInterval * 60 * MINUTE) : null
  const settings = await AiTeamSettings.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId) },
    { $set: {
      automationsEnabled: isCreatorAccount && automationsEnabled,
      collabsPresenceEnabled,
      inboxReadEnabled,
      inboxEmbeddingEnabled,
      inboxAutoIndexEnabled,
      inboxAutoIndexUserDisabled,
      inboxAutoIndexIndexedCount: inboxReadEnabled ? Number(existing?.inboxAutoIndexIndexedCount || 0) : 0,
      // Only initialize the paid-plan default for an active Creator Max account. Other
      // plan tiers submit their disabled toggle with every settings save; that
      // must not silently opt them out before they ever upgrade to Max.
      inboxAutoIndexInitializedAt: existing?.inboxAutoIndexInitializedAt || (activeMaxPlan && body.inboxAutoIndexEnabled !== undefined ? new Date() : null),
      inboxCategoryWriteEnabled,
      inboxReplyEnabled,
      inboxComposeEnabled,
      inboxReplyTriageEnabled,
      inboxAutoReplyGiftOnlyEnabled,
      inboxAutoSharePrimaryAddressEnabled,
      inboxArchiveEnabled,
      inboxTrashEnabled,
      inboxPermanentDeleteEnabled,
      autoCategorizeEnabled,
      autoCategorizeIntervalHours: autoInterval,
      inboxDigestEnabled,
      inboxDigestIntervalHours: digestInterval,
      brandOutreachMode,
      brandSearchEnabled,
      brandPitchDraftEnabled,
      brandFollowupDraftEnabled,
      brandOpenedNoReplyDraftEnabled,
      brandChatSendEnabled,
      timezone,
      nextAutoCategorizeAt,
      nextInboxDigestAt,
      nextInboxAutoIndexAt: inboxAutoIndexEnabled && activeMaxPlan ? (existing?.nextInboxAutoIndexAt || new Date(now + AUTO_INDEX_INTERVAL_MS)) : existing?.nextInboxAutoIndexAt || null,
      lastUpdatedByUserId: new mongoose.Types.ObjectId(userId),
    } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean()
  if (!inboxEmbeddingEnabled) {
    await AiEmailAnalysis.updateMany({ userId: new mongoose.Types.ObjectId(userId) }, {
      $unset: { embedding: 1, embeddingProvider: 1, embeddingModel: 1, embeddingDimensions: 1, embeddedAt: 1 },
    })
  }
  if (!inboxReadEnabled) await AiEmailAnalysis.deleteMany({ userId: new mongoose.Types.ObjectId(userId) })
  if (!inboxReadEnabled) {
    await AiTeamSettings.updateOne({ userId: new mongoose.Types.ObjectId(userId) }, {
      $unset: { inboxAutoIndexCursorMessageId: 1 },
      $set: { inboxAutoIndexIndexedCount: 0 },
    })
  }
  const assignmentSettings = activeMaxPlan && isCreatorAccount
    ? settings
    : { ...settings, inboxAutoIndexEnabled: false, autoCategorizeEnabled: false, inboxDigestEnabled: false, inboxReplyTriageEnabled: false, inboxAutoReplyGiftOnlyEnabled: false }
  const assignments = await syncAiTeamAssignmentsFromSettings(userId, assignmentSettings, userId)
  return res.json({ ok: true, settings, assignments: assignments.map(serializeAiTeamAssignment), canAutoIndexInbox: activeMaxPlan, inboxAutoIndexPaused: inboxAutoIndexUserDisabled || !activeMaxPlan, voyageConfigured: isVoyageConfigured(), voyageVectorSearchConfigured: isVoyageVectorSearchConfigured(), credits: getAiCreditsStatus(user) })
}

/** Return the durable, account-scoped automation assignments for this Max Creator. */
export async function listCreatorManagerAssignments(req: Request, res: Response) {
  const userId = uid(req)
  const user: any = await getAiTeamUser(userId)
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (String(user.role || "").toLowerCase() !== "creator") return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
  if (!isActiveMaxCreatorPlan(user)) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  const settings = await getAiTeamSettings(userId)
  const rows = await syncAiTeamAssignmentsFromSettings(userId, settings, userId)
  const control: any = await getAiTeamPlatformControl()
  const reviewConversation: any = await AiTeamConversation.findOne({
    userId: new mongoose.Types.ObjectId(userId), systemKey: "inbox-reply-review",
  }).select({ _id: 1, unreadCount: 1 }).lean()
  return res.json({
    assignments: rows.map(serializeAiTeamAssignment),
    platformEnabled: control?.automationsEnabled !== false,
    unreadReviewAlerts: {
      conversationId: reviewConversation ? String(reviewConversation._id) : null,
      count: Math.max(0, Number(reviewConversation?.unreadCount || 0)),
    },
  })
}

/** Return a small, owner-scoped execution history for one real assignment. */
export async function listCreatorManagerAssignmentRuns(req: Request, res: Response) {
  const userId = uid(req)
  const user: any = await getAiTeamUser(userId)
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (String(user.role || "").toLowerCase() !== "creator") return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
  if (!isActiveMaxCreatorPlan(user)) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "assignment_id_invalid" })

  const assignment = await AiTeamAssignment.findOne({ _id: req.params.id, userId: new mongoose.Types.ObjectId(userId) }).select({ _id: 1 }).lean()
  if (!assignment) return res.status(404).json({ error: "assignment_not_found" })
  const limit = Math.min(20, Math.max(1, Math.floor(Number(req.query.limit) || 8)))
  const rows: any[] = await AiTeamExecution.find({ userId: new mongoose.Types.ObjectId(userId), assignmentId: assignment._id })
    .sort({ startedAt: -1, _id: -1 }).limit(limit)
    .select({ status: 1, trigger: 1, startedAt: 1, completedAt: 1, durationMs: 1, inputTokens: 1, outputTokens: 1, estimatedCostUsd: 1, resultSummary: 1, errorCode: 1 })
    .lean()
  return res.json({ runs: rows.map((row) => ({
    id: String(row._id), status: row.status, trigger: row.trigger,
    startedAt: row.startedAt || row.createdAt || null, completedAt: row.completedAt || null,
    durationMs: Number(row.durationMs || 0), inputTokens: Number(row.inputTokens || 0),
    outputTokens: Number(row.outputTokens || 0),
    estimatedCostUsd: typeof row.estimatedCostUsd === "number" ? row.estimatedCostUsd : null,
    resultSummary: String(row.resultSummary || "").slice(0, 500), errorCode: row.errorCode || null,
  })) })
}

/** Stream persisted Collabs activity for the authenticated Max creator only.
 * EventSource resumes with Last-Event-ID; a fresh stream replays recent history. */
export async function streamCreatorManagerActivity(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  const userId = uid(req)
  if (!mongoose.isValidObjectId(userId)) return res.status(401).json({ error: "unauthorized" })
  const userObjectId = new mongoose.Types.ObjectId(userId)
  const lastEventId = String(req.get("Last-Event-ID") || "").trim()
  let cursor: mongoose.Types.ObjectId | null = mongoose.isValidObjectId(lastEventId)
    ? new mongoose.Types.ObjectId(lastEventId)
    : null
  let closed = false
  let polling = false
  let lastHeartbeatAt = Date.now()
  let timer: NodeJS.Timeout | null = null

  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  })
  res.flushHeaders()
  res.write("retry: 3000\n: connected\n\n")

  const close = () => {
    closed = true
    if (timer) clearInterval(timer)
  }
  req.on("aborted", close)
  res.on("close", close)
  res.on("finish", close)

  const poll = async () => {
    if (closed || polling || res.writableEnded) return
    polling = true
    try {
      const filter: any = { userId: userObjectId }
      if (cursor) filter._id = { $gt: cursor }
      const rows: any[] = await AiTeamActivityEvent.find(filter)
        .sort(cursor ? { _id: 1 } : { _id: -1 })
        .limit(cursor ? 100 : 20)
        .lean()
      if (!cursor) rows.reverse()
      for (const row of rows) {
        if (closed || res.writableEnded) break
        const eventId = String(row._id)
        res.write(`id: ${eventId}\ndata: ${JSON.stringify(serializeAiTeamActivityEvent(row))}\n\n`)
        cursor = row._id
      }
      if (Date.now() - lastHeartbeatAt >= 15_000 && !closed && !res.writableEnded) {
        res.write(": keep-alive\n\n")
        lastHeartbeatAt = Date.now()
      }
    } catch (error: any) {
      console.error("[ai-team/activity] stream poll failed:", String(error?.code || "activity_read_failed").slice(0, 100))
      if (Date.now() - lastHeartbeatAt >= 15_000 && !closed && !res.writableEnded) {
        res.write(": keep-alive\n\n")
        lastHeartbeatAt = Date.now()
      }
    } finally {
      polling = false
    }
  }

  await poll()
  if (!closed && !res.writableEnded) timer = setInterval(() => { void poll() }, 2_000)
}

/** Pause/resume a known assignment by updating its existing consent/settings source of truth. */
export async function updateCreatorManagerAssignment(req: Request, res: Response) {
  const userId = uid(req)
  const user: any = await getAiTeamUser(userId)
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (String(user.role || "").toLowerCase() !== "creator") return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
  if (!isActiveMaxCreatorPlan(user)) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "assignment_id_invalid" })

  const { status, intervalHours } = req.body || {}
  if (!["active", "paused"].includes(String(status))) return res.status(400).json({ error: "assignment_status_invalid" })
  if (intervalHours !== undefined && (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 168)) {
    return res.status(400).json({ error: "assignment_interval_invalid" })
  }

  const settings: any = await getAiTeamSettings(userId)
  const rows = await syncAiTeamAssignmentsFromSettings(userId, settings, userId)
  const assignment: any = await AiTeamAssignment.findOne({
    _id: req.params.id,
    userId: new mongoose.Types.ObjectId(userId),
    assignmentKey: "default",
  }).lean()
  if (!assignment || !rows.some((row: any) => String(row._id) === String(assignment._id))) {
    return res.status(404).json({ error: "assignment_not_found" })
  }

  const active = status === "active"
  const set: Record<string, unknown> = { lastUpdatedByUserId: new mongoose.Types.ObjectId(userId) }
  switch (assignment.automationId) {
    case "max-inbox-auto-index":
      if (active && !settings?.inboxReadEnabled) return res.status(409).json({ error: "manager_inbox_read_required" })
      set.inboxAutoIndexEnabled = active
      set.inboxAutoIndexUserDisabled = !active
      set.inboxAutoIndexInitializedAt = settings?.inboxAutoIndexInitializedAt || new Date()
      if (active) set.nextInboxAutoIndexAt = new Date()
      break
    case "inbox-auto-categorize":
      if (active && (!settings?.inboxReadEnabled || !settings?.inboxCategoryWriteEnabled)) return res.status(409).json({ error: "manager_auto_categorize_requires_permissions" })
      set.autoCategorizeEnabled = active
      if (intervalHours !== undefined) {
        if (![1, 6, 12, 24].includes(intervalHours)) return res.status(400).json({ error: "manager_auto_interval_invalid" })
        set.autoCategorizeIntervalHours = intervalHours
      }
      set.nextAutoCategorizeAt = active ? new Date() : null
      break
    case "inbox-digest":
      if (active && !settings?.inboxReadEnabled) return res.status(409).json({ error: "manager_digest_requires_inbox_read" })
      set.inboxDigestEnabled = active
      if (intervalHours !== undefined) {
        if (![24, 168].includes(intervalHours)) return res.status(400).json({ error: "manager_digest_interval_invalid" })
        set.inboxDigestIntervalHours = intervalHours
      }
      set.nextInboxDigestAt = active ? new Date(Date.now() + Number(intervalHours ?? settings?.inboxDigestIntervalHours ?? 168) * 60 * MINUTE) : null
      break
    case "inbound-triage":
      if (active && !settings?.inboxReadEnabled) return res.status(409).json({ error: "manager_inbox_triage_requires_read_permission" })
      set.inboxReplyTriageEnabled = active
      if (!active) {
        // The event worker rechecks these settings before any reply side effect.
        set.inboxAutoReplyGiftOnlyEnabled = false
        set.inboxAutoSharePrimaryAddressEnabled = false
      }
      break
    case "auto-reply":
      if (active && (!settings?.inboxReadEnabled || !settings?.inboxReplyTriageEnabled || !settings?.inboxReplyEnabled)) {
        return res.status(409).json({ error: "manager_safe_pr_reply_requires_triage_and_reply_permissions" })
      }
      set.inboxAutoReplyGiftOnlyEnabled = active
      if (!active) set.inboxAutoSharePrimaryAddressEnabled = false
      break
    default:
      return res.status(400).json({ error: "assignment_automation_unsupported" })
  }

  const updatedSettings: any = await AiTeamSettings.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId) },
    { $set: set },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean()
  const updatedAssignments = await syncAiTeamAssignmentsFromSettings(userId, updatedSettings, userId)
  return res.json({ assignment: serializeAiTeamAssignment(updatedAssignments.find((row: any) => row.automationId === assignment.automationId)), assignments: updatedAssignments.map(serializeAiTeamAssignment) })
}

export async function listCreatorManagerConversations(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  const limit = Math.min(80, Math.max(1, Math.floor(Number(req.query.limit) || 50)))
  const rows: any[] = await AiTeamConversation.find({ userId: new mongoose.Types.ObjectId(uid(req)) })
    .sort({ updatedAt: -1, _id: -1 }).limit(limit).lean()
  return res.json({ conversations: rows.map((row) => serializeConversation(row)) })
}

export async function createCreatorManagerConversation(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  const userId = uid(req)
  const requestedCollabId = req.body?.collabId == null || req.body?.collabId === "" ? null : String(req.body.collabId)
  if (requestedCollabId && !isAiTeamChatScopeId(requestedCollabId)) return res.status(400).json({ error: "manager_chat_scope_invalid" })
  if (requestedCollabId) {
    const ownerId = new mongoose.Types.ObjectId(userId)
    const existing = await AiTeamConversation.findOne({ userId: ownerId, collabId: requestedCollabId })
    if (existing) return res.status(200).json({ conversation: serializeConversation(existing, true) })
    const count = await AiTeamConversation.countDocuments({ userId })
    if (count >= 200) return res.status(409).json({ error: "manager_conversation_limit_reached" })
    try {
      const conversation = await AiTeamConversation.findOneAndUpdate(
        { userId: ownerId, collabId: requestedCollabId },
        { $setOnInsert: { title: "New conversation", messages: [], unreadCount: 0 } },
        { new: true, upsert: true, setDefaultsOnInsert: true },
      )
      return res.status(201).json({ conversation: serializeConversation(conversation, true) })
    } catch (error: any) {
      // A concurrent tab may have created this scoped thread after our first
      // read. The unique account+Collab index makes that race converge safely.
      if (error?.code === 11000) {
        const existingAfterRace = await AiTeamConversation.findOne({ userId: ownerId, collabId: requestedCollabId })
        if (existingAfterRace) return res.status(200).json({ conversation: serializeConversation(existingAfterRace, true) })
      }
      throw error
    }
  }
  const count = await AiTeamConversation.countDocuments({ userId })
  if (count >= 200) return res.status(409).json({ error: "manager_conversation_limit_reached" })
  const conversation = await AiTeamConversation.create({ userId, collabId: requestedCollabId, title: "New conversation", messages: [], unreadCount: 0 })
  return res.status(201).json({ conversation: serializeConversation(conversation, true) })
}

export async function getCreatorManagerConversation(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "manager_conversation_id_invalid" })
  const conversation: any = await AiTeamConversation.findOneAndUpdate(
    { _id: req.params.id, userId: new mongoose.Types.ObjectId(uid(req)) },
    { $set: { unreadCount: 0 } },
    { new: true },
  )
  if (!conversation) return res.status(404).json({ error: "manager_conversation_not_found" })
  const executionIds = [...new Set((conversation.messages || []).map((message: any) => String(message.executionId || "")).filter(Boolean))]
  const executions: any[] = executionIds.length
    ? await AiTeamExecution.find({ _id: { $in: executionIds }, userId: new mongoose.Types.ObjectId(uid(req)) }).lean()
    : []
  const executionMap = new Map(executions.map((execution) => [String(execution._id), execution]))
  return res.json({ conversation: serializeConversation(conversation, true, executionMap) })
}

export async function renameCreatorManagerConversation(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "manager_conversation_id_invalid" })
  const title = String(req.body?.title || "").trim().replace(/\s+/g, " ")
  if (!title || title.length > 80) return res.status(400).json({ error: "manager_conversation_title_invalid" })
  const conversation = await AiTeamConversation.findOneAndUpdate(
    { _id: req.params.id, userId: new mongoose.Types.ObjectId(uid(req)) },
    { $set: { title } }, { new: true },
  )
  if (!conversation) return res.status(404).json({ error: "manager_conversation_not_found" })
  return res.json({ conversation: serializeConversation(conversation) })
}

export async function deleteCreatorManagerConversation(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "manager_conversation_id_invalid" })
  const removed = await AiTeamConversation.findOneAndDelete({ _id: req.params.id, userId: new mongoose.Types.ObjectId(uid(req)) })
  if (!removed) return res.status(404).json({ error: "manager_conversation_not_found" })
  return res.json({ ok: true })
}

function setInboxActionState(conversation: any, actionId: string, status: string, content?: string) {
  const action = (conversation.pendingActions || []).find((item: any) => item.type === "inbox_action" && String(item.actionId) === actionId)
  if (action) { action.status = status; action.completedAt = new Date() }
  for (const message of conversation.messages || []) {
    if (String(message?.metadata?.pendingAction?.actionId || "") !== actionId) continue
    message.metadata = { ...message.metadata, pendingAction: { ...message.metadata.pendingAction, status } }
    if (content !== undefined) message.content = content
    else if (status === "cancelled") message.content = "Inbox action cancelled. No inbox changes were made."
    else if (status === "expired") message.content = "This inbox confirmation expired. No inbox changes were made."
    else if (status === "failed") message.content = "The inbox action could not be completed. Check the error and try again."
  }
}

async function recordInboxActionExecution({ conversation, userId, actionId, operation, status, durationMs, outputSummary }: {
  conversation: any; userId: string; actionId: string; operation: string; status: "succeeded" | "partial" | "failed"; durationMs: number; outputSummary: string
}): Promise<string | null> {
  try {
    const assistantMessage = (conversation.messages || []).find((message: any) => String(message?.metadata?.pendingAction?.actionId || "") === actionId)
    const executionId = String(assistantMessage?.executionId || "")
    if (!mongoose.isValidObjectId(executionId)) return null
    const execution: any = await AiTeamExecution.findOne({ _id: executionId, userId: new mongoose.Types.ObjectId(userId) })
    if (!execution) return null
    trackAiTeamExecutionActivity(execution, { recordStart: false })
    const toolByOperation: Record<string, string> = {
      reply: "send_creator_inbox_reply", compose: "send_creator_inbox_email", archive: "archive_creator_conversation", unarchive: "unarchive_creator_conversation",
      trash: "trash_creator_conversation", restore: "restore_creator_conversation",
      delete_permanently: "permanently_delete_creator_conversation", categorize: "assign_creator_inbox_category",
    }
    execution.steps.push({
      agentId: "inbox-operations-manager", agentName: "Inbox Operations Manager", kind: "tool",
      toolName: toolByOperation[operation] || "manage_creator_inbox", status: status === "failed" ? "failed" : "succeeded",
      promptSummary: `Run the creator-confirmed ${operation.replace(/_/g, " ")} operation through the existing account-scoped inbox handler.`,
      outputSummary: String(outputSummary).slice(0, 500), durationMs: Math.max(0, durationMs),
    })
    if (status === "failed" || status === "partial") execution.status = "partial"
    execution.resultSummary = `${String(execution.resultSummary || "Inbox workflow completed.").slice(0, 1400)} Inbox action: ${String(outputSummary).slice(0, 500)}`
    execution.completedAt = new Date()
    execution.durationMs = Math.max(Number(execution.durationMs || 0), Date.now() - new Date(execution.startedAt || Date.now()).getTime())
    await execution.save()
    return executionId
  } catch (error) {
    // The email action has already run through the existing handler. A log
    // update must never turn a successful send into a failed user action.
    console.error("[ai-team] could not append inbox action to execution log", error)
    return null
  }
}

async function runManagerInboxController(handler: (req: any, res: any) => Promise<any>, input: { userId: string; id?: string; body: any; managerAutoReplySourceMessageId?: string }) {
  let statusCode = 200
  let result: any = null
  const response = {
    status(code: number) { statusCode = code; return this },
    json(payload: any) { result = payload; return this },
  }
  await handler({ user: { _id: input.userId }, params: input.id ? { id: input.id } : {}, body: input.body || {}, query: {}, ...(input.managerAutoReplySourceMessageId ? { managerAutoReplySourceMessageId: input.managerAutoReplySourceMessageId } : {}) }, response)
  if (statusCode >= 400 || result?.error) throw new AiTeamError(String(result?.error || "manager_inbox_action_failed"), statusCode >= 400 ? statusCode : 400)
  return result || { ok: true }
}

async function decideCreatorInboxAction({ userId, conversationId, actionId, decision, payload = {} }: { userId: string; conversationId: string; actionId: string; decision: "confirm" | "cancel"; payload?: any }) {
  const ownerId = new mongoose.Types.ObjectId(userId)
  const conversation: any = await AiTeamConversation.findOne({ _id: conversationId, userId: ownerId })
  if (!conversation) throw new AiTeamError("manager_conversation_not_found", 404)
  const action = (conversation.pendingActions || []).find((item: any) => item.type === "inbox_action" && String(item.actionId) === actionId)
  if (!action) throw new AiTeamError("manager_action_not_found", 404)
  if (["confirmed", "cancelled"].includes(String(action.status))) return { status: action.status, operation: action.inboxOperation, message: action.status === "confirmed" ? "Inbox action completed." : "Inbox action cancelled." }
  if (action.status !== "pending") throw new AiTeamError("manager_action_not_pending", 409)
  if (new Date(action.expiresAt).getTime() <= Date.now()) {
    setInboxActionState(conversation, actionId, "expired")
    await conversation.save()
    throw new AiTeamError("manager_action_expired", 410)
  }
  if (decision === "cancel") {
    setInboxActionState(conversation, actionId, "cancelled")
    await conversation.save()
    return { status: "cancelled", operation: action.inboxOperation, message: "No inbox changes were made." }
  }

  const claimed: any = await AiTeamConversation.findOneAndUpdate(
    { _id: conversation._id, userId: ownerId, pendingActions: { $elemMatch: { actionId, type: "inbox_action", status: "pending", expiresAt: { $gt: new Date() } } } },
    { $set: { "pendingActions.$[pending].status": "processing" } },
    { arrayFilters: [{ "pending.actionId": actionId, "pending.type": "inbox_action", "pending.status": "pending" }], new: true },
  )
  const claimedAction: any = (claimed?.pendingActions || []).find((item: any) => item.type === "inbox_action" && String(item.actionId) === actionId)
  if (!claimedAction || claimedAction.status !== "processing") throw new AiTeamError("manager_action_already_used", 409)

  try {
    const user: any = await getAiTeamUser(userId)
    if (!user || !isActiveMaxInboxPlan(user)) throw new AiTeamError("ai_max_plan_required", 403)
    const settings: any = await getAiTeamSettings(userId)
    if (settings?.inboxReadEnabled !== true) throw new AiTeamError("ai_inbox_permission_required", 403)
    const operation = String(claimedAction.inboxOperation || "")
    const permissionByOperation: Record<string, string> = {
      reply: "inboxReplyEnabled", compose: "inboxComposeEnabled", archive: "inboxArchiveEnabled", unarchive: "inboxArchiveEnabled",
      restore: "inboxArchiveEnabled", trash: "inboxTrashEnabled", delete_permanently: "inboxPermanentDeleteEnabled",
      categorize: "inboxCategoryWriteEnabled",
    }
    const permission = permissionByOperation[operation]
    if (!permission || settings?.[permission] !== true) throw new AiTeamError("ai_inbox_action_permission_required", 403)

    const threadId = claimedAction.inboxConversationId ? String(claimedAction.inboxConversationId) : ""
    let actionResult: any = { ok: true }
    if (operation === "reply") {
      if (!mongoose.isValidObjectId(threadId)) throw new AiTeamError("manager_inbox_conversation_required", 400)
      const draftPurpose = String(claimedAction.inboxDraftPurpose || "")
      const thread: any = await Conversation.findOne({ _id: threadId, userId: ownerId, deletedAt: null })
        .select({ _id: 1, repliedAt: 1, onrSent: 1, followupIndex: 1, followupMax: 1 }).lean()
      if (!thread) throw new AiTeamError("manager_inbox_conversation_unavailable", 404)
      if (draftPurpose === "followup" || draftPurpose === "opened_noreply") {
        const planAllowsDraft = draftPurpose === "followup" ? hasFollowups(user.plan) : hasOpenedNoReply(user.plan)
        const settingAllowsDraft = draftPurpose === "followup" ? settings?.brandFollowupDraftEnabled !== false : settings?.brandOpenedNoReplyDraftEnabled !== false
        if (!planAllowsDraft || !settingAllowsDraft) throw new AiTeamError("manager_followup_draft_unavailable", 403)
        if (thread.repliedAt || (draftPurpose === "followup" && Number(thread.followupMax || 0) > 0 && Number(thread.followupIndex || 0) >= Number(thread.followupMax || 0)) || (draftPurpose === "opened_noreply" && thread.onrSent === true)) {
          throw new AiTeamError("manager_followup_thread_no_longer_eligible", 409)
        }
        const sourceMessageId = claimedAction.inboxDraftSourceMessageId ? String(claimedAction.inboxDraftSourceMessageId) : ""
        if (!mongoose.isValidObjectId(sourceMessageId)) throw new AiTeamError("manager_followup_source_unavailable", 409)
        const latestMessages: any[] = await Message.find({ userId: ownerId, conversationId: thread._id })
          .sort({ createdAt: -1, _id: -1 }).limit(1)
          .select({ _id: 1, direction: 1, firstActionableOpenAt: 1 }).lean()
        const latestMessage = latestMessages[0]
        if (!latestMessage || String(latestMessage._id) !== sourceMessageId || latestMessage.direction !== "outbound"
          || (draftPurpose === "opened_noreply" && !latestMessage.firstActionableOpenAt)) {
          throw new AiTeamError("manager_followup_thread_no_longer_eligible", 409)
        }
      }
      const html = sanitizeManagerEmailHtml(payload.html ?? claimedAction.inboxHtml ?? "").slice(0, 12000)
      const text = String(payload.text ?? claimedAction.inboxText ?? "").slice(0, 6000)
      const subject = String(payload.subject ?? claimedAction.inboxSubject ?? "").slice(0, 180)
      if (!html.trim()) throw new AiTeamError("manager_inbox_message_empty", 400)
      actionResult = await runManagerInboxController(replyToConversationHandler, { userId, id: threadId, body: { html, text, subject, attachments: Array.isArray(payload.attachments) ? payload.attachments : [] } })
    } else if (operation === "compose") {
      const submittedRecipients = Array.isArray(payload.recipientEmails) ? payload.recipientEmails : claimedAction.inboxRecipients || []
      const normalizedRecipients: string[] = submittedRecipients.map((email: unknown): string => String(email || "").trim().toLowerCase())
      const recipients: string[] = [...new Set<string>(normalizedRecipients.filter((email) => Boolean(email)))]
      if (!recipients.length || recipients.length > 20 || recipients.some((email: string) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new AiTeamError("manager_inbox_recipients_invalid", 400)
      const subject = String(payload.subject ?? claimedAction.inboxSubject ?? "").trim().slice(0, 180)
      const html = sanitizeManagerEmailHtml(payload.html ?? claimedAction.inboxHtml ?? "").slice(0, 12000)
      const text = String(payload.text ?? claimedAction.inboxText ?? "").slice(0, 6000)
      if (!subject || !html.trim()) throw new AiTeamError("manager_inbox_message_empty", 400)
      actionResult = await runManagerInboxController(sendCustomEmailHandler, { userId, body: { toEmails: recipients, subject, html, text, attachments: Array.isArray(payload.attachments) ? payload.attachments : [] } })
      if (Number(actionResult?.sent || 0) === 0) throw new AiTeamError("manager_inbox_send_failed", 502)
    } else {
      if (!mongoose.isValidObjectId(threadId)) throw new AiTeamError("manager_inbox_conversation_required", 400)
      const thread: any = await Conversation.findOne({ _id: threadId, userId: ownerId }).select({ _id: 1, deletedAt: 1, status: 1 }).lean()
      if (!thread) throw new AiTeamError("manager_inbox_conversation_unavailable", 404)
      if (operation === "archive") {
        actionResult = await runManagerInboxController(archiveConversationHandler, { userId, id: threadId, body: { archived: true } })
        actionResult.message = "Conversation archived."
      } else if (operation === "unarchive") {
        if (thread.deletedAt) throw new AiTeamError("manager_inbox_unarchive_from_trash_unavailable", 409)
        actionResult = await runManagerInboxController(archiveConversationHandler, { userId, id: threadId, body: { archived: false } })
        actionResult.message = "Conversation restored to Inbox."
      } else if (operation === "trash") {
        actionResult = await runManagerInboxController(trashConversationHandler, { userId, id: threadId, body: {} })
        actionResult.message = "Conversation moved to Trash."
      } else if (operation === "restore") {
        actionResult = await runManagerInboxController(restoreConversationHandler, { userId, id: threadId, body: {} })
        actionResult.message = "Conversation restored."
      } else if (operation === "delete_permanently") {
        if (!thread.deletedAt) throw new AiTeamError("manager_inbox_must_be_trashed_first", 409)
        actionResult = await runManagerInboxController(deleteConversationHandler, { userId, id: threadId, body: {} })
        actionResult.message = "Conversation permanently deleted."
      } else if (operation === "categorize") {
        const categoryId = claimedAction.inboxCategoryId ? String(claimedAction.inboxCategoryId) : ""
        if (!mongoose.isValidObjectId(categoryId) || !(await InboxCategory.exists({ _id: categoryId, userId: ownerId }))) throw new AiTeamError("manager_inbox_category_unavailable", 404)
        actionResult = await runManagerInboxController(setConversationCategoryHandler, { userId, id: threadId, body: { categoryId } })
        actionResult = { ok: true, message: `Conversation moved to ${String(claimedAction.inboxCategoryName || "category")}.` }
      } else {
        throw new AiTeamError("manager_inbox_operation_unsupported", 400)
      }
      await invalidateInboxSummary(userId)
    }

    const failedCount = Array.isArray(actionResult?.failed) ? actionResult.failed.length : 0
    const actionSummary = operation === "reply"
      ? actionResult?.internal ? "Reply delivered inside WeCollably." : "Reply sent through the existing inbox reply handler."
      : operation === "compose"
        ? `Sent ${Number(actionResult?.sent || 0)} email(s)${failedCount ? `; ${failedCount} recipient(s) failed` : ""} through the existing inbox compose handler.`
        : String(actionResult?.message || `Confirmed ${operation.replace(/_/g, " ")} operation completed.`)
    const actionExecutionId = await recordInboxActionExecution({
      conversation, userId, actionId, operation, status: failedCount && Number(actionResult?.sent || 0) > 0 ? "partial" : "succeeded",
      durationMs: Date.now() - new Date(claimedAction.createdAt || Date.now()).getTime(), outputSummary: actionSummary,
    })
    if (operation === "categorize" && actionExecutionId && mongoose.isValidObjectId(threadId)) {
      await recordAiTeamEntityActivity({
        userId,
        executionId: actionExecutionId,
        collabId: "inbox-operations-manager",
        entityId: threadId,
        changeType: "categorized",
        entityLabel: String(claimedAction.inboxCategoryName || "Inbox category"),
      })
    }

    const sent = operation === "reply" ? (actionResult?.internal ? "Reply delivered inside WeCollably." : "Reply sent.")
      : operation === "compose" ? `Sent ${Number(actionResult?.sent || 0)} email(s)${failedCount ? `; ${failedCount} failed` : ""}.`
      : String(actionResult?.message || "Inbox action completed.")
    const latest: any = await AiTeamConversation.findOne({ _id: conversation._id, userId: ownerId })
    if (latest) {
      setInboxActionState(latest, actionId, "confirmed", sent)
      await latest.save()
    }
    return { status: "confirmed", operation, message: sent, sent: actionResult?.sent, failedCount, conversationIds: actionResult?.conversationIds }
  } catch (error: any) {
    await recordInboxActionExecution({
      conversation, userId, actionId, operation: String(action.inboxOperation || "inbox action"), status: "failed",
      durationMs: 0, outputSummary: `The confirmed inbox tool did not complete (${String(error?.code || "inbox action failed").slice(0, 100)}). No email contents were added to the execution log.`,
    })
    const latest: any = await AiTeamConversation.findOne({ _id: conversation._id, userId: ownerId })
    if (latest) { setInboxActionState(latest, actionId, "failed"); await latest.save() }
    throw error instanceof AiTeamError ? error : new AiTeamError("manager_inbox_action_failed", 502)
  }
}

export async function decideCreatorManagerAction(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "manager_conversation_id_invalid" })
  const actionId = String(req.params.actionId || "")
  if (!/^[a-f\d]{24}$/i.test(actionId)) return res.status(400).json({ error: "manager_action_id_invalid" })
  const decision = String(req.body?.decision || "")
  if (decision !== "confirm" && decision !== "cancel") return res.status(400).json({ error: "manager_action_decision_invalid" })
  try {
    const ownerId = new mongoose.Types.ObjectId(uid(req))
    const conversation: any = await AiTeamConversation.findOne({ _id: req.params.id, userId: ownerId }).select({ collabId: 1, pendingActions: 1 }).lean()
    const pendingAction: any = (conversation?.pendingActions || []).find((item: any) => String(item.actionId) === actionId)
    if (conversation?.collabId && !aiTeamChatScopeAllowsPendingAction(conversation.collabId, pendingAction)) {
      return res.status(403).json({ error: "manager_chat_scope_action_forbidden" })
    }
    if (pendingAction?.type === "inbox_action") {
      const result = await decideCreatorInboxAction({ userId: uid(req), conversationId: req.params.id, actionId, decision, payload: req.body?.payload || {} })
      return res.json({ ok: true, ...result })
    }
    const result = await decideCreatorUsernameChange({
      userId: uid(req), conversationId: req.params.id, actionId, decision,
    })
    return res.json({ ok: true, ...result })
  } catch (error: any) {
    if (error instanceof AiTeamError) return res.status(error.status).json({ error: error.code })
    throw error
  }
}

export async function sendCreatorManagerMessage(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  const userId = uid(req)
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "manager_conversation_id_invalid" })
  const content = String(req.body?.content || "").trim()
  if (!content) return res.status(400).json({ error: "manager_message_required" })
  if (content.length > 1200) return res.status(400).json({ error: "manager_message_too_long", max: 1200 })
  const suppliedRequestId = String(req.body?.requestId || "").trim()
  if (suppliedRequestId && !/^[A-Za-z0-9_-]{16,80}$/.test(suppliedRequestId)) return res.status(400).json({ error: "manager_request_id_invalid" })
  const requestedBrandId = String(req.body?.context?.selectedBrandId || "").trim()
  if (requestedBrandId && !mongoose.isValidObjectId(requestedBrandId)) return res.status(400).json({ error: "manager_brand_id_invalid" })
  const rawSelectedBrandIds = req.body?.context?.selectedBrandIds
  if (rawSelectedBrandIds !== undefined && (!Array.isArray(rawSelectedBrandIds) || rawSelectedBrandIds.some((id: unknown) => !mongoose.isValidObjectId(String(id || ""))))) {
    return res.status(400).json({ error: "manager_brand_ids_invalid" })
  }
  const selectedBrandIds = Array.isArray(rawSelectedBrandIds) ? [...new Set(rawSelectedBrandIds.map((id: unknown) => String(id)))] : undefined
  const requestedTemplateId = String(req.body?.context?.selectedTemplateId || "").trim()
  if (requestedTemplateId && !mongoose.isValidObjectId(requestedTemplateId)) return res.status(400).json({ error: "manager_template_id_invalid" })
  const requestedInboxConversationId = String(req.body?.context?.selectedInboxConversationId || "").trim()
  if (requestedInboxConversationId && !mongoose.isValidObjectId(requestedInboxConversationId)) return res.status(400).json({ error: "manager_inbox_conversation_id_invalid" })
  const allowedInboxSelectionOperations = ["read", "reply", "archive", "unarchive", "trash", "restore", "delete_permanently", "categorize"]
  const requestedInboxOperation = String(req.body?.context?.selectedInboxOperation || "").trim()
  if (requestedInboxOperation && (!allowedInboxSelectionOperations.includes(requestedInboxOperation) || !requestedInboxConversationId)) {
    return res.status(400).json({ error: "manager_inbox_selection_invalid" })
  }
  if (requestedInboxOperation && !String(req.body?.context?.selectorResponseSourceMessageId || "").trim()) {
    return res.status(400).json({ error: "manager_inbox_selection_source_required" })
  }
  const requestedInboxPrompt = String(req.body?.context?.selectedInboxRequestPrompt || "").trim()
  if (requestedInboxPrompt.length > 1200) return res.status(400).json({ error: "manager_inbox_request_too_long" })
  const requestedInboxCategoryName = String(req.body?.context?.selectedInboxCategoryName || "").trim().slice(0, 40)
  const selectorResponseSourceMessageId = String(req.body?.context?.selectorResponseSourceMessageId || "").trim()
  const selectorResponseLabel = String(req.body?.context?.selectorResponseLabel || "").trim()
  if (Boolean(selectorResponseSourceMessageId) !== Boolean(selectorResponseLabel)
    || (selectorResponseSourceMessageId && (!mongoose.isValidObjectId(selectorResponseSourceMessageId) || selectorResponseLabel.length > 1200))) {
    return res.status(400).json({ error: "manager_selector_response_invalid" })
  }
  const rawSelectedContacts = req.body?.context?.selectedBrandContactEmails
  if (rawSelectedContacts !== undefined && !Array.isArray(rawSelectedContacts)) {
    return res.status(400).json({ error: "manager_brand_contact_selection_invalid" })
  }
  const selectedBrandContactEmails = Array.isArray(rawSelectedContacts)
    ? [...new Set(rawSelectedContacts.map((value: unknown) => String(value || "").trim().toLowerCase()))]
    : undefined
  if (selectedBrandContactEmails?.some((email: string) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return res.status(400).json({ error: "manager_brand_contact_selection_invalid" })
  }
  const rawBrandBatchRecipients = req.body?.context?.selectedBrandBatchRecipients
  if (rawBrandBatchRecipients !== undefined && !Array.isArray(rawBrandBatchRecipients)) {
    return res.status(400).json({ error: "manager_brand_batch_selection_invalid" })
  }
  let selectedBrandBatchRecipients: Array<{ brandId: string; emails: string[] }> | undefined
  if (Array.isArray(rawBrandBatchRecipients)) {
    const seenBrandIds = new Set<string>()
    selectedBrandBatchRecipients = []
    for (const group of rawBrandBatchRecipients) {
      const brandId = String(group?.brandId || "").trim()
      const rawEmails = group?.emails
      if (!mongoose.isValidObjectId(brandId) || seenBrandIds.has(brandId) || !Array.isArray(rawEmails) || !rawEmails.length) {
        return res.status(400).json({ error: "manager_brand_batch_selection_invalid" })
      }
      seenBrandIds.add(brandId)
      const emails = [...new Set(rawEmails.map((email: unknown) => String(email || "").trim().toLowerCase()))]
      if (emails.some((email: string) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return res.status(400).json({ error: "manager_brand_batch_selection_invalid" })
      }
      selectedBrandBatchRecipients.push({ brandId, emails })
    }
  }
  const requestId = suppliedRequestId || new mongoose.Types.ObjectId().toString()
  const user = await User.findById(userId).select({ plan: 1, aiCreditsUsage: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1, timezone: 1, affiliateEnabled: 1, affiliateAccessSetByAdmin: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  const conversation: any = await AiTeamConversation.findOne({ _id: req.params.id, userId: new mongoose.Types.ObjectId(userId) })
  if (!conversation) return res.status(404).json({ error: "manager_conversation_not_found" })
  if (conversation.collabId && !isAiTeamChatScopeId(conversation.collabId)) return res.status(403).json({ error: "manager_chat_scope_invalid" })
  if (conversation.collabId && requestedInboxOperation && !aiTeamChatScopeAllowsInboxOperation(conversation.collabId, requestedInboxOperation)) {
    return res.status(403).json({ error: "manager_chat_scope_action_forbidden" })
  }
  if (await replayManagerRequest({ res, userId, conversationId: String(conversation._id), requestId, user })) return
  let selectedInboxSubject = ""
  let selectedInboxDraftPurpose: "followup" | "opened_noreply" | undefined
  if (requestedInboxOperation) {
    const inboxThread: any = await Conversation.findOne({ _id: requestedInboxConversationId, userId: new mongoose.Types.ObjectId(userId) }).select({ subject: 1 }).lean()
    if (!inboxThread) return res.status(404).json({ error: "manager_inbox_conversation_not_found" })
    selectedInboxSubject = String(inboxThread.subject || "Inbox conversation").trim().slice(0, 180)
  }
  if (selectorResponseSourceMessageId) {
    const sourceIndex = (conversation.messages || []).findIndex((message: any) => String(message._id || "") === selectorResponseSourceMessageId)
    const selectorSource = sourceIndex >= 0 ? conversation.messages[sourceIndex] : null
    const supportedSelectorKinds = ["text_choice", "inbox_search", "inbox_conversation_picker", "inbox_category_picker", "inbox_thread_preview", "brand_send_contact_picker"]
    if (selectorSource?.role !== "assistant" || !supportedSelectorKinds.includes(String(selectorSource?.metadata?.kind || ""))) {
      return res.status(409).json({ error: "manager_selector_no_longer_available" })
    }
    const alreadyAnswered = (conversation.messages || []).some((message: any) =>
      message?.role === "user" && String(message?.metadata?.sourceMessageId || "") === selectorResponseSourceMessageId,
    )
    if (alreadyAnswered || sourceIndex !== conversation.messages.length - 1) {
      return res.status(409).json({ error: alreadyAnswered ? "manager_selector_already_answered" : "manager_selector_no_longer_available" })
    }
    if (requestedInboxOperation) {
      const sourceKind = String(selectorSource?.metadata?.kind || "")
      const listedThreadIds = Array.isArray(selectorSource?.metadata?.results)
        ? selectorSource.metadata.results.map((result: any) => String(result?.conversationId || ""))
        : [String(selectorSource?.metadata?.conversationId || "")]
      if (!["inbox_search", "inbox_conversation_picker", "inbox_category_picker", "inbox_thread_preview"].includes(sourceKind)
        || !listedThreadIds.includes(requestedInboxConversationId)) {
        return res.status(409).json({ error: "manager_inbox_selection_no_longer_available" })
      }
      const draftPurpose = String(selectorSource?.metadata?.draftPurpose || "")
      if (conversation.collabId && requestedInboxOperation && !aiTeamChatScopeAllowsInboxOperation(conversation.collabId, requestedInboxOperation, draftPurpose)) {
        return res.status(403).json({ error: "manager_chat_scope_action_forbidden" })
      }
      if (draftPurpose) {
        if (requestedInboxOperation !== "reply" || !["followup", "opened_noreply"].includes(draftPurpose)) {
          return res.status(409).json({ error: "manager_inbox_selection_no_longer_available" })
        }
        selectedInboxDraftPurpose = draftPurpose as "followup" | "opened_noreply"
      }
    }
  }
  const executionPrompt = requestedInboxOperation ? (requestedInboxPrompt || content) : content
  const visibleUserMessage = selectorResponseLabel || (requestedInboxOperation ? selectedInboxSubject : content)
  const now = new Date()
  const settings: any = await getAiTeamSettings(userId)
  const previousMessages: any[] = conversation.messages || []
  const previousMessage: any = previousMessages[previousMessages.length - 1]
  const previousInboxClarification = previousMessage?.role === "assistant"
    && previousMessage?.metadata?.kind === "inbox_reply_clarification"
    && Number.isFinite(new Date(previousMessage.createdAt || 0).getTime())
    && Date.now() - new Date(previousMessage.createdAt || 0).getTime() <= 20 * 60_000
    ? String(previousMessage.metadata?.conversationId || "")
    : ""
  const selectedInboxConversationId = requestedInboxConversationId || (mongoose.isValidObjectId(previousInboxClarification) ? previousInboxClarification : "")
  let execution: any
  try {
    execution = await AiTeamExecution.create({
      userId: new mongoose.Types.ObjectId(userId), conversationId: conversation._id, clientRequestId: requestId,
      trigger: "chat", status: "running", requestSummary: executionPrompt, planSnapshot: String(user.plan || "free"), startedAt: now,
    })
  } catch (error: any) {
    if (error?.code === 11000 && await replayManagerRequest({ res, userId, conversationId: String(conversation._id), requestId, user })) return
    throw error
  }
  trackAiTeamExecutionActivity(execution)
  conversation.messages.push({
    role: "user",
    content: visibleUserMessage,
    metadata: selectorResponseSourceMessageId ? { kind: "selector_response", sourceMessageId: selectorResponseSourceMessageId } : null,
    createdAt: now,
  })
  if (conversation.messages.length === 1 && conversation.title === "New conversation") {
    const compact = content.replace(/\s+/g, " ").trim()
    conversation.title = compact.length > 45 ? `${compact.slice(0, 45).trimEnd()}…` : compact
  }
  await conversation.save()

  let result: any
  const managerContext: any = {
    selectedBrandId: requestedBrandId || null, selectedBrandIds, selectedTemplateId: requestedTemplateId || null,
    selectedBrandContactEmails, selectedBrandBatchRecipients, selectedInboxConversationId: selectedInboxConversationId || null,
    selectedInboxOperation: requestedInboxOperation || null, selectedInboxRequestPrompt: requestedInboxPrompt || undefined,
    selectedInboxCategoryName: requestedInboxCategoryName || undefined, selectedInboxDraftPurpose,
    collabId: conversation.collabId || null,
  }
  try {
    result = await executeCreatorManagerRequest({ user, conversation, prompt: executionPrompt, settings, execution, context: managerContext })
  } catch (error: any) {
    execution.status = "failed"
    execution.errorCode = String(error?.code || "ai_execution_failed").slice(0, 100)
    execution.resultSummary = "Execution ended unexpectedly. No external email was sent."
    execution.completedAt = new Date()
    execution.durationMs = Date.now() - now.getTime()
    await execution.save()
    result = { text: safeUserMessage(error), execution, credits: null, errorCode: error?.code || "ai_execution_failed" }
  }
  if (Array.isArray(managerContext.platformKnowledgeSources) && managerContext.platformKnowledgeSources.length) {
    result.metadata = {
      ...(result.metadata && typeof result.metadata === "object" ? result.metadata : { kind: "platform_knowledge" }),
      platformKnowledgeSources: managerContext.platformKnowledgeSources,
    }
  }
  conversation.messages.push({
    role: "assistant", content: String(result.text || "").slice(0, 6000), executionId: execution._id,
    metadata: result.metadata || null,
    model: execution.model || null, inputTokens: execution.inputTokens || 0, outputTokens: execution.outputTokens || 0,
    creditsCharged: execution.creditsCharged || 0, estimatedCostUsd: execution.estimatedCostUsd ?? null, createdAt: new Date(),
  })
  conversation.unreadCount = 0
  await conversation.save()
  return res.json({
    conversationId: String(conversation._id),
    message: serializeMessage(conversation.messages[conversation.messages.length - 1], execution),
    execution: serializeExecution(execution),
    credits: result.credits || null,
    errorCode: result.errorCode || null,
  })
}

function serializeExecution(row: any, user?: any) {
  return {
    id: String(row._id), userId: String(row.userId), userName: [user?.firstName, user?.lastName].filter(Boolean).join(" ") || user?.name || "Creator",
    userEmail: user?.email || "", plan: row.planSnapshot, conversationId: row.conversationId ? String(row.conversationId) : null,
    automationId: row.automationId || null, assignmentId: row.assignmentId ? String(row.assignmentId) : null, trigger: row.trigger, status: row.status, intent: row.intent,
    requestSummary: row.requestSummary, resultSummary: row.resultSummary, errorCode: row.errorCode || null,
    model: row.model || null, inputTokens: Number(row.inputTokens || 0), outputTokens: Number(row.outputTokens || 0),
    totalTokens: Number(row.inputTokens || 0) + Number(row.outputTokens || 0), creditsCharged: Number(row.creditsCharged || 0),
    estimatedCostUsd: row.estimatedCostUsd == null ? null : Number(row.estimatedCostUsd),
    durationMs: Number(row.durationMs || 0), steps: serializeExecutionSteps(row),
    createdAt: new Date(row.createdAt || Date.now()).toISOString(), completedAt: row.completedAt ? new Date(row.completedAt).toISOString() : null,
  }
}

export async function getAdminAiTeamCatalog(_req: Request, res: Response) {
  const [executionCount, latestExecution] = await Promise.all([
    AiTeamExecution.countDocuments(REAL_AI_EXECUTIONS_FILTER),
    AiTeamExecution.findOne(REAL_AI_EXECUTIONS_FILTER).sort({ createdAt: -1 }).select({ createdAt: 1 }).lean(),
  ])
  const [agentUsage, toolUsage, automationUsage] = await Promise.all([
    AiTeamExecution.aggregate([
      { $match: REAL_AI_EXECUTIONS_FILTER },
      { $unwind: "$steps" },
      { $match: { "steps.agentId": { $ne: "creator-fit-analyst" }, $or: [
        { "steps.kind": { $in: ["manager", "department_manager", "specialist"] }, "steps.model": { $type: "string", $ne: "" } },
        { "steps.kind": "workflow" },
        { "steps.kind": "tool", "steps.agentId": { $in: ["platform-knowledge-service", "creator-account-service", "creator-writing-manager", "brand-intelligence-manager", "inbox-operations-manager"] } },
      ] } },
      { $group: { _id: "$steps.agentId", calls: { $sum: 1 }, inputTokens: { $sum: "$steps.inputTokens" }, outputTokens: { $sum: "$steps.outputTokens" }, creditsCharged: { $sum: "$steps.creditsCharged" }, failures: { $sum: { $cond: [{ $eq: ["$steps.status", "failed"] }, 1, 0] } }, averageDurationMs: { $avg: "$steps.durationMs" }, estimatedCostUsd: { $sum: "$steps.estimatedCostUsd" }, knownCostSteps: { $sum: { $cond: [{ $isNumber: "$steps.estimatedCostUsd" }, 1, 0] } } } },
    ]),
    AiTeamExecution.aggregate([
      { $match: REAL_AI_EXECUTIONS_FILTER },
      { $unwind: "$steps" }, { $match: { "steps.kind": "tool", "steps.toolName": { $type: "string" } } },
      { $group: { _id: "$steps.toolName", calls: { $sum: 1 }, latestAt: { $max: "$createdAt" } } },
    ]),
    AiTeamExecution.aggregate([
      { $match: REAL_AI_EXECUTIONS_FILTER },
      { $match: { automationId: { $type: "string" } } },
      { $group: { _id: "$automationId", calls: { $sum: 1 }, latestAt: { $max: "$createdAt" } } },
    ]),
  ])
  const byAgent = new Map(agentUsage.map((row: any) => [row._id, row]))
  const byTool = new Map(toolUsage.map((row: any) => [row._id, row]))
  const byAutomation = new Map(automationUsage.map((row: any) => [row._id, row]))
  const agents = AI_TEAM_AGENTS.map((agent) => ({
    ...agent,
    collabIdentity: AI_TEAM_COLLAB_IDENTITIES[agent.id],
    tags: AI_TEAM_AGENT_TAGS[agent.id],
    inputContract: getAiAgentInputContract(agent.id),
    metrics: (() => {
      const agentIds = agent.id === "pitch-writer" ? ["pitch-writer", "plus-pitch-writer"]
        : agent.id === "follow-up-writer" ? ["follow-up-writer", "plus-follow-up-writer"]
        : [agent.id]
      const rows: any[] = agentIds.map((id) => byAgent.get(id)).filter(Boolean)
      const calls = rows.reduce((sum, row) => sum + Number(row.calls || 0), 0)
      const inputTokens = rows.reduce((sum, row) => sum + Number(row.inputTokens || 0), 0)
      const outputTokens = rows.reduce((sum, row) => sum + Number(row.outputTokens || 0), 0)
      const failures = rows.reduce((sum, row) => sum + Number(row.failures || 0), 0)
      const weightedDuration = rows.reduce((sum, row) => sum + Number(row.averageDurationMs || 0) * Number(row.calls || 0), 0)
      const knownCostSteps = rows.reduce((sum, row) => sum + Number(row.knownCostSteps || 0), 0)
      const estimatedCostUsd = rows.reduce((sum, row) => sum + Number(row.estimatedCostUsd || 0), 0)
      return { calls, failures, inputTokens, outputTokens, tokens: inputTokens + outputTokens, averageDurationMs: calls ? Math.round(weightedDuration / calls) : 0, estimatedCostUsd: knownCostSteps ? estimatedCostUsd : null }
    })(),
  }))
  const tools = AI_TEAM_TOOLS.map((tool) => {
    const row: any = byTool.get(tool.name)
    return { ...tool, tags: AI_TEAM_TOOL_TAGS[tool.name], executionCount: Number(row?.calls || 0), recentExecutionAt: row?.latestAt || null }
  })
  const automations = AI_TEAM_AUTOMATIONS.map((automation) => {
    const row: any = byAutomation.get(automation.id)
    return { ...automation, tags: AI_TEAM_AUTOMATION_TAGS[automation.id], executionCount: Number(row?.calls || 0), recentExecutionAt: row?.latestAt || null }
  })
  return res.json({
    generatedAt: new Date().toISOString(),
    organization: { generalManagerId: "general-manager", managerHandoffAgentIds: AI_MANAGER_HANDOFF_AGENT_IDS, departments: AI_TEAM_DEPARTMENTS },
    agents, tools, automations,
    totalConfiguredExecutions: executionCount,
    lastExecutionAt: latestExecution?.createdAt || null,
  })
}

export async function listAdminAiTeamExecutions(req: Request, res: Response) {
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1))
  const limit = Math.min(50, Math.max(1, Math.floor(Number(req.query.limit) || 20)))
  const filter: any = {}
  const status = String(req.query.status || "")
  if (["running", "succeeded", "partial", "failed", "blocked", "skipped"].includes(status)) filter.status = status
  const intent = String(req.query.intent || "")
  if (intent) filter.intent = intent.slice(0, 100)
  const automationId = String(req.query.automationId || "")
  if (automationId) filter.automationId = automationId.slice(0, 80)
  const agentId = String(req.query.agentId || "")
  if (agentId) {
    const canonicalId = canonicalAiAgentId(agentId.slice(0, 80))
    const agentIds = canonicalId === "pitch-writer" ? ["pitch-writer", "plus-pitch-writer"]
      : canonicalId === "follow-up-writer" ? ["follow-up-writer", "plus-follow-up-writer"]
      : canonicalId === "general-manager" ? ["general-manager", "creator-experience-manager"]
      : [canonicalId]
    filter.steps = { $elemMatch: { agentId: { $in: agentIds } } }
  }
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : null
  if (from && Number.isFinite(from.getTime())) filter.createdAt = { $gte: from }
  const search = String(req.query.search || "").trim().slice(0, 100)
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    filter.$or = [{ requestSummary: regex }, { resultSummary: regex }, { intent: regex }, { automationId: regex }]
  }
  // Hide historical successful polls that only confirmed there was no work.
  // New empty polls are not persisted by the scheduler anymore.
  filter.$nor = [EMPTY_AUTO_CATEGORIZATION_EXECUTION]
  const [rows, total] = await Promise.all([
    AiTeamExecution.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AiTeamExecution.countDocuments(filter),
  ])
  const users: any[] = await User.find({ _id: { $in: [...new Set(rows.map((row: any) => String(row.userId)))] } })
    .select({ firstName: 1, lastName: 1, name: 1, email: 1, plan: 1 }).lean()
  const userById = new Map(users.map((user: any) => [String(user._id), user]))
  return res.json({ data: rows.map((row: any) => serializeExecution(row, userById.get(String(row.userId)))), page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) })
}

export async function getAdminAiTeamExecution(req: Request, res: Response) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "ai_execution_id_invalid" })
  const row: any = await AiTeamExecution.findById(req.params.id).lean()
  if (!row) return res.status(404).json({ error: "ai_execution_not_found" })
  const user: any = await User.findById(row.userId).select({ firstName: 1, lastName: 1, name: 1, email: 1, plan: 1 }).lean()
  return res.json({ execution: serializeExecution(row, user) })
}

export async function getAdminAiTeamUsage(req: Request, res: Response) {
  const requestedWindow = String(req.query.window || "")
  const window = ["24h", "7d", "30d", "all"].includes(requestedWindow) ? requestedWindow : null
  const legacyDays = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30
  const days = window === "24h" ? 1 : window === "7d" ? 7 : window === "30d" ? 30 : window === "all" ? 0 : legacyDays
  const match: any = {
    ...(window === "all" ? {} : { createdAt: { $gte: new Date(Date.now() - days * 24 * 60 * MINUTE) } }),
    $nor: [EMPTY_AUTO_CATEGORIZATION_EXECUTION],
  }
  const providerMatch = window === "all" ? {} : { createdAt: { $gte: new Date(Date.now() - days * 24 * 60 * MINUTE) } }
  const [totals, byAgent, daily, byModel, byWorkflow, byUserRows, providerRows, providerUserRows] = await Promise.all([
    AiTeamExecution.aggregate([{ $match: match }, { $group: { _id: null, calls: { $sum: 1 }, succeeded: { $sum: { $cond: [{ $eq: ["$status", "succeeded"] }, 1, 0] } }, failed: { $sum: { $cond: [{ $in: ["$status", ["failed", "partial"]] }, 1, 0] } }, inputTokens: { $sum: "$inputTokens" }, outputTokens: { $sum: "$outputTokens" }, credits: { $sum: "$creditsCharged" }, estimatedCostUsd: { $sum: "$estimatedCostUsd" }, knownCostExecutions: { $sum: { $cond: [{ $isNumber: "$estimatedCostUsd" }, 1, 0] } }, averageDurationMs: { $avg: "$durationMs" } } }]),
    AiTeamExecution.aggregate([
      { $match: match }, { $unwind: "$steps" },
      { $match: { "steps.agentId": { $ne: "creator-fit-analyst" }, "steps.kind": { $in: ["manager", "department_manager", "specialist"] }, "steps.model": { $type: "string", $ne: "" } } },
      { $group: { _id: "$steps.agentId", label: { $first: "$steps.agentName" }, calls: { $sum: 1 }, inputTokens: { $sum: "$steps.inputTokens" }, outputTokens: { $sum: "$steps.outputTokens" }, creditsCharged: { $sum: "$steps.creditsCharged" }, failures: { $sum: { $cond: [{ $eq: ["$steps.status", "failed"] }, 1, 0] } }, averageDurationMs: { $avg: "$steps.durationMs" }, estimatedCostUsd: { $sum: "$steps.estimatedCostUsd" }, knownCostSteps: { $sum: { $cond: [{ $isNumber: "$steps.estimatedCostUsd" }, 1, 0] } } } },
      { $sort: { calls: -1 } },
    ]),
    AiTeamExecution.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, calls: { $sum: 1 }, tokens: { $sum: { $add: ["$inputTokens", "$outputTokens"] } }, credits: { $sum: "$creditsCharged" } } }, { $sort: { _id: 1 } }]),
    AiTeamExecution.aggregate([
      { $match: match },
      { $addFields: {
        stepCount: { $size: { $ifNull: ["$steps", []] } },
        modelStepCount: { $size: { $filter: {
          input: { $ifNull: ["$steps", []] }, as: "step",
          cond: { $and: [{ $eq: [{ $type: "$$step.model" }, "string"] }, { $ne: ["$$step.model", ""] }] },
        } } },
      } },
      { $unwind: { path: "$steps", preserveNullAndEmptyArrays: true } },
      { $project: {
        model: { $cond: [
          { $gt: ["$modelStepCount", 0] }, "$steps.model",
          { $cond: [{ $eq: ["$stepCount", 0] }, "$model", null] },
        ] },
        inputTokens: { $cond: [
          { $gt: ["$modelStepCount", 0] }, "$steps.inputTokens",
          { $cond: [{ $eq: ["$stepCount", 0] }, "$inputTokens", 0] },
        ] },
        outputTokens: { $cond: [
          { $gt: ["$modelStepCount", 0] }, "$steps.outputTokens",
          { $cond: [{ $eq: ["$stepCount", 0] }, "$outputTokens", 0] },
        ] },
        credits: { $cond: [
          { $gt: ["$modelStepCount", 0] }, "$steps.creditsCharged",
          { $cond: [{ $eq: ["$stepCount", 0] }, "$creditsCharged", 0] },
        ] },
        estimatedCostUsd: { $cond: [
          { $gt: ["$modelStepCount", 0] }, "$steps.estimatedCostUsd",
          { $cond: [{ $eq: ["$stepCount", 0] }, "$estimatedCostUsd", null] },
        ] },
      } },
      { $match: { model: { $type: "string", $ne: "" } } },
      { $group: {
        _id: "$model", calls: { $sum: 1 }, inputTokens: { $sum: "$inputTokens" }, outputTokens: { $sum: "$outputTokens" },
        credits: { $sum: "$credits" }, estimatedCostUsd: { $sum: "$estimatedCostUsd" },
        knownCostExecutions: { $sum: { $cond: [{ $isNumber: "$estimatedCostUsd" }, 1, 0] } },
      } },
      { $sort: { calls: -1 } },
    ]),
    AiTeamExecution.aggregate([
      { $match: match },
      { $addFields: { costCategory: { $switch: {
        branches: [
          { case: { $eq: ["$automationId", "brand-context-refresh"] }, then: "brand_research" },
          { case: { $ne: ["$trigger", "chat"] }, then: "automation" },
          { case: { $regexMatch: { input: { $ifNull: ["$intent", ""] }, regex: "^(find_brands|brand_search|send_brand_email|draft_brand_pitch)" } }, then: "brand_search_outreach" },
        ],
        default: "manager_chat",
      } } } },
      { $group: {
        _id: { category: "$costCategory", trigger: "$trigger", intent: "$intent", automationId: "$automationId" },
        calls: { $sum: 1 }, inputTokens: { $sum: "$inputTokens" }, outputTokens: { $sum: "$outputTokens" },
        estimatedCostUsd: { $sum: "$estimatedCostUsd" }, knownCostExecutions: { $sum: { $cond: [{ $isNumber: "$estimatedCostUsd" }, 1, 0] } },
      } },
      { $sort: { estimatedCostUsd: -1, calls: -1 } },
      { $limit: 100 },
    ]),
    AiTeamExecution.aggregate([
      { $match: match },
      { $group: {
        _id: "$userId",
        calls: { $sum: 1 },
        inputTokens: { $sum: "$inputTokens" },
        outputTokens: { $sum: "$outputTokens" },
        totalTokens: { $sum: { $add: ["$inputTokens", "$outputTokens"] } },
        credits: { $sum: "$creditsCharged" },
        failed: { $sum: { $cond: [{ $in: ["$status", ["failed", "partial"]] }, 1, 0] } },
        estimatedCostUsd: { $sum: "$estimatedCostUsd" },
        knownCostExecutions: { $sum: { $cond: [{ $isNumber: "$estimatedCostUsd" }, 1, 0] } },
      } },
      { $sort: { totalTokens: -1, calls: -1 } },
    ]),
    AiProviderUsage.aggregate([
      { $match: providerMatch },
      { $group: {
        _id: { provider: "$provider", operation: "$operation", model: "$model", unit: "$unit" },
        calls: { $sum: 1 }, quantity: { $sum: "$quantity" },
        estimatedCostUsd: { $sum: "$estimatedCostUsd" },
        knownCostCalls: { $sum: { $cond: [{ $isNumber: "$estimatedCostUsd" }, 1, 0] } },
      } },
      { $sort: { "_id.provider": 1, calls: -1 } },
    ]),
    AiProviderUsage.aggregate([
      { $match: providerMatch },
      { $group: {
        _id: { userId: "$userId", provider: "$provider" }, calls: { $sum: 1 },
        voyageTokens: { $sum: { $cond: [{ $eq: ["$unit", "token"] }, "$quantity", 0] } },
        audioMinutes: { $sum: { $cond: [{ $eq: ["$unit", "minute"] }, "$quantity", 0] } },
        estimatedCostUsd: { $sum: "$estimatedCostUsd" },
        knownCostCalls: { $sum: { $cond: [{ $isNumber: "$estimatedCostUsd" }, 1, 0] } },
      } },
      { $sort: { estimatedCostUsd: -1, calls: -1 } },
    ]),
  ])
  const row: any = totals[0] || {}
  const canonicalByAgent = new Map<string, any>()
  for (const source of byAgent) {
    const id = canonicalAiAgentId(String(source._id || ""))
    const current = canonicalByAgent.get(id) || {
      _id: id,
      label: id === "pitch-writer" ? "Pitch Writer" : id === "follow-up-writer" ? "Follow-up Writer" : id === "general-manager" ? "General Manager" : source.label,
      calls: 0, inputTokens: 0, outputTokens: 0, creditsCharged: 0, failures: 0,
      durationWeighted: 0, estimatedCostUsd: 0, knownCostSteps: 0,
    }
    const calls = Number(source.calls || 0)
    current.calls += calls
    current.inputTokens += Number(source.inputTokens || 0)
    current.outputTokens += Number(source.outputTokens || 0)
    current.creditsCharged += Number(source.creditsCharged || 0)
    current.failures += Number(source.failures || 0)
    current.durationWeighted += Number(source.averageDurationMs || 0) * calls
    current.estimatedCostUsd += Number(source.estimatedCostUsd || 0)
    current.knownCostSteps += Number(source.knownCostSteps || 0)
    canonicalByAgent.set(id, current)
  }
  const workflowUsage = byWorkflow.map((item: any) => ({
    category: String(item._id?.category || "manager_chat"),
    trigger: String(item._id?.trigger || "chat"),
    intent: String(item._id?.intent || "unclassified"),
    automationId: item._id?.automationId ? String(item._id.automationId) : null,
    calls: Number(item.calls || 0),
    inputTokens: Number(item.inputTokens || 0),
    outputTokens: Number(item.outputTokens || 0),
    estimatedCostUsd: Number(item.knownCostExecutions || 0) ? Number(item.estimatedCostUsd || 0) : null,
  }))
  const canonicalAgentUsage = [...canonicalByAgent.values()].map((item) => ({
    _id: item._id, label: item.label, calls: item.calls, inputTokens: item.inputTokens, outputTokens: item.outputTokens,
    creditsCharged: item.creditsCharged, failures: item.failures,
    averageDurationMs: item.calls ? Math.round(item.durationWeighted / item.calls) : 0,
    estimatedCostUsd: item.knownCostSteps ? item.estimatedCostUsd : null,
  })).sort((a, b) => b.calls - a.calls)
  const reportUsers: any[] = byUserRows.length
    ? await User.find({ _id: { $in: byUserRows.map((item: any) => item._id).filter(Boolean) } })
      .select({ firstName: 1, lastName: 1, name: 1, email: 1, plan: 1 }).lean()
    : []
  const reportUserById = new Map(reportUsers.map((user: any) => [String(user._id), user]))
  const userUsage = byUserRows.map((item: any) => {
    const user = reportUserById.get(String(item._id))
    const fallbackName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim()
    return {
      userId: String(item._id || ""),
      name: String(user?.name || fallbackName || user?.email || "Unavailable account"),
      email: String(user?.email || ""),
      plan: String(user?.plan || "unknown"),
      calls: Number(item.calls || 0),
      inputTokens: Number(item.inputTokens || 0),
      outputTokens: Number(item.outputTokens || 0),
      totalTokens: Number(item.totalTokens || 0),
      credits: Number(item.credits || 0),
      failed: Number(item.failed || 0),
      estimatedCostUsd: Number(item.knownCostExecutions || 0) ? Number(item.estimatedCostUsd || 0) : null,
    }
  })
  const externalProviderUsage = providerRows.map((item: any) => ({
    provider: String(item._id?.provider || "unknown"),
    operation: String(item._id?.operation || "unknown"),
    model: String(item._id?.model || "unknown"),
    unit: String(item._id?.unit || "unknown"),
    calls: Number(item.calls || 0),
    quantity: Number(item.quantity || 0),
    estimatedCostUsd: Number(item.knownCostCalls || 0) ? Number(item.estimatedCostUsd || 0) : null,
    unpricedCalls: Math.max(0, Number(item.calls || 0) - Number(item.knownCostCalls || 0)),
  }))
  const providerCostRows = providerRows.filter((item: any) => Number(item.knownCostCalls || 0) > 0)
  const providerCostKnown = providerCostRows.length > 0
  const providerEstimatedCostUsd = providerCostRows.reduce((sum: number, item: any) => sum + Number(item.estimatedCostUsd || 0), 0)
  const providerUserIds = [...new Set(providerUserRows.map((item: any) => String(item._id?.userId || "")).filter((id: string) => mongoose.isValidObjectId(id)))]
  const providerUsers: any[] = providerUserIds.length
    ? await User.find({ _id: { $in: providerUserIds } }).select({ firstName: 1, lastName: 1, name: 1, email: 1, plan: 1 }).lean()
    : []
  const providerUserById = new Map(providerUsers.map((user: any) => [String(user._id), user]))
  const providerUsageByUser = providerUserRows.map((item: any) => {
    const id = String(item._id?.userId || "")
    const user: any = providerUserById.get(id)
    const fallbackName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim()
    return {
      userId: id || "unattributed",
      name: id ? String(user?.name || fallbackName || user?.email || "Unavailable account") : "System or admin usage",
      email: String(user?.email || ""), plan: String(user?.plan || "unknown"), provider: String(item._id?.provider || "unknown"),
      calls: Number(item.calls || 0), voyageTokens: Number(item.voyageTokens || 0), audioMinutes: Number(item.audioMinutes || 0),
      estimatedCostUsd: Number(item.knownCostCalls || 0) ? Number(item.estimatedCostUsd || 0) : null,
    }
  })
  return res.json({
    days,
    window,
    summary: { calls: Number(row.calls || 0), succeeded: Number(row.succeeded || 0), failed: Number(row.failed || 0), inputTokens: Number(row.inputTokens || 0), outputTokens: Number(row.outputTokens || 0), totalTokens: Number(row.inputTokens || 0) + Number(row.outputTokens || 0), credits: Number(row.credits || 0), estimatedCostUsd: Number(row.knownCostExecutions || 0) ? Number(row.estimatedCostUsd || 0) : null, averageDurationMs: Math.round(Number(row.averageDurationMs || 0)) },
    byAgent: canonicalAgentUsage, byModel, byWorkflow: workflowUsage, daily, byUser: userUsage,
    providerUsage: {
      calls: externalProviderUsage.reduce((sum: number, item: any) => sum + item.calls, 0),
      estimatedCostUsd: providerCostKnown ? providerEstimatedCostUsd : null,
      byProvider: externalProviderUsage,
      byUser: providerUsageByUser,
    },
  })
}

export async function getAdminAiTeamPlatformControl(_req: Request, res: Response) {
  try {
    const control: any = await getAiTeamPlatformControl()
    return res.json({ managerChatEnabled: control?.managerChatEnabled !== false, automationsEnabled: control?.automationsEnabled !== false, updatedAt: control?.updatedAt || null })
  } catch (error) {
    console.error("[ai-team/admin/control] load failed:", error)
    return res.status(500).json({ error: "ai_team_control_load_failed" })
  }
}

export async function updateAdminAiTeamPlatformControl(req: Request, res: Response) {
  const patch: Record<string, boolean> = {}
  if (req.body?.managerChatEnabled !== undefined) {
    if (typeof req.body.managerChatEnabled !== "boolean") return res.status(400).json({ error: "manager_chat_enabled_must_be_boolean" })
    patch.managerChatEnabled = req.body.managerChatEnabled
  }
  if (req.body?.automationsEnabled !== undefined) {
    if (typeof req.body.automationsEnabled !== "boolean") return res.status(400).json({ error: "automations_enabled_must_be_boolean" })
    patch.automationsEnabled = req.body.automationsEnabled
  }
  if (!Object.keys(patch).length) return res.status(400).json({ error: "platform_control_update_required" })
  try {
    const adminId = (req.user as any)?._id
    const control: any = await AiTeamPlatformControl.findOneAndUpdate(
      { key: "global" },
      {
        $set: {
          ...patch,
          lastUpdatedByUserId: mongoose.isValidObjectId(adminId) ? new mongoose.Types.ObjectId(adminId) : null,
        },
        $setOnInsert: { key: "global" },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean()
    return res.json({ ok: true, managerChatEnabled: control?.managerChatEnabled !== false, automationsEnabled: control?.automationsEnabled !== false, updatedAt: control?.updatedAt || null })
  } catch (error) {
    console.error("[ai-team/admin/control] update failed:", error)
    return res.status(500).json({ error: "ai_team_control_update_failed" })
  }
}

function safePrimaryShippingAddress(user: any) {
  const entries = Array.isArray(user?.addresses) ? user.addresses : []
  const address = entries.find((item: any) => item?.isPrimary === true) || (entries.length === 1 ? entries[0] : null)
  const legacyAddress = !address && user?.address && typeof user.address === "object"
    ? { ...user.address, city: user.city, country: user.country }
    : null
  const source = address || legacyAddress
  if (!source) return null
  const values = {
    street: String(source.street || "").trim(),
    number: String(source.number || "").trim(),
    complement: String(source.complement || "").trim(),
    neighborhood: String(source.neighborhood || "").trim(),
    city: String(source.city || "").trim(),
    state: String(source.state || "").trim(),
    zipCode: String(source.zipCode || "").trim(),
    country: String(source.country || "").trim(),
  }
  // Do not send a partial address to a brand. Keep the user's stored data out
  // of model prompts, execution logs, and Manager chat messages.
  if (!values.street || !values.city || !values.zipCode || !values.country) return null
  return [
    [values.street, values.number].filter(Boolean).join(", "),
    values.complement,
    values.neighborhood,
    [values.city, values.state, values.zipCode].filter(Boolean).join(", "),
    values.country,
  ].filter(Boolean).join("\n")
}

function serverDetectedReplyRisk(messages: any[]) {
  const inbound = messages.filter((message) => message.direction === "inbound")
  const text = inbound.map((message) => `${message.subject || ""}\n${message.text || message.html || ""}`).join("\n").toLowerCase()
  const hasAttachments = inbound.some((message) => Array.isArray(message.attachments) && message.attachments.length > 0)
  const hasLinks = inbound.some((message) => /https?:\/\/|href\s*=|www\./i.test(`${message.text || ""}\n${message.html || ""}`))
  const hasPossibleDeliverable = ["post", "posting", "video", "reel", "story", "stories", "review", "content", "deliverable", "publish", "upload", "tag us", "share on", "campaign", "obligation", "commitment", "publicar", "publicação", "vídeo", "reels", "resenha", "conteúdo", "entrega", "marcar", "obrigação", "compromisso"].some((term) => text.includes(term))
  const hasPossibleDealTerms = ["contract", "agreement", "rights", "usage", "whitelist", "exclusiv", "deadline", "due date", "paid", "payment", "compensation", "fee", "rate", "budget", "commission", "contrato", "direitos", "uso de imagem", "exclusividade", "prazo", "data limite", "pago", "pagamento", "remuneração", "cachê", "orçamento"].some((term) => text.includes(term))
  return { hasAttachments, hasLinks, hasPossibleDeliverable, hasPossibleDealTerms }
}

function inboundReplyReviewReason(assessment: any, risk: ReturnType<typeof serverDetectedReplyRisk>, alreadyRepliedAutomatically = false) {
  if (alreadyRepliedAutomatically) return "I already sent or reserved one automatic acknowledgement in this thread, so I did not send another. Please review the new message."
  if (assessment?.hasCollaborationProposal) return "The brand proposed a collaboration or campaign. Please review the terms and decide how to respond."
  if (assessment?.hasRequiredContentDeliverable || risk.hasPossibleDeliverable) return "The thread mentions content, a post, a video, or another deliverable that needs your decision."
  if (assessment?.hasPaymentOrCompensation || assessment?.hasContractOrLegalTerms || assessment?.hasUsageRightsOrExclusivity || risk.hasPossibleDealTerms) return "The thread includes payment, contract, usage-rights, or exclusivity terms for you to review."
  if (assessment?.hasDeadlineOrCommitment) return "The thread includes a date or commitment that needs your approval."
  if (risk.hasAttachments || risk.hasLinks) return "The thread includes a link or attachment, so I left the reply for your review."
  if (assessment?.requestsShippingAddress) return "The sender requested a shipping address, but automatic address sharing is not authorized or a complete primary address is not saved."
  if (assessment?.giftedProductOffer) return "I found a possible gifted-product offer, but it did not meet every condition for an automatic reply."
  return "This message may need your decision or a personal response. I did not reply."
}

async function runCreatorInboundReplyTriageBatch(now = new Date(), shouldContinue: () => Promise<boolean> = async () => true) {
  const staleClaim = new Date(now.getTime() - 15 * MINUTE)
  for (let processed = 0; processed < 12; processed += 1) {
    if (!await shouldContinue()) return
    const candidate: any = await Message.findOne({
      direction: "inbound",
      $or: [
        { managerReplyTriageStatus: "queued" },
        { managerReplyTriageStatus: "processing", managerReplyTriageClaimedAt: { $lt: staleClaim } },
      ],
    }).sort({ _id: 1 }).select({ _id: 1 }).lean()
    if (!candidate) return
    const claimed: any = await Message.findOneAndUpdate({
      _id: candidate._id,
      direction: "inbound",
      $or: [
        { managerReplyTriageStatus: "queued" },
        { managerReplyTriageStatus: "processing", managerReplyTriageClaimedAt: { $lt: staleClaim } },
      ],
    }, { $set: { managerReplyTriageStatus: "processing", managerReplyTriageClaimedAt: now } }, { new: true }).lean()
    if (!claimed) { processed -= 1; continue }

    const userId = String(claimed.userId || "")
    let execution: any = null
    let didSend = false
    let autoReplyAttempted = false
    const startedAt = Date.now()
    try {
      const [user, settings, conversation] = await Promise.all([
        User.findById(userId).select({ role: 1, plan: 1, planGrantedAt: 1, planExpiresAt: 1, stripe: 1, firstName: 1, addresses: 1 }).lean() as any,
        AiTeamSettings.findOne({ userId: claimed.userId, inboxReadEnabled: true, inboxReplyTriageEnabled: true }).lean() as any,
        Conversation.findOne({ _id: claimed.conversationId, userId: claimed.userId, deletedAt: null }).lean() as any,
      ])
      if (!user || String(user.role || "").toLowerCase() !== "creator" || !isActiveMaxCreatorPlan(user) || !settings || settings.automationsEnabled === false || !conversation) {
        await Message.updateOne({ _id: claimed._id, managerReplyTriageStatus: "processing" }, { $set: { managerReplyTriageStatus: "skipped", managerReplyTriageProcessedAt: new Date() } })
        continue
      }

      const recentRows: any[] = await Message.find({ conversationId: conversation._id, userId: claimed.userId })
        .sort({ createdAt: -1, _id: -1 }).limit(6)
        .select({ _id: 1, direction: 1, subject: 1, text: 1, html: 1, attachments: 1, createdAt: 1 }).lean()
      const thread = recentRows.reverse()
      if (!thread.some((message) => String(message._id) === String(claimed._id))) {
        await Message.updateOne({ _id: claimed._id, managerReplyTriageStatus: "processing" }, { $set: { managerReplyTriageStatus: "skipped", managerReplyTriageProcessedAt: new Date() } })
        continue
      }

      execution = await createAutomationExecution(user, "inbound-triage", "event")
      execution.startedAt = new Date(startedAt)
      execution.intent = "inbound_message_triage"
      execution.requestSummary = "Classify a newly received inbox message and assess whether the creator needs to act."
      execution.planSnapshot = "max"
      const risk = serverDetectedReplyRisk(thread)
      const classifierStartedAt = Date.now()
      const { assessment, model, modelCalled, summary } = await analyzeCreatorInboundReplyMetadata({
        user,
        message: thread.find((message) => String(message._id) === String(claimed._id)),
        thread,
        settings,
        execution,
      })
      const classificationDuration = Math.max(0, Date.now() - classifierStartedAt)
      execution.model = model
      if (!modelCalled) {
        execution.steps.push({
          agentId: "inbox-classifier", agentName: "Inbox Classifier", kind: "specialist", status: "succeeded",
          model, promptSummary: "Reuse the saved, account-scoped Inbox Classifier metadata for this exact inbound message.",
          outputSummary: "Reused saved intent, summary, and reply-risk flags; no second model call was needed.",
          durationMs: classificationDuration, inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: 0,
        })
      }
      const policyStartedAt = Date.now()
      const brand: any = conversation.brandId
        ? await Brand.findOne({ _id: conversation.brandId, sourceWorkspaceVisible: { $ne: false } }).select({ emailList: 1 }).lean()
        : null
      const conversationBrandEmail = String(conversation.brandEmail || "").trim().toLowerCase()
      const exactKnownBrandContact = Boolean(brand && (brand.emailList || []).some((contact: any) =>
        String(contact.email || "").trim().toLowerCase() === conversationBrandEmail && !contact.bouncedAt,
      ))
      const requestedAddress = assessment.requestsShippingAddress === true
      const currentSettings: any = await AiTeamSettings.findOne({
        userId: claimed.userId,
        automationsEnabled: { $ne: false },
        inboxReadEnabled: true,
        inboxReplyTriageEnabled: true,
      }).lean()
      const currentPlanUser: any = await getAiTeamUser(userId)
      const addressOwner: any = requestedAddress && currentSettings?.inboxAutoSharePrimaryAddressEnabled === true
        ? await User.findById(userId).select({ addresses: 1, address: 1, city: 1, country: 1 }).lean()
        : null
      const primaryAddress = requestedAddress && currentSettings?.inboxAutoSharePrimaryAddressEnabled === true
        ? safePrimaryShippingAddress(addressOwner)
        : null
      const classificationSafe = assessment.giftedProductOffer === true
        && assessment.noObligationDetected === true
        && assessment.hasCollaborationProposal === false
        && assessment.requiresCreatorAction === false
        && Number(assessment.confidence) >= 0.9
        && assessment.hasPaymentOrCompensation === false
        && assessment.hasRequiredContentDeliverable === false
        && assessment.hasContractOrLegalTerms === false
        && assessment.hasUsageRightsOrExclusivity === false
        && assessment.hasDeadlineOrCommitment === false
      const permissionSafe = currentSettings?.inboxReplyEnabled === true
        && currentSettings?.inboxAutoReplyGiftOnlyEnabled === true
        && Boolean(currentPlanUser && isActiveMaxCreatorPlan(currentPlanUser))
      const contentSafe = !risk.hasAttachments && !risk.hasLinks && !risk.hasPossibleDeliverable && !risk.hasPossibleDealTerms
      const addressSafe = !requestedAddress || Boolean(primaryAddress && currentSettings?.inboxAutoSharePrimaryAddressEnabled === true)
      const autoReplyEligible = Boolean(classificationSafe && permissionSafe && contentSafe && addressSafe && exactKnownBrandContact)
      execution.steps.push({
        agentId: "inbox-operations-manager", agentName: "Inbox Operations Manager", kind: "tool", status: "succeeded",
        toolName: "apply_inbound_reply_policy", promptSummary: "Apply creator opt-ins, plan, thread ownership, attachment/link checks, known-sender checks, and reply idempotency on the server.",
        outputSummary: "Used the saved risk flags and deterministic server rules to route for review or evaluate the separately enabled gift-only acknowledgement.",
        durationMs: Math.max(0, Date.now() - policyStartedAt), inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: 0,
      })
      // Reserve the conversation before sending. The same inbound event may
      // reclaim its own reservation after a worker restart, but later messages
      // in this thread can never trigger a second automatic response.
      const replyReservation: any = autoReplyEligible
        ? await Conversation.findOneAndUpdate({
          _id: conversation._id,
          userId: claimed.userId,
          $or: [
            { managerPrGiftAutoReplySourceMessageId: null },
            { managerPrGiftAutoReplySourceMessageId: claimed._id },
          ],
        }, { $set: { managerPrGiftAutoReplySourceMessageId: claimed._id } }, { new: true }).select({ _id: 1 }).lean()
        : null
      const mayAutoReply = Boolean(autoReplyEligible && replyReservation)
      const autoReplyAlreadyReserved = autoReplyEligible && !replyReservation

      if (mayAutoReply) {
        // The model never writes or approves the response. The only outbound
        // copy is this fixed acknowledgement, with an address appended only
        // after the separate address-sharing opt-in and complete-address check.
        const language = assessment.responseLanguage === "pt" ? "pt" : "en"
        const replyText = language === "pt"
          ? `Olá! Obrigada pelo contato e pela oferta do produto. Confirmo que posso receber o presente sem obrigação de publicar conteúdo.${primaryAddress ? `\n\nEndereço para envio:\n${primaryAddress}` : ""}\n\nObrigada!`
          : `Hi! Thank you for reaching out and offering the product. I’m happy to receive it as a gift with no obligation to publish content.${primaryAddress ? `\n\nShipping address:\n${primaryAddress}` : ""}\n\nThank you!`
        const html = `<p>${replyText.split("\n\n").map((part) => part.split("\n").map((line) => escapeManagerHtml(line)).join("<br>")).join("</p><p>")}</p>`
        execution.automationId = "auto-reply"
        const autoReplyAssignment: any = await AiTeamAssignment.findOne({ userId: claimed.userId, automationId: "auto-reply", assignmentKey: "default" }).select({ _id: 1 }).lean()
        execution.assignmentId = autoReplyAssignment?._id || null
        if (autoReplyAssignment?._id) {
          await AiTeamAssignment.updateOne({ _id: autoReplyAssignment._id, userId: claimed.userId }, { $set: { lastRunAt: new Date(startedAt), lastExecutionId: execution._id } })
        }
        autoReplyAttempted = true
        await runManagerInboxController(replyToConversationHandler, {
          userId,
          id: String(conversation._id),
          body: { html, text: replyText },
          managerAutoReplySourceMessageId: String(claimed._id),
        })
        didSend = true
        execution.steps.push({
          agentId: "inbox-operations-manager", agentName: "Inbox Operations Manager", kind: "tool", status: "succeeded",
          toolName: "send_creator_pr_gift_reply", promptSummary: "Send the fixed, permission-gated no-obligation gift acknowledgement through the existing thread reply handler.",
          outputSummary: primaryAddress ? "The fixed acknowledgement and separately authorized saved shipping address were sent." : "The fixed acknowledgement was sent; no shipping address was included.",
          durationMs: Math.max(0, Date.now() - classifierStartedAt - classificationDuration),
        })
        await Message.updateOne({ _id: claimed._id, managerReplyTriageStatus: "processing" }, { $set: { managerReplyTriageStatus: "auto_replied", managerReplyTriageProcessedAt: new Date() } })
        execution.status = "succeeded"
        execution.resultSummary = "Sent the fixed no-obligation PR acknowledgement after all account permissions and server safety checks passed."
        await appendAutomationMessage({
          userId, systemKey: "inbox-reply-review", title: "Inbox reply review",
          text: primaryAddress
            ? "I sent a fixed thank-you for a clearly no-obligation gifted-product offer and shared your saved shipping address because you enabled that separately. No post, video, paid terms, or contract was accepted."
            : "I sent a fixed thank-you for a clearly no-obligation gifted-product offer. No post, video, paid terms, or contract was accepted.",
          executionId: execution._id,
          metadata: { kind: "inbox_reply_review", state: "auto_replied", conversationId: String(conversation._id), subject: safeMessageText(conversation.subject || claimed.subject || "Inbox conversation", 160), summary: "A fixed acknowledgement was sent after the no-obligation and permission checks passed." },
        })
      } else {
        const shouldNotify = assessment.requiresCreatorAction === true
          || assessment.giftedProductOffer === true
          || assessment.hasCollaborationProposal === true
          || assessment.hasPaymentOrCompensation === true
          || assessment.hasRequiredContentDeliverable === true
          || assessment.hasContractOrLegalTerms === true
          || assessment.hasUsageRightsOrExclusivity === true
          || assessment.hasDeadlineOrCommitment === true
          || Number(assessment.confidence) < 0.7
          || risk.hasAttachments
          || risk.hasLinks
          || risk.hasPossibleDeliverable
          || risk.hasPossibleDealTerms
        if (shouldNotify) {
          const reason = inboundReplyReviewReason(assessment, risk, autoReplyAlreadyReserved)
          await Message.updateOne({ _id: claimed._id, managerReplyTriageStatus: "processing" }, { $set: { managerReplyTriageStatus: "review_notified", managerReplyTriageProcessedAt: new Date() } })
          execution.status = "succeeded"
          execution.resultSummary = "Routed a message needing creator review to the private Manager chat. No reply was sent."
          await appendAutomationMessage({
            userId, systemKey: "inbox-reply-review", title: "Inbox reply review",
            text: `A brand replied and this needs your decision. I did not send a response. ${reason}`,
            executionId: execution._id,
            metadata: { kind: "inbox_reply_review", state: "needs_review", conversationId: String(conversation._id), subject: safeMessageText(conversation.subject || claimed.subject || "Inbox conversation", 160), summary: [summary, reason].filter(Boolean).join(" ").slice(0, 500) },
          })
        } else {
          await Message.updateOne({ _id: claimed._id, managerReplyTriageStatus: "processing" }, { $set: { managerReplyTriageStatus: "no_action", managerReplyTriageProcessedAt: new Date() } })
          execution.status = "succeeded"
          execution.resultSummary = "No creator decision or safe automatic reply was identified. No outbound message was sent."
        }
      }
      execution.completedAt = new Date()
      execution.durationMs = Math.max(0, execution.completedAt.getTime() - new Date(execution.startedAt || now).getTime())
      await execution.save()
    } catch (error: any) {
      const code = String(error?.code || "inbound_reply_triage_failed").slice(0, 100)
      if (!didSend) {
        await Message.updateOne({ _id: claimed._id, managerReplyTriageStatus: "processing" }, { $set: { managerReplyTriageStatus: "review_notified", managerReplyTriageProcessedAt: new Date() } })
      }
      if (execution) {
        const usage = error?.details && typeof error.details === "object" ? error.details : null
        if (usage) {
          execution.model = usage.model || execution.model
          execution.inputTokens = Number(usage.inputTokens || 0)
          execution.outputTokens = Number(usage.outputTokens || 0)
          execution.estimatedCostUsd = usage.estimatedCostUsd ?? null
        }
        execution.status = didSend ? "partial" : "failed"
        execution.errorCode = code
        execution.resultSummary = didSend
          ? "The safe reply was sent, but its chat notification or execution record did not finish."
          : autoReplyAttempted
            ? "The automatic reply could not be confirmed. The creator was directed to check the thread before sending anything else."
            : "Triage failed closed. No automatic reply was sent; the inbound thread needs manual review."
        execution.completedAt = new Date()
        execution.durationMs = Math.max(0, execution.completedAt.getTime() - new Date(execution.startedAt || now).getTime())
        await execution.save().catch(() => undefined)
        if (!didSend) {
          await appendAutomationMessage({
            userId, systemKey: "inbox-reply-review", title: "Inbox reply review",
            text: autoReplyAttempted
              ? "I couldn’t confirm delivery of the automatic PR acknowledgement. Please check the inbox thread before sending another reply."
              : "I couldn’t safely review a new brand reply, so I did not answer it. Please open the inbox thread and decide what to send.",
            executionId: execution._id,
            metadata: { kind: "inbox_reply_review", state: "needs_review", conversationId: String(claimed.conversationId), subject: safeMessageText(claimed.subject || "Inbox conversation", 160), summary: autoReplyAttempted ? "Delivery of the automatic reply could not be confirmed. Check the thread before replying again." : "Automatic review failed safely. No reply was sent." },
          }).catch(() => undefined)
        }
      } else {
        await Message.updateOne({ _id: claimed._id }, { $set: { managerReplyTriageStatus: "failed", managerReplyTriageProcessedAt: new Date() } })
      }
      console.error("[ai-team] inbound reply triage failed:", code)
    }
  }
}

function safeMessageText(value: unknown, maxLength = 400) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength)
}

function escapeManagerHtml(value: unknown) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

export async function runAiTeamAutomationsTick() {
  const now = new Date()

  const platformAutomationsAreEnabled = async () => {
    try {
      const control: any = await getAiTeamPlatformControl()
      return control?.automationsEnabled !== false
    } catch (error: any) {
      console.error("[ai-team] automation control unavailable; skipping new work:", String(error?.code || "control_read_failed").slice(0, 100))
      return false
    }
  }

  // Operational kill switch for background and event automations. This is
  // intentionally independent from the user-facing Manager chat switch.
  // Close abandoned traces so an interrupted scheduler run does not remain
  // "running" forever after the lease has expired and another worker retries.
  const interruptedBefore = new Date(now.getTime() - 20 * MINUTE)
  const interruptedRuns: any[] = await AiTeamExecution.find({
    status: "running", trigger: { $in: ["schedule", "event"] }, assignmentId: { $ne: null },
    startedAt: { $lt: interruptedBefore },
  }).sort({ startedAt: 1, _id: 1 }).limit(50).select({ _id: 1, startedAt: 1 }).lean()
  for (const run of interruptedRuns) {
    await AiTeamExecution.updateOne({ _id: run._id, status: "running" }, { $set: {
      status: "failed",
      errorCode: "worker_interrupted",
      resultSummary: "The background worker stopped before this run could finish. The schedule can retry it safely.",
      completedAt: now,
      durationMs: Math.max(0, now.getTime() - new Date(run.startedAt || now).getTime()),
    } })
  }

  if (!await platformAutomationsAreEnabled()) return

  // Process only newly received messages that were queued while the Creator
  // explicitly had inbox triage enabled. This is bounded per scheduler tick.
  try {
    await runCreatorInboundReplyTriageBatch(now, platformAutomationsAreEnabled)
  } catch (error: any) {
    console.error("[ai-team] inbound reply triage queue failed:", String(error?.code || "queue_error").slice(0, 100))
  }

  // Materialize background inbox processing only for active Creator Max accounts.
  // Admin/demo workspaces may use the Manager chat, but are not scanned in the background.
  // Only find Max accounts that have not been initialized. Scanning every Max
  // account and issuing an N+1 settings query every five minutes gets expensive
  // as the customer base grows.
  const maxAccounts = User.aggregate([
    { $match: {
      role: "Creator",
      plan: "max",
      $or: [{ planExpiresAt: null }, { planExpiresAt: { $exists: false } }, { planExpiresAt: { $gt: now } }],
    } },
    { $match: { $or: [
      { planGrantedAt: { $exists: true, $ne: null } },
      { $and: [
        { "stripe.status": { $nin: ["canceled", "unpaid", "incomplete_expired"] } },
        { $or: [{ "stripe.cancelAtPeriodEnd": { $ne: true } }, { "stripe.currentPeriodEnd": { $gt: now } }] },
      ] },
    ] } },
    { $lookup: {
      from: AiTeamSettings.collection.name,
      localField: "_id",
      foreignField: "userId",
      as: "managerSettings",
    } },
    { $match: { "managerSettings.inboxAutoIndexInitializedAt": null } },
    { $sort: { _id: 1 } },
    { $limit: 100 },
    { $project: { _id: 1, role: 1, plan: 1, planExpiresAt: 1 } },
  ]).cursor({ batchSize: 100 })
  for await (const maxAccount of maxAccounts) {
    await ensureMaxInboxAutoIndexSettings(String((maxAccount as any)._id), maxAccount)
  }

  const autoIndexDue: any[] = await AiTeamSettings.find({
    automationsEnabled: { $ne: false },
    inboxAutoIndexEnabled: true,
    inboxReadEnabled: true,
    inboxAutoIndexUserDisabled: { $ne: true },
    $and: [
      { $or: [{ nextInboxAutoIndexAt: null }, { nextInboxAutoIndexAt: { $lte: now } }] },
      { $or: [{ inboxAutoIndexLeaseUntil: null }, { inboxAutoIndexLeaseUntil: { $lte: now } }] },
    ],
  }).sort({ nextInboxAutoIndexAt: 1, _id: 1 }).limit(60).lean()

  let totalAutoIndexBatches = 0
  for (const candidate of autoIndexDue) {
    if (!await platformAutomationsAreEnabled()) break
    if (totalAutoIndexBatches >= MAX_AUTO_INDEX_BATCHES_PER_TICK) break
    const leaseId = new mongoose.Types.ObjectId().toString()
    const leaseNow = new Date()
    const leased: any = await AiTeamSettings.findOneAndUpdate({
      _id: candidate._id,
      inboxAutoIndexEnabled: true,
      inboxReadEnabled: true,
      inboxAutoIndexUserDisabled: { $ne: true },
      $and: [
        { $or: [{ nextInboxAutoIndexAt: null }, { nextInboxAutoIndexAt: { $lte: leaseNow } }] },
        { $or: [{ inboxAutoIndexLeaseUntil: null }, { inboxAutoIndexLeaseUntil: { $lte: leaseNow } }] },
      ],
    }, { $set: { inboxAutoIndexLeaseId: leaseId, inboxAutoIndexLeaseUntil: new Date(leaseNow.getTime() + AUTO_INDEX_LEASE_MS) } }, { new: true }).lean()
    if (!leased) continue

    try {
      const user: any = await getAiTeamUser(String(leased.userId))
      if (!user || !isActiveMaxCreatorPlan(user)) {
        const isCreatorAccount = String(user?.role || "").toLowerCase() === "creator"
        await AiTeamSettings.updateOne({ _id: leased._id, inboxAutoIndexLeaseId: leaseId }, {
          $set: isCreatorAccount
            // Preserve a Creator's preference/cursor while their Max plan is paused.
            ? { nextInboxAutoIndexAt: new Date(Date.now() + 24 * 60 * MINUTE) }
            // Permanently turn off background readers on Admin/demo or orphaned accounts.
            : { inboxAutoIndexEnabled: false, autoCategorizeEnabled: false, inboxDigestEnabled: false, inboxAutoIndexUserDisabled: true },
          $unset: { inboxAutoIndexLeaseId: 1, inboxAutoIndexLeaseUntil: 1 },
        })
        continue
      }

      if (!await AiTeamSettings.exists({ _id: leased._id })) continue
      for (let batchIndex = 0; batchIndex < MAX_AUTO_INDEX_BATCHES_PER_ACCOUNT_TICK && totalAutoIndexBatches < MAX_AUTO_INDEX_BATCHES_PER_TICK; batchIndex += 1) {
        if (!await platformAutomationsAreEnabled()) break
        const heartbeatAt = new Date()
        const heartbeat = await AiTeamSettings.updateOne({
          _id: leased._id,
          inboxAutoIndexLeaseId: leaseId,
          automationsEnabled: { $ne: false },
          inboxAutoIndexEnabled: true,
          inboxAutoIndexUserDisabled: { $ne: true },
          inboxReadEnabled: true,
        }, { $set: { inboxAutoIndexLeaseUntil: new Date(heartbeatAt.getTime() + AUTO_INDEX_LEASE_MS) } })
        if (!heartbeat.matchedCount) break
        const currentSettings: any = await AiTeamSettings.findById(leased._id).lean()
        const currentUser: any = await getAiTeamUser(String(leased.userId))
        if (currentSettings?.automationsEnabled === false || !currentSettings?.inboxAutoIndexEnabled || currentSettings?.inboxAutoIndexUserDisabled || !currentSettings?.inboxReadEnabled || !currentUser || !isActiveMaxCreatorPlan(currentUser)) break
        const result = await runMaxInboxAutoIndexBatch({ user: currentUser, settings: currentSettings })
        totalAutoIndexBatches += 1
        if (!result.hasMore) break
      }
      await AiTeamSettings.updateOne({ _id: leased._id, inboxAutoIndexLeaseId: leaseId }, {
        $set: { nextInboxAutoIndexAt: new Date(Date.now() + AUTO_INDEX_INTERVAL_MS) },
        $unset: { inboxAutoIndexLeaseId: 1, inboxAutoIndexLeaseUntil: 1 },
      })
    } catch (error: any) {
      const code = String(error?.code || "max_inbox_index_failed").slice(0, 100)
      await AiTeamSettings.updateOne({ _id: leased._id, inboxAutoIndexLeaseId: leaseId }, {
        $set: { lastInboxAutoIndexError: code, nextInboxAutoIndexAt: new Date(Date.now() + 15 * MINUTE) },
        $unset: { inboxAutoIndexLeaseId: 1, inboxAutoIndexLeaseUntil: 1 },
      })
      console.error("[ai-team] Max inbox indexing batch failed:", code)
    }
  }

  const autoDue: any[] = await AiTeamSettings.find({
    automationsEnabled: { $ne: false }, autoCategorizeEnabled: true, inboxReadEnabled: true,
    inboxCategoryWriteEnabled: true, nextAutoCategorizeAt: { $lte: now },
    $or: [{ autoCategorizeLeaseUntil: null }, { autoCategorizeLeaseUntil: { $lte: now } }],
  }).sort({ nextAutoCategorizeAt: 1, _id: 1 }).limit(5).lean()
  for (const settings of autoDue) {
    if (!await platformAutomationsAreEnabled()) break
    if (settings.automationsEnabled === false) continue
    const leaseId = new mongoose.Types.ObjectId().toString()
    const leaseStartedAt = new Date()
    const locked = await AiTeamSettings.findOneAndUpdate({
      _id: settings._id,
      automationsEnabled: { $ne: false },
      autoCategorizeEnabled: true,
      nextAutoCategorizeAt: settings.nextAutoCategorizeAt,
      $or: [{ autoCategorizeLeaseUntil: null }, { autoCategorizeLeaseUntil: { $lte: leaseStartedAt } }],
    }, { $set: { autoCategorizeLeaseId: leaseId, autoCategorizeLeaseUntil: new Date(leaseStartedAt.getTime() + 15 * MINUTE) } }, { new: true }).lean()
    if (!locked) continue
    const user: any = await getAiTeamUser(String(settings.userId))
    if (!user || !isActiveMaxCreatorPlan(user)) {
      if (!user || String(user.role || "").toLowerCase() !== "creator") {
        await AiTeamSettings.updateOne({ _id: settings._id, autoCategorizeLeaseId: leaseId }, { $set: { autoCategorizeEnabled: false }, $unset: { autoCategorizeLeaseId: 1, autoCategorizeLeaseUntil: 1 } })
      } else {
        await AiTeamSettings.updateOne({ _id: settings._id, autoCategorizeLeaseId: leaseId }, {
          $set: { nextAutoCategorizeAt: new Date(Date.now() + 24 * 60 * MINUTE) },
          $unset: { autoCategorizeLeaseId: 1, autoCategorizeLeaseUntil: 1 },
        })
      }
      continue
    }
    let execution: any = null
    try {
      const inboxReadStartedAt = Date.now()
      // The worker drains uncategorized history oldest-first. A timestamp cursor
      // here would strand older threads after the first eight-message batch.
      const pendingMessages = await loadUncategorizedInboxSince(String(settings.userId), null)
      const inboxReadDurationMs = Math.max(0, Date.now() - inboxReadStartedAt)
      if (!pendingMessages.length) {
        // A scheduled poll with nothing to categorize is not an execution.
        await AiTeamSettings.updateOne({ _id: settings._id, autoCategorizeLeaseId: leaseId }, {
          $set: {
            lastAutoCategorizeAt: now,
            nextAutoCategorizeAt: new Date(Date.now() + Number(settings.autoCategorizeIntervalHours || 24) * 60 * MINUTE),
          },
          $unset: { autoCategorizeLeaseId: 1, autoCategorizeLeaseUntil: 1 },
        })
        continue
      }

      execution = await createAutomationExecution(user, "inbox-auto-categorize")
      execution.requestSummary = "Scheduled inbox categorization batch (up to eight uncategorized threads, including existing history and AI-labeled threads with newer replies)."
      execution.intent = "inbox_auto_categorization"
      const result = await classifyAndOrganizeInbox({
        user, execution, settings, requestedBy: "automation",
        messages: pendingMessages,
        inboxReadDurationMs,
      })
      if (result.credits) {
        await appendAutomationMessage({ userId: String(settings.userId), systemKey: "inbox-auto-categorize", title: "Inbox auto-categorization", text: result.text, executionId: execution._id })
      }
      // While the existing inbox backlog is still filling a whole batch, keep
      // draining it on each five-minute worker tick. Once fewer than eight
      // remain, return to the creator's normal 1/6/12/24-hour interval.
      const nextCategorizeAt = pendingMessages.length >= 8
        ? new Date(Date.now() + 5 * MINUTE)
        : new Date(Date.now() + Number(settings.autoCategorizeIntervalHours || 24) * 60 * MINUTE)
      await AiTeamSettings.updateOne({ _id: settings._id, autoCategorizeLeaseId: leaseId, autoCategorizeEnabled: true }, {
        $set: { lastAutoCategorizeAt: now, nextAutoCategorizeAt: nextCategorizeAt },
        $unset: { autoCategorizeLeaseId: 1, autoCategorizeLeaseUntil: 1 },
      })
    } catch (error: any) {
      // Preserve an execution trace for real scan/classification failures, but
      // do not persist a successful no-op poll when there was nothing to do.
      if (!execution) {
        execution = await createAutomationExecution(user, "inbox-auto-categorize")
        execution.requestSummary = "Scheduled inbox categorization batch (up to eight uncategorized threads, including existing history and AI-labeled threads with newer replies)."
        execution.intent = "inbox_auto_categorization"
      }
      const usage = error?.details && typeof error.details === "object" ? error.details : null
      if (usage) {
        execution.model = usage.model || null
        execution.inputTokens = Number(usage.inputTokens || 0)
        execution.outputTokens = Number(usage.outputTokens || 0)
        execution.creditsCharged = Number(usage.creditsCharged || 0)
        execution.estimatedCostUsd = usage.estimatedCostUsd ?? null
        execution.steps.push({
          agentId: "inbox-classifier", agentName: "Inbox Classifier", kind: "specialist", status: "failed",
          model: usage.model || getAiAgentModelConfig("inbox-classifier").model,
          promptSummary: "Attempt structured classification of the creator's bounded, uncategorized inbox messages.",
          outputSummary: "The model response could not be used; returned token usage and estimated cost were recorded.",
          durationMs: Math.max(0, Date.now() - new Date(execution.startedAt || now).getTime()),
          inputTokens: Number(usage.inputTokens || 0), outputTokens: Number(usage.outputTokens || 0),
          creditsCharged: Number(usage.creditsCharged || 0), estimatedCostUsd: usage.estimatedCostUsd ?? null,
        })
      }
      execution.status = "failed"; execution.errorCode = String(error?.code || "automation_failed").slice(0, 100)
      execution.resultSummary = "The scheduled inbox classification did not complete; no outbound email was sent."
      execution.completedAt = new Date(); execution.durationMs = Math.max(0, execution.completedAt.getTime() - new Date(execution.startedAt || now).getTime()); await execution.save()
      await AiTeamSettings.updateOne({ _id: settings._id, autoCategorizeLeaseId: leaseId }, {
        $set: { nextAutoCategorizeAt: new Date(Date.now() + 15 * MINUTE) },
        $unset: { autoCategorizeLeaseId: 1, autoCategorizeLeaseUntil: 1 },
      })
      console.error("[ai-team] scheduled inbox categorization failed:", error?.code || error)
    }
  }

  const digestDue: any[] = await AiTeamSettings.find({
    automationsEnabled: { $ne: false }, inboxDigestEnabled: true, inboxReadEnabled: true,
    nextInboxDigestAt: { $lte: now },
    $or: [{ inboxDigestLeaseUntil: null }, { inboxDigestLeaseUntil: { $lte: now } }],
  }).sort({ nextInboxDigestAt: 1, _id: 1 }).limit(5).lean()
  for (const settings of digestDue) {
    if (!await platformAutomationsAreEnabled()) break
    if (settings.automationsEnabled === false) continue
    const leaseId = new mongoose.Types.ObjectId().toString()
    const leaseStartedAt = new Date()
    const locked: any = await AiTeamSettings.findOneAndUpdate({
      _id: settings._id,
      automationsEnabled: { $ne: false },
      inboxDigestEnabled: true,
      inboxReadEnabled: true,
      nextInboxDigestAt: settings.nextInboxDigestAt,
      $or: [{ inboxDigestLeaseUntil: null }, { inboxDigestLeaseUntil: { $lte: leaseStartedAt } }],
    }, { $set: { inboxDigestLeaseId: leaseId, inboxDigestLeaseUntil: new Date(leaseStartedAt.getTime() + 15 * MINUTE) } }, { new: true }).lean()
    if (!locked) continue
    const user: any = await getAiTeamUser(String(settings.userId))
    if (!user || !isActiveMaxCreatorPlan(user)) {
      if (!user || String(user.role || "").toLowerCase() !== "creator") {
        await AiTeamSettings.updateOne({ _id: settings._id, inboxDigestLeaseId: leaseId }, {
          $set: { inboxDigestEnabled: false },
          $unset: { inboxDigestLeaseId: 1, inboxDigestLeaseUntil: 1 },
        })
      } else {
        await AiTeamSettings.updateOne({ _id: settings._id, inboxDigestLeaseId: leaseId }, {
          $set: { nextInboxDigestAt: new Date(Date.now() + 24 * 60 * MINUTE) },
          $unset: { inboxDigestLeaseId: 1, inboxDigestLeaseUntil: 1 },
        })
      }
      continue
    }
    let execution: any = null
    try {
      const digestReadStartedAt = Date.now()
      const messages = await loadNewInboundForDigest(String(settings.userId), settings.lastInboxDigestAt || null)
      const digestReadDurationMs = Math.max(0, Date.now() - digestReadStartedAt)
      if (!messages.length) {
        await AiTeamSettings.updateOne({ _id: settings._id, inboxDigestLeaseId: leaseId }, {
          $set: {
            lastInboxDigestAt: now,
            nextInboxDigestAt: new Date(Date.now() + Number(settings.inboxDigestIntervalHours || 168) * 60 * MINUTE),
          },
          $unset: { inboxDigestLeaseId: 1, inboxDigestLeaseUntil: 1 },
        })
        continue
      }
      execution = await createAutomationExecution(user, "inbox-digest")
      execution.startedAt = new Date(digestReadStartedAt)
      execution.intent = "inbox_digest"
      execution.requestSummary = `Scheduled inbox digest for ${messages.length} new inbound messages.`
      const result = await createScheduledDigest({ user, settings, messages, execution, inboxReadDurationMs: digestReadDurationMs })
      if (result) {
        const digestAnchor = settings.lastInboxDigestAt ? new Date(settings.lastInboxDigestAt).toISOString() : "initial"
        await appendAutomationMessage({
          userId: String(settings.userId), systemKey: "inbox-digest", title: "Inbox digest",
          text: result.text, executionId: execution._id,
          dedupeKey: `scheduled-inbox-digest:${settings.userId}:${digestAnchor}`,
          metadata: { kind: "inbox_digest", summary: "Scheduled summary of recent inbound email." },
        })
        execution.status = "succeeded"
        execution.resultSummary = `Summarized ${messages.length} new inbound messages in the user's Manager chat.`
        execution.completedAt = new Date()
        execution.durationMs = Math.max(0, execution.completedAt.getTime() - new Date(execution.startedAt || now).getTime())
        await execution.save()
      }
      await AiTeamSettings.updateOne({ _id: settings._id, inboxDigestLeaseId: leaseId, inboxDigestEnabled: true }, {
        $set: {
          lastInboxDigestAt: now,
          nextInboxDigestAt: new Date(Date.now() + Number(settings.inboxDigestIntervalHours || 168) * 60 * MINUTE),
        },
        $unset: { inboxDigestLeaseId: 1, inboxDigestLeaseUntil: 1 },
      })
    } catch (error: any) {
      if (execution) {
        execution.status = "failed"; execution.errorCode = String(error?.code || "automation_failed").slice(0, 100)
        execution.resultSummary = "The scheduled inbox digest did not complete."
        execution.completedAt = new Date(); execution.durationMs = Math.max(0, execution.completedAt.getTime() - new Date(execution.startedAt || now).getTime()); await execution.save().catch(() => undefined)
      }
      await AiTeamSettings.updateOne({ _id: settings._id, inboxDigestLeaseId: leaseId }, {
        $set: { nextInboxDigestAt: new Date(Date.now() + 15 * MINUTE) },
        $unset: { inboxDigestLeaseId: 1, inboxDigestLeaseUntil: 1 },
      })
      console.error("[ai-team] scheduled inbox digest failed:", error?.code || error)
    }
  }
}
