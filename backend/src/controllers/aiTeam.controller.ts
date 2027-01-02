import { Request, Response } from "express"
import mongoose from "mongoose"
import { createHash } from "node:crypto"
import { adminWindowStart } from "../lib/adminDateRange.js"
import { User, hasFollowups, hasOpenedNoReply } from "../models/user.js"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { AiLearningExample, AiLearningFeedback, AiLearningSettings } from "../models/aiLearning.js"
import { canRecordSharedLearningFeedback, classifyPitchFeedback, learningFeedbackWeight, LEARNING_AGENTS, LEARNING_CONSENT_VERSION, learningSettings, saveLearningFeedback } from "../services/aiLearning.js"
import { AiTeamActivityEvent } from "../models/aiTeamActivityEvent.js"
import { AiTeamAssignment } from "../models/aiTeamAssignment.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { AiTeamPlatformControl } from "../models/aiTeamPlatformControl.js"
import { AiEmailAnalysis } from "../models/aiEmailAnalysis.js"
import { AiInboxWorkflowEvent } from "../models/aiInboxWorkflowEvent.js"
import { Conversation } from "../models/conversation.js"
import { InboxCategory } from "../models/inboxCategory.js"
import { Message } from "../models/message.js"
import { EmailDraft } from "../models/emailDraft.js"
import { Brand } from "../models/brand.js"
import { AI_AGENT_MODEL_CONFIG, AI_MANAGER_HANDOFF_AGENT_IDS, AI_TEAM_AGENT_TAGS, AI_TEAM_AGENTS, AI_TEAM_AUTOMATION_TAGS, AI_TEAM_AUTOMATIONS, AI_TEAM_COLLAB_IDENTITIES, AI_TEAM_DEPARTMENTS, AI_TEAM_TOOL_TAGS, AI_TEAM_TOOLS, canonicalAiAgentId, getAiAgentInputContract, getAiAgentModelConfig, getAiTeamCollabIdentity } from "../services/aiTeamCatalog.js"
import { AiTeamError, decideCreatorUsernameChange, decideCreatorWorkflowSettingsAction, ensureMaxInboxAutoIndexSettings, evaluateManagerResponsesAnswer, executeCreatorManagerRequest, getAiTeamSettings, getAiTeamUser, getInboxEmbeddingMetrics, isActiveMaxInboxPlan, isActiveMaxCreatorPlan, isCreatorWorkspaceAccount, summarizeManagerConversation, runMaxInboxAutoIndexBatch, classifyAndOrganizeInbox, sanitizeManagerEmailHtml, isNewBrandCategoryLookup, managerRequestLanguage } from "../services/aiTeamManager.js"
import { appendHubDeliverables, sanitizeAiHubException } from "../services/aiTeamResponsesHub.js"
import { aiTeamWorkflowMemory, buildAiTeamTaskCheckpoint, isAiTeamWorkflowCancellation, mergeAiTeamTaskOperationalState, transitionAiTeamWorkflow } from "../services/aiTeamWorkflowState.js"
import { classifyAiTeamDomainOutcome } from "../services/aiTeamAgentLoop.js"
import { buildAiTeamRegisteredChecklist, resolveAiTeamRegisteredOutcome } from "../services/aiTeamWorkflowEngine.js"
import { getAiTeamWorkflowDefinition } from "../services/aiTeamWorkflowRegistry.js"
import { getAiTeamWorkflowForManagerAction } from "../services/aiTeamWorkflowRegistry.js"
import { getAiCreditsStatus, precheckAiCredits, reserveAiCredits, reconcileAiCreditReservation, releaseAiCreditReservation } from "../services/aiCredits.js"
import { getVoyageExpectedEmbeddingDimensions, getVoyageVectorIndexName, inspectAtlasVectorIndex, isVoyageConfigured } from "../services/voyageEmbeddings.js"
import { AiProviderUsage } from "../models/aiProviderUsage.js"
import { AiCreditEvent } from "../models/aiCreditEvent.js"
import { recordAiProviderUsage } from "../services/aiProviderUsage.js"
import { invalidateInboxSummary } from "../services/inboxSummary.js"
import { archiveConversationHandler, deleteConversationHandler, replyToConversationHandler, restoreConversationHandler, setConversationCategoryHandler, trashConversationHandler } from "./inbox.controller.js"
import { sendCustomEmailHandler } from "./outreach.controller.js"
import { getAiTeamPlatformControl } from "../services/aiTeamPlatformControl.js"
import { isCreatorVisibleAssignment, serializeAiTeamAssignment, syncAiTeamAssignmentsFromSettings } from "../services/aiTeamAssignments.js"
import { makeAiTeamActivityHistoryEventId, parseAiTeamActivityCursor, recordAiTeamEntityActivity, serializeAiTeamActivityEvent, trackAiTeamExecutionActivity } from "../services/aiTeamActivity.js"
import { aiTeamChatScopeAllowsInboxOperation, aiTeamChatScopeAllowsPendingAction, canAccessCreatorCollabScope, getAiTeamChatCollabIdentity, getAiTeamChatScope, getAiTeamCreatorCollabs, isAiTeamChatScopeId } from "../services/aiTeamChatScopes.js"
import { recoverAiInboxCategorizationQueue, wakeAiInboxCategorizationQueue } from "../services/aiInboxCategorizationQueue.js"
import { processDueInboxFollowupReminders, recoverFailedInboxWorkflowEvents } from "../services/aiInboxWorkflowRouter.js"
import { isAffiliateAccessEnabled } from "../services/affiliateAccess.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"
import { processDueBrandDiscoveryWorkflows } from "../services/brandDiscoveryWorkflow.js"
import { listBrandIntelligence } from "../services/brandIntelligence.js"
import { listAiTeamCapabilityDefinitions, listAiTeamWorkflowDefinitions } from "../services/aiTeamWorkflowRegistry.js"
import { presentHubClarification, presentHubOperationalFallback } from "../services/aiTeamConversationPolicy.js"
import { getRuntimeIdentity } from "../services/runtimeIdentity.js"
import { estimateAiModelCostUsd, estimateAiProviderMeteredCostUsd } from "../services/aiModelCosts.js"
import { recordAiTeamExecutionTrace } from "../services/aiTeamExecutionTrace.js"
import { normalizeEmailDraftHtml } from "../services/emailDraftContent.js"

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
const REAL_AI_EXECUTIONS_FILTER = { demoSeedId: null, $nor: [EMPTY_AUTO_CATEGORIZATION_EXECUTION] }
const CREATOR_SCOPE_ACCESS_PROJECTION = {
  role: 1,
  plan: 1,
  stripe: 1,
  planGrantedAt: 1,
  planExpiresAt: 1,
  affiliateEnabled: 1,
  affiliateAccessSetByAdmin: 1,
  aiStudioAccess: 1,
  managerChatEnabledByAdmin: 1,
} as const

function uid(req: Request) { return String((req.user as any)?._id || "") }

function recordControllerModelCall(execution: any, event: {
  model: string; requestedModel?: string; reasoningEffort: string | null; inputTokens: number; outputTokens: number;
  cachedInputTokens?: number; cacheWriteTokens?: number; estimatedInputTokens?: number; estimateCalibrationFactor?: number; finalizationContextEstimateTokens?: number; budgetUsedTokens?: number;
  budgetRemainingTokens?: number; finalizationReserveTokens?: number; finalizationCall?: boolean; requestOutputTokens?: number; providerRequestAttempted?: boolean;
  providerRequestId?: string | null; providerResponseStatus?: string; incompleteReason?: string | null; durationMs: number; status: "succeeded" | "failed"; errorCode?: string; providerError?: any
}, stage: string) {
  const cachedInputTokens = Math.max(0, Number(event.cachedInputTokens) || 0)
  const cacheWriteTokens = Math.max(0, Number(event.cacheWriteTokens) || 0)
  const inputTokens = Math.max(0, Number(event.inputTokens) || 0)
  const outputTokens = Math.max(0, Number(event.outputTokens) || 0)
  const estimatedCostUsd = estimateAiModelCostUsd(event.model, inputTokens, outputTokens, { cachedInputTokens, cacheWriteTokens })
  execution.modelCallCount = Number(execution.modelCallCount || 0) + 1
  const callIndex = execution.modelCallCount
  if (event.cachedInputTokens !== undefined || event.cacheWriteTokens !== undefined) {
    execution.cachedInputTokens = Number(execution.cachedInputTokens || 0) + cachedInputTokens
    execution.cacheWriteTokens = Number(execution.cacheWriteTokens || 0) + cacheWriteTokens
    execution.cacheTelemetryCalls = Number(execution.cacheTelemetryCalls || 0) + 1
  }
  execution.modelCalls = [...(execution.modelCalls || []), { ...event, callIndex, stage, cachedInputTokens, cacheWriteTokens, estimatedCostUsd }].slice(-16)
  execution.inputTokens = Number(execution.inputTokens || 0) + inputTokens
  execution.outputTokens = Number(execution.outputTokens || 0) + outputTokens
  if (estimatedCostUsd != null) execution.estimatedCostUsd = Number(execution.estimatedCostUsd || 0) + estimatedCostUsd
  recordAiTeamExecutionTrace(execution, {
    component: "model_provider", stage, status: event.status, callIndex,
    model: event.model, requestedModel: event.requestedModel, reasoningEffort: event.reasoningEffort,
    inputTokens, outputTokens, cachedInputTokens, cacheWriteTokens, estimatedCostUsd,
    providerRequestId: event.providerRequestId,
    contextMetrics: {
      estimatedInputTokens: event.estimatedInputTokens ?? null, budgetUsedTokens: event.budgetUsedTokens ?? null,
      estimateCalibrationFactor: event.estimateCalibrationFactor ?? null,
      finalizationContextEstimateTokens: event.finalizationContextEstimateTokens ?? null, finalizationCall: event.finalizationCall ?? false,
      budgetRemainingTokens: event.budgetRemainingTokens ?? null, finalizationReserveTokens: event.finalizationReserveTokens ?? null,
      requestOutputTokens: event.requestOutputTokens ?? null, providerRequestAttempted: event.providerRequestAttempted ?? true,
    },
    error: event.errorCode ? { component: "model_provider", stage, type: "ProviderCallError", code: event.errorCode,
      message: event.providerRequestAttempted === false ? "Provider request was not sent because the internal token budget was exhausted." : "Model call failed; sanitized provider detail is available in the call record.",
      httpStatus: event.providerError?.httpStatus ?? null, providerRequestId: event.providerRequestId || null,
      cause: event.providerError?.cause || null, recoverable: event.providerError?.recoverable ?? null,
      retryAttempt: event.providerError?.retryAttempt ?? null, stack: event.providerError?.stack || null } : null,
  })
  return { callIndex, cachedInputTokens, cacheWriteTokens, estimatedCostUsd }
}

function scopeAvailableForUser(scopeId: string | null | undefined, user: any) {
  const scope = getAiTeamChatScope(scopeId)
  if (!canAccessCreatorCollabScope(user, scopeId, isActiveMaxInboxPlan(user))) return false
  return !scope?.requiredEntitlement || (scope.requiredEntitlement === "affiliate" && isAffiliateAccessEnabled(user))
}

// The conversational Manager and its settings are a Max entitlement. Admin
// users in the Creator workspace still use their own account's plan and data.
async function guardCreatorManager(req: Request, res: Response, allowConversationDraftPilot = false) {
  if (!["Creator", "Adm"].includes(String((req.user as any)?.role || ""))) {
    res.status(403).json({ error: "creator_manager_only" })
    return false
  }
  const requestedScope = String(req.params?.scopeId || req.body?.collabId || req.body?.scopeId || req.query?.collabId || req.query?.scopeId || "")
  const draftPilot = (["pitch-writer", "specialist:pitch-writer"].includes(requestedScope) || (allowConversationDraftPilot && Boolean(req.params?.id)))
    && (req.user as any)?.aiStudioAccess?.pitchWriterPilot === true
  if (!isActiveMaxInboxPlan(req.user) && !draftPilot) {
    res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
    return false
  }
  if (requestedScope && !canAccessCreatorCollabScope(req.user, requestedScope, isActiveMaxInboxPlan(req.user))) { res.status(403).json({ error: "collab_access_not_granted" }); return false }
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

export function safeUserMessage(error: any, prompt = "") {
  const code = String(error?.code || "")
  if (code === "ai_category_limit_reached") return "You’ve reached the inbox category limit. Remove a category before creating another."
  if (code === "ai_category_name_invalid") return "Use a category name between 2 and 40 characters."
  if (code === "ai_plan_required" || code === "ai_max_plan_required") return "The WeCollably Manager chat is included with Max."
  if (code === "ai_credits_exhausted") return "You’ve used your AI credits for this billing cycle. Your credits renew with your plan cycle."
  if (code === "ai_access_suspended") return "AI access is temporarily paused for this account. Contact support if you need help."
  if (code === "ai_not_configured") return "The AI service is not configured yet. No inbox changes were made."
  if (code === "template_limit_reached") return "You’ve reached the template limit for your plan. No template was saved."
  if (code === "signature_feature_plan_required") return "Email signatures are available on Pro and above. No signature was changed."
  if (code === "template_feature_plan_required") return "Your current plan does not include this follow-up template type. No template was changed."
  if (code === "manager_template_changed") return "That template changed or was removed before confirmation. No action was applied. Please refresh the template list and try again."
  if (code === "ai_provider_rate_limited") return "The AI service is busy. Wait a moment, then try again. No inbox changes were made."
  if (code === "ai_provider_timeout") return "The inbox review took too long. No inbox changes were made; please try again."
  if (code === "ai_output_limit_reached") return "The AI response reached its output limit before finishing. Any completed actions remain recorded; review the conversation before retrying."
  if (code === "ai_empty_response") return "The AI service returned an empty planning response. No email was sent and no account changes were made. Please try again in a moment."
  if (code === "manager_chat_scope_action_forbidden") return "This chat is limited to a specific area, so it did not run that action. Open the suggested Manager or specialist chat to continue. No changes were made."
  if (code === "ai_plan_invalid_action_payload") return "I understood the request, but could not safely validate its action details. No changes were made. Please restate the request with the exact item or choice."
  if (code === "ai_plan_invalid_memory") return "I couldn’t safely preserve the task details for the next step. Nothing was changed; please repeat the last instruction."
  if (code === "ai_invalid_response") return "The AI response could not be validated after one recovery attempt. No email was sent and no account changes were made. Please try again with one clear action."
  if (code === "ai_provider_error") {
    return managerRequestLanguage(prompt) === "Portuguese"
      ? "O serviço de IA não conseguiu processar essa solicitação. Tente novamente em instantes."
      : "The AI service couldn’t process that request. Please try again shortly."
  }
  return managerRequestLanguage(prompt) === "Portuguese"
    ? "Não consegui concluir essa solicitação agora. Tente novamente em instantes."
    : "I couldn’t complete that request. Please try again shortly."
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
    id: String(row._id), traceId: row.traceId || null, status: row.status, intent: row.intent,
    routedAction: row.routedAction || null, routeConfidence: row.routeConfidence || null,
    routeOverrides: Array.isArray(row.routeOverrides) ? row.routeOverrides : [],
    promptVersion: row.promptVersion || null,
    workflowTaskId: row.workflowTaskId || null, workflowTaskDecision: row.workflowTaskDecision || null,
    workflowInteractionKind: row.workflowInteractionKind || null,
    workflowInteractionField: row.workflowInteractionField || null,
    workflowStatus: row.workflowStatus || null, workflowTransition: row.workflowTransition || null,
    runtimeId: row.runtimeId || null, runtimeCommitSha: row.runtimeCommitSha || null, architectureVersion: row.architectureVersion || null,
    recoveryAttempts: Number(row.recoveryAttempts || 0), failureStage: row.failureStage || null,
    userOutcome: row.userOutcome || null,
    resultSummary: String(row.resultSummary || ""), model: row.model || null,
    inputTokens: Number(row.inputTokens || 0), outputTokens: Number(row.outputTokens || 0),
    creditsCharged: Number(row.creditsCharged || 0), estimatedCostUsd: row.estimatedCostUsd == null ? null : Number(row.estimatedCostUsd),
    durationMs: Number(row.durationMs || 0),
    modelCalls: Array.isArray(row.modelCalls) ? row.modelCalls : [],
    contextMetrics: row.contextMetrics || null,
    capabilityEvents: Array.isArray(row.capabilityEvents) ? row.capabilityEvents : [],
    toolDiscoveryEvents: Array.isArray(row.toolDiscoveryEvents) ? row.toolDiscoveryEvents : [],
    steps: serializeExecutionSteps(row),
  }
}

