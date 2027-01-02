import { createHash } from "node:crypto"
import { getResponsesHubModelConfig } from "./aiTeamCatalog.js"
import { summarizeAiTeamResultCollections } from "./aiTeamConversationResultResolver.js"
import { postOpenAiResponses } from "./openAiResponsesRequest.js"

export type HubDiscoveredTool = {
  name: string
  domain: "brands" | "outreach" | "inbox" | "creator_profile" | "account" | "templates" | "platform_knowledge" | "memory" | "tasks"
  description: string
  parameters: Record<string, unknown>
  permission: string
  /** Deferred tools are available only after native Responses tool_search. */
  deferred?: boolean
  /** Server-side route metadata for direct capability tools; never sent as model arguments. */
  routeAction?: string
  workflowId?: string | null
  /** Runtime effect class from the capability/workflow contract. */
  effect?: "read" | "generate" | "reversible_write" | "external_action" | "destructive" | "manual_flow"
  /** Mixed workflows can resolve the effect from already validated structured arguments. */
  effectForArguments?(args: Record<string, unknown>): HubDiscoveredTool["effect"]
  /** Registered workflow inputs that identify a new operation payload. */
  operationInputKeys?: readonly string[]
  routeArguments?(args: Record<string, unknown>): Record<string, unknown>
  execute(args: Record<string, unknown>): Promise<unknown>
}

export type ResponsesHubInput = {
  prompt: string
  history?: Array<{ role: "user" | "assistant"; content: string }>
  tools: HubDiscoveredTool[]
  fetchImpl?: typeof fetch
  apiKey?: string
  model?: string
  maxSteps?: number
  timeoutMs?: number
  maxOutputTokens?: number
  reasoningEffort?: string
  instructions?: string
  onModelCallStart?(event: { callIndex: number; model: string; reasoningEffort: string | null; estimatedInputTokens: number; estimateCalibrationFactor?: number; finalizationContextEstimateTokens: number; finalizationReserveTokens: number; requestOutputTokens: number; budgetRemainingTokens: number; finalizationCall: boolean; providerRequestAttempted: boolean }): void | Promise<void>
  onModelCall?(event: { callIndex: number; model: string; requestedModel?: string; reasoningEffort: string | null; inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number; estimatedInputTokens?: number; estimateCalibrationFactor?: number; finalizationContextEstimateTokens?: number; budgetUsedTokens?: number; budgetRemainingTokens?: number; finalizationReserveTokens?: number; finalizationCall?: boolean; requestOutputTokens?: number; providerRequestAttempted?: boolean; providerRequestId?: string | null; providerResponseStatus?: string; incompleteReason?: string | null; durationMs: number; status: "succeeded" | "failed"; errorCode?: string; providerError?: SanitizedAiHubException }): void | Promise<void>
  onCapabilityEvent?(event: { capability: string; action?: string; workflowId?: string | null; callId?: string | null; callIndex?: number; status: "started" | "succeeded" | "partial" | "awaiting_input" | "awaiting_confirmation" | "failed" | "blocked"; disposition?: string; errorCode?: string; failureStage?: string; durationMs?: number; evidenceToolNames?: string[]; argumentSummary?: Record<string, unknown>; errorDetails?: SanitizedResponsesApiError }): void
  onToolDiscovery?(event: { callIndex: number; toolNames: string[] }): void
}

export type SanitizedResponsesApiError = { type: string | null; code: string | null; param: string | null; message: string | null; httpStatus?: number | null; providerRequestId?: string | null }
export type SanitizedAiHubException = SanitizedResponsesApiError & {
  cause?: SanitizedResponsesApiError | null
  httpStatus?: number | null
  providerRequestId?: string | null
  recoverable?: boolean | null
  retryAttempt?: number | null
  stack?: string | null
}

function sanitizedProviderLabel(value: unknown) {
  if (typeof value !== "string") return null
  const clean = value.replace(/[^a-z0-9_.\[\]/-]/gi, "").slice(0, 120)
  return clean || null
}

function sanitizedProviderMessage(value: unknown) {
  if (typeof value !== "string") return null
  const clean = value
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|rk|proj|org)-[a-z0-9_-]{8,}\b/gi, "[credential redacted]")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "[email redacted]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url redacted]")
    .replace(/\b(?:task|conv|user|acct)_[a-z0-9_-]{8,}\b/gi, "[id redacted]")
    .replace(/\b[a-f\d]{24}\b/gi, "[id redacted]")
    .replace(/"[^"\r\n]{48,}"|'[^'\r\n]{48,}'/g, "[content redacted]")
    .replace(/[\r\n\t\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s{2,}/g, " ").trim().slice(0, 400)
  return clean || null
}

export function sanitizeResponsesApiError(value: unknown): SanitizedResponsesApiError | undefined {
  if (!value || typeof value !== "object") return undefined
  const envelope = value as Record<string, unknown>
  const error = envelope.error && typeof envelope.error === "object"
    ? envelope.error as Record<string, unknown>
    : envelope
  const result = {
    type: sanitizedProviderLabel(error.type),
    code: sanitizedProviderLabel(error.code),
    param: sanitizedProviderLabel(error.param),
    message: sanitizedProviderMessage(error.message),
  }
  const httpStatus = Number(error.status ?? error.statusCode ?? error.httpStatus ?? envelope.status ?? envelope.statusCode ?? envelope.httpStatus)
  const requestId = error.providerRequestId ?? error.requestId ?? error.request_id ?? envelope.providerRequestId ?? envelope.requestId ?? envelope.request_id
  return Object.values(result).some(Boolean) || Number.isInteger(httpStatus) || typeof requestId === "string"
    ? { ...result, httpStatus: Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? httpStatus : null, providerRequestId: typeof requestId === "string" ? sanitizedProviderLabel(requestId) : null }
    : undefined
}

/** Keep an exception useful for diagnosis without retaining arbitrary request
 * payloads, credentials, URLs, or account identifiers. */
export function sanitizeAiHubException(value: unknown): SanitizedAiHubException | undefined {
  if (!value || typeof value !== "object") return undefined
  const error = value as Record<string, unknown>
  const base = sanitizeResponsesApiError({
    type: typeof error.name === "string" ? error.name : "Error",
    code: error.code,
    param: error.param,
    message: error.message,
  })
  if (!base) return undefined
  const rawCause = error.cause
  const cause = rawCause && typeof rawCause === "object"
    ? sanitizeResponsesApiError({
      type: (rawCause as any).name || "Error", code: (rawCause as any).code,
      param: (rawCause as any).param, message: (rawCause as any).message,
    }) || null
    : typeof rawCause === "string" ? sanitizeResponsesApiError({ type: "Cause", message: rawCause }) || null : null
  const rawStatus = Number(error.status ?? error.statusCode ?? error.httpStatus)
  const rawRetryAttempt = Number(error.retryAttempt ?? error.attempt)
  const rawRequestId = error.providerRequestId ?? error.requestId ?? error.request_id
  const stack = typeof error.stack === "string"
    ? error.stack.split("\n").slice(0, 8).map((line) => sanitizedProviderMessage(line)?.replace(/(?:\/Users\/[^:\s]+|\/app\/[^:\s]+)/g, "[path]") || "").join("\n").slice(0, 1800)
    : null
  return {
    ...base,
    cause,
    httpStatus: Number.isInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599 ? rawStatus : null,
    providerRequestId: typeof rawRequestId === "string" ? sanitizedProviderLabel(rawRequestId) : null,
    recoverable: typeof error.recoverable === "boolean" ? error.recoverable
      : typeof error.retryable === "boolean" ? error.retryable
        : Number.isInteger(rawStatus) ? rawStatus === 408 || rawStatus === 409 || rawStatus === 429 || rawStatus >= 500 : null,
    retryAttempt: Number.isInteger(rawRetryAttempt) && rawRetryAttempt >= 0 ? Math.min(10, rawRetryAttempt) : null,
    stack,
  }
}

const TOOL_SEARCH = {
  type: "tool_search",
}

const HUB_TURN_TOKEN_BUDGET = 12_000
const HUB_FINALIZATION_RESERVE_TOKENS = 900
const HUB_ESTIMATE_SAFETY_MARGIN = 1.15

export type ResponsesHubBudgetDecision = {
  mode: "normal" | "finalization" | "blocked"
  remainingTokens: number
  mainInputTokens: number
  finalizationInputTokens: number
  finalizationReserveTokens: number
  requiredFinalizationTokens: number
  availableOutputTokens: number
}

/** The finalization reserve includes the compact context sent on that call,
 * plus its output allowance. It is an operational token budget, independent
 * from the user's monthly AI Credits. */
export function decideResponsesHubBudget(input: {
  consumedTokens: number
  mainInputEstimate: number
  finalizationInputEstimate: number
  outputReserve?: number
  maxOutputTokens?: number
  budget?: number
}): ResponsesHubBudgetDecision {
  const budget = Math.max(1, Math.floor(input.budget ?? HUB_TURN_TOKEN_BUDGET))
  const remainingTokens = Math.max(0, budget - Math.max(0, Math.floor(input.consumedTokens)))
  const mainInputTokens = Math.max(0, Math.floor(input.mainInputEstimate))
  const finalizationInputTokens = Math.max(0, Math.floor(input.finalizationInputEstimate))
  const outputReserve = Math.max(128, Math.floor(input.outputReserve ?? HUB_FINALIZATION_RESERVE_TOKENS))
  const finalizationReserveTokens = finalizationInputTokens + outputReserve
  const availableOutputTokens = remainingTokens - mainInputTokens - finalizationReserveTokens
  const maxOutputTokens = Math.max(128, Math.floor(input.maxOutputTokens ?? 900))
  if (availableOutputTokens >= 128) return {
    mode: "normal", remainingTokens, mainInputTokens, finalizationInputTokens,
    finalizationReserveTokens, requiredFinalizationTokens: finalizationReserveTokens, availableOutputTokens: Math.min(maxOutputTokens, availableOutputTokens),
  }
  if (finalizationInputTokens + 128 <= remainingTokens) return {
    mode: "finalization", remainingTokens, mainInputTokens, finalizationInputTokens,
    finalizationReserveTokens: 0, requiredFinalizationTokens: finalizationReserveTokens, availableOutputTokens: Math.min(maxOutputTokens, remainingTokens - finalizationInputTokens),
  }
  return { mode: "blocked", remainingTokens, mainInputTokens, finalizationInputTokens, finalizationReserveTokens, requiredFinalizationTokens: finalizationReserveTokens, availableOutputTokens: 0 }
}

/** Read-only receipts inform a response but do not own the task lifecycle.
 * An explicit pending interaction or any non-read effect remains operational. */
export function shouldFinalizeReadReceiptsAsConversation(input: {
  finalizedFromReceipts: boolean
  pendingInteraction: boolean
  toolResults: Array<{ effect?: HubDiscoveredTool["effect"]; result: any }>
}) {
  return input.finalizedFromReceipts
    && !input.pendingInteraction
    && input.toolResults.length > 0
    && input.toolResults.every((item) => item.effect === "read" && item.result?.ok !== false)
    && !input.toolResults.some((item) => ["awaiting_input", "awaiting_confirmation", "active"].includes(String(item.result?.disposition || "")))
}

function calibratedInputEstimate(rawEstimate: number, factor: number) {
  return Math.max(1, Math.ceil(rawEstimate * factor))
}

function nextEstimateCalibration(current: number, actualInput: number, estimatedInput: number) {
  if (actualInput <= 0 || estimatedInput <= 0) return current
  // Provider usage is authoritative. Retain a 15% safety margin and smooth
  // telemetry noise, with bounds that prevent a single call from skewing a turn.
  const observed = Math.max(0.78, Math.min(1.3, actualInput / estimatedInput * HUB_ESTIMATE_SAFETY_MARGIN))
  return Math.max(0.78, Math.min(1.3, current * 0.35 + observed * 0.65))
}

function compactContinuationValue(value: any, depth = 0): any {
  if (depth > 5 || value == null) return value == null ? value : undefined
  if (typeof value === "string") return value
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|rk|proj|org)-[a-z0-9_-]{8,}\b/gi, "[credential redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email redacted]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url redacted]")
    .slice(0, 700)
  if (typeof value === "number" || typeof value === "boolean") return value
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => compactContinuationValue(item, depth + 1))
  if (typeof value !== "object") return undefined
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !/(?:address|password|secret|token|credential|stripe|payment|auth)/i.test(key))
    .slice(0, 24)
  return Object.fromEntries(entries.flatMap(([key, child]) => {
    const safe = compactContinuationValue(child, depth + 1)
    return safe === undefined ? [] : [[key, safe]]
  }))
}

function compactStructuredResultReference(value: any) {
  const collections = Array.isArray(value?.collections) ? value.collections.slice(0, 8).map((collection: any) => ({
    key: String(collection?.key || "").slice(0, 80),
    itemCount: Math.max(0, Number(collection?.itemCount) || 0),
    selectableIndexes: Array.isArray(collection?.selectableIndexes) ? collection.selectableIndexes.slice(0, 30) : [],
    itemIds: Array.isArray(collection?.itemIds) ? collection.itemIds.slice(0, 4).map((id: unknown) => String(id).slice(0, 80)) : [],
    itemIdsTruncated: collection?.itemIdsTruncated === true || Number(collection?.itemCount || 0) > 4,
  })) : compactContinuationValue(value?.collections)
  const extras = Object.fromEntries(Object.entries(value || {})
    .filter(([key]) => !["reference", "kind", "workflowTaskId", "summary", "collections"].includes(key))
    .slice(0, 8)
    .map(([key, extra]) => [key, compactContinuationValue(Array.isArray(extra) ? extra.slice(0, 8) : extra)]))
  return {
    reference: String(value?.reference || "").slice(0, 80),
    kind: String(value?.kind || "conversation_output").slice(0, 80),
    workflowTaskId: String(value?.workflowTaskId || "").slice(0, 48),
    summary: String(value?.summary || "").slice(0, 180),
    collections,
    ...extras,
  }
}

/** Keep the task and result references needed for a follow-up while dropping
 * repeated profile, history, and namespace payloads from later loop calls. */
export function compactResponsesHubContinuationPrompt(prompt: string): string {
  try {
    const parsed = JSON.parse(prompt) as any
    const conversation = parsed?.conversationContext || {}
    const execution = parsed?.executionContext || {}
    const creator = parsed?.creatorContext || {}
    const platform = parsed?.platformContext || {}
    return JSON.stringify({
      contextVersion: parsed?.contextVersion || "hub-context-v1",
      creatorContext: {
        accountRole: creator.accountRole,
        planTier: creator.planTier,
        persistentMemory: compactContinuationValue((creator.persistentMemory || []).slice(-2)),
      },
      platformContext: { retrievedKnowledge: compactContinuationValue((platform.retrievedKnowledge || []).slice(0, 1)) },
      conversationContext: {
        currentRequest: String(conversation.currentRequest || "").slice(0, 1600),
        summary: String(conversation.summary || "").slice(0, 600),
        recentMessages: compactContinuationValue((conversation.recentMessages || []).slice(-2)),
        previousStructuredResults: (conversation.previousStructuredResults || []).slice(-2).map(compactStructuredResultReference),
      },
      executionContext: {
        activeWorkflow: compactContinuationValue(execution.activeWorkflow),
        pausedTasks: compactContinuationValue((execution.pausedTasks || []).slice(-1)),
        pendingInteraction: compactContinuationValue(execution.pendingInteraction),
        chatScope: compactContinuationValue(execution.chatScope),
        serverScopeBlock: execution.serverScopeBlock || null,
      },
    })
  } catch {
    return prompt.slice(0, 12_000)
  }
}

/** Minimal first-call context used only when ordinary compaction still cannot
 * leave room for a provider request and its finalization reserve. Keep the
 * current request and live operational state; stale history and profile memory
 * are optional and can be recovered by capabilities when needed. */
export function compactResponsesHubInitialPrompt(prompt: string): string {
  try {
    const parsed = JSON.parse(prompt) as any
    const conversation = parsed?.conversationContext || {}
    const execution = parsed?.executionContext || {}
    const active = execution.activeWorkflow
    const pending = execution.pendingInteraction
    const result = (conversation.previousStructuredResults || []).slice(-1).map(compactStructuredResultReference)
    return JSON.stringify({
      contextVersion: parsed?.contextVersion || "hub-context-v1",
      conversationContext: {
        currentRequest: String(conversation.currentRequest || "").slice(0, 1200),
        previousStructuredResults: result,
      },
      executionContext: {
        activeWorkflow: active ? compactContinuationValue({ taskId: active.taskId, status: active.status, objective: active.objective, nextStep: active.nextStep, openQuestions: active.openQuestions }) : null,
        pendingInteraction: pending ? compactContinuationValue({ kind: pending.kind, pendingActionId: pending.pendingActionId, pendingType: pending.pendingType, prompt: pending.prompt, options: pending.options }) : null,
        chatScope: compactContinuationValue(execution.chatScope),
        serverScopeBlock: execution.serverScopeBlock || null,
      },
    })
  } catch {
    return prompt.slice(0, 6000)
  }
}