function serializeExecutionSteps(execution: any) {
  const steps: any[] = Array.isArray(execution?.steps) ? execution.steps : []
  const inboxWorkflowIntents = new Set([
    "inbox_indexing", "max_inbox_auto_index", "inbox_auto_categorization",
    "search_inbox", "create_inbox_category",
  ])
  const inboxWorkflowAutomations = new Set([
    "max-inbox-auto-index", "inbox-auto-categorize", "inbox-event-router", "inbox-reply", "brand-opportunity", "outreach-followup",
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
      "inbox-workflow-router": "Inbox Workflow Router",
    }
    if (workflowServiceNames[String(value?.agentId || "")] && !hasModelCall && value?.kind === "department_manager") {
      return [serializeAdminStepText({ ...value, kind: "workflow", agentName: workflowServiceNames[String(value.agentId)] })]
    }
    const agentId = canonicalAiAgentId(String(value?.agentId || ""))
    if (agentId === value?.agentId) {
      const currentServiceName = workflowServiceNames[agentId]
      return [serializeAdminStepText(currentServiceName ? { ...value, agentName: currentServiceName } : value)]
    }
    const agentName = agentId === "pitch-writer" ? "Pitch Writer"
      : agentId === "follow-up-writer" ? "Follow-up Writer"
      : agentId === "general-manager" ? "General Manager"
      : value?.agentName
    return [serializeAdminStepText({ ...value, agentId, agentName })]
  }).map((step) => {
    const collabIdentity = getAiTeamCollabIdentity(String(step?.agentId || ""))
    return collabIdentity ? { ...step, collabIdentity } : step
  })
}

function serializeAdminStepText(step: any) {
  return {
    ...step,
    // Historical step summaries may contain generated copy or email-derived
    // text. Keep operational evidence and counts, but never return that text
    // through the admin trace API.
    promptSummary: "Prompt content is omitted from AI Studio. Inspect stage and call metadata.",
    outputSummary: step.status === "failed" || step.status === "blocked"
      ? "Step did not complete; see the sanitized error and correlated trace event."
      : step.kind === "tool" || step.kind === "workflow"
        ? "Handler/workflow status is recorded; inspect correlated capability evidence."
        : "Model or policy step status is recorded; content is omitted for privacy.",
  }
}

export function safeAdminExecutionOutcomeSummary(status: string, workflowStatus?: string | null) {
  if (workflowStatus === "awaiting_confirmation") return "The workflow is waiting for a final confirmation. No external action is implied by this status."
  if (workflowStatus === "awaiting_input") return "The workflow is waiting for required user input."
  if (status === "partial") return "The execution completed some recorded operations and then stopped; inspect persisted receipts and failed steps."
  if (status === "failed") return "The execution failed; inspect the sanitized error and persisted steps."
  if (status === "blocked") return "The execution was blocked by a policy or permission boundary."
  if (status === "running") return "The execution is still in progress."
  if (status === "skipped") return "The execution did not run an operation."
  return "The execution completed with succeeded status. Inspect steps and receipts to distinguish a direct reply from an operation."
}

function serializeConversation(conversation: any, includeMessages = false, executions: Map<string, any> = new Map()) {
  const messages: any[] = Array.isArray(conversation.messages) ? conversation.messages : []
  const last = messages[messages.length - 1]
  const chatScope = getAiTeamChatScope(conversation.collabId)
  return {
    id: String(conversation._id),
    title: String(conversation.title || "New conversation"),
    collabId: isAiTeamChatScopeId(conversation.collabId) ? conversation.collabId : null,
    collabIdentity: getAiTeamChatCollabIdentity(conversation.collabId),
    origin: conversation.origin || null,
    collaboratorIdentities: (chatScope?.collaboratorAgentIds || []).map((agentId) => ({ agentId, identity: getAiTeamCollabIdentity(agentId) })).filter((item) => item.identity),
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
  const isCreatorAccount = isCreatorWorkspaceAccount(user)
  if (!isCreatorAccount && (initialSettings?.inboxAutoIndexEnabled || initialSettings?.autoCategorizeEnabled)) {
    initialSettings = await AiTeamSettings.findOneAndUpdate(
      { userId: new mongoose.Types.ObjectId(userId) },
      { $set: { inboxAutoIndexEnabled: false, autoCategorizeEnabled: false, inboxAutoIndexUserDisabled: true }, $unset: { inboxAutoIndexLeaseId: 1, inboxAutoIndexLeaseUntil: 1, maxInboxDataEligibleSince: 1, inboxAutoIndexInitializedAt: 1, inboxAutoIndexCursorMessageId: 1 } },
      { new: true },
    ).lean()
  }
  const settings: any = canAutoIndexInbox
    ? await ensureMaxInboxAutoIndexSettings(userId, user)
    : initialSettings
  const indexedCount = await AiEmailAnalysis.countDocuments({ userId: new mongoose.Types.ObjectId(userId) })
  const vectorIndexStatus = await inspectAtlasVectorIndex({
    collection: AiEmailAnalysis.collection,
    indexName: getVoyageVectorIndexName(),
    vectorPath: "embedding",
    expectedDimensions: getVoyageExpectedEmbeddingDimensions(),
  })
  const eligibilityStart = settings?.maxInboxDataEligibleSince ? new Date(settings.maxInboxDataEligibleSince) : null
  const inboxEmbeddingMetrics = await getInboxEmbeddingMetrics(userId, settings,
    eligibilityStart && Number.isFinite(eligibilityStart.getTime()) ? eligibilityStart : null)
  const assignmentSettings = canAutoIndexInbox && isCreatorAccount
    ? settings
    : { ...settings, inboxAutoIndexEnabled: false, autoCategorizeEnabled: false }
  const assignments = await syncAiTeamAssignmentsFromSettings(userId, assignmentSettings, userId)
  return res.json({
    settings: {
      inboxReadEnabled: settings?.inboxReadEnabled === true,
      automationsEnabled: isCreatorAccount && settings?.automationsEnabled !== false,
      collabsPresenceEnabled: settings?.collabsPresenceEnabled !== false,
      inboxEmbeddingEnabled: settings?.inboxEmbeddingEnabled === true,
      inboxAutoIndexEnabled: isCreatorAccount && settings?.inboxAutoIndexEnabled === true,
      inboxAutoIndexIndexedCount: Math.max(indexedCount, Number(settings?.inboxAutoIndexIndexedCount || 0)),
      inboxEmbeddingPendingCount: inboxEmbeddingMetrics.pending,
      inboxEmbeddingCompletedCount: inboxEmbeddingMetrics.completed,
      inboxEmbeddingFailedCount: inboxEmbeddingMetrics.failed,
      inboxAutoIndexLastCompletedAt: settings?.lastInboxAutoIndexAt || null,
      inboxAutoIndexNextAttemptAt: settings?.nextInboxAutoIndexAt || null,
      inboxAutoIndexLastError: String(settings?.lastInboxAutoIndexError || "").slice(0, 100) || null,
      inboxCategoryWriteEnabled: settings?.inboxCategoryWriteEnabled === true,
      autoCategorizeCreateCategoriesEnabled: settings?.autoCategorizeCreateCategoriesEnabled !== false,
      inboxReplyEnabled: settings?.inboxReplyEnabled === true,
      inboxComposeEnabled: settings?.inboxComposeEnabled === true,
      inboxArchiveEnabled: settings?.inboxArchiveEnabled === true,
      inboxTrashEnabled: settings?.inboxTrashEnabled === true,
      inboxPermanentDeleteEnabled: settings?.inboxPermanentDeleteEnabled === true,
      autoCategorizeEnabled: isCreatorAccount && settings?.autoCategorizeEnabled === true,
      inboxReplyWorkflowEnabled: settings?.inboxReplyWorkflowEnabled === true,
      inboxReplyResponseMode: settings?.inboxReplyResponseMode === "summarize" ? "summarize" : "prepare_draft",
      autoReplyPublicSocialEnabled: settings?.autoReplyPublicSocialEnabled === true,
      brandOpportunityWorkflowEnabled: settings?.brandOpportunityWorkflowEnabled === true,
      brandOpportunityResponseMode: settings?.brandOpportunityResponseMode === "summarize" ? "summarize" : "prepare_options",
      brandOpportunityChatMode: settings?.brandOpportunityChatMode === "single_chat" ? "single_chat" : "per_brand",
      brandOpportunityGuidance: String(settings?.brandOpportunityGuidance || "").slice(0, 1200),
      outreachFollowupWorkflowEnabled: settings?.outreachFollowupWorkflowEnabled === true,
      outOfOfficeFollowupSchedulingEnabled: settings?.outOfOfficeFollowupSchedulingEnabled === true,
      brandDiscoveryEnabled: settings?.brandDiscoveryEnabled === true,
      brandDiscoveryCategories: Array.isArray(settings?.brandDiscoveryCategories) ? settings.brandDiscoveryCategories.map((value: unknown) => String(value).slice(0, 80)).slice(0, 6) : [],
      brandDiscoveryUseProfile: settings?.brandDiscoveryUseProfile !== false,
      brandDiscoveryExcludeContacted: settings?.brandDiscoveryExcludeContacted !== false,
      brandDiscoveryMaxResults: [3, 5, 10].includes(Number(settings?.brandDiscoveryMaxResults)) ? Number(settings.brandDiscoveryMaxResults) : 5,
      brandDiscoveryIntervalHours: [168, 336, 720].includes(Number(settings?.brandDiscoveryIntervalHours)) ? Number(settings.brandDiscoveryIntervalHours) : 168,
      brandDiscoveryNextRunAt: settings?.brandDiscoveryNextRunAt || null,
      autoCategorizeIntervalHours: Number(settings?.autoCategorizeIntervalHours || 24),
      maxInboxDataEligibleSince: canAutoIndexInbox ? settings?.maxInboxDataEligibleSince || null : null,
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
    voyageVectorSearchConfigured: vectorIndexStatus.ready,
    voyageVectorSearchReason: vectorIndexStatus.reason,
    credits: getAiCreditsStatus(user),
    assignments: assignments.filter((row: any) => isCreatorVisibleAssignment(String(row.automationId || ""))).map(serializeAiTeamAssignment),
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
  const userId = uid(req)
  const account: any = await User.findById(userId).select({ plan: 1, aiCreditsUsage: 1, aiCreditsPolicy: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1 }).lean()
  if (!account) return res.status(404).json({ error: "user_not_found" })
  const precheck = precheckAiCredits(account)
  if (precheck.planRequired) return res.status(403).json({ error: "ai_plan_required", credits: precheck.status })
  if (!precheck.allowed) return res.status(402).json({ error: precheck.status.suspended ? "ai_access_suspended" : "ai_credits_exhausted", credits: precheck.status })
  const durationMinutes = Math.min(MAX_MANAGER_AUDIO_DURATION_MS, Math.round(durationMs)) / 60_000
  const estimatedCostUsd = estimateAiProviderMeteredCostUsd("openai", "gpt-transcribe", "minute", durationMinutes)
  if (estimatedCostUsd == null) return res.status(503).json({ error: "ai_tariff_unavailable" })
  let reservationId: string
  try {
    const reservation = await reserveAiCredits({ userId, estimatedCostUsd, eventKey: `audio:${userId}:${Date.now()}`, category: "audio_transcription", provider: "openai", model: "gpt-transcribe" })
    reservationId = reservation.reservationId
  } catch (error: any) {
    return res.status(error?.message === "ai_credits_exhausted" ? 402 : 503).json({ error: error?.message === "ai_credits_exhausted" ? "ai_credits_exhausted" : "ai_credit_reservation_failed" })
  }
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
    await releaseAiCreditReservation(reservationId, error?.name === "TimeoutError" ? "provider_timeout" : "provider_unavailable").catch(() => undefined)
    return res.status(503).json({ error: error?.name === "TimeoutError" ? "ai_provider_timeout" : "ai_provider_unavailable" })
  }

  if (!providerResponse.ok) {
    // Never log audio, transcript, or provider response content.
    console.error("[ai-team-transcription] OpenAI request failed", providerResponse.status)
    await releaseAiCreditReservation(reservationId, `http_${providerResponse.status}`).catch(() => undefined)
    return res.status(providerResponse.status === 429 ? 429 : 502).json({ error: providerResponse.status === 429 ? "ai_provider_rate_limited" : "manager_audio_transcription_failed" })
  }

  const payload: any = await providerResponse.json().catch(() => null)
  const actualCostUsd = estimateAiProviderMeteredCostUsd("openai", "gpt-transcribe", "minute", durationMinutes)
  if (actualCostUsd == null) {
    await releaseAiCreditReservation(reservationId, "ai_tariff_unavailable").catch(() => undefined)
    return res.status(503).json({ error: "ai_tariff_unavailable" })
  }
  await reconcileAiCreditReservation({ reservationId, actualCostUsd }).catch((error) => {
    console.error("[ai-team-transcription] credit reconciliation failed", (error as any)?.name || "error")
  })
  await recordAiProviderUsage({
    userId,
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
  const user = await User.findById(userId).select({ role: 1, plan: 1, timezone: 1, aiCreditsUsage: 1, aiCreditsPolicy: 1, aiStudioAccess: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  const body = req.body || {}
  const isCreatorAccount = isCreatorWorkspaceAccount(user)
  const existing: any = isActiveMaxCreatorPlan(user)
    ? await ensureMaxInboxAutoIndexSettings(userId, user)
    : await getAiTeamSettings(userId)
  const boolField = (key: string, fallback: boolean) => body[key] === undefined ? fallback : body[key] === true
  const inboxReadEnabled = boolField("inboxReadEnabled", existing?.inboxReadEnabled === true)
  const automationsEnabled = boolField("automationsEnabled", existing?.automationsEnabled !== false)
  const collabsPresenceEnabled = boolField("collabsPresenceEnabled", existing?.collabsPresenceEnabled !== false)
  const availableHubVisualAgentIds = new Set([
    "general-manager", "creator-account-manager", "creator-account-service", "creator-template-tools",
    "creator-affiliate-tools", "affiliate-specialist", "creator-writing-manager", "pitch-writer",
    "brand-intelligence-manager", "brand-enrichment-specialist", "inbox-classifier", "inbox-operations-manager",
    "follow-up-operations-manager", "follow-up-writer", "reply-draft-assistant", "platform-knowledge-service",
    "platform-marketing-writer", "template-content-writer", "email-signature-designer", "profile-bio-writer",
  ])
  const hubVisualAgentId = String(body.hubVisualAgentId ?? existing?.hubVisualAgentId ?? "general-manager")
  if (!availableHubVisualAgentIds.has(hubVisualAgentId)) return res.status(400).json({ error: "hub_visual_agent_invalid" })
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
  let inboxArchiveEnabled = boolField("inboxArchiveEnabled", existing?.inboxArchiveEnabled === true)
  let inboxTrashEnabled = boolField("inboxTrashEnabled", existing?.inboxTrashEnabled === true)
  let inboxPermanentDeleteEnabled = boolField("inboxPermanentDeleteEnabled", existing?.inboxPermanentDeleteEnabled === true)
  let autoCategorizeEnabled = boolField("autoCategorizeEnabled", existing?.autoCategorizeEnabled === true)
  const autoCategorizeCreateCategoriesEnabled = boolField("autoCategorizeCreateCategoriesEnabled", existing?.autoCategorizeCreateCategoriesEnabled !== false)
  let inboxReplyWorkflowEnabled = boolField("inboxReplyWorkflowEnabled", existing?.inboxReplyWorkflowEnabled === true)
  const inboxReplyResponseMode = String(body.inboxReplyResponseMode ?? existing?.inboxReplyResponseMode ?? "prepare_draft")
  if (!["summarize", "prepare_draft"].includes(inboxReplyResponseMode)) return res.status(400).json({ error: "inbox_reply_response_mode_invalid" })
  let autoReplyPublicSocialEnabled = boolField("autoReplyPublicSocialEnabled", existing?.autoReplyPublicSocialEnabled === true)
  let brandOpportunityWorkflowEnabled = boolField("brandOpportunityWorkflowEnabled", existing?.brandOpportunityWorkflowEnabled === true)
  const brandOpportunityResponseMode = String(body.brandOpportunityResponseMode ?? existing?.brandOpportunityResponseMode ?? "prepare_options")
  if (!["summarize", "prepare_options"].includes(brandOpportunityResponseMode)) return res.status(400).json({ error: "brand_opportunity_response_mode_invalid" })
  const brandOpportunityChatMode = String(body.brandOpportunityChatMode ?? existing?.brandOpportunityChatMode ?? "per_brand")
  if (!["per_brand", "single_chat"].includes(brandOpportunityChatMode)) return res.status(400).json({ error: "brand_opportunity_chat_mode_invalid" })
  const brandOpportunityGuidance = String(body.brandOpportunityGuidance ?? existing?.brandOpportunityGuidance ?? "").trim().slice(0, 1200)
  let outreachFollowupWorkflowEnabled = boolField("outreachFollowupWorkflowEnabled", existing?.outreachFollowupWorkflowEnabled === true)
  let outOfOfficeFollowupSchedulingEnabled = boolField("outOfOfficeFollowupSchedulingEnabled", existing?.outOfOfficeFollowupSchedulingEnabled === true)
  let brandDiscoveryEnabled = boolField("brandDiscoveryEnabled", existing?.brandDiscoveryEnabled === true)
  const cleanStringList = (value: unknown, maxItems: number, maxLength: number) => Array.isArray(value)
    ? [...new Set(value.map((item) => String(item || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength)).filter(Boolean))].slice(0, maxItems)
    : []
  const brandDiscoveryCategories = body.brandDiscoveryCategories === undefined
    ? cleanStringList(existing?.brandDiscoveryCategories, 6, 80)
    : cleanStringList(body.brandDiscoveryCategories, 6, 80)
  const brandDiscoveryUseProfile = boolField("brandDiscoveryUseProfile", existing?.brandDiscoveryUseProfile !== false)
  const brandDiscoveryExcludeContacted = boolField("brandDiscoveryExcludeContacted", existing?.brandDiscoveryExcludeContacted !== false)
  const brandDiscoveryMaxResults = Number(body.brandDiscoveryMaxResults ?? existing?.brandDiscoveryMaxResults ?? 5)
  const brandDiscoveryIntervalHours = Number(body.brandDiscoveryIntervalHours ?? existing?.brandDiscoveryIntervalHours ?? 168)
  if (![3, 5, 10].includes(brandDiscoveryMaxResults)) return res.status(400).json({ error: "brand_discovery_result_limit_invalid" })
  if (![168, 336, 720].includes(brandDiscoveryIntervalHours)) return res.status(400).json({ error: "brand_discovery_interval_invalid" })
  if (body.brandDiscoveryCategories !== undefined && brandDiscoveryCategories.length) {
    const availableCategories = await Brand.distinct("tags", creatorVisibleBrandFilter()) as string[]
    const availableKeys = new Set(availableCategories.map((tag) => String(tag || "").trim().toLocaleLowerCase()))
    if (brandDiscoveryCategories.some((tag) => !availableKeys.has(tag.toLocaleLowerCase()))) return res.status(400).json({ error: "brand_discovery_category_invalid" })
  }
  if (brandDiscoveryEnabled && !brandDiscoveryCategories.length && !brandDiscoveryUseProfile) {
    return res.status(400).json({ error: "brand_discovery_requires_matching_source" })
  }
  if (brandDiscoveryEnabled && (!activeMaxPlan || !isCreatorAccount)) {
    return res.status(403).json({ error: !activeMaxPlan ? "ai_max_plan_required" : "automatic_brand_workflows_creator_only", requiredPlan: "max" })
  }
  const brandDiscoveryCriteriaChanged = body.brandDiscoveryCategories !== undefined
    || body.brandDiscoveryUseProfile !== undefined
    || body.brandDiscoveryMaxResults !== undefined
    || body.brandDiscoveryExcludeContacted !== undefined
    || body.brandDiscoveryIntervalHours !== undefined
  const brandDiscoveryNextRunAt = brandDiscoveryEnabled
    ? (!existing?.brandDiscoveryEnabled || brandDiscoveryCriteriaChanged ? new Date() : existing?.brandDiscoveryNextRunAt || new Date())
    : null
  if ([inboxReplyWorkflowEnabled, brandOpportunityWorkflowEnabled, outreachFollowupWorkflowEnabled].some(Boolean) && (!inboxReadEnabled || !activeMaxPlan)) {
    return res.status(403).json({ error: !activeMaxPlan ? "ai_max_plan_required" : "manager_inbox_read_required", requiredPlan: "max" })
  }
  if ([inboxReplyWorkflowEnabled, brandOpportunityWorkflowEnabled, outreachFollowupWorkflowEnabled].some(Boolean) && !isCreatorAccount) {
    return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
  }
  const requestedBrandMode = String(body.brandOutreachMode ?? existing?.brandOutreachMode ?? "approval")
  if (!["manual", "approval", "send_on_request", "custom"].includes(requestedBrandMode)) {
    return res.status(400).json({ error: "manager_brand_outreach_mode_invalid" })
  }
  let brandOutreachMode = requestedBrandMode as "manual" | "approval" | "send_on_request" | "custom"
  const presetDefaults = brandOutreachMode === "manual"
    ? { search: true, pitch: false, followup: false, openedNoReply: false, chatSend: false }
    : { search: true, pitch: true, followup: true, openedNoReply: true, chatSend: brandOutreachMode === "send_on_request" }
  const brandSearchEnabled = boolField("brandSearchEnabled", existing?.brandSearchEnabled ?? presetDefaults.search)
  if (brandDiscoveryEnabled && !brandSearchEnabled) return res.status(409).json({ error: "manager_brand_search_required" })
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
    if (body.inboxAutoIndexEnabled === true || body.autoCategorizeEnabled === true) {
      return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
    }
    inboxAutoIndexEnabled = false
    autoCategorizeEnabled = false
  }
  const timezone = String(body.timezone ?? existing?.timezone ?? user.timezone ?? "UTC").trim().slice(0, 80)
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }) }
  catch { return res.status(400).json({ error: "manager_timezone_invalid" }) }
  if (!inboxReadEnabled) {
    inboxCategoryWriteEnabled = false
    inboxEmbeddingEnabled = false
    inboxAutoIndexEnabled = false
    inboxReplyEnabled = false
    inboxComposeEnabled = false
    inboxArchiveEnabled = false
    inboxTrashEnabled = false
    inboxPermanentDeleteEnabled = false
    inboxReplyWorkflowEnabled = false
    autoReplyPublicSocialEnabled = false
    brandOpportunityWorkflowEnabled = false
    outreachFollowupWorkflowEnabled = false
    outOfOfficeFollowupSchedulingEnabled = false
    brandDiscoveryEnabled = false
    if (activeMaxPlan || existing?.inboxAutoIndexEnabled === true) {
      inboxAutoIndexUserDisabled = true
    }
  }
  if (inboxAutoIndexEnabled && !activeMaxPlan) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  if (autoCategorizeEnabled && (!inboxReadEnabled || !inboxCategoryWriteEnabled)) return res.status(400).json({ error: "manager_auto_categorize_requires_permissions" })
  if (autoCategorizeEnabled && !activeMaxPlan) {
    return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  }
  if (automationsEnabled && !activeMaxPlan && body.automationsEnabled === true) {
    return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  }
  if (!inboxReadEnabled) autoCategorizeEnabled = false

  const now = Date.now()
  const settings = await AiTeamSettings.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId) },
    { $set: {
      automationsEnabled: isCreatorAccount && automationsEnabled,
      collabsPresenceEnabled,
      hubVisualAgentId,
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
      // Retire the former digest/reply-triage workflows for existing settings rows.
      inboxReplyTriageEnabled: false,
      inboxAutoReplyGiftOnlyEnabled: false,
      inboxAutoSharePrimaryAddressEnabled: false,
      inboxArchiveEnabled,
      inboxTrashEnabled,
      inboxPermanentDeleteEnabled,
      autoCategorizeEnabled,
      autoCategorizeCreateCategoriesEnabled,
      inboxReplyWorkflowEnabled,
      inboxReplyResponseMode,
      autoReplyPublicSocialEnabled: inboxReplyWorkflowEnabled && inboxReplyEnabled && autoReplyPublicSocialEnabled,
      brandOpportunityWorkflowEnabled,
      brandOpportunityResponseMode,
      brandOpportunityChatMode,
      brandOpportunityGuidance,
      outreachFollowupWorkflowEnabled,
      outOfOfficeFollowupSchedulingEnabled: outreachFollowupWorkflowEnabled && outOfOfficeFollowupSchedulingEnabled,
      brandDiscoveryEnabled: isCreatorAccount && brandDiscoveryEnabled,
      brandDiscoveryCategories,
      brandDiscoveryUseProfile,
      brandDiscoveryExcludeContacted,
      brandDiscoveryMaxResults,
      brandDiscoveryIntervalHours,
      brandDiscoveryNextRunAt: isCreatorAccount && brandDiscoveryEnabled ? brandDiscoveryNextRunAt : null,
      autoCategorizeIntervalHours: 24,
      inboxDigestEnabled: false,
      inboxDigestIntervalHours: 168,
      brandOutreachMode,
      brandSearchEnabled,
      brandPitchDraftEnabled,
      brandFollowupDraftEnabled,
      brandOpenedNoReplyDraftEnabled,
      brandChatSendEnabled,
      timezone,
      nextAutoCategorizeAt: null,
      nextInboxDigestAt: null,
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
    : { ...settings, inboxAutoIndexEnabled: false, autoCategorizeEnabled: false }
  const assignments = await syncAiTeamAssignmentsFromSettings(userId, assignmentSettings, userId)
  if (autoCategorizeEnabled || inboxReplyWorkflowEnabled || brandOpportunityWorkflowEnabled || outreachFollowupWorkflowEnabled) {
    void wakeAiInboxCategorizationQueue(userId).catch((error) => console.warn("[ai-team] inbox categorization queue wake failed:", String(error?.code || "queue_wake_failed").slice(0, 100)))
  }
  const vectorIndexStatus = await inspectAtlasVectorIndex({
    collection: AiEmailAnalysis.collection,
    indexName: getVoyageVectorIndexName(),
    vectorPath: "embedding",
    expectedDimensions: getVoyageExpectedEmbeddingDimensions(),
  })
  return res.json({ ok: true, settings, assignments: assignments.filter((row: any) => isCreatorVisibleAssignment(String(row.automationId || ""))).map(serializeAiTeamAssignment), canAutoIndexInbox: activeMaxPlan, inboxAutoIndexPaused: inboxAutoIndexUserDisabled || !activeMaxPlan, voyageConfigured: isVoyageConfigured(), voyageVectorSearchConfigured: vectorIndexStatus.ready, voyageVectorSearchReason: vectorIndexStatus.reason, credits: getAiCreditsStatus(user) })
}

/** Return the durable, account-scoped automation assignments for this Max Creator. */
export async function listCreatorManagerAssignments(req: Request, res: Response) {
  const userId = uid(req)
  const user: any = await getAiTeamUser(userId)
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (!isCreatorWorkspaceAccount(user)) return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
  if (!isActiveMaxCreatorPlan(user)) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  const settings = await getAiTeamSettings(userId)
  const rows = await syncAiTeamAssignmentsFromSettings(userId, settings, userId)
  const control: any = await getAiTeamPlatformControl()
  const reviewConversation: any = await AiTeamConversation.findOne({
    userId: new mongoose.Types.ObjectId(userId), systemKey: "inbox-reply-review",
  }).select({ _id: 1, unreadCount: 1 }).lean()
  return res.json({
    assignments: rows.filter((row: any) => isCreatorVisibleAssignment(String(row.automationId || ""))).map(serializeAiTeamAssignment),
    platformEnabled: control?.automationsEnabled !== false,
    unreadReviewAlerts: {
      conversationId: reviewConversation ? String(reviewConversation._id) : null,
      count: Math.max(0, Number(reviewConversation?.unreadCount || 0)),
    },
  })
}

/** Return the friendly, account-facing Collabs directory without admin runtime details. */
export async function listCreatorManagerCollabs(req: Request, res: Response) {
  const user: any = await User.findById(uid(req)).select(CREATOR_SCOPE_ACCESS_PROJECTION).lean()
  if (!user || !["Creator", "Adm"].includes(String(user.role || ""))) return res.status(403).json({ error: "creator_manager_only" })
  if (!isActiveMaxInboxPlan(user) && user.aiStudioAccess?.pitchWriterPilot !== true) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  if (user.managerChatEnabledByAdmin === false) return res.status(403).json({ error: "manager_chat_disabled_for_account" })
  const platformControl = await getAiTeamPlatformControl()
  if (platformControl?.managerChatEnabled === false) return res.status(503).json({ error: "manager_chat_temporarily_unavailable" })
  const manager = getAiTeamCollabIdentity("general-manager")
  const collabs = getAiTeamCreatorCollabs().filter((collab) => scopeAvailableForUser(collab.id, user))
  const managers = collabs
    .filter((collab) => collab.kind === "manager")
    .map((collab) => ({
      id: collab.id,
      kind: collab.kind,
      title: collab.title,
      description: collab.description,
      identity: getAiTeamCollabIdentity(collab.agentId),
      collaborators: collab.collaboratorAgentIds.map((agentId) => ({ agentId, identity: getAiTeamCollabIdentity(agentId) })).filter((item) => item.identity),
    }))
    .filter((collab) => collab.identity)
    .map((collab) => ({ ...collab, identity: { ...collab.identity!, title: collab.title } }))
  const specialists = collabs
    .filter((collab) => collab.kind === "specialist")
    .map((collab) => ({
      id: collab.id,
      kind: collab.kind,
      title: collab.title,
      description: collab.description,
      identity: getAiTeamCollabIdentity(collab.agentId),
    }))
    .filter((collab) => collab.identity)
    .map((collab) => ({ ...collab, identity: { ...collab.identity!, title: collab.title } }))
  return res.json({ manager, managers, specialists })
}

/** Return a small, owner-scoped execution history for one real assignment. */
export async function listCreatorManagerAssignmentRuns(req: Request, res: Response) {
  const userId = uid(req)
  const user: any = await getAiTeamUser(userId)
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (!isCreatorWorkspaceAccount(user)) return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
  if (!isActiveMaxCreatorPlan(user)) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "assignment_id_invalid" })

  const assignment: any = await AiTeamAssignment.findOne({ _id: req.params.id, userId: new mongoose.Types.ObjectId(userId) }).select({ _id: 1, automationId: 1 }).lean()
  if (!assignment) return res.status(404).json({ error: "assignment_not_found" })
  const limit = Math.min(20, Math.max(1, Math.floor(Number(req.query.limit) || 8)))
  const rows: any[] = await AiTeamExecution.find({
    userId: new mongoose.Types.ObjectId(userId),
    $or: [
      { assignmentId: assignment._id },
      // Older background executions predate assignment linkage. Include their
      // event-triggered runs so existing Creator workflow history is recoverable.
      { assignmentId: null, automationId: String(assignment.automationId), trigger: "event" },
    ],
  })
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
  const parsedCursor = parseAiTeamActivityCursor(lastEventId)
  let cursor = parsedCursor?.sequence ?? null
  let replay = parsedCursor?.replay || null
  let needsInitialReplay = parsedCursor === null
  let needsCursorValidation = Boolean(parsedCursor && !parsedCursor.replay)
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
      if (needsInitialReplay || cursor === null || replay || needsCursorValidation) {
        const settings: any = await AiTeamSettings.findOne({ userId: userObjectId }).select({ collabsActivitySequence: 1 }).lean()
        const currentHighWater = Math.max(0, Number(settings?.collabsActivitySequence || 0))
        const highWater = replay && replay.highWater <= currentHighWater ? replay.highWater : currentHighWater
        if (cursor === null || cursor > highWater || replay) {
          const history: any[] = await AiTeamActivityEvent.find({
            userId: userObjectId,
            $or: [
              { streamSequence: { $lte: highWater } },
              { streamSequence: { $exists: false } },
              { streamSequence: null },
            ],
          }).sort({ createdAt: -1, _id: -1 }).limit(20).lean()
          history.reverse()
          const startAt = replay && replay.highWater === highWater ? replay.offset + 1 : 0
          for (let index = startAt; index < history.length; index += 1) {
            const row = history[index]
            if (closed || res.writableEnded) break
            const eventId = makeAiTeamActivityHistoryEventId(highWater, index, row._id)
            res.write(`id: ${eventId}\ndata: ${JSON.stringify(serializeAiTeamActivityEvent(row))}\n\n`)
          }
          // Advance the browser's reconnect cursor only after the full replay
          // window has been written. An ID-only SSE block updates Last-Event-ID
          // without dispatching a synthetic activity event to the UI.
          if (!closed && !res.writableEnded) res.write(`id: ${highWater}\n\n`)
          cursor = highWater
        }
        replay = null
        needsInitialReplay = false
        needsCursorValidation = false
      }

      const rows: any[] = await AiTeamActivityEvent.find({ userId: userObjectId, streamSequence: { $gt: cursor } })
        .sort({ streamSequence: 1 })
        .limit(100)
        .lean()
      for (const row of rows) {
        if (closed || res.writableEnded) break
        const eventId = String(row.streamSequence)
        res.write(`id: ${eventId}\ndata: ${JSON.stringify(serializeAiTeamActivityEvent(row))}\n\n`)
        cursor = Number(row.streamSequence)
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
  if (!isCreatorWorkspaceAccount(user)) return res.status(403).json({ error: "automatic_inbox_workflows_creator_only" })
  if (!isActiveMaxCreatorPlan(user)) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "assignment_id_invalid" })

  const { status, intervalHours } = req.body || {}
  if (!["active", "paused"].includes(String(status))) return res.status(400).json({ error: "assignment_status_invalid" })
  if (intervalHours !== undefined && (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 720)) {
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
      return res.status(403).json({ error: "admin_managed_workflow" })
    case "inbox-auto-categorize":
      if (active && (!settings?.inboxReadEnabled || !settings?.inboxCategoryWriteEnabled)) return res.status(409).json({ error: "manager_auto_categorize_requires_permissions" })
      set.autoCategorizeEnabled = active
      set.nextAutoCategorizeAt = null
      break
    case "inbox-reply":
      if (active && !settings?.inboxReadEnabled) return res.status(409).json({ error: "manager_inbox_read_required" })
      set.inboxReplyWorkflowEnabled = active
      break
    case "brand-opportunity":
      if (active && !settings?.inboxReadEnabled) return res.status(409).json({ error: "manager_inbox_read_required" })
      set.brandOpportunityWorkflowEnabled = active
      break
    case "outreach-followup":
      if (active && !settings?.inboxReadEnabled) return res.status(409).json({ error: "manager_inbox_read_required" })
      set.outreachFollowupWorkflowEnabled = active
      break
    case "brand-discovery":
      if (active && (!settings?.brandSearchEnabled || (!settings?.brandDiscoveryCategories?.length && settings?.brandDiscoveryUseProfile === false))) {
        return res.status(409).json({ error: "brand_discovery_requires_matching_source" })
      }
      set.brandDiscoveryEnabled = active
      set.brandDiscoveryNextRunAt = active ? new Date() : null
      if (intervalHours !== undefined) {
        if (![168, 336, 720].includes(intervalHours)) return res.status(400).json({ error: "brand_discovery_interval_invalid" })
        set.brandDiscoveryIntervalHours = intervalHours
      }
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
  if (["inbox-auto-categorize", "inbox-reply", "brand-opportunity", "outreach-followup"].includes(assignment.automationId) && active) {
    void wakeAiInboxCategorizationQueue(userId).catch((error) => console.warn("[ai-team] inbox categorization queue wake failed:", String(error?.code || "queue_wake_failed").slice(0, 100)))
  }
  return res.json({ assignment: serializeAiTeamAssignment(updatedAssignments.find((row: any) => row.automationId === assignment.automationId)), assignments: updatedAssignments.filter((row: any) => isCreatorVisibleAssignment(String(row.automationId || ""))).map(serializeAiTeamAssignment) })
}

export async function listCreatorManagerConversations(req: Request, res: Response) {
  const user: any = await User.findById(uid(req)).select(CREATOR_SCOPE_ACCESS_PROJECTION).lean()
  if (!user || !["Creator", "Adm"].includes(String(user.role || ""))) return res.status(403).json({ error: "creator_manager_only" })
  if (!isActiveMaxInboxPlan(user) && user.aiStudioAccess?.pitchWriterPilot !== true) return res.status(403).json({ error: "ai_max_plan_required", requiredPlan: "max" })
  const limit = Math.min(80, Math.max(1, Math.floor(Number(req.query.limit) || 50)))
  const rows: any[] = await AiTeamConversation.find({ userId: new mongoose.Types.ObjectId(uid(req)) })
    .sort({ updatedAt: -1, _id: -1 }).limit(limit).lean()
  return res.json({ conversations: rows.filter((row) => scopeAvailableForUser(row.collabId, user)).map((row) => serializeConversation(row)) })
}

export async function createCreatorManagerConversation(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res))) return
  const userId = uid(req)
  const requestedCollabId = req.body?.collabId == null || req.body?.collabId === "" ? null : String(req.body.collabId)
  if (requestedCollabId && !isAiTeamChatScopeId(requestedCollabId)) return res.status(400).json({ error: "manager_chat_scope_invalid" })
  const user: any = await User.findById(userId).select(CREATOR_SCOPE_ACCESS_PROJECTION).lean()
  if (!scopeAvailableForUser(requestedCollabId, user)) return res.status(403).json({ error: "manager_chat_scope_unavailable" })
  if (requestedCollabId) {
    const count = await AiTeamConversation.countDocuments({ userId })
    if (count >= 200) return res.status(409).json({ error: "manager_conversation_limit_reached" })
    const conversation = await AiTeamConversation.create({ userId, collabId: requestedCollabId, title: "New conversation", messages: [], unreadCount: 0 })
    return res.status(201).json({ conversation: serializeConversation(conversation, true) })
  }
  const count = await AiTeamConversation.countDocuments({ userId })
  if (count >= 200) return res.status(409).json({ error: "manager_conversation_limit_reached" })
  const conversation = await AiTeamConversation.create({ userId, collabId: requestedCollabId, title: "New conversation", messages: [], unreadCount: 0 })
  return res.status(201).json({ conversation: serializeConversation(conversation, true) })
}