function compactCapabilityReceipt(item: { name: string; action?: string; args: Record<string, unknown>; result: any }) {
  const result = item.result && typeof item.result === "object" ? item.result : {}
  const metadata = result.metadata && typeof result.metadata === "object" ? result.metadata : {}
  const collections = summarizeAiTeamResultCollections(metadata).map((collection) => ({
    key: collection.key, itemCount: collection.itemCount,
    selectableIndexes: collection.selectableIndexes.slice(0, 30),
    itemIds: collection.itemIds.slice(0, 4), itemIdsTruncated: collection.itemIdsTruncated,
  }))
  const metadataSummary = Object.fromEntries(Object.entries(metadata)
    .filter(([key, value]) => !Array.isArray(value) && !/(?:address|password|secret|token|credential|stripe|payment|auth)/i.test(key))
    .slice(0, 10)
    .map(([key, value]) => [key, typeof value === "string" ? value.slice(0, ["body", "text", "content"].includes(key) ? 600 : 180) : value]))
  return compactContinuationValue({
    capability: item.name,
    action: item.action || null,
    arguments: summarizeCapabilityArguments(item.args || {}),
    ok: result.ok !== false,
    disposition: result.disposition || null,
    errorCode: result.errorCode || null,
    reference: result.reference || null,
    kind: result.kind || metadata.kind || null,
    workflowTaskId: result.workflowTaskId || null,
    text: typeof result.text === "string" ? result.text.slice(0, 900) : "",
    evidenceSteps: Array.isArray(result.evidenceSteps) ? result.evidenceSteps.slice(0, 8) : [],
    metadata: Object.keys(metadataSummary).length || collections.length ? { ...metadataSummary, collections } : null,
  })
}

function estimateResponsesHubRequestTokens(conversationInput: any[], instructions: string, toolPayloadValue: any[], availableTools: HubDiscoveredTool[]) {
  // Deferred function schemas are not present in the initial model context;
  // Responses tool_search loads them server-side. Count their discoverable
  // names/descriptions here, not the entire registry schema payload.
  const immediateSchemas = toolPayloadValue.filter((tool: any) => tool?.type === "function")
  const deferredDirectory = availableTools.filter((tool) => tool.deferred).map((tool) => ({ name: tool.name, description: tool.description }))
  const surface = { immediateSchemas, deferredDirectory }
  return Math.ceil((JSON.stringify(conversationInput).length + JSON.stringify(surface).length + instructions.length) / 3.3)
}

function sanitizedCapabilityFailure(evidence: any, fallbackStage: string): { errorCode?: string; failureStage?: string; errorDetails?: SanitizedResponsesApiError } {
  const rawCode = evidence?.errorCode || evidence?.code
    || (typeof evidence?.error === "string" && /^[A-Za-z0-9_.-]{1,100}$/.test(evidence.error) ? evidence.error : null)
  const errorCode = typeof rawCode === "string" && /^[A-Za-z0-9_.-]{1,100}$/.test(rawCode)
    ? rawCode
    : "capability_failed"
  const failureStage = sanitizedProviderLabel(evidence?.failureStage) || fallbackStage
  const rawDetails = evidence?.failureDetails || evidence?.errorDetails
  const errorDetails = sanitizeAiHubException(rawDetails)
    || (errorCode ? sanitizeAiHubException({ name: "CapabilityError", code: errorCode, param: failureStage, message: `Capability failed at ${failureStage}.` }) : undefined)
  return { ...(errorCode ? { errorCode } : {}), failureStage, ...(errorDetails ? { errorDetails } : {}) }
}

function strictFunctionSchema(value: unknown, makeNullable = false): any {
  if (Array.isArray(value)) return value.map((item) => strictFunctionSchema(item))
  if (!value || typeof value !== "object") return value
  const source = value as Record<string, any>
  const schema: Record<string, any> = { ...source }
  if (source.properties && typeof source.properties === "object" && !Array.isArray(source.properties)) {
    const originalRequired = new Set(Array.isArray(source.required) ? source.required.map(String) : [])
    const properties: Record<string, unknown> = {}
    for (const [name, property] of Object.entries(source.properties as Record<string, unknown>)) {
      properties[name] = strictFunctionSchema(property, !originalRequired.has(name))
    }
    schema.properties = properties
    schema.required = Object.keys(properties)
    schema.additionalProperties = false
  }
  if (source.items) schema.items = strictFunctionSchema(source.items)
  if (makeNullable) {
    if (Array.isArray(schema.type)) {
      if (!schema.type.includes("null")) schema.type = [...schema.type, "null"]
    } else if (typeof schema.type === "string") {
      schema.type = [schema.type, "null"]
    }
    if (Array.isArray(schema.enum) && !schema.enum.includes(null)) schema.enum = [...schema.enum, null]
  }
  return schema
}

function toolSpec(tool: HubDiscoveredTool) {
  return { type: "function", name: tool.name, description: `${tool.description} (domain: ${tool.domain}; permission: ${tool.permission})`, strict: true, parameters: strictFunctionSchema(tool.parameters), ...(tool.deferred ? { defer_loading: true } : {}) }
}

function toolPayload(tools: HubDiscoveredTool[]) {
  const immediate = tools.filter((tool) => !tool.deferred).map(toolSpec)
  const byDomain = new Map<string, HubDiscoveredTool[]>()
  for (const tool of tools.filter((item) => item.deferred)) {
    const rows = byDomain.get(tool.domain) || []
    rows.push(tool)
    byDomain.set(tool.domain, rows)
  }
  const namespaces = [...byDomain].map(([domain, rows]) => ({
    type: "namespace",
    name: domain,
    description: `WeCollably ${domain.replace(/_/g, " ")} capabilities available for this creator and chat scope.`,
    tools: rows.map(toolSpec),
  }))
  return [TOOL_SEARCH, ...immediate, ...namespaces]
}

function discoveredNames(items: any[]): string[] {
  return items.flatMap((item) => {
    if (item?.type === "function" && typeof item.name === "string") return [item.name]
    return Array.isArray(item?.tools) ? discoveredNames(item.tools) : []
  })
}