export async function getCreatorManagerConversation(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res, true))) return
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "manager_conversation_id_invalid" })
  const conversation: any = await AiTeamConversation.findOneAndUpdate(
    { _id: req.params.id, userId: new mongoose.Types.ObjectId(uid(req)) },
    { $set: { unreadCount: 0 } },
    { new: true },
  )
  if (!conversation) return res.status(404).json({ error: "manager_conversation_not_found" })
  const user: any = await User.findById(uid(req)).select(CREATOR_SCOPE_ACCESS_PROJECTION).lean()
  if (!scopeAvailableForUser(conversation.collabId, user)) return res.status(403).json({ error: "manager_chat_scope_unavailable" })
  const executionIds = [...new Set((conversation.messages || []).map((message: any) => String(message.executionId || "")).filter(Boolean))]
  const executions: any[] = executionIds.length
    ? await AiTeamExecution.find({ _id: { $in: executionIds }, userId: new mongoose.Types.ObjectId(uid(req)) }).lean()
    : []
  const executionMap = new Map(executions.map((execution) => [String(execution._id), execution]))
  return res.json({ conversation: serializeConversation(conversation, true, executionMap) })
}

export async function renameCreatorManagerConversation(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res, true))) return
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "manager_conversation_id_invalid" })
  const title = String(req.body?.title || "").trim().replace(/\s+/g, " ")
  if (!title || title.length > 80) return res.status(400).json({ error: "manager_conversation_title_invalid" })
  const accessUser: any = await User.findById(uid(req)).select(CREATOR_SCOPE_ACCESS_PROJECTION).lean()
  const existing: any = await AiTeamConversation.findOne({ _id: req.params.id, userId: new mongoose.Types.ObjectId(uid(req)) }).select({ collabId: 1 }).lean()
  if (!existing) return res.status(404).json({ error: "manager_conversation_not_found" })
  if (!scopeAvailableForUser(existing.collabId, accessUser)) return res.status(403).json({ error: "manager_chat_scope_unavailable" })
  const conversation = await AiTeamConversation.findOneAndUpdate(
    { _id: req.params.id, userId: new mongoose.Types.ObjectId(uid(req)) },
    { $set: { title } }, { new: true },
  )
  if (!conversation) return res.status(404).json({ error: "manager_conversation_not_found" })
  return res.json({ conversation: serializeConversation(conversation) })
}

export async function deleteCreatorManagerConversation(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res, true))) return
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "manager_conversation_id_invalid" })
  const accessUser: any = await User.findById(uid(req)).select(CREATOR_SCOPE_ACCESS_PROJECTION).lean()
  const existing: any = await AiTeamConversation.findOne({ _id: req.params.id, userId: new mongoose.Types.ObjectId(uid(req)) }).select({ collabId: 1 }).lean()
  if (!existing) return res.status(404).json({ error: "manager_conversation_not_found" })
  if (!scopeAvailableForUser(existing.collabId, accessUser)) return res.status(403).json({ error: "manager_chat_scope_unavailable" })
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

async function runManagerInboxController(handler: (req: any, res: any) => Promise<any>, input: { userId: string; id?: string; body: any; managerAutoReplySourceMessageId?: string; managerAutoReplyExpectedAddress?: string }) {
  let statusCode = 200
  let result: any = null
  const response = {
    status(code: number) { statusCode = code; return this },
    json(payload: any) { result = payload; return this },
  }
  await handler({ user: { _id: input.userId }, params: input.id ? { id: input.id } : {}, body: input.body || {}, query: {}, ...(input.managerAutoReplySourceMessageId ? { managerAutoReplySourceMessageId: input.managerAutoReplySourceMessageId } : {}), ...(input.managerAutoReplyExpectedAddress ? { managerAutoReplyExpectedAddress: input.managerAutoReplyExpectedAddress } : {}) }, response)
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
      const thread: any = await Conversation.findOne({ _id: threadId, userId: ownerId, deletedAt: null, talentManagerPrivate: { $ne: true } })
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
      const thread: any = await Conversation.findOne({ _id: threadId, userId: ownerId, talentManagerPrivate: { $ne: true } }).select({ _id: 1, deletedAt: 1, status: 1 }).lean()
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
    const conversation: any = await AiTeamConversation.findOne({ _id: req.params.id, userId: ownerId }).select({ collabId: 1, pendingActions: 1, activeWorkflow: 1 }).lean()
    const pendingAction: any = (conversation?.pendingActions || []).find((item: any) => String(item.actionId) === actionId)
    if (conversation?.collabId && !aiTeamChatScopeAllowsPendingAction(conversation.collabId, pendingAction)) {
      return res.status(403).json({ error: "manager_chat_scope_action_forbidden" })
    }
    const respondAfterDecision = async (result: any) => {
      const terminalStatus = decision === "cancel" ? "cancelled"
        : result?.status === "failed" ? "failed"
          : result?.status === "conflict" ? "failed" : "completed"
      await AiTeamConversation.updateOne(
        { _id: req.params.id, userId: ownerId, "activeWorkflow.pendingActionId": actionId },
        { $set: { "activeWorkflow.status": terminalStatus, "activeWorkflow.updatedAt": new Date(), "activeWorkflow.completedAt": new Date(), "activeWorkflow.lastErrorCode": terminalStatus === "failed" ? String(result?.errorCode || "manager_action_failed") : null }, $inc: { "activeWorkflow.version": 1 } },
      )
      return res.json({ ok: true, ...result })
    }
    if (pendingAction?.type === "inbox_action") {
      const result = await decideCreatorInboxAction({ userId: uid(req), conversationId: req.params.id, actionId, decision, payload: req.body?.payload || {} })
      return respondAfterDecision(result)
    }
    if (pendingAction?.type === "workflow_settings") {
      const result = await decideCreatorWorkflowSettingsAction({ userId: uid(req), conversationId: req.params.id, actionId, decision })
      return respondAfterDecision(result)
    }
    const result = await decideCreatorUsernameChange({
      userId: uid(req), conversationId: req.params.id, actionId, decision,
    })
    return respondAfterDecision(result)
  } catch (error: any) {
    if (error instanceof AiTeamError) return res.status(error.status).json({ error: error.code })
    throw error
  }
}