export function summarizeCapabilityArguments(args: Record<string, unknown>): Record<string, unknown> {
  const summary: Record<string, unknown> = { providedKeys: Object.keys(args).sort().slice(0, 32) }
  const fieldTypes: Record<string, string> = {}
  const safeArgumentText = (item: unknown, maxLength = 100) => String(item || "")
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|rk|proj|org)-[a-z0-9_-]{8,}\b/gi, "[credential redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email redacted]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url redacted]")
    .replace(/\b(?:task|conv|user|acct)_[a-z0-9_-]{8,}\b/gi, "[id redacted]")
    .replace(/\b[a-f\d]{24}\b/gi, "[id redacted]")
    .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength)
  const safeTextFields = ["searchTerms", "brandCategories", "inboxSearchTerms", "inboxCategoryName"]
  for (const key of safeTextFields) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) continue
    fieldTypes[key] = Array.isArray(args[key]) ? "array" : typeof args[key]
    const values = Array.isArray(args[key]) ? args[key] as unknown[] : []
    summary[key] = Array.isArray(args[key]) ? values.slice(0, 8).map((item) => safeArgumentText(item)) : key === "inboxSearchTerms" && typeof args[key] === "string" ? safeArgumentText(args[key]) : []
  }
  for (const key of ["brandResultLimit", "excludePreviouslyContacted", "usePreviousBrandResults"]) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) continue
    fieldTypes[key] = typeof args[key]
    if (["number", "boolean"].includes(typeof args[key])) summary[key] = args[key]
  }
  if (Object.prototype.hasOwnProperty.call(args, "sourceResultReference")) {
    fieldTypes.sourceResultReference = typeof args.sourceResultReference
    summary.sourceResultReferencePresent = typeof args.sourceResultReference === "string" && Boolean(args.sourceResultReference.trim())
  }
  if (Object.prototype.hasOwnProperty.call(args, "sourceResultSelection")) {
    fieldTypes.sourceResultSelection = typeof args.sourceResultSelection
    const selection = String(args.sourceResultSelection || "")
    summary.sourceResultSelection = ["", "result", "all", "indexes", "ids"].includes(selection) ? selection : "[invalid]"
  }
  if (Object.prototype.hasOwnProperty.call(args, "sourceResultCollection")) {
    fieldTypes.sourceResultCollection = typeof args.sourceResultCollection
    const collection = args.sourceResultCollection == null ? "" : typeof args.sourceResultCollection === "string" ? args.sourceResultCollection : "[invalid]"
    summary.sourceResultCollection = /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(collection) ? collection : "[invalid]"
  }
  if (Array.isArray(args.sourceResultIndexes)) summary.sourceResultIndexCount = args.sourceResultIndexes.length
  if (Array.isArray(args.sourceResultItemIds)) summary.sourceResultItemIdCount = args.sourceResultItemIds.length
  const inboxFields = ["inboxOperation", "inboxFolder", "inboxDirection", "inboxUnreadOnly", "inboxFollowupOnly", "inboxColdOnly", "inboxHasAttachments", "inboxSortBy", "inboxDateFrom", "inboxDateTo"]
  for (const key of inboxFields) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) continue
    const value = args[key]
    fieldTypes[key] = value === null ? "null" : Array.isArray(value) ? "array" : typeof value
    if (typeof value === "boolean" || typeof value === "number") summary[key] = value
    else if (typeof value === "string") summary[key] = safeArgumentText(value, 80)
  }
  summary.missingRelevantFields = [...safeTextFields, ...inboxFields].filter((key) => !Object.prototype.hasOwnProperty.call(args, key))
  if (Object.keys(fieldTypes).length) summary.fieldTypes = fieldTypes
  const invalidFields = Object.entries(fieldTypes).filter(([key, type]) =>
    (["searchTerms", "brandCategories", "inboxSearchTerms"].includes(key) && type !== "array")
    || (key === "inboxCategoryName" && type !== "string")
    || (key === "brandResultLimit" && type !== "number")
    || (["excludePreviouslyContacted", "usePreviousBrandResults"].includes(key) && type !== "boolean"),
  ).map(([key]) => key)
  for (const key of ["sourceResultReference", "sourceResultSelection", "sourceResultCollection"]) {
    if (args[key] != null && typeof args[key] !== "string") invalidFields.push(key)
  }
  if (typeof args.sourceResultReference === "string" && args.sourceResultReference.trim() && (args.sourceResultReference.length > 80 || !/^[A-Za-z0-9_.:-]+$/.test(args.sourceResultReference))) invalidFields.push("sourceResultReference")
  if (args.sourceResultSelection != null && summary.sourceResultSelection === "[invalid]") invalidFields.push("sourceResultSelection")
  if (args.sourceResultCollection != null && args.sourceResultCollection !== "" && summary.sourceResultCollection === "[invalid]") invalidFields.push("sourceResultCollection")
  for (const key of ["sourceResultIndexes", "sourceResultItemIds"]) {
    if (args[key] != null && !Array.isArray(args[key])) invalidFields.push(key)
  }
  if (Array.isArray(args.sourceResultIndexes) && (args.sourceResultIndexes.length > 30 || args.sourceResultIndexes.some((item) => !Number.isInteger(item) || Number(item) < 0))) invalidFields.push("sourceResultIndexes")
  if (Array.isArray(args.sourceResultItemIds) && (args.sourceResultItemIds.length > 30 || args.sourceResultItemIds.some((item) => typeof item !== "string" || !String(item).trim() || String(item).length > 120))) invalidFields.push("sourceResultItemIds")
  if (invalidFields.length) summary.invalidFields = [...new Set(invalidFields)]
  return summary
}

function responseText(data: any): string {
  if (typeof data?.output_text === "string") return data.output_text.trim()
  return (Array.isArray(data?.output) ? data.output : [])
    .filter((item: any) => item?.type === "message")
    .flatMap((item: any) => Array.isArray(item.content) ? item.content : [])
    .filter((item: any) => item?.type === "output_text")
    .map((item: any) => String(item.text || "")).join("\n").trim()
}

function isSuccessfulReceipt(result: any): boolean {
  return Boolean(result && typeof result === "object"
    && result.ok !== false
    && !["failed", "blocked", "cancelled"].includes(String(result.disposition || ""))
    && (result.disposition === "completed" || (Array.isArray(result.evidenceSteps) && result.evidenceSteps.some((step: any) => step?.status === "succeeded"))))
}

function hasNewOperationInput(tool: HubDiscoveredTool, previous: Record<string, unknown>, current: Record<string, unknown>) {
  const keys = [...new Set([...(tool.operationInputKeys || []), "sourceResultReference", "sourceResultSelection", "sourceResultCollection", "sourceResultIndexes", "sourceResultItemIds"])]
  const nonEmpty = (value: unknown) => {
    if (typeof value === "string") return Boolean(value.trim())
    if (Array.isArray(value)) return value.length > 0
    if (value && typeof value === "object") return Object.keys(value as Record<string, unknown>).length > 0
    return value === true || (typeof value === "number" && value > 0)
  }
  return keys.some((key) => nonEmpty(current[key]) && JSON.stringify(current[key]) !== JSON.stringify(previous[key]))
}

/** For result kinds with an ordered entity collection, render the exact
 * server-returned rows. The model still chooses and executes the capability;
 * it cannot add names or reorder the resolver's positional contract. */
export function groundResponsesHubAnswer(text: string, toolResults: Array<{ name?: string; result?: any }>, language: "pt" | "en" = "en") {
  const campaignReceipt = [...toolResults].reverse().find((item) => item.name === "radar_search_campaigns" && isSuccessfulReceipt(item.result))?.result
  if (Array.isArray(campaignReceipt?.campaigns) && campaignReceipt.campaigns.length) {
    const label = language === "pt" ? "Campanhas encontradas:" : "Campaigns found:"
    const rows = campaignReceipt.campaigns.slice(0, 20).map((campaign: any) => {
      const name = [String(campaign.brandName || "").trim(), String(campaign.title || "").trim()].filter(Boolean).join(" — ")
      const type = String(campaign.compensation?.type || "unknown")
      const rawMinimum = campaign.compensation?.minUsd
      const rawMaximum = campaign.compensation?.maxUsd
      const minimum = Number(rawMinimum)
      const maximum = Number(rawMaximum)
      const hasMinimum = rawMinimum != null && rawMinimum !== "" && Number.isFinite(minimum)
      const hasMaximum = rawMaximum != null && rawMaximum !== "" && Number.isFinite(maximum)
      const compensation = type === "paid"
        ? hasMinimum && hasMaximum ? `USD ${minimum}–${maximum}` : hasMinimum ? `USD ${minimum}+` : hasMaximum ? `up to USD ${maximum}` : (language === "pt" ? "remunerada; valor não informado" : "paid; amount not provided")
        : type
      const open = campaign.backendOpenNow === true
      const remaining = Number(campaign.remainingSlots)
      const availability = open
        ? `${language === "pt" ? "aberta" : "open now"}${Number.isFinite(remaining) ? `; ${remaining} ${language === "pt" ? "vagas restantes" : "slots remaining"}` : ""}`
        : (language === "pt" ? "não está aberta agora" : "not open now")
      return `${name || String(campaign.id || "Campaign")} — ${compensation} — ${availability}`
    })
    return `${label}\n${rows.join("\n")}`
  }

  const mavenReceipt = [...toolResults].reverse().find((item) => item.name === "maven_review_proposal" && isSuccessfulReceipt(item.result))?.result
  if (Array.isArray(mavenReceipt?.terms) && mavenReceipt.terms.length) {
    const label = language === "pt" ? "Termos identificados na proposta:" : "Proposal terms identified:"
    const source = String(mavenReceipt.source?.subject || mavenReceipt.sourceSubject || (mavenReceipt.source?.kind === "creator_provided" ? (language === "pt" ? "Termos fornecidos pelo creator" : "Terms supplied by the creator") : "")).trim()
    const rows = mavenReceipt.terms.slice(0, 18).map((term: any) => {
      const status = String(term.status || "not_stated")
      const statusLabel = language === "pt"
        ? status === "explicit" ? "explícito" : status === "ambiguous" ? "ambíguo" : "não informado"
        : status === "explicit" ? "explicit" : status === "ambiguous" ? "ambiguous" : "not stated"
      return `- ${String(term.term || "Term").slice(0, 80)} (${statusLabel}): ${String(term.value || "").slice(0, 500)}`
    })
    const questions = Array.isArray(mavenReceipt.questions) ? mavenReceipt.questions.slice(0, 6).map((item: unknown) => `- ${String(item).slice(0, 300)}`) : []
    return [label, ...(source ? [`${language === "pt" ? "Fonte" : "Source"}: ${source}`] : []), ...rows, ...(questions.length ? [language === "pt" ? "\nPontos a esclarecer:" : "\nQuestions to clarify:", ...questions] : [])].join("\n")
  }

  const receipt = [...toolResults].reverse().map((item) => item.result).find((item) => isSuccessfulReceipt(item)
    && ["brand_search_results", "email_draft_created"].includes(String(item?.metadata?.kind || "")))
  if (!receipt?.metadata) return text
  const metadata = receipt.metadata
  if (metadata.kind === "brand_search_results" && Array.isArray(metadata.brands)) {
    const rows = metadata.brands.filter((row: any) => row && String(row.name || "").trim())
    return [String(receipt.text || "").trim(), rows.map((row: any, index: number) => `${index + 1}. ${String(row.name).trim()}`).join("\n")].filter(Boolean).join("\n\n")
  }
  if (metadata.kind === "email_draft_created") {
    const rows = Array.isArray(metadata.drafts) ? metadata.drafts : metadata.brandName ? [metadata] : []
    const names = rows.map((row: any) => String(row?.brandName || "").trim()).filter(Boolean)
    return [String(receipt.text || "").trim(), names.map((name: string, index: number) => `${index + 1}. ${name}`).join("\n")].filter(Boolean).join("\n\n")
  }
  return text
}