export async function sendCreatorManagerMessage(req: Request, res: Response) {
  if (!(await guardCreatorManager(req, res, true))) return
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
  const executionId = new mongoose.Types.ObjectId()
  const traceId = executionId.toString()
  const user = await User.findById(userId).select({ role: 1, plan: 1, aiCreditsUsage: 1, aiCreditsPolicy: 1, aiStudioAccess: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1, timezone: 1, affiliateEnabled: 1, affiliateAccessSetByAdmin: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  const conversation: any = await AiTeamConversation.findOne({ _id: req.params.id, userId: new mongoose.Types.ObjectId(userId) })
  if (!conversation) return res.status(404).json({ error: "manager_conversation_not_found" })
  if (conversation.collabId && !isAiTeamChatScopeId(conversation.collabId)) return res.status(403).json({ error: "manager_chat_scope_invalid" })
  if (!scopeAvailableForUser(conversation.collabId, user)) return res.status(403).json({ error: "manager_chat_scope_unavailable" })
  if (conversation.collabId && requestedInboxOperation && !aiTeamChatScopeAllowsInboxOperation(conversation.collabId, requestedInboxOperation)) {
    return res.status(403).json({ error: "manager_chat_scope_action_forbidden" })
  }
  if (await replayManagerRequest({ res, userId, conversationId: String(conversation._id), requestId, user })) return
  let selectedInboxSubject = ""
  let selectedInboxDraftPurpose: "followup" | "opened_noreply" | undefined
  if (requestedInboxOperation) {
    const inboxThread: any = await Conversation.findOne({ _id: requestedInboxConversationId, userId: new mongoose.Types.ObjectId(userId), talentManagerPrivate: { $ne: true } }).select({ subject: 1 }).lean()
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
  let selectedInboxConversationId = requestedInboxConversationId
    || (mongoose.isValidObjectId(previousInboxClarification) ? previousInboxClarification : "")
  let execution: any
  try {
    const runtimeIdentity = getRuntimeIdentity()
    execution = await AiTeamExecution.create({
    _id: executionId, traceId, userId: new mongoose.Types.ObjectId(userId), conversationId: conversation._id, clientRequestId: requestId,
      trigger: "chat", status: "running", promptVersion: `responses-${runtimeIdentity.architectureVersion}`,
      runtimeId: runtimeIdentity.runtimeId, runtimeCommitSha: runtimeIdentity.commitSha, architectureVersion: runtimeIdentity.architectureVersion,
      // The full request belongs to the conversation record, not the admin
      // execution summary. Keep trace/admin storage free of duplicated user text.
      requestSummary: "Authenticated Hub conversation request.", planSnapshot: String(user.plan || "free"), startedAt: now,
    })
  } catch (error: any) {
    if (error?.code === 11000 && await replayManagerRequest({ res, userId, conversationId: String(conversation._id), requestId, user })) return
    throw error
  }
  recordAiTeamExecutionTrace(execution, { component: "controller", stage: "request_received", status: "started" })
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
  let workflowSourceInboxConversationId: string | null = null
  const workflowSourceMessageId = conversation.origin?.sourceType === "inbox_email" ? String(conversation.origin?.sourceId || "") : ""
  const eligibleInboxSince = settings?.maxInboxDataEligibleSince ? new Date(settings.maxInboxDataEligibleSince) : null
  if (!selectedInboxConversationId && mongoose.isValidObjectId(workflowSourceMessageId)
    && eligibleInboxSince && Number.isFinite(eligibleInboxSince.getTime())) {
    const source: any = await Message.findOne({
      _id: new mongoose.Types.ObjectId(workflowSourceMessageId),
      userId: new mongoose.Types.ObjectId(userId),
      direction: "inbound",
      createdAt: { $gte: eligibleInboxSince },
    }).select({ conversationId: 1 }).lean()
    if (source?.conversationId && await Conversation.exists({ _id: source.conversationId, userId: new mongoose.Types.ObjectId(userId), talentManagerPrivate: { $ne: true } })) {
      workflowSourceInboxConversationId = String(source.conversationId)
    }
  }
  const managerContext: any = {
    selectedBrandId: requestedBrandId || null, selectedBrandIds, selectedTemplateId: requestedTemplateId || null,
    operationalState: conversation.activeWorkflow?.operationalState?.toObject?.() || conversation.activeWorkflow?.operationalState || null,
    selectedBrandContactEmails, selectedBrandBatchRecipients, selectedInboxConversationId: selectedInboxConversationId || workflowSourceInboxConversationId,
    selectedInboxOperation: requestedInboxOperation || null, selectedInboxRequestPrompt: requestedInboxPrompt || undefined,
    selectedInboxCategoryName: requestedInboxCategoryName || undefined, selectedInboxDraftPurpose,
    collabId: conversation.collabId || null,
  }
  const workflowBeforeExecution: any = conversation.activeWorkflow?.toObject?.() || conversation.activeWorkflow || null
  const managerStartedAt = Date.now()
  recordAiTeamExecutionTrace(execution, { component: "controller", stage: "manager_execution", status: "started" })
  try {
    result = await executeCreatorManagerRequest({ user, conversation, prompt: executionPrompt, settings, execution, context: managerContext })
    recordAiTeamExecutionTrace(execution, { component: "controller", stage: "manager_execution", status: execution.status === "partial" ? "partial" : execution.status === "failed" ? "failed" : "succeeded", durationMs: Date.now() - managerStartedAt, disposition: execution.workflowStatus || execution.status })
  } catch (error: any) {
    const deliveryRecorded = (execution.steps || []).some((step: any) =>
      ["send_brand_email", "send_brand_email_batch", "send_brand_email_multi_brand_batch"].includes(String(step.toolName || ""))
      && step.status === "succeeded",
    )
    execution.status = deliveryRecorded ? "partial" : "failed"
    execution.errorCode = String(error?.code || "ai_execution_failed").slice(0, 100)
    execution.failureDetails = sanitizeAiHubException(error) || null
    execution.failureStage ||= "manager_execution"
    execution.resultSummary = deliveryRecorded
      ? "Execution ended after the outreach service recorded successful delivery; final response or conversation-state persistence failed."
      : "Execution ended unexpectedly before a successful external email delivery was recorded."
    execution.completedAt = new Date()
    execution.durationMs = Date.now() - now.getTime()
    const failureDetails = sanitizeAiHubException(error)
    recordAiTeamExecutionTrace(execution, { component: "controller", stage: execution.failureStage || "manager_execution", status: execution.status === "partial" ? "partial" : "failed", durationMs: Date.now() - managerStartedAt, error: { component: "controller", stage: execution.failureStage || "manager_execution", ...failureDetails } })
    await execution.save()
    // Keep the original failure diagnosable without logging its free-form
    // message, which can contain user content, addresses, or provider data.
    console.error(JSON.stringify({
      event: "ai_hub_execution_failed",
      traceId: String(execution.traceId || execution._id || ""),
      executionId: String(execution._id || ""),
      conversationId: String(conversation._id || ""),
      taskId: String(execution.workflowTaskId || conversation?.activeWorkflow?.taskId || "") || null,
      runtimeId: execution.runtimeId || getRuntimeIdentity().runtimeId,
      commitSha: execution.runtimeCommitSha || getRuntimeIdentity().commitSha,
      architectureVersion: execution.architectureVersion || getRuntimeIdentity().architectureVersion,
      failureStage: execution.failureStage,
      errorCode: execution.errorCode,
      failureDetails: execution.failureDetails,
      errorType: String(error?.name || "Error").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 80),
    }))
    const deliveryFollowup = execution.responseLanguage === "pt"
      ? "O serviço registrou a entrega do e-mail, mas não consegui finalizar o registro da conversa. Não repita o envio."
      : "The outreach service recorded the email delivery, but I could not finish saving the conversation. Please do not repeat the send."
    result = { text: deliveryRecorded ? deliveryFollowup : safeUserMessage(error, executionPrompt), execution, credits: null, errorCode: error?.code || "ai_execution_failed" }
  }
  if (execution.workflowTaskDecision === "continue_current"
    && workflowBeforeExecution?.domain === "brand_outreach"
    && ["active", "awaiting_input", "awaiting_confirmation"].includes(String(workflowBeforeExecution.status))
    && workflowBeforeExecution.pendingActionId) {
    const pendingBrandAction: any = (conversation.pendingActions || []).find((item: any) =>
      String(item.actionId || "") === String(workflowBeforeExecution.pendingActionId)
      && item.type === "brand_email_batch_send"
      && item.status === "pending"
      && Number(new Date(item.expiresAt || 0)) > Date.now(),
    )
    const note = String(executionPrompt || "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, 1200)
    if (pendingBrandAction && note && !(pendingBrandAction.brandSendUserNotes || []).includes(note)) {
      pendingBrandAction.brandSendUserNotes = [...(pendingBrandAction.brandSendUserNotes || []), note].slice(-8)
    }
  }
  if (Array.isArray(managerContext.platformKnowledgeSources) && managerContext.platformKnowledgeSources.length) {
    result.metadata = {
      ...(result.metadata && typeof result.metadata === "object" ? result.metadata : { kind: "platform_knowledge" }),
      platformKnowledgeSources: managerContext.platformKnowledgeSources,
    }
  }
  const previousWorkflow: any = conversation.activeWorkflow?.toObject?.() || conversation.activeWorkflow || null
  // The model's conversational response is not the operational receipt. Use
  // registered tool/workflow results to decide whether this routed task is
  // done; an empty or explanatory reply cannot close an unexecuted domain task.
  const actionForLifecycle = String(execution.routedAction || execution.intent || "")
  const lifecycleMetadata = result.metadata && typeof result.metadata === "object" ? result.metadata : null
  const registeredWorkflowId = String(lifecycleMetadata?.workflowId || getAiTeamWorkflowForManagerAction(actionForLifecycle)?.id || "")
  const executionSteps = Array.isArray(execution.steps) ? execution.steps.map((step: any) => step?.toObject?.() || step) : []
  const registeredOutcome = registeredWorkflowId
    ? resolveAiTeamRegisteredOutcome({ workflowId: registeredWorkflowId, operation: lifecycleMetadata?.operation, executionStatus: execution.status, metadata: lifecycleMetadata, steps: executionSteps })
    : null
  const structuredDisposition = registeredOutcome?.disposition || classifyAiTeamDomainOutcome({
    action: actionForLifecycle,
    executionStatus: execution.status,
    metadata: lifecycleMetadata,
    steps: executionSteps,
  })
  if (registeredWorkflowId && registeredOutcome) {
    const checklist = buildAiTeamRegisteredChecklist({
      workflowId: registeredWorkflowId,
      disposition: registeredOutcome.disposition,
      steps: executionSteps.map((step: any) => ({ tool: String(step.toolName || ""), disposition: step.status === "succeeded" ? "continue" : step.status })),
    })
    result.metadata = {
      ...(lifecycleMetadata || {}),
      workflowId: registeredWorkflowId,
      workflowDomain: getAiTeamWorkflowDefinition(registeredWorkflowId).domain,
      workflowDisposition: structuredDisposition,
      workflowChecklist: checklist,
    }
    if ((registeredOutcome.disposition === "failed" || registeredOutcome.disposition === "blocked") && execution.status === "succeeded") {
      execution.status = registeredOutcome.disposition
      execution.errorCode = registeredOutcome.errorCode || "workflow_completion_evidence_missing"
      result.errorCode = execution.errorCode
      result.text = presentHubOperationalFallback({ responseLanguage: execution.responseLanguage || (managerRequestLanguage(executionPrompt) === "Portuguese" ? "pt" : "en"), disposition: "failed", errorCode: execution.errorCode })
      await execution.save()
    }
  }
  if (result.metadata && typeof result.metadata === "object") {
    if (!result.metadata.workflowDisposition) result.metadata.workflowDisposition = structuredDisposition
  } else if (structuredDisposition === "awaiting_input") {
    result.metadata = {
      kind: "manager_action_clarification",
      workflowDisposition: "awaiting_input",
      workflowStage: "details",
      workflowDomain: String(
        execution.workflowTaskDecision === "start_new" || execution.workflowTaskDecision === "none"
          ? ""
          : previousWorkflow?.domain || "account",
      ).slice(0, 60) || "account",
    }
    result.text = presentHubOperationalFallback({ responseLanguage: execution.responseLanguage || (managerRequestLanguage(executionPrompt) === "Portuguese" ? "pt" : "en"), disposition: "awaiting_input" })
  } else if (structuredDisposition === "active") {
    result.metadata = { kind: "manager_workflow_active", workflowDisposition: "active", workflowStage: "execution" }
  }
  if (structuredDisposition === "awaiting_input" && result.metadata?.kind === "manager_action_clarification" && !String(result.text || "").trim()) {
    // The Hub normally turns the handler's structured missing-field receipt
    // into a focused natural question. Keep a deterministic field-specific
    // fallback only if the model/adapter produced no user-facing text.
    result.text = presentHubClarification({
      responseLanguage: execution.responseLanguage || (managerRequestLanguage(executionPrompt) === "Portuguese" ? "pt" : "en"),
      field: String(result.metadata.field || result.metadata.operation || ""),
    })
  }
  if (!String(result.text || "").trim()) {
    const fallbackDisposition = structuredDisposition === "awaiting_input" || structuredDisposition === "active"
      || structuredDisposition === "failed" || structuredDisposition === "blocked"
      ? structuredDisposition : "completed"
    result.text = presentHubOperationalFallback({
      responseLanguage: execution.responseLanguage || (managerRequestLanguage(executionPrompt) === "Portuguese" ? "pt" : "en"),
      disposition: fallbackDisposition,
      errorCode: execution.errorCode || result.errorCode || null,
    })
  }
  // Evaluate generated deliverables only, after their workflow receipt exists.
  // Ordinary conversation and read-only tool answers need no second model call.
  const meta: any = result.metadata && typeof result.metadata === "object" ? result.metadata : {}
  const deliverables: Array<{ key: string; kind: string; language: string; content: string }> = []
  if (typeof meta.bio === "string" && meta.bio.trim()) deliverables.push({ key: "profile.bio", kind: "bio", language: String(meta.contentLanguage || ""), content: meta.bio })
  if (typeof meta.body === "string" && meta.body.trim()) deliverables.push({ key: "pitch.body", kind: "pitch", language: String(meta.contentLanguage || ""), content: meta.body })
  if (typeof meta.subject === "string" && meta.subject.trim()) deliverables.push({ key: "pitch.subject", kind: "pitch_subject", language: String(meta.contentLanguage || ""), content: meta.subject })
  const template = meta.pendingAction?.template
  if (template && typeof template === "object") {
    if (typeof template.title === "string" && template.title.trim()) deliverables.push({ key: "template.title", kind: "template_title", language: String(meta.contentLanguage || ""), content: template.title })
    if (typeof template.body === "string" && template.body.trim()) deliverables.push({ key: "template.body", kind: "template", language: String(meta.contentLanguage || ""), content: template.body })
  }
  if (deliverables.length) {
    try {
      const evaluation = await evaluateManagerResponsesAnswer({
        user,
        prompt: executionPrompt,
        candidate: String(result.text || ""),
        disposition: structuredDisposition,
      responseLanguage: execution.responseLanguage || undefined,
        evidence: executionSteps.map((step: any) => ({
          tool: String(step.toolName || step.agentName || step.agentId || "operation").slice(0, 80),
          status: String(step.status || "unknown").slice(0, 30),
          summary: String(step.outputSummary || step.promptSummary || "").slice(0, 400),
        })),
        deliverables,
        onModelCall: (event) => {
          const { callIndex, cachedInputTokens, cacheWriteTokens, estimatedCostUsd } = recordControllerModelCall(execution, event, "deliverable_evaluator")
          execution.steps.push({
            agentId: "hub-response-evaluator", agentName: "Hub Response Evaluator", kind: "specialist",
            status: event.status === "failed" ? "failed" : "succeeded", model: event.model,
            promptSummary: "Check the Hub response and generated deliverables against structured execution evidence.",
            outputSummary: event.status === "failed" ? `Response evaluation failed (${event.errorCode || "request_failed"}).` : "Response and deliverable evaluation completed.",
            durationMs: Math.max(0, Number(event.durationMs) || 0), inputTokens: event.inputTokens, outputTokens: event.outputTokens,
            creditsCharged: 0, estimatedCostUsd,
          })
        },
      })
      result.text = evaluation.text
      if (evaluation.deliverables?.length) {
        const reviewed = new Map(evaluation.deliverables.map((item) => [item.key, item]))
        const bio = reviewed.get("profile.bio")
        if (bio && meta.kind === "profile_bio_draft") meta.bio = bio.content
        const pitchBody = reviewed.get("pitch.body")
        const pitchSubject = reviewed.get("pitch.subject")
        if (meta.kind === "email_draft_created" && (pitchBody || pitchSubject)) {
          const update: Record<string, unknown> = {}
          if (pitchBody) { meta.body = pitchBody.content; update.html = normalizeEmailDraftHtml(pitchBody.content, 2_400) }
          if (pitchSubject) { meta.subject = pitchSubject.content; update.subject = pitchSubject.content.slice(0, 998) }
          if (Object.keys(update).length && mongoose.isValidObjectId(String(meta.draftId || ""))) {
            await EmailDraft.updateOne({ _id: meta.draftId, userId, kind: "brand" }, { $set: update })
          }
        }
        const templateAction = meta.pendingAction
        const template = templateAction?.template
        if (template && templateAction?.actionId) {
          const title = reviewed.get("template.title")
          const body = reviewed.get("template.body")
          const pending = (conversation.pendingActions || []).find((item: any) => String(item.actionId || "") === String(templateAction.actionId) && item.type === "template_change" && item.status === "pending")
          if (pending) {
            if (title) { template.title = title.content; pending.templateTitle = title.content }
          if (body) {
            const safeBody = sanitizeManagerEmailHtml(body.content)
            template.body = safeBody
            pending.templateBody = safeBody
          }
            template.bodyPreview = typeof template.body === "string" ? template.body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 280) : ""
            await conversation.save()
          }
        }
        meta.evaluatedDeliverables = evaluation.deliverables
        result.metadata = meta
      }
      execution.creditsCharged = Number(execution.creditsCharged || 0) + evaluation.creditsCharged
      result.credits = evaluation.credits || result.credits
    } catch (error: any) {
      // Keep the already validated operation response. A failed reviewer may
      // not change workflow status or trigger another operation.
      const details = sanitizeAiHubException(error)
      recordAiTeamExecutionTrace(execution, { component: "evaluator", stage: "deliverable_review", status: "failed", error: { component: "evaluator", stage: "deliverable_review", ...details } })
      console.warn("[ai-team] Hub response evaluation unavailable", String(error?.code || error?.message || "evaluator_failed").slice(0, 100))
    }
    if (meta.kind === "creator_pitch_draft") {
      result.text = appendHubDeliverables(String(result.text || ""), [
        ...(typeof meta.subject === "string" && meta.subject.trim() ? [{ label: "Subject", content: meta.subject.trim() }] : []),
        ...(typeof meta.body === "string" && meta.body.trim() ? [{ label: "Pitch", content: meta.body.trim() }] : []),
      ])
    }
  }
  // A plain-text cancellation must also revoke the matching live action; a
  // cancelled workflow must never leave an old send/confirmation button valid.
  if (isAiTeamWorkflowCancellation(executionPrompt) && previousWorkflow?.pendingActionId) {
    const pending = (conversation.pendingActions || []).find((item: any) =>
      String(item.actionId || "") === String(previousWorkflow.pendingActionId)
      && item.status === "pending",
    )
    if (pending) {
      pending.status = "cancelled"
      pending.completedAt = new Date()
    }
    previousWorkflow.pendingActionId = null
  }
  const workflowTransition = transitionAiTeamWorkflow({
    current: previousWorkflow,
    prompt: executionPrompt,
    action: execution.routedAction || execution.intent,
    executionStatus: String(execution.status || "failed"),
    executionId: execution._id,
    errorCode: execution.errorCode || result.errorCode || null,
    metadata: result.metadata,
    // A category mention can be part of the goal for an already-running
    // outreach task. Do not let this legacy heuristic override the Hub's
    // continue_current decision for that task.
    isNewTaskPivot: execution.workflowTaskDecision === "start_new" || execution.workflowTaskDecision === "none"
      || (previousWorkflow?.domain !== "brand_outreach" && isNewBrandCategoryLookup(executionPrompt)),
  })
  const workflowPendingActionId = String(result.metadata?.pendingActionId || result.metadata?.pendingAction?.actionId || workflowTransition.workflow.pendingActionId || "")
  const workflowPendingAction: any = workflowPendingActionId
    ? (conversation.pendingActions || []).find((item: any) => String(item.actionId || "") === workflowPendingActionId) || null
    : null
  if (workflowPendingAction && !workflowPendingAction.workflowTaskId) {
    workflowPendingAction.workflowTaskId = workflowTransition.workflow.taskId
  }
  workflowTransition.workflow.operationalState = mergeAiTeamTaskOperationalState(
    workflowTransition.workflow.operationalState || (previousWorkflow?.taskId === workflowTransition.workflow.taskId ? previousWorkflow?.operationalState : null),
    {
      taskId: workflowTransition.workflow.taskId,
      action: execution.routedAction || execution.intent,
      objective: workflowTransition.workflow.objective,
      metadata: result.metadata,
      pendingAction: workflowPendingAction,
    },
  ) as any
  const operationalState: any = workflowTransition.workflow.operationalState || {}
  // Keep workflow status and its operational stage aligned. A partial tool
  // result may carry a completed-looking interaction payload, but it must not
  // persist a terminal stage while the task itself is still active.
  if (workflowTransition.workflow.status === "completed") {
    operationalState.stage = "completed"
  } else if (operationalState.stage === "completed") {
    operationalState.stage = workflowTransition.workflow.status === "awaiting_confirmation"
      ? "confirmation"
      : workflowTransition.workflow.status === "awaiting_input"
        ? workflowTransition.workflow.interactionKind === "brand_send_contact_picker" ? "recipient_selection" : "details"
        : "execution"
  }
  const workflowTasks: any[] = Array.isArray(conversation.workflowTasks)
    ? conversation.workflowTasks.map((item: any) => item?.toObject?.() || item)
    : []
  if (previousWorkflow?.taskId && previousWorkflow.taskId !== workflowTransition.workflow.taskId
    && ["active", "awaiting_input", "awaiting_confirmation"].includes(String(previousWorkflow.status))) {
    workflowTasks.push({ ...previousWorkflow, status: "paused", resumeRequested: false, updatedAt: new Date() })
  }
  const currentTaskIndex = workflowTasks.findIndex((item: any) => String(item.taskId || "") === workflowTransition.workflow.taskId)
  if (currentTaskIndex >= 0) workflowTasks[currentTaskIndex] = workflowTransition.workflow
  else workflowTasks.push(workflowTransition.workflow)
  conversation.workflowTasks = workflowTasks
    .sort((a: any, b: any) => new Date(a?.updatedAt || 0).getTime() - new Date(b?.updatedAt || 0).getTime())
    .slice(-8) as any
  const managerHubTaskMemory = conversation.hubTaskMemory?.toObject?.() || conversation.hubTaskMemory || null
  workflowTransition.workflow.checkpoint = buildAiTeamTaskCheckpoint(
    workflowTransition.workflow,
    managerHubTaskMemory,
    previousWorkflow?.checkpoint || null,
    new Date(),
    Array.isArray(result.metadata?.taskDecisionUpdates) ? result.metadata.taskDecisionUpdates.map((key: any) => String(key)) : [],
  )
  // workflowTasks is also the durable source for paused/resumable tasks, so
  // save the same canonical checkpoint there instead of only on activeWorkflow.
  const checkpointTaskIndex = conversation.workflowTasks.findIndex(
    (item: any) => String(item?.taskId || "") === String(workflowTransition.workflow.taskId),
  )
  if (checkpointTaskIndex >= 0) {
    conversation.workflowTasks[checkpointTaskIndex] = workflowTransition.workflow as any
  }
  conversation.activeWorkflow = workflowTransition.workflow as any
  // Keep the old field populated for older reads, but the per-task checkpoint
  // on activeWorkflow is canonical and task-id scoped.
  conversation.hubTaskMemory = aiTeamWorkflowMemory(workflowTransition.workflow, managerHubTaskMemory) as any
  execution.workflowTaskId = workflowTransition.workflow.taskId
  execution.modelCalls = (execution.modelCalls || []).map((call: any) => ({ ...call, taskId: workflowTransition.workflow.taskId })).slice(-16)
  execution.capabilityEvents = (execution.capabilityEvents || []).map((event: any) => ({ ...event, taskId: workflowTransition.workflow.taskId })).slice(-32)
  execution.workflowStatus = workflowTransition.workflow.status
  execution.workflowTransition = workflowTransition.transition
  execution.workflowInteractionKind = workflowTransition.workflow.interactionKind || null
  execution.workflowInteractionField = typeof result.metadata?.field === "string"
    ? result.metadata.field.slice(0, 80)
    : null
  const runtimeIdentity = getRuntimeIdentity()
  console.info(JSON.stringify({
    event: "ai_hub_execution_completed", executionId: String(execution._id || ""), conversationId: String(conversation._id || ""),
    traceId: String(execution.traceId || execution._id || ""),
    taskId: workflowTransition.workflow.taskId, runtimeId: execution.runtimeId || runtimeIdentity.runtimeId,
    commitSha: execution.runtimeCommitSha || runtimeIdentity.commitSha, architectureVersion: execution.architectureVersion || runtimeIdentity.architectureVersion,
    status: execution.status, disposition: workflowTransition.workflow.status, apiCallCount: (execution.modelCalls || []).length,
    inputTokens: Number(execution.inputTokens || 0), outputTokens: Number(execution.outputTokens || 0),
    capabilityNames: [...new Set((execution.capabilityEvents || []).map((event: any) => String(event.capability || "")))].filter(Boolean),
    evidenceToolNames: [...new Set((execution.steps || []).filter((step: any) => step?.status === "succeeded").map((step: any) => String(step.toolName || "")))].filter(Boolean),
  }))
  recordAiTeamExecutionTrace(execution, { component: "persistence", stage: "execution_document", status: "started" })
  await execution.save()
  recordAiTeamExecutionTrace(execution, { component: "persistence", stage: "execution_document", status: "succeeded" })
  const workflowMessageMetadata = result.metadata && typeof result.metadata === "object"
    ? { ...result.metadata, workflowTaskId: workflowTransition.workflow.taskId }
    : { workflowTaskId: workflowTransition.workflow.taskId }
  conversation.messages.push({
    role: "assistant", content: String(result.text || ""), executionId: execution._id,
    metadata: workflowMessageMetadata,
    model: execution.model || null, inputTokens: execution.inputTokens || 0, outputTokens: execution.outputTokens || 0,
    creditsCharged: execution.creditsCharged || 0, estimatedCostUsd: execution.estimatedCostUsd ?? null, createdAt: new Date(),
  })
  conversation.unreadCount = 0
  const summarizedThrough = Math.max(0, Number(conversation.conversationSummaryThroughMessageCount || 0))
  const summaryTarget = Math.max(0, conversation.messages.length - 6)
  if (summaryTarget - summarizedThrough >= 8) {
    try {
      const summaryResult = await summarizeManagerConversation({
        user,
        previousSummary: String(conversation.conversationSummary || ""),
        messages: conversation.messages.slice(summarizedThrough, summaryTarget)
          .filter((item: any) => ["user", "assistant"].includes(String(item.role || "")))
          .map((item: any) => ({
            role: item.role,
            content: String(item.content || "").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email redacted]").slice(0, 1800),
          })),
        onModelCall: (event) => {
          const { callIndex, cachedInputTokens, cacheWriteTokens, estimatedCostUsd } = recordControllerModelCall(execution, event, "conversation_summary")
        },
      })
      conversation.conversationSummary = summaryResult.summary
      conversation.conversationSummaryThroughMessageCount = summaryTarget
      execution.creditsCharged = Number(execution.creditsCharged || 0) + summaryResult.creditsCharged
      await execution.save()
    } catch (error: any) {
      const details = sanitizeAiHubException(error)
      recordAiTeamExecutionTrace(execution, { component: "context_engine", stage: "conversation_summary", status: "failed", error: { component: "context_engine", stage: "conversation_summary", ...details } })
      console.warn("[ai-team] Hub conversation summary unavailable", String(error?.code || error?.message || "summary_failed").slice(0, 100))
    }
  }
  try {
    await conversation.save()
    recordAiTeamExecutionTrace(execution, { component: "persistence", stage: "conversation_document", status: "succeeded" })
    await execution.save()
  } catch (error: any) {
    const details = sanitizeAiHubException(error)
    recordAiTeamExecutionTrace(execution, { component: "persistence", stage: "conversation_document", status: "failed", error: { component: "persistence", stage: "conversation_document", ...details } })
    await execution.save().catch(() => undefined)
    throw error
  }
  // This endpoint returns the assistant response directly to the active chat.
  // Sending a push here would notify the same user about a reply they just requested.
  return res.json({
    conversationId: String(conversation._id),
    message: serializeMessage(conversation.messages[conversation.messages.length - 1], execution),
    execution: serializeExecution(execution),
    credits: result.credits || null,
    errorCode: result.errorCode || null,
  })
}

export async function getCreatorAiLearningConsent(req: Request, res: Response) {
  const user: any = await User.findById(uid(req)).select({ ...CREATOR_SCOPE_ACCESS_PROJECTION, aiLearningConsent: 1 }).lean()
  if (!user) return res.status(404).json({ error: "user_not_found" })
  const canAccessDraft = canAccessCreatorCollabScope(user, "specialist:pitch-writer", isActiveMaxInboxPlan(user))
  const consent = user.aiLearningConsent || {}
  return res.json({
    version: LEARNING_CONSENT_VERSION,
    canAccessDraft,
    pilotParticipation: user.aiStudioAccess?.pitchWriterPilot === true,
    personalization: { authorized: consent.personalization?.authorized === true && consent.personalization?.version === LEARNING_CONSENT_VERSION, version: consent.personalization?.version || null, grantedAt: consent.personalization?.grantedAt || null, revokedAt: consent.personalization?.revokedAt || null },
    sharedLearning: { authorized: consent.sharedLearning?.authorized === true && consent.sharedLearning?.version === LEARNING_CONSENT_VERSION, version: consent.sharedLearning?.version || null, grantedAt: consent.sharedLearning?.grantedAt || null, revokedAt: consent.sharedLearning?.revokedAt || null },
  })
}

export async function updateCreatorAiLearningConsent(req: Request, res: Response) {
  const body = req.body || {}
  if ((body.personalizationAuthorized !== undefined && typeof body.personalizationAuthorized !== "boolean") || (body.sharedLearningAuthorized !== undefined && typeof body.sharedLearningAuthorized !== "boolean")) return res.status(400).json({ error: "learning_consent_invalid" })
  if (body.personalizationAuthorized === undefined && body.sharedLearningAuthorized === undefined) return res.status(400).json({ error: "learning_consent_missing" })
  const user: any = await User.findById(uid(req))
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (!canAccessCreatorCollabScope(user, "specialist:pitch-writer", isActiveMaxInboxPlan(user))) return res.status(403).json({ error: "draft_access_required" })
  if (body.sharedLearningAuthorized === true && user.aiStudioAccess?.pitchWriterPilot !== true) return res.status(403).json({ error: "learning_pilot_participation_required" })
  const now = new Date()
  const consent: any = user.aiLearningConsent || {}
  for (const [key, requested] of [["personalization", body.personalizationAuthorized], ["sharedLearning", body.sharedLearningAuthorized]] as const) {
    if (requested === undefined) continue
    const current: any = consent[key] || {}
    consent[key] = { authorized: requested, version: LEARNING_CONSENT_VERSION, grantedAt: requested ? current.grantedAt || now : current.grantedAt || null, revokedAt: requested ? null : now }
  }
  user.aiLearningConsent = consent
  await user.save()
  if (body.sharedLearningAuthorized === false) {
    const creatorId = user._id
    await AiLearningExample.deleteMany({ sourceCreatorId: creatorId })
    const sharedFeedback: any[] = await AiLearningFeedback.find({ creatorId, agentId: "pitch-writer", active: true })
    for (const feedback of sharedFeedback) {
      feedback.history = [...(feedback.history || []).slice(-49), { action: "shared_learning_consent_revoked", at: now }]
      feedback.active = false
      await feedback.save()
    }
  }
  return getCreatorAiLearningConsent(req, res)
}

export async function submitCreatorManagerExecutionFeedback(req: Request, res: Response) {
  const userId = uid(req)
  const executionId = String(req.params.executionId || "")
  const outcome = req.body?.outcome
  if (!mongoose.isValidObjectId(executionId)) return res.status(400).json({ error: "ai_execution_id_invalid" })
  const remove = req.body?.action === "remove"
  if (!remove && !["helpful", "needs_improvement"].includes(outcome)) return res.status(400).json({ error: "ai_execution_feedback_invalid" })
  const execution: any = await AiTeamExecution.findOne({ _id: new mongoose.Types.ObjectId(executionId), trigger: "chat", status: { $ne: "running" } })
  if (!execution) return res.status(404).json({ error: "ai_execution_not_found" })
  const evaluatorId = new mongoose.Types.ObjectId(userId)
  const creatorId = new mongoose.Types.ObjectId(String(execution.userId))
  let evaluatorRole: "creator" | "talent_manager" | "admin" = "creator"
  if (String(execution.userId) !== userId) {
    const evaluator: any = await User.findById(userId).select({ role: 1 }).lean()
    if (evaluator?.role === "Adm") evaluatorRole = "admin"
    else {
      const relationship: any = await TalentRelationship.findOne({ creatorUserId: creatorId, managerUserId: evaluatorId, status: "active" }).select({ _id: 1 }).lean()
      if (!relationship) return res.status(404).json({ error: "ai_execution_not_found" })
      evaluatorRole = "talent_manager"
    }
  }
  const existing: any = await AiLearningFeedback.findOne({ executionId: execution._id, evaluatorId })
  if (remove) {
    if (!existing) return res.status(404).json({ error: "ai_execution_feedback_not_found" })
    existing.history = [...(existing.history || []).slice(-49), { outcome: existing.outcome, kind: existing.kind, active: existing.active, at: new Date(), action: "remove" }]
    existing.active = false
    await existing.save()
    if (String(execution.userId) === userId) { execution.userOutcome = null; execution.userOutcomeAt = null; await execution.save() }
    return res.json({ executionId, removed: true })
  }
  const hasPitchStep = (execution.steps || []).some((step: any) => canonicalAiAgentId(String(step.agentId)) === "pitch-writer")
  const succeededPitch = (execution.steps || []).some((step: any) => canonicalAiAgentId(String(step.agentId)) === "pitch-writer" && step.status === "succeeded")
  let pitchMessage: any = null
  if (execution.conversationId) {
    const conversation: any = await AiTeamConversation.findOne({ _id: execution.conversationId, userId: creatorId }).select({ messages: 1 }).lean()
    pitchMessage = (conversation?.messages || []).find((message: any) => String(message.executionId || "") === executionId && message.role === "assistant") || null
  }
  const content = String(pitchMessage?.content || "").trim()
  const failed = ["failed", "blocked", "skipped"].includes(String(execution.status)) || Boolean(execution.errorCode)
  const kind = classifyPitchFeedback({ succeededPitch, responseText: content, failed })
  const settings: any = await learningSettings("pitch-writer")
  const weight = learningFeedbackWeight(evaluatorRole, settings)
  if (evaluatorRole === "creator") { execution.userOutcome = outcome; execution.userOutcomeAt = new Date(); await execution.save() }
  if (hasPitchStep && settings.enabled) {
    const creator: any = await User.findById(creatorId).select({ aiStudioAccess: 1, aiLearningConsent: 1, creatorProfile: 1 }).lean()
    if (canRecordSharedLearningFeedback(creator)) await saveLearningFeedback({ executionId: execution._id, conversationId: execution.conversationId, messageId: pitchMessage?._id || null, creatorId, evaluatorId, agentId: "pitch-writer", outcome: outcome === "helpful" ? "positive" : "negative", kind, weight, evaluatorRole, pitchHash: content ? createHash("sha256").update(content).digest("hex") : null, policyVersion: settings.policyVersion, policySnapshot: { creatorWeight: settings.creatorWeight, professionalWeight: settings.professionalWeight, adminWeight: settings.adminWeight }, metadata: { model: execution.model, language: execution.responseLanguage || "", niche: creator.creatorProfile?.niche || "", objective: execution.requestSummary || "", reasoning: (execution.modelCalls || []).map((call: any) => call.reasoningEffort || call.reasoning_effort || null).filter(Boolean), contextVersion: execution.architectureVersion || "wecollably-agent-context-v1.1.0", learningVersion: "learning-v1", inputTokens: execution.inputTokens, outputTokens: execution.outputTokens, credits: execution.creditsCharged, costUsd: execution.estimatedCostUsd } })
  }
  return res.json({ executionId: String(execution._id), outcome: execution.userOutcome, updatedAt: execution.userOutcomeAt })
}

export async function getAdminAiLearningPolicy(req: Request, res: Response) {
  const agentId = String(req.params.agentId || "pitch-writer")
  if (agentId !== "global" && !LEARNING_AGENTS.includes(agentId)) return res.status(404).json({ error: "learning_agent_not_found" })
  return res.json({ policy: await learningSettings(agentId) })
}

export async function updateAdminAiLearningPolicy(req: Request, res: Response) {
  const agentId = String(req.params.agentId || "pitch-writer")
  if (agentId !== "global" && !LEARNING_AGENTS.includes(agentId)) return res.status(404).json({ error: "learning_agent_not_found" })
  const body = req.body || {}
  const current: any = await learningSettings(agentId)
  const fields = ["creatorWeight", "professionalWeight", "adminWeight", "minEvidence", "minDistinctEvaluators", "maxExamples", "maxContextTokens"] as const
  for (const field of fields) if (body[field] !== undefined && (!Number.isFinite(Number(body[field])) || Number(body[field]) < 0 || Number(body[field]) > 20)) return res.status(400).json({ error: "learning_weight_invalid", field })
  if (body.enabled !== undefined && typeof body.enabled !== "boolean") return res.status(400).json({ error: "learning_enabled_invalid" })
  const snapshot = { version: Number(current.policyVersion || 1), creatorWeight: current.creatorWeight, professionalWeight: current.professionalWeight, adminWeight: current.adminWeight, enabled: current.enabled, changedBy: uid(req), changedAt: new Date() }
  const set: any = { updatedBy: new mongoose.Types.ObjectId(uid(req)), policyVersion: Number(current.policyVersion || 1) + 1, policyHistory: [...(current.policyHistory || []).slice(-49), snapshot] }
  const overrides: any = { ...(current.overrides || {}) }
  for (const field of fields) if (body[field] !== undefined) {
    const value = Number(body[field])
    if (!Number.isInteger(value) || value < 0 || value > (field === "maxContextTokens" ? 600 : field.includes("Weight") ? 20 : 100)) return res.status(400).json({ error: "learning_policy_value_invalid", field })
    if (agentId === "global") set[field] = value; else overrides[field] = value
  }
  if (agentId !== "global") set.overrides = overrides
  if (agentId !== "global") set.enabled = body.enabled === undefined ? current.enabled === true : agentId === "pitch-writer" && body.enabled
  const policy = await AiLearningSettings.findOneAndUpdate({ agentId }, { $set: set, $setOnInsert: { agentId } }, { upsert: true, new: true, runValidators: true }).lean()
  return res.json({ policy })
}

function serializeExecution(row: any, user?: any, includeTrace = false) {
  return {
    id: String(row._id), userId: String(row.userId), userName: [user?.firstName, user?.lastName].filter(Boolean).join(" ") || user?.name || "Creator",
    userEmail: user?.email || "", plan: row.planSnapshot, conversationId: row.conversationId ? String(row.conversationId) : null,
    automationId: row.automationId || null, assignmentId: row.assignmentId ? String(row.assignmentId) : null, trigger: row.trigger, status: row.status, intent: row.intent,
    routedAction: row.routedAction || null, routeConfidence: row.routeConfidence || null,
    routeOverrides: Array.isArray(row.routeOverrides) ? row.routeOverrides : [],
    promptVersion: row.promptVersion || null,
    workflowTaskId: row.workflowTaskId || null, workflowTaskDecision: row.workflowTaskDecision || null,
    workflowInteractionKind: row.workflowInteractionKind || null,
    workflowInteractionField: row.workflowInteractionField || null,
    workflowStatus: row.workflowStatus || null, workflowTransition: row.workflowTransition || null,
    recoveryAttempts: Number(row.recoveryAttempts || 0), failureStage: row.failureStage || null,
    userOutcome: row.userOutcome || null,
    requestSummary: row.traceId ? row.requestSummary : "Execution predates sanitized trace summaries; request details are unavailable.",
    resultSummary: safeAdminExecutionOutcomeSummary(String(row.status || "unknown"), row.workflowStatus || null), errorCode: row.errorCode || null,
    model: row.model || null, inputTokens: Number(row.inputTokens || 0), outputTokens: Number(row.outputTokens || 0),
    traceId: row.traceId || null,
    runtimeId: row.runtimeId || null, runtimeCommitSha: row.runtimeCommitSha || null, architectureVersion: row.architectureVersion || null,
    modelCallCount: Number(row.modelCallCount || row.modelCalls?.length || 0),
    modelCallSummaries: (Array.isArray(row.modelCalls) ? row.modelCalls : []).slice(-8).map((call: any) => ({
      stage: String(call.stage || "model_call").slice(0, 80), model: String(call.model || "").slice(0, 80),
      reasoningEffort: call.reasoningEffort ? String(call.reasoningEffort).slice(0, 20) : null, status: String(call.status || "unknown").slice(0, 20),
    })),
    cachedInputTokens: Number(row.cachedInputTokens || 0), cacheWriteTokens: Number(row.cacheWriteTokens || 0),
    cacheTelemetryCalls: Number(row.cacheTelemetryCalls || 0), cacheTelemetryComplete: Boolean(row.traceId) && Number(row.cacheTelemetryCalls || 0) >= Number(row.modelCallCount || row.modelCalls?.length || 0),
    totalTokens: Number(row.inputTokens || 0) + Number(row.outputTokens || 0), creditsCharged: Number(row.creditsCharged || 0),
    estimatedCostUsd: row.estimatedCostUsd == null ? null : Number(row.estimatedCostUsd),
    durationMs: Number(row.durationMs || 0), steps: serializeExecutionSteps(row),
    ...(includeTrace ? {
      failureDetails: row.failureDetails || null,
      modelCalls: Array.isArray(row.modelCalls) ? row.modelCalls.slice(-16) : [],
      contextMetrics: row.contextMetrics || null,
      capabilityEvents: Array.isArray(row.capabilityEvents) ? row.capabilityEvents.slice(-32) : [],
      toolDiscoveryEvents: Array.isArray(row.toolDiscoveryEvents) ? row.toolDiscoveryEvents.slice(-32) : [],
      traceEvents: Array.isArray(row.traceEvents) ? row.traceEvents.slice(-64) : [],
    } : {}),
    createdAt: new Date(row.createdAt || Date.now()).toISOString(), completedAt: row.completedAt ? new Date(row.completedAt).toISOString() : null,
  }
}

export async function getAdminAiTeamCatalog(_req: Request, res: Response) {
  const [executionCount, latestExecution] = await Promise.all([
    AiTeamExecution.countDocuments(REAL_AI_EXECUTIONS_FILTER),
    AiTeamExecution.findOne(REAL_AI_EXECUTIONS_FILTER).sort({ createdAt: -1 }).select({ createdAt: 1 }).lean(),
  ])
  const [agentUsage, toolUsage, automationUsage, workflowQueueUsage] = await Promise.all([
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
      { $sort: { createdAt: -1, _id: -1 } },
      { $group: {
        _id: "$automationId", calls: { $sum: 1 }, latestAt: { $first: "$createdAt" }, latestStatus: { $first: "$status" }, latestErrorCode: { $first: "$errorCode" },
        succeeded: { $sum: { $cond: [{ $eq: ["$status", "succeeded"] }, 1, 0] } },
        partial: { $sum: { $cond: [{ $eq: ["$status", "partial"] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
      } },
    ]),
    AiInboxWorkflowEvent.aggregate([
      { $match: { route: { $in: ["inbox-reply", "brand-opportunity", "outreach-followup"] }, status: { $in: ["queued", "processing", "failed", "scheduled"] } } },
      { $group: { _id: { route: "$route", status: "$status" }, count: { $sum: 1 } } },
    ]),
  ])
  const byAgent = new Map(agentUsage.map((row: any) => [row._id, row]))
  const byTool = new Map(toolUsage.map((row: any) => [row._id, row]))
  const byAutomation = new Map(automationUsage.map((row: any) => [row._id, row]))
  const byWorkflowQueue = new Map<string, Record<string, number>>()
  for (const row of workflowQueueUsage as any[]) {
    const route = String(row?._id?.route || "")
    const status = String(row?._id?.status || "")
    const counts = byWorkflowQueue.get(route) || {}
    counts[status] = Number(row?.count || 0)
    byWorkflowQueue.set(route, counts)
  }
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
    const inboxQueueRoutes = ["inbox-reply", "brand-opportunity", "outreach-followup"]
    const emptyQueue = { queued: 0, processing: 0, failed: 0, scheduled: 0 }
    const queueCounts = automation.id === "inbox-event-router"
      ? inboxQueueRoutes.reduce((sum, route) => {
        for (const [status, count] of Object.entries(byWorkflowQueue.get(route) || {})) sum[status] = Number(sum[status] || 0) + Number(count || 0)
        return sum
      }, { ...emptyQueue } as Record<string, number>)
      : inboxQueueRoutes.includes(automation.id) ? { ...emptyQueue, ...(byWorkflowQueue.get(automation.id) || {}) } : null
    return {
      ...automation, queueCounts: queueCounts || null, tags: AI_TEAM_AUTOMATION_TAGS[automation.id], executionCount: Number(row?.calls || 0),
      recentExecutionAt: row?.latestAt || null, recentExecutionStatus: row?.latestStatus || null, recentExecutionErrorCode: row?.latestErrorCode || null,
      succeededCount: Number(row?.succeeded || 0), partialCount: Number(row?.partial || 0), failedCount: Number(row?.failed || 0),
    }
  })
  return res.json({
    generatedAt: new Date().toISOString(),
    organization: { generalManagerId: "general-manager", managerHandoffAgentIds: AI_MANAGER_HANDOFF_AGENT_IDS, departments: AI_TEAM_DEPARTMENTS },
    workflowRegistry: { scope: "creator", workflows: listAiTeamWorkflowDefinitions(), capabilities: listAiTeamCapabilityDefinitions() },
    agents, tools, automations,
    totalConfiguredExecutions: executionCount,
    lastExecutionAt: latestExecution?.createdAt || null,
  })
}

export async function getAdminAiTeamBrandIntelligence(req: Request, res: Response) {
  try {
    const limit = Math.max(1, Math.min(100, Math.floor(Number(req.query.limit) || 5)))
    const offset = Math.max(0, Math.floor(Number(req.query.offset) || 0))
    const result = await listBrandIntelligence({ limit, offset, q: String(req.query.q || "") })
    return res.json(result)
  } catch (error: any) {
    console.error("[ai-team/admin/brand-intelligence] failed:", String(error?.code || error?.message || "unknown").slice(0, 120))
    return res.status(500).json({ error: "brand_intelligence_unavailable" })
  }
}

export async function listAdminAiTeamExecutions(req: Request, res: Response) {
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1))
  const limit = Math.min(50, Math.max(1, Math.floor(Number(req.query.limit) || 20)))
  const filter = buildAdminAiTeamExecutionFilter(req.query)
  const [rows, total] = await Promise.all([
    AiTeamExecution.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AiTeamExecution.countDocuments(filter),
  ])
  const users: any[] = await User.find({ _id: { $in: [...new Set(rows.map((row: any) => String(row.userId)))] } })
    .select({ firstName: 1, lastName: 1, name: 1, email: 1, plan: 1 }).lean()
  const userById = new Map(users.map((user: any) => [String(user._id), user]))
  return res.json({ data: rows.map((row: any) => serializeExecution(row, userById.get(String(row.userId)))), page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) })
}

export function buildAdminAiTeamExecutionFilter(query: Request["query"]) {
  const filter: any = { demoSeedId: null }
  const disjunctions: any[] = []
  const stepCriteria: any = {}
  const status = String(query.status || "")
  if (["running", "succeeded", "partial", "failed", "blocked", "skipped"].includes(status)) filter.status = status
  const intent = String(query.intent || "")
  if (intent) filter.intent = intent.slice(0, 100)
  const automationId = String(query.automationId || "")
  if (automationId) filter.automationId = automationId.slice(0, 80)
  const executionId = String(query.executionId || "").trim()
  if (executionId && mongoose.isValidObjectId(executionId)) filter._id = new mongoose.Types.ObjectId(executionId)
  const accountId = String(query.accountId || "").trim()
  if (accountId) filter.userId = mongoose.isValidObjectId(accountId) ? new mongoose.Types.ObjectId(accountId) : { $in: [] }
  const conversationId = String(query.conversationId || "").trim()
  if (conversationId && mongoose.isValidObjectId(conversationId)) filter.conversationId = new mongoose.Types.ObjectId(conversationId)
  const traceId = String(query.traceId || "").trim().slice(0, 80)
  if (traceId) filter.traceId = traceId
  const model = String(query.model || "").trim().slice(0, 80)
  if (model) disjunctions.push({ $or: [{ model }, { "modelCalls.model": model }, { "steps.model": model }] })
  const capability = String(query.capability || "").trim().slice(0, 100)
  if (capability) stepCriteria.toolName = capability
  const agentId = String(query.agentId || "")
  if (agentId) {
    const canonicalId = canonicalAiAgentId(agentId.slice(0, 80))
    const agentIds = canonicalId === "pitch-writer" ? ["pitch-writer", "plus-pitch-writer"]
      : canonicalId === "follow-up-writer" ? ["follow-up-writer", "plus-follow-up-writer"]
      : canonicalId === "general-manager" ? ["general-manager", "creator-experience-manager"]
      : [canonicalId]
    stepCriteria.agentId = { $in: agentIds }
  }
  if (Object.keys(stepCriteria).length) filter.steps = { $elemMatch: stepCriteria }
  const from = typeof query.from === "string" ? new Date(query.from) : null
  const windowStart = adminWindowStart(query.window)
  const effectiveFrom = windowStart || (from && Number.isFinite(from.getTime()) ? from : null)
  if (effectiveFrom) filter.createdAt = { $gte: effectiveFrom }
  const search = String(query.search || "").trim().slice(0, 100)
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    disjunctions.push({ $or: [{ requestSummary: regex }, { resultSummary: regex }, { intent: regex }, { automationId: regex }] })
  }
  if (disjunctions.length) filter.$and = disjunctions
  // Hide historical successful polls that only confirmed there was no work.
  // New empty polls are not persisted by the scheduler anymore.
  filter.$nor = [EMPTY_AUTO_CATEGORIZATION_EXECUTION]
  return filter
}