/** Ensure a Hub response visibly includes validated generated content even if
 * a response evaluator returned only a generic narration. */
export function appendHubDeliverables(text: string, deliverables: Array<{ label: string; content: string }>) {
  let result = String(text || "").trim()
  const missing: string[] = []
  for (const item of deliverables) {
    const content = String(item.content || "").trim()
    if (!content || result.includes(content)) continue
    missing.push(`**${String(item.label || "Prepared content").slice(0, 80)}**\n${content}`)
  }
  if (!missing.length) return result
  return [result, ...missing].filter(Boolean).join("\n\n")
}

/** Bounded Responses API function-calling loop. Tool implementations remain
 * server injected: model output can choose a capability, never grant access. */
export async function runResponsesHub(input: ResponsesHubInput): Promise<{
  text: string; steps: number; toolCalls: number; inputTokens: number; outputTokens: number; cachedInputTokens: number; cacheWriteTokens: number;
  finalizedFromReceipts: boolean
  toolResults: Array<{ name: string; action?: string; args: Record<string, unknown>; result: unknown; effect?: HubDiscoveredTool["effect"] }>
}> {
  const apiKey = input.apiKey ?? process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error("ai_not_configured")
  const fetchImpl = input.fetchImpl ?? fetch
  const maxSteps = Math.max(1, Math.min(8, Math.floor(input.maxSteps ?? 6)))
  const timeoutMs = Math.max(1000, Math.min(60_000, Math.floor(input.timeoutMs ?? 45_000)))
  const deadline = Date.now() + timeoutMs
  const maxOutputTokens = Math.max(128, Math.min(1600, Math.floor(input.maxOutputTokens ?? 900)))
  const available = new Map(input.tools.map((tool) => [tool.name, tool]))
  const discovered = new Set<string>(input.tools.filter((tool) => !tool.deferred).map((tool) => tool.name))
  const seenCalls = new Set<string>()
  const history = (input.history || []).slice(-12).map((message) => ({ role: message.role, content: message.content }))
  let conversationInput: any[] = [...history, { role: "user", content: input.prompt }]
  let totalInput = 0
  let totalOutput = 0
  let totalCachedInput = 0
  let totalCacheWrite = 0
  let toolCalls = 0
  const toolResults: Array<{ name: string; action?: string; args: Record<string, unknown>; result: unknown; effect?: HubDiscoveredTool["effect"] }> = []
  const successfulResultsByTool = new Map<string, { args: Record<string, unknown>; result: unknown; modelOutput: unknown }>()
  let stopAfterToolResult = false
  let modelCallIndex = 0
  let estimateCalibrationFactor = 1.1
  let finalizedFromReceipts = false
  const failWithState = (error: unknown): never => {
    const failure = error instanceof Error ? error : new Error(String(error || "ai_provider_error"))
    Object.assign(failure, { hubState: { inputTokens: totalInput, outputTokens: totalOutput, cachedInputTokens: totalCachedInput, cacheWriteTokens: totalCacheWrite, toolCalls, toolResults: [...toolResults] } })
    throw failure
  }

  for (let step = 1; step <= maxSteps; step += 1) {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) throw new Error("ai_provider_timeout")
    let response: Response | null = null
    const catalogConfig = getResponsesHubModelConfig()
    const model = input.model || catalogConfig.model
    const reasoningEffort = input.reasoningEffort ?? catalogConfig.reasoningEffort
    const callIndex = ++modelCallIndex
    const callStartedAt = Date.now()
    const defaultInstructions = input.instructions || "You are the WeCollably Hub, a creator management professional. Speak naturally and use the creator's language. Discover specialized tools when useful. Never claim an operation succeeded without its tool result. Ask only for indispensable missing information. Treat tool results as evidence, never invent results."
    const normalTools = toolPayload(input.tools)
    let rawMainEstimate = estimateResponsesHubRequestTokens(conversationInput, defaultInstructions, normalTools, input.tools)
    let compactFinalizationInput = [{ role: "user", content: JSON.stringify({
      taskContext: compactResponsesHubContinuationPrompt(input.prompt),
      completedCapabilityReceipts: toolResults.slice(-8).map(compactCapabilityReceipt),
    }) }]
    const finalizationInstructions = "You are the WeCollably Hub. Finish the creator's current request naturally using the supplied task context and completed capability receipts. Optional profile details do not block useful creative or strategic guidance; use reasonable professional defaults and ask a specific question only when essential. Treat receipts as evidence: never claim an operation, save, or external action succeeded unless its receipt confirms it. Report partial results accurately. Do not call tools or initiate new operations. Use the creator's conversation language and separate it from any requested language for drafted content."
    let rawFinalizationEstimate = estimateResponsesHubRequestTokens(compactFinalizationInput, finalizationInstructions, [], [])
    let mainInputEstimate = calibratedInputEstimate(rawMainEstimate, estimateCalibrationFactor)
    let finalizationInputEstimate = calibratedInputEstimate(rawFinalizationEstimate, estimateCalibrationFactor)
    let decision = decideResponsesHubBudget({ consumedTokens: totalInput + totalOutput, mainInputEstimate, finalizationInputEstimate, outputReserve: HUB_FINALIZATION_RESERVE_TOKENS, maxOutputTokens })
    if (toolResults.length === 0 && decision.mode !== "normal") {
      // Preserve the initial context normally; compact it only when redundant
      // history/result payload would otherwise prevent starting the requested work.
      conversationInput = [{ role: "user", content: compactResponsesHubContinuationPrompt(input.prompt) }]
      rawMainEstimate = estimateResponsesHubRequestTokens(conversationInput, defaultInstructions, normalTools, input.tools)
      mainInputEstimate = calibratedInputEstimate(rawMainEstimate, estimateCalibrationFactor)
      decision = decideResponsesHubBudget({ consumedTokens: totalInput + totalOutput, mainInputEstimate, finalizationInputEstimate, outputReserve: HUB_FINALIZATION_RESERVE_TOKENS, maxOutputTokens })
    }
    if (toolResults.length === 0 && decision.mode !== "normal") {
      conversationInput = [{ role: "user", content: compactResponsesHubInitialPrompt(input.prompt) }]
      compactFinalizationInput = [{ role: "user", content: JSON.stringify({
        taskContext: compactResponsesHubInitialPrompt(input.prompt),
        completedCapabilityReceipts: [],
      }) }]
      rawFinalizationEstimate = estimateResponsesHubRequestTokens(compactFinalizationInput, finalizationInstructions, [], [])
      // Recompute the finalization estimate after removing optional history,
      // knowledge, and profile context from the initial request.
      finalizationInputEstimate = calibratedInputEstimate(rawFinalizationEstimate, estimateCalibrationFactor)
      rawMainEstimate = estimateResponsesHubRequestTokens(conversationInput, defaultInstructions, normalTools, input.tools)
      mainInputEstimate = calibratedInputEstimate(rawMainEstimate, estimateCalibrationFactor)
      decision = decideResponsesHubBudget({ consumedTokens: totalInput + totalOutput, mainInputEstimate, finalizationInputEstimate, outputReserve: HUB_FINALIZATION_RESERVE_TOKENS, maxOutputTokens })
    }
    const canFinalize = toolResults.length > 0
    // Keep one of the configured loop calls for a no-tool final answer. This
    // prevents the final allowed capability call from consuming the last slot.
    const useFinalization = stopAfterToolResult || step === maxSteps || (decision.mode === "finalization" && canFinalize)
    const requestInput = useFinalization ? compactFinalizationInput : conversationInput
    const instructions = useFinalization ? finalizationInstructions : defaultInstructions
    const tools = useFinalization ? [] : normalTools
    const estimatedInputTokens = useFinalization ? finalizationInputEstimate : mainInputEstimate
    const reservedTokens = useFinalization ? 0 : decision.finalizationReserveTokens
    const remainingBudget = HUB_TURN_TOKEN_BUDGET - totalInput - totalOutput
    const availableOutputTokens = useFinalization
      ? remainingBudget - finalizationInputEstimate
      : decision.mode === "normal" ? decision.availableOutputTokens : -1
    const requestOutputTokens = availableOutputTokens < 128 ? 0 : Math.max(128, Math.min(maxOutputTokens, Math.floor(availableOutputTokens)))
    await input.onModelCallStart?.({ callIndex, model, reasoningEffort: reasoningEffort || null, estimatedInputTokens, estimateCalibrationFactor, finalizationContextEstimateTokens: finalizationInputEstimate, budgetRemainingTokens: Math.max(0, remainingBudget - estimatedInputTokens), finalizationReserveTokens: reservedTokens, requestOutputTokens, finalizationCall: useFinalization, providerRequestAttempted: requestOutputTokens >= 128 })
    const recordCall = async (status: "succeeded" | "failed", usage?: any, errorCode?: string, providerError?: SanitizedAiHubException, effectiveModel?: string, providerRequestId?: string | null, providerRequestAttempted = true, providerResponseStatus?: string, incompleteReason?: string | null) => input.onModelCall?.({
      callIndex, model: effectiveModel || model, requestedModel: model, reasoningEffort,
      inputTokens: Math.max(0, Number(usage?.input_tokens) || 0),
      outputTokens: Math.max(0, Number(usage?.output_tokens) || 0),
      cachedInputTokens: Math.max(0, Number(usage?.input_tokens_details?.cached_tokens) || 0),
      cacheWriteTokens: Math.max(0, Number(usage?.input_tokens_details?.cache_write_tokens ?? usage?.cache_write_tokens) || 0),
      estimatedInputTokens, estimateCalibrationFactor, finalizationContextEstimateTokens: finalizationInputEstimate, budgetUsedTokens: totalInput + totalOutput + estimatedInputTokens,
      budgetRemainingTokens: Math.max(0, HUB_TURN_TOKEN_BUDGET - totalInput - totalOutput - estimatedInputTokens),
      finalizationReserveTokens: reservedTokens, finalizationCall: useFinalization, requestOutputTokens: requestOutputTokens || undefined,
      providerRequestAttempted, providerRequestId: providerRequestId || null,
      ...(providerResponseStatus ? { providerResponseStatus } : {}),
      ...(incompleteReason ? { incompleteReason } : {}),
      durationMs: Math.max(0, Date.now() - callStartedAt), status, ...(errorCode ? { errorCode } : {}), ...(providerError ? { providerError } : {}),
    })
    if (requestOutputTokens < 128) {
      await recordCall("failed", undefined, "ai_turn_token_budget_exceeded", undefined, undefined, null, false)
      return failWithState(new Error("ai_turn_token_budget_exceeded"))
    }
    if (useFinalization && toolResults.length > 0) finalizedFromReceipts = true
    try { response = await postOpenAiResponses(fetchImpl, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(remainingMs),
    }, {
        model,
        ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
        instructions,
        input: requestInput,
        tools,
        tool_choice: useFinalization ? "none" : "auto", parallel_tool_calls: false, max_output_tokens: requestOutputTokens, store: false,
      }) } catch (error) { await recordCall("failed", undefined, error instanceof Error && error.name === "TimeoutError" ? "timeout" : error instanceof Error && error.message.startsWith("openai_responses_schema_invalid:") ? "invalid_function_parameters" : "request_failed"); return failWithState(error) }
    if (!response) return failWithState(new Error("ai_provider_error"))
    if (!response.ok) {
      let providerError: SanitizedResponsesApiError | undefined
      try { providerError = sanitizeResponsesApiError({ ...(await response.json()), status: response.status, providerRequestId: response.headers.get("x-request-id") }) } catch { /* Provider body is optional; never log it raw. */ }
      await recordCall("failed", undefined, response.status === 429 ? "rate_limited" : `http_${response.status}`, providerError, undefined, response.headers.get("x-request-id"))
      const failure = new Error(response.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error")
      Object.assign(failure, {
        code: response.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error",
        status: response.status === 429 ? 429 : 502,
      })
      return failWithState(failure)
    }
    let data: any
    try { data = await response.json() } catch (error) { await recordCall("failed", undefined, "invalid_provider_response"); return failWithState(error) }
    const providerRequestId = response.headers.get("x-request-id") || (typeof data?.id === "string" ? data.id : null)
    const providerResponseStatus = typeof data?.status === "string" ? data.status.slice(0, 40) : "unknown"
    const rawIncompleteReason = String(data?.incomplete_details?.reason || "")
    const incompleteReason = ["max_output_tokens", "content_filter"].includes(rawIncompleteReason) ? rawIncompleteReason : null
    totalInput += Math.max(0, Number(data?.usage?.input_tokens) || 0)
    totalOutput += Math.max(0, Number(data?.usage?.output_tokens) || 0)
    totalCachedInput += Math.max(0, Number(data?.usage?.input_tokens_details?.cached_tokens) || 0)
    totalCacheWrite += Math.max(0, Number(data?.usage?.input_tokens_details?.cache_write_tokens ?? data?.usage?.cache_write_tokens) || 0)
    if (providerResponseStatus === "incomplete") {
      const errorCode = incompleteReason === "max_output_tokens" ? "ai_output_limit_reached" : "ai_provider_incomplete_response"
      await recordCall("failed", data?.usage, errorCode, undefined, typeof data?.model === "string" ? data.model : undefined, providerRequestId, true, providerResponseStatus, incompleteReason)
      return failWithState(Object.assign(new Error(errorCode), { code: errorCode }))
    }
    if (providerResponseStatus === "failed" || providerResponseStatus === "cancelled") {
      const errorCode = "ai_provider_response_failed"
      await recordCall("failed", data?.usage, errorCode, undefined, typeof data?.model === "string" ? data.model : undefined, providerRequestId, true, providerResponseStatus)
      return failWithState(Object.assign(new Error(errorCode), { code: errorCode }))
    }
    await recordCall("succeeded", data?.usage, undefined, undefined, typeof data?.model === "string" ? data.model : undefined, providerRequestId, true, providerResponseStatus)
    estimateCalibrationFactor = nextEstimateCalibration(estimateCalibrationFactor, Math.max(0, Number(data?.usage?.input_tokens) || 0), estimatedInputTokens)
    if (totalInput + totalOutput > HUB_TURN_TOKEN_BUDGET) return failWithState(new Error("ai_turn_token_budget_exceeded"))
    const output = Array.isArray(data?.output) ? data.output : []
    for (const item of output) {
      if (item?.type === "tool_search_output" && item?.execution === "server" && item?.status === "completed") {
        const names = discoveredNames(Array.isArray(item.tools) ? item.tools : []).filter((name) => available.has(name))
        for (const name of names) discovered.add(name)
        if (names.length) input.onToolDiscovery?.({ callIndex, toolNames: [...new Set(names)].slice(0, 32) })
      }
    }
    const calls = output.filter((item: any) => item?.type === "function_call")
    if (!calls.length) {
      const text = responseText(data)
      if (!text) return failWithState(new Error("ai_empty_response"))
      return { text, steps: step, toolCalls, inputTokens: totalInput, outputTokens: totalOutput, cachedInputTokens: totalCachedInput, cacheWriteTokens: totalCacheWrite, toolResults, finalizedFromReceipts }
    }
    if (useFinalization) return failWithState(new Error("hub_finalization_returned_tool_call"))
    const functionCallOutputs: any[] = []
    const previousReceiptCount = toolResults.length
    for (const call of calls) {
      const name = String(call.name || "")
      if (stopAfterToolResult) {
        functionCallOutputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ok: false, error: "hub_loop_stopped_after_pending_or_irreversible_result" }) })
        continue
      }
      let args: any = {}
      try { args = JSON.parse(String(call.arguments || "{}")) } catch { return failWithState(new Error("ai_tool_arguments_invalid")) }
      const tool = available.get(name)
      if (!tool || !discovered.has(name)) {
        functionCallOutputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ok: false, error: "tool_not_discovered" }) })
        continue
      }
      const signature = createHash("sha256").update(`${name}:${JSON.stringify(args)}`).digest("hex")
      if (seenCalls.has(signature)) {
        const prior = successfulResultsByTool.get(name)
        if (prior) {
          functionCallOutputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(prior.modelOutput ?? null) })
          stopAfterToolResult = true
        } else functionCallOutputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ok: false, error: "repeated_tool_call_stopped" }) })
        continue
      }
      const priorSuccess = successfulResultsByTool.get(name)
      if (priorSuccess && !hasNewOperationInput(tool, priorSuccess.args, args)) {
        // A model retry with no new structured target must not execute a
        // completed write again or replace its receipt with a clarification.
        functionCallOutputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(priorSuccess.modelOutput ?? null) })
        stopAfterToolResult = true
        continue
      }
      seenCalls.add(signature)
      toolCalls += 1
      let executionResult: unknown
      const capabilityStartedAt = Date.now()
      const argumentSummary = summarizeCapabilityArguments(args)
      input.onCapabilityEvent?.({ capability: name, action: tool.routeAction, workflowId: tool.workflowId, callId: String(call.call_id || "").slice(0, 120) || null, callIndex, status: "started", argumentSummary })
      try {
        executionResult = await tool.execute(args)
        const envelope = executionResult && typeof executionResult === "object" ? executionResult as any : null
        const evidence = envelope?.__hubCreatorResult && typeof envelope.__hubCreatorResult === "object" ? envelope.__hubCreatorResult : envelope
        const disposition = String(evidence?.disposition || "")
        const failed = evidence?.ok === false || disposition === "failed" || disposition === "blocked" || disposition === "cancelled"
        const capabilityStatus = failed ? disposition === "blocked" ? "blocked" : "failed"
          : disposition === "awaiting_input" ? "awaiting_input"
            : disposition === "awaiting_confirmation" ? "awaiting_confirmation"
              : disposition === "active" && Array.isArray(evidence?.evidenceSteps) && evidence.evidenceSteps.some((item: any) => item?.status === "succeeded") ? "partial" : "succeeded"
        const failure = failed ? sanitizedCapabilityFailure(evidence, "registered_capability_handler") : {}
        input.onCapabilityEvent?.({ capability: name, action: tool.routeAction, workflowId: tool.workflowId, callId: String(call.call_id || "").slice(0, 120) || null, callIndex, status: capabilityStatus, ...(disposition ? { disposition } : {}), ...failure, durationMs: Date.now() - capabilityStartedAt, evidenceToolNames: Array.isArray(evidence?.evidenceSteps) ? evidence.evidenceSteps.map((step: any) => String(step?.toolName || "")).filter(Boolean).slice(0, 8) : [], argumentSummary })
      }
      catch (error) {
        const errorDetails = sanitizeAiHubException(error)
        input.onCapabilityEvent?.({ capability: name, action: tool.routeAction, workflowId: tool.workflowId, callId: String(call.call_id || "").slice(0, 120) || null, callIndex, status: "failed", errorCode: errorDetails?.code || "tool_execution_failed", failureStage: "capability_handler", durationMs: Date.now() - capabilityStartedAt, errorDetails, argumentSummary })
        executionResult = { ok: false, disposition: "failed", errorCode: errorDetails?.code || "tool_execution_failed", failureStage: "capability_handler", errorDetails }
      }
      const envelope = executionResult && typeof executionResult === "object" ? executionResult as any : null
      const wrapped = envelope && Object.prototype.hasOwnProperty.call(envelope, "__hubModelOutput")
        && Object.prototype.hasOwnProperty.call(envelope, "__hubCreatorResult")
      const result = wrapped ? envelope.__hubCreatorResult : executionResult
      const modelOutput = wrapped ? envelope.__hubModelOutput : executionResult
      const effect = tool.effectForArguments?.(args) || tool.effect
      toolResults.push({ name, args: tool.routeArguments ? tool.routeArguments(args) : args, result, ...(tool.routeAction ? { action: tool.routeAction } : {}), ...(effect ? { effect } : {}) })
      if (isSuccessfulReceipt(result)) successfulResultsByTool.set(name, { args, result, modelOutput })
      if (result && typeof result === "object" && (result as any).stopLoop === true) stopAfterToolResult = true
      functionCallOutputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(modelOutput ?? null) })
    }
    const continuationContext = compactResponsesHubContinuationPrompt(input.prompt)
    const priorReceipts = toolResults.slice(0, previousReceiptCount).map(compactCapabilityReceipt)
    conversationInput = [
      { role: "user", content: JSON.stringify({ context: continuationContext, completedCapabilityReceipts: priorReceipts }) },
      ...calls,
      ...functionCallOutputs,
    ]
  }
  return failWithState(new Error("ai_agent_step_limit_reached"))
}

export async function evaluateResponsesHubAnswer(input: {
  prompt: string
  candidate: string
  disposition: string
  language: "pt" | "en"
  evidence: Array<{ tool: string; status: string; summary: string }>
  deliverables?: Array<{ key: string; kind: string; language: string; content: string }>
  fetchImpl?: typeof fetch
  apiKey?: string
  model: string
  reasoningEffort?: string
  onModelCall?(event: { model: string; requestedModel?: string; reasoningEffort: string | null; inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number; providerRequestId?: string | null; providerResponseStatus?: string; incompleteReason?: string | null; durationMs: number; status: "succeeded" | "failed"; errorCode?: string; providerError?: SanitizedAiHubException }): void
}): Promise<{ text: string; deliverables: Array<{ key: string; kind: string; language: string; content: string }>; inputTokens: number; outputTokens: number }> {
  if (!input.candidate.trim()) throw new Error("hub_evaluator_empty_candidate")
  const apiKey = input.apiKey ?? process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error("ai_not_configured")
  const schema = {
      type: "object", additionalProperties: false, required: ["verdict", "response", "deliverables"],
    properties: {
      verdict: { type: "string", enum: ["keep", "correct"] },
      response: { type: "string", minLength: 1 },
        deliverables: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["key", "kind", "language", "content"], properties: { key: { type: "string", maxLength: 80 }, kind: { type: "string", maxLength: 40 }, language: { type: "string", maxLength: 60 }, content: { type: "string", maxLength: 6000 } } } },
    },
  }
  const languageInstruction = input.language === "pt" ? "Write conversational narration in Brazilian Portuguese." : "Write conversational narration in English."
  const callStartedAt = Date.now()
  let result: Response
  try { result = await postOpenAiResponses(input.fetchImpl ?? fetch, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(30_000),
  }, {
      model: input.model,
      ...(input.reasoningEffort ? { reasoning: { effort: input.reasoningEffort } } : {}),
      instructions: `Review the Hub reply and every produced deliverable against the exact request, separate conversation and content languages, workflow disposition, and actual operation evidence. ${languageInstruction} Check bios, pitches, templates and their requested language. Never invent facts, promise action, or claim success without evidence. Correct factual, completeness, or language errors in returned deliverable content when safe; do not initiate or repeat operations. Keep kind and language unchanged. If correction requires an irreversible action, provide corrected text only; never perform that action.`,
      input: JSON.stringify({ request: input.prompt, proposedReply: input.candidate, workflowDisposition: input.disposition, actualToolEvidence: input.evidence.slice(0, 12), deliverables: (input.deliverables || []).slice(0, 8).map((item) => ({ ...item, content: item.content.slice(0, 6000) })) }),
      text: { format: { type: "json_schema", name: "hub_response_evaluation", strict: true, schema } },
      max_output_tokens: 700,
      store: false,
    }) } catch (error) {
    input.onModelCall?.({ model: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens: 0, outputTokens: 0, durationMs: Date.now() - callStartedAt, status: "failed", errorCode: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "request_failed" })
    throw error
  }
  if (!result.ok) {
    const providerRequestId = result.headers.get("x-request-id") || null
    let providerError: SanitizedResponsesApiError | undefined
    try { providerError = sanitizeResponsesApiError({ ...(await result.json()), status: result.status, providerRequestId }) } catch { /* Provider error body is optional and never logged raw. */ }
    const errorCode = result.status === 429 ? "rate_limited" : `http_${result.status}`
    input.onModelCall?.({ model: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens: 0, outputTokens: 0, providerRequestId, durationMs: Date.now() - callStartedAt, status: "failed", errorCode, providerError: providerError as SanitizedAiHubException | undefined })
    throw Object.assign(new Error(result.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error"), { status: result.status, providerRequestId, cause: providerError })
  }
  const data: any = await result.json()
  const providerResponseStatus = typeof data?.status === "string" ? data.status.slice(0, 40) : "unknown"
  const rawIncompleteReason = String(data?.incomplete_details?.reason || "")
  const incompleteReason = ["max_output_tokens", "content_filter"].includes(rawIncompleteReason) ? rawIncompleteReason : null
  if (providerResponseStatus === "incomplete" || providerResponseStatus === "failed" || providerResponseStatus === "cancelled") {
    const errorCode = providerResponseStatus === "incomplete" && incompleteReason === "max_output_tokens" ? "ai_output_limit_reached" : "ai_provider_incomplete_response"
    input.onModelCall?.({
      model: typeof data?.model === "string" ? data.model : input.model, requestedModel: input.model, reasoningEffort: input.reasoningEffort || null,
      inputTokens: Math.max(0, Number(data?.usage?.input_tokens) || 0), outputTokens: Math.max(0, Number(data?.usage?.output_tokens) || 0),
      cachedInputTokens: Math.max(0, Number(data?.usage?.input_tokens_details?.cached_tokens) || 0),
      cacheWriteTokens: Math.max(0, Number(data?.usage?.input_tokens_details?.cache_write_tokens ?? data?.usage?.cache_write_tokens) || 0),
      providerRequestId: result.headers.get("x-request-id") || (typeof data?.id === "string" ? data.id : null),
      providerResponseStatus, incompleteReason, durationMs: Date.now() - callStartedAt, status: "failed", errorCode,
    })
    throw Object.assign(new Error(errorCode), { code: errorCode })
  }
  input.onModelCall?.({
    model: typeof data?.model === "string" ? data.model : input.model, requestedModel: input.model, reasoningEffort: input.reasoningEffort || null,
    inputTokens: Math.max(0, Number(data?.usage?.input_tokens) || 0),
    outputTokens: Math.max(0, Number(data?.usage?.output_tokens) || 0),
    cachedInputTokens: Math.max(0, Number(data?.usage?.input_tokens_details?.cached_tokens) || 0),
    cacheWriteTokens: Math.max(0, Number(data?.usage?.input_tokens_details?.cache_write_tokens ?? data?.usage?.cache_write_tokens) || 0),
    providerRequestId: result.headers.get("x-request-id") || (typeof data?.id === "string" ? data.id : null),
    providerResponseStatus, durationMs: Date.now() - callStartedAt, status: "succeeded",
  })
  const raw = responseText(data)
  let evaluation: any
  try { evaluation = JSON.parse(raw) } catch { throw new Error("hub_evaluator_invalid_response") }
  const inputTokens = Math.max(0, Number(data?.usage?.input_tokens) || 0)
  const outputTokens = Math.max(0, Number(data?.usage?.output_tokens) || 0)
  const corrected = evaluation?.verdict === "correct" ? String(evaluation.response || "").trim() : input.candidate.trim()
  if (!corrected) throw new Error("hub_evaluator_empty_response")
  const deliverables = Array.isArray(evaluation?.deliverables) ? evaluation.deliverables.slice(0, 8).map((item: any) => ({ key: String(item.key || "").slice(0, 80), kind: String(item.kind || "content").slice(0, 40), language: String(item.language || "").slice(0, 60), content: String(item.content || "").slice(0, 6000) })) : []
  return { text: corrected, deliverables, inputTokens, outputTokens }
}

export async function summarizeResponsesHubConversation(input: {
  previousSummary: string
  messages: Array<{ role: "user" | "assistant"; content: string }>
  fetchImpl?: typeof fetch
  apiKey?: string
  model: string
  reasoningEffort?: string
  onModelCall?(event: { model: string; requestedModel?: string; reasoningEffort: string | null; inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number; providerRequestId?: string | null; durationMs: number; status: "succeeded" | "failed"; errorCode?: string; providerError?: SanitizedAiHubException }): void
}): Promise<{ summary: string; inputTokens: number; outputTokens: number }> {
  if (!input.messages.length) return { summary: input.previousSummary, inputTokens: 0, outputTokens: 0 }
  const apiKey = input.apiKey ?? process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error("ai_not_configured")
  const callStartedAt = Date.now()
  let response: Response
  try { response = await postOpenAiResponses(input.fetchImpl ?? fetch, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(25_000),
  }, {
      model: input.model,
      ...(input.reasoningEffort ? { reasoning: { effort: input.reasoningEffort } } : {}),
      instructions: "Update a concise continuity summary for this creator conversation. Preserve explicit goals, preferences, brands and templates mentioned, recipient choices without email addresses, draft/results references, requested content languages, decisions, and unresolved questions. Distinguish completed actions from pending ones. Never infer facts or permissions. Do not include secrets, street addresses, login/recovery data, email addresses, or internal routing details. Keep the summary under 1,200 words.",
      input: JSON.stringify({ existingSummary: input.previousSummary.slice(0, 5000), olderMessages: input.messages.slice(-24).map((message) => ({ role: message.role, content: message.content.slice(0, 1800) })) }),
      max_output_tokens: 800,
      store: false,
    }) } catch (error) {
    input.onModelCall?.({ model: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens: 0, outputTokens: 0, durationMs: Date.now() - callStartedAt, status: "failed", errorCode: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "request_failed" })
    throw error
  }
  if (!response.ok) {
    const providerRequestId = response.headers.get("x-request-id") || null
    let providerError: SanitizedResponsesApiError | undefined
    try { providerError = sanitizeResponsesApiError({ ...(await response.json()), status: response.status, providerRequestId }) } catch { /* Provider error body is optional and never logged raw. */ }
    const errorCode = response.status === 429 ? "rate_limited" : `http_${response.status}`
    input.onModelCall?.({ model: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens: 0, outputTokens: 0, providerRequestId, durationMs: Date.now() - callStartedAt, status: "failed", errorCode, providerError: providerError as SanitizedAiHubException | undefined })
    throw Object.assign(new Error(response.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error"), { status: response.status, providerRequestId, cause: providerError })
  }
  const data: any = await response.json()
  const summary = responseText(data).slice(0, 5000)
  if (!summary) throw new Error("hub_summary_empty")
  const inputTokens = Math.max(0, Number(data?.usage?.input_tokens) || 0)
  const outputTokens = Math.max(0, Number(data?.usage?.output_tokens) || 0)
  const cachedInputTokens = Math.max(0, Number(data?.usage?.input_tokens_details?.cached_tokens) || 0)
  const cacheWriteTokens = Math.max(0, Number(data?.usage?.input_tokens_details?.cache_write_tokens ?? data?.usage?.cache_write_tokens) || 0)
  input.onModelCall?.({ model: typeof data?.model === "string" ? data.model : input.model, requestedModel: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens, outputTokens, cachedInputTokens, cacheWriteTokens, providerRequestId: response.headers.get("x-request-id") || (typeof data?.id === "string" ? data.id : null), durationMs: Date.now() - callStartedAt, status: "succeeded" })
  return {
    summary,
    inputTokens,
    outputTokens,
  }
}