export async function getAdminAiTeamExecution(req: Request, res: Response) {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "ai_execution_id_invalid" })
  const row: any = await AiTeamExecution.findById(req.params.id).lean()
  if (!row) return res.status(404).json({ error: "ai_execution_not_found" })
  const user: any = await User.findById(row.userId).select({ firstName: 1, lastName: 1, name: 1, email: 1, plan: 1 }).lean()
  return res.json({ execution: serializeExecution(row, user, true) })
}

export async function getAdminAiTeamUsage(req: Request, res: Response) {
  const requestedWindow = String(req.query.window || "")
  const window = ["24h", "today", "7d", "30d", "all"].includes(requestedWindow) ? requestedWindow : null
  const legacyDays = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30
  const windowStart = window ? adminWindowStart(window) : null
  const days = window === "24h" ? 1 : window === "7d" ? 7 : window === "30d" ? 30 : window === "all" ? 0 : legacyDays
  const match: any = {
    demoSeedId: null,
    ...(window === "all" ? {} : { createdAt: { $gte: windowStart || new Date(Date.now() - days * 24 * 60 * MINUTE) } }),
    $nor: [EMPTY_AUTO_CATEGORIZATION_EXECUTION],
  }
  const providerMatch = window === "all" ? {} : { createdAt: { $gte: windowStart || new Date(Date.now() - days * 24 * 60 * MINUTE) } }
  const [totals, byAgent, daily, byModel, byWorkflow, byUserRows, providerRows, providerUserRows, byRoute, byCapability, byError, creditRows] = await Promise.all([
    AiTeamExecution.aggregate([{ $match: match }, { $group: {
      _id: null, calls: { $sum: 1 }, succeeded: { $sum: { $cond: [{ $eq: ["$status", "succeeded"] }, 1, 0] } },
      partial: { $sum: { $cond: [{ $eq: ["$status", "partial"] }, 1, 0] } }, failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
      blocked: { $sum: { $cond: [{ $eq: ["$status", "blocked"] }, 1, 0] } }, running: { $sum: { $cond: [{ $eq: ["$status", "running"] }, 1, 0] } },
      skipped: { $sum: { $cond: [{ $eq: ["$status", "skipped"] }, 1, 0] } },
      awaitingInput: { $sum: { $cond: [{ $eq: ["$workflowStatus", "awaiting_input"] }, 1, 0] } },
      awaitingConfirmation: { $sum: { $cond: [{ $eq: ["$workflowStatus", "awaiting_confirmation"] }, 1, 0] } },
      modelCalls: { $sum: { $cond: [{ $gt: [{ $ifNull: ["$modelCallCount", 0] }, 0] }, "$modelCallCount", { $size: { $ifNull: ["$modelCalls", []] } }] } },
      inputTokens: { $sum: "$inputTokens" }, outputTokens: { $sum: "$outputTokens" },
      cachedInputTokens: { $sum: { $ifNull: ["$cachedInputTokens", 0] } }, cacheWriteTokens: { $sum: { $ifNull: ["$cacheWriteTokens", 0] } },
      cacheTelemetryCalls: { $sum: { $ifNull: ["$cacheTelemetryCalls", 0] } },
      credits: { $sum: "$creditsCharged" }, estimatedCostUsd: { $sum: "$estimatedCostUsd" },
      knownCostExecutions: { $sum: { $cond: [{ $isNumber: "$estimatedCostUsd" }, 1, 0] } }, averageDurationMs: { $avg: "$durationMs" },
    } }]),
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
        modelCallCountActual: { $size: { $ifNull: ["$modelCalls", []] } },
        legacyModelSteps: { $filter: {
          input: { $ifNull: ["$steps", []] }, as: "step",
          cond: { $and: [{ $eq: [{ $type: "$$step.model" }, "string"] }, { $ne: ["$$step.model", ""] }] },
        } },
      } },
      { $addFields: { modelRows: { $cond: [
        { $gt: ["$modelCallCountActual", 0] }, "$modelCalls",
        { $cond: [{ $gt: [{ $size: "$legacyModelSteps" }, 0] }, "$legacyModelSteps", [{
          model: "$model", inputTokens: "$inputTokens", outputTokens: "$outputTokens", creditsCharged: "$creditsCharged",
          estimatedCostUsd: "$estimatedCostUsd", cachedInputTokens: 0, cacheWriteTokens: 0, reasoningEffort: null,
        }]] },
      ] } } },
      { $unwind: "$modelRows" },
      { $match: { "modelRows.model": { $type: "string", $ne: "" } } },
      { $group: {
        _id: { model: "$modelRows.model", reasoningEffort: { $ifNull: ["$modelRows.reasoningEffort", null] } },
        calls: { $sum: 1 }, inputTokens: { $sum: { $ifNull: ["$modelRows.inputTokens", 0] } },
        outputTokens: { $sum: { $ifNull: ["$modelRows.outputTokens", 0] } },
        cachedInputTokens: { $sum: { $ifNull: ["$modelRows.cachedInputTokens", 0] } },
        cacheWriteTokens: { $sum: { $ifNull: ["$modelRows.cacheWriteTokens", 0] } },
        credits: { $sum: { $ifNull: ["$modelRows.creditsCharged", 0] } },
        estimatedCostUsd: { $sum: "$modelRows.estimatedCostUsd" },
        knownCostCalls: { $sum: { $cond: [{ $isNumber: "$modelRows.estimatedCostUsd" }, 1, 0] } },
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
    AiTeamExecution.aggregate([
      { $match: { ...match, trigger: "chat", routedAction: { $type: "string", $ne: "" } } },
      { $group: {
        _id: { action: "$routedAction", status: "$status", failureStage: "$failureStage", confidence: "$routeConfidence" },
        calls: { $sum: 1 },
        recoveryAttempts: { $sum: "$recoveryAttempts" },
        averageDurationMs: { $avg: "$durationMs" },
        totalTokens: { $sum: { $add: ["$inputTokens", "$outputTokens"] } },
        helpfulFeedback: { $sum: { $cond: [{ $eq: ["$userOutcome", "helpful"] }, 1, 0] } },
        needsImprovementFeedback: { $sum: { $cond: [{ $eq: ["$userOutcome", "needs_improvement"] }, 1, 0] } },
        estimatedCostUsd: { $sum: "$estimatedCostUsd" },
        knownCostExecutions: { $sum: { $cond: [{ $isNumber: "$estimatedCostUsd" }, 1, 0] } },
      } },
      { $sort: { calls: -1, "_id.action": 1 } },
    ]),
    AiTeamExecution.aggregate([
      { $match: match }, { $unwind: "$steps" },
      { $match: { "steps.kind": "tool", "steps.toolName": { $type: "string", $ne: "" } } },
      { $group: {
        _id: "$steps.toolName", calls: { $sum: 1 },
        failed: { $sum: { $cond: [{ $eq: ["$steps.status", "failed"] }, 1, 0] } },
        blocked: { $sum: { $cond: [{ $eq: ["$steps.status", "blocked"] }, 1, 0] } },
      } }, { $sort: { calls: -1, _id: 1 } }, { $limit: 100 },
    ]),
    AiTeamExecution.aggregate([
      { $match: { ...match, errorCode: { $type: "string", $ne: "" }, status: { $in: ["failed", "partial", "blocked"] } } },
      { $group: { _id: "$errorCode", calls: { $sum: 1 }, latestAt: { $max: "$createdAt" } } },
      { $sort: { calls: -1, _id: 1 } }, { $limit: 8 },
    ]),
    AiCreditEvent.aggregate([
      { $match: { ...(window === "all" ? {} : { createdAt: { $gte: windowStart || new Date(Date.now() - days * 24 * 60 * MINUTE) } }), kind: { $in: ["usage", "reservation_reconcile"] } } },
      { $group: { _id: { category: "$category", provider: "$provider", model: "$model", agentId: "$agentId", tariffVersion: "$tariffVersion", status: "$status" }, events: { $sum: 1 }, actualCostMicroUsd: { $sum: "$actualCostMicroUsd" }, inputTokens: { $sum: "$inputTokens" }, cachedInputTokens: { $sum: "$cachedInputTokens" }, outputTokens: { $sum: "$outputTokens" } } },
      { $sort: { actualCostMicroUsd: -1 } }, { $limit: 200 },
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
  const routingOutcomes = byRoute.map((item: any) => ({
    action: String(item._id?.action || "unknown"),
    status: String(item._id?.status || "unknown"),
    failureStage: item._id?.failureStage ? String(item._id.failureStage) : null,
    confidence: item._id?.confidence ? String(item._id.confidence) : null,
    calls: Number(item.calls || 0),
    recoveryAttempts: Number(item.recoveryAttempts || 0),
    helpfulFeedback: Number(item.helpfulFeedback || 0),
    needsImprovementFeedback: Number(item.needsImprovementFeedback || 0),
    averageDurationMs: Math.round(Number(item.averageDurationMs || 0)),
    totalTokens: Number(item.totalTokens || 0),
    estimatedCostUsd: Number(item.knownCostExecutions || 0) ? Number(item.estimatedCostUsd || 0) : null,
  }))
  const capabilities = (byCapability as any[]).map((item: any) => ({
    name: String(item._id || "unknown"), calls: Number(item.calls || 0),
    failed: Number(item.failed || 0), blocked: Number(item.blocked || 0), estimatedCostUsd: null,
  }))
  const errorCodes = (byError as any[]).map((item: any) => ({ code: String(item._id || "unknown"), calls: Number(item.calls || 0), latestAt: item.latestAt || null }))
  const modelUsage = serializeAiStudioModelUsage(byModel as any[])
  return res.json({
    days,
    window,
    summary: {
      calls: Number(row.calls || 0), succeeded: Number(row.succeeded || 0), partial: Number(row.partial || 0),
      failed: Number(row.failed || 0), blocked: Number(row.blocked || 0), running: Number(row.running || 0), skipped: Number(row.skipped || 0),
      awaitingInput: Number(row.awaitingInput || 0), awaitingConfirmation: Number(row.awaitingConfirmation || 0),
      modelCalls: Number(row.modelCalls || 0), inputTokens: Number(row.inputTokens || 0), outputTokens: Number(row.outputTokens || 0),
      cachedInputTokens: Number(row.cachedInputTokens || 0), cacheWriteTokens: Number(row.cacheWriteTokens || 0), cacheTelemetryCalls: Number(row.cacheTelemetryCalls || 0),
      totalTokens: Number(row.inputTokens || 0) + Number(row.outputTokens || 0), credits: Number(row.credits || 0),
      estimatedCostUsd: Number(row.knownCostExecutions || 0) ? Number(row.estimatedCostUsd || 0) : null,
      averageDurationMs: Math.round(Number(row.averageDurationMs || 0)),
    },
    byAgent: canonicalAgentUsage, byModel: modelUsage, byWorkflow: workflowUsage, byCapability: capabilities, byErrorCode: errorCodes, routingOutcomes, daily, byUser: userUsage,
    providerUsage: {
      calls: externalProviderUsage.reduce((sum: number, item: any) => sum + item.calls, 0),
      estimatedCostUsd: providerCostKnown ? providerEstimatedCostUsd : null,
      byProvider: externalProviderUsage,
      byUser: providerUsageByUser,
    },
    creditAccounting: {
      tariffVersion: "versioned_per_event",
      userAttributed: (creditRows as any[]).map((item: any) => ({
        ...item._id, events: Number(item.events || 0), costUsd: Number(item.actualCostMicroUsd || 0) / 1_000_000,
        inputTokens: Number(item.inputTokens || 0), cachedInputTokens: Number(item.cachedInputTokens || 0), outputTokens: Number(item.outputTokens || 0),
      })),
    },
  })
}

export function serializeAiStudioModelUsage(rows: any[]) {
  return rows.map((item: any) => ({
    _id: String(item._id?.model || item._id || "unknown"), reasoningEffort: item._id?.reasoningEffort || null,
    calls: Number(item.calls || 0), inputTokens: Number(item.inputTokens || 0), outputTokens: Number(item.outputTokens || 0),
    cachedInputTokens: Number(item.cachedInputTokens || 0), cacheWriteTokens: Number(item.cacheWriteTokens || 0), credits: Number(item.credits || 0),
    estimatedCostUsd: Number(item.knownCostCalls || 0) ? Number(item.estimatedCostUsd || 0) : null,
  }))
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
  try {
    await processDueInboxFollowupReminders()
    await recoverFailedInboxWorkflowEvents()
    await processDueBrandDiscoveryWorkflows(now)
  } catch (error: any) {
    console.error("[ai-team] due inbox follow-up reminder processing failed:", String(error?.code || "followup_reminder_failed").slice(0, 100))
  }

  // Materialize automatic defaults for active Creator Max accounts.
  // Admin accounts can use the same workspace, but must opt into background
  // indexing themselves so synthetic/dev inboxes do not start scanning by default.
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
        const isCreatorAccount = isCreatorWorkspaceAccount(user)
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

  // Inbox categorization is event-driven. The recovery worker drains only persisted FIFO jobs; it never scans the inbox to discover new messages.
  try { await recoverAiInboxCategorizationQueue() }
  catch (error: any) { console.error("[ai-team] inbox categorization queue recovery failed:", String(error?.code || "queue_recovery_failed").slice(0, 100)) }

}
