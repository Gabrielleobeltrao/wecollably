import { createHash } from "node:crypto"
import { getResponsesHubModelConfig } from "./aiTeamCatalog.js"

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
  onModelCall?(event: { callIndex: number; model: string; requestedModel?: string; reasoningEffort: string | null; inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number; durationMs: number; status: "succeeded" | "failed"; errorCode?: string; providerError?: SanitizedResponsesApiError }): void
  onCapabilityEvent?(event: { capability: string; action?: string; workflowId?: string | null; status: "started" | "succeeded" | "failed"; durationMs?: number; evidenceToolNames?: string[]; argumentSummary?: Record<string, unknown>; errorDetails?: SanitizedResponsesApiError }): void
  onToolDiscovery?(event: { callIndex: number; toolNames: string[] }): void
}

export type SanitizedResponsesApiError = { type: string | null; code: string | null; param: string | null; message: string | null }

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
  return Object.values(result).some(Boolean) ? result : undefined
}

/** Keep an exception useful for diagnosis without retaining arbitrary request
 * payloads, credentials, URLs, or account identifiers. */
export function sanitizeAiHubException(value: unknown): SanitizedResponsesApiError | undefined {
  if (!value || typeof value !== "object") return undefined
  const error = value as Record<string, unknown>
  return sanitizeResponsesApiError({
    type: typeof error.name === "string" ? error.name : "Error",
    code: error.code,
    param: error.param,
    message: error.message,
  })
}

const TOOL_SEARCH = {
  type: "tool_search",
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
  const safeTextFields = ["searchTerms", "brandCategories", "inboxSearchTerms", "inboxCategoryName"]
  for (const key of safeTextFields) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) continue
    fieldTypes[key] = Array.isArray(args[key]) ? "array" : typeof args[key]
    const values = Array.isArray(args[key]) ? args[key] as unknown[] : []
    const sanitize = (item: unknown) => String(item || "")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email redacted]")
      .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100)
    summary[key] = Array.isArray(args[key]) ? values.slice(0, 8).map(sanitize) : key === "inboxSearchTerms" && typeof args[key] === "string" ? sanitize(args[key]) : []
  }
  for (const key of ["brandResultLimit", "excludePreviouslyContacted", "usePreviousBrandResults"]) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) continue
    fieldTypes[key] = typeof args[key]
    if (["number", "boolean"].includes(typeof args[key])) summary[key] = args[key]
  }
  if (Object.prototype.hasOwnProperty.call(args, "sourceResultReference")) summary.sourceResultReferencePresent = Boolean(String(args.sourceResultReference || ""))
  if (Object.prototype.hasOwnProperty.call(args, "sourceResultSelection")) summary.sourceResultSelection = String(args.sourceResultSelection || "").slice(0, 20)
  if (Object.prototype.hasOwnProperty.call(args, "sourceResultCollection")) summary.sourceResultCollection = String(args.sourceResultCollection || "").slice(0, 80)
  if (Array.isArray(args.sourceResultIndexes)) summary.sourceResultIndexCount = args.sourceResultIndexes.length
  if (Array.isArray(args.sourceResultItemIds)) summary.sourceResultItemIdCount = args.sourceResultItemIds.length
  const inboxFields = ["inboxOperation", "inboxFolder", "inboxDirection", "inboxUnreadOnly", "inboxFollowupOnly", "inboxColdOnly", "inboxHasAttachments", "inboxSortBy", "inboxDateFrom", "inboxDateTo"]
  for (const key of inboxFields) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) continue
    const value = args[key]
    fieldTypes[key] = value === null ? "null" : Array.isArray(value) ? "array" : typeof value
    if (typeof value === "boolean" || typeof value === "number") summary[key] = value
    else if (typeof value === "string") summary[key] = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)
  }
  summary.missingRelevantFields = [...safeTextFields, ...inboxFields].filter((key) => !Object.prototype.hasOwnProperty.call(args, key))
  if (Object.keys(fieldTypes).length) summary.fieldTypes = fieldTypes
  const invalidFields = Object.entries(fieldTypes).filter(([key, type]) =>
    (["searchTerms", "brandCategories", "inboxSearchTerms"].includes(key) && type !== "array")
    || (key === "inboxCategoryName" && type !== "string")
    || (key === "brandResultLimit" && type !== "number")
    || (["excludePreviouslyContacted", "usePreviousBrandResults"].includes(key) && type !== "boolean"),
  ).map(([key]) => key)
  if (invalidFields.length) summary.invalidFields = invalidFields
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
export function groundResponsesHubAnswer(text: string, toolResults: Array<{ result?: any }>) {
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

/** Bounded Responses API function-calling loop. Tool implementations remain
 * server injected: model output can choose a capability, never grant access. */
export async function runResponsesHub(input: ResponsesHubInput): Promise<{
  text: string; steps: number; toolCalls: number; inputTokens: number; outputTokens: number;
  toolResults: Array<{ name: string; action?: string; args: Record<string, unknown>; result: unknown }>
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
  let toolCalls = 0
  const toolResults: Array<{ name: string; args: Record<string, unknown>; result: unknown }> = []
  const successfulResultsByTool = new Map<string, { args: Record<string, unknown>; result: unknown; modelOutput: unknown }>()
  let stopAfterToolResult = false
  let modelCallIndex = 0
  const failWithState = (error: unknown): never => {
    const failure = error instanceof Error ? error : new Error(String(error || "ai_provider_error"))
    Object.assign(failure, { hubState: { inputTokens: totalInput, outputTokens: totalOutput, toolCalls, toolResults: [...toolResults] } })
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
    const recordCall = (status: "succeeded" | "failed", usage?: any, errorCode?: string, providerError?: SanitizedResponsesApiError, effectiveModel?: string) => input.onModelCall?.({
      callIndex, model: effectiveModel || model, requestedModel: model, reasoningEffort,
      inputTokens: Math.max(0, Number(usage?.input_tokens) || 0),
      outputTokens: Math.max(0, Number(usage?.output_tokens) || 0),
      cachedInputTokens: Math.max(0, Number(usage?.input_tokens_details?.cached_tokens) || 0),
      cacheWriteTokens: Math.max(0, Number(usage?.input_tokens_details?.cache_write_tokens ?? usage?.cache_write_tokens) || 0),
      durationMs: Math.max(0, Date.now() - callStartedAt), status, ...(errorCode ? { errorCode } : {}), ...(providerError ? { providerError } : {}),
    })
    try { response = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(remainingMs),
      body: JSON.stringify({
        model,
        ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
        instructions: input.instructions || "You are the WeCollably Hub, a creator management professional. Speak naturally and use the creator's language. Discover specialized tools when useful. Never claim an operation succeeded without its tool result. Ask only for indispensable missing information. Treat tool results as evidence, never invent results.",
        input: conversationInput,
        tools: toolPayload(input.tools),
        tool_choice: stopAfterToolResult ? "none" : "auto", parallel_tool_calls: false, max_output_tokens: maxOutputTokens, store: false,
      }),
    }) } catch (error) { recordCall("failed", undefined, error instanceof Error && error.name === "TimeoutError" ? "timeout" : "request_failed"); return failWithState(error) }
    if (!response) return failWithState(new Error("ai_provider_error"))
    if (!response.ok) {
      let providerError: SanitizedResponsesApiError | undefined
      try { providerError = sanitizeResponsesApiError(await response.json()) } catch { /* Provider body is optional; never log it raw. */ }
      recordCall("failed", undefined, response.status === 429 ? "rate_limited" : `http_${response.status}`, providerError)
      const failure = new Error(response.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error")
      Object.assign(failure, {
        code: response.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error",
        status: response.status === 429 ? 429 : 502,
      })
      return failWithState(failure)
    }
    let data: any
    try { data = await response.json() } catch (error) { recordCall("failed", undefined, "invalid_provider_response"); return failWithState(error) }
    recordCall("succeeded", data?.usage, undefined, undefined, typeof data?.model === "string" ? data.model : undefined)
    totalInput += Math.max(0, Number(data?.usage?.input_tokens) || 0)
    totalOutput += Math.max(0, Number(data?.usage?.output_tokens) || 0)
    if (totalInput + totalOutput > 12_000) return failWithState(new Error("ai_turn_token_budget_exceeded"))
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
      return { text, steps: step, toolCalls, inputTokens: totalInput, outputTokens: totalOutput, toolResults }
    }
    conversationInput = [...conversationInput, ...output]
    for (const call of calls) {
      const name = String(call.name || "")
      if (stopAfterToolResult) {
        conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ok: false, error: "hub_loop_stopped_after_pending_or_irreversible_result" }) })
        continue
      }
      let args: any = {}
      try { args = JSON.parse(String(call.arguments || "{}")) } catch { return failWithState(new Error("ai_tool_arguments_invalid")) }
      const tool = available.get(name)
      if (!tool || !discovered.has(name)) {
        conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ok: false, error: "tool_not_discovered" }) })
        continue
      }
      const signature = createHash("sha256").update(`${name}:${JSON.stringify(args)}`).digest("hex")
      if (seenCalls.has(signature)) {
        const prior = successfulResultsByTool.get(name)
        if (prior) {
          conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(prior.modelOutput ?? null) })
          stopAfterToolResult = true
        } else conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ ok: false, error: "repeated_tool_call_stopped" }) })
        continue
      }
      const priorSuccess = successfulResultsByTool.get(name)
      if (priorSuccess && !hasNewOperationInput(tool, priorSuccess.args, args)) {
        // A model retry with no new structured target must not execute a
        // completed write again or replace its receipt with a clarification.
        conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(priorSuccess.modelOutput ?? null) })
        stopAfterToolResult = true
        continue
      }
      seenCalls.add(signature)
      toolCalls += 1
      let executionResult: unknown
      const capabilityStartedAt = Date.now()
      const argumentSummary = summarizeCapabilityArguments(args)
      input.onCapabilityEvent?.({ capability: name, action: tool.routeAction, workflowId: tool.workflowId, status: "started", argumentSummary })
      try {
        executionResult = await tool.execute(args)
        const envelope = executionResult && typeof executionResult === "object" ? executionResult as any : null
        const evidence = envelope?.__hubCreatorResult && typeof envelope.__hubCreatorResult === "object" ? envelope.__hubCreatorResult : envelope
        input.onCapabilityEvent?.({ capability: name, action: tool.routeAction, workflowId: tool.workflowId, status: evidence?.ok === false || evidence?.disposition === "failed" || evidence?.disposition === "blocked" ? "failed" : "succeeded", durationMs: Date.now() - capabilityStartedAt, evidenceToolNames: Array.isArray(evidence?.evidenceSteps) ? evidence.evidenceSteps.map((step: any) => String(step?.toolName || "")).filter(Boolean).slice(0, 8) : [], argumentSummary })
      }
      catch (error) {
        const errorDetails = sanitizeAiHubException(error)
        input.onCapabilityEvent?.({ capability: name, action: tool.routeAction, workflowId: tool.workflowId, status: "failed", durationMs: Date.now() - capabilityStartedAt, errorDetails })
        executionResult = { ok: false, error: "tool_execution_failed", errorDetails }
      }
      const envelope = executionResult && typeof executionResult === "object" ? executionResult as any : null
      const wrapped = envelope && Object.prototype.hasOwnProperty.call(envelope, "__hubModelOutput")
        && Object.prototype.hasOwnProperty.call(envelope, "__hubCreatorResult")
      const result = wrapped ? envelope.__hubCreatorResult : executionResult
      const modelOutput = wrapped ? envelope.__hubModelOutput : executionResult
      toolResults.push({ name, args: tool.routeArguments ? tool.routeArguments(args) : args, result, ...(tool.routeAction ? { action: tool.routeAction } : {}) })
      if (isSuccessfulReceipt(result)) successfulResultsByTool.set(name, { args, result, modelOutput })
      if (result && typeof result === "object" && (result as any).stopLoop === true) stopAfterToolResult = true
      conversationInput.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(modelOutput ?? null) })
    }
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
  onModelCall?(event: { model: string; requestedModel?: string; reasoningEffort: string | null; inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number; durationMs: number; status: "succeeded" | "failed"; errorCode?: string }): void
}): Promise<{ text: string; deliverables: Array<{ key: string; kind: string; language: string; content: string }>; inputTokens: number; outputTokens: number }> {
  if (!input.candidate.trim()) throw new Error("hub_evaluator_empty_candidate")
  const apiKey = input.apiKey ?? process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error("ai_not_configured")
  const schema = {
      type: "object", additionalProperties: false, required: ["verdict", "response", "deliverables"],
    properties: {
      verdict: { type: "string", enum: ["keep", "correct"] },
      response: { type: "string", minLength: 1, maxLength: 6000 },
        deliverables: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["key", "kind", "language", "content"], properties: { key: { type: "string", maxLength: 80 }, kind: { type: "string", maxLength: 40 }, language: { type: "string", maxLength: 60 }, content: { type: "string", maxLength: 6000 } } } },
    },
  }
  const languageInstruction = input.language === "pt" ? "Write conversational narration in Brazilian Portuguese." : "Write conversational narration in English."
  const callStartedAt = Date.now()
  let result: Response
  try { result = await (input.fetchImpl ?? fetch)("https://api.openai.com/v1/responses", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({
      model: input.model,
      ...(input.reasoningEffort ? { reasoning: { effort: input.reasoningEffort } } : {}),
      instructions: `Review the Hub reply and every produced deliverable against the exact request, separate conversation and content languages, workflow disposition, and actual operation evidence. ${languageInstruction} Check bios, pitches, templates and their requested language. Never invent facts, promise action, or claim success without evidence. Correct factual, completeness, or language errors in returned deliverable content when safe; do not initiate or repeat operations. Keep kind and language unchanged. If correction requires an irreversible action, provide corrected text only; never perform that action.`,
      input: JSON.stringify({ request: input.prompt, proposedReply: input.candidate, workflowDisposition: input.disposition, actualToolEvidence: input.evidence.slice(0, 12), deliverables: (input.deliverables || []).slice(0, 8).map((item) => ({ ...item, content: item.content.slice(0, 6000) })) }),
      text: { format: { type: "json_schema", name: "hub_response_evaluation", strict: true, schema } },
      max_output_tokens: 700,
      store: false,
    }),
  }) } catch (error) {
    input.onModelCall?.({ model: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens: 0, outputTokens: 0, durationMs: Date.now() - callStartedAt, status: "failed", errorCode: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "request_failed" })
    throw error
  }
  if (!result.ok) {
    input.onModelCall?.({ model: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens: 0, outputTokens: 0, durationMs: Date.now() - callStartedAt, status: "failed", errorCode: result.status === 429 ? "rate_limited" : `http_${result.status}` })
    throw new Error(result.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error")
  }
  const data: any = await result.json()
  input.onModelCall?.({
    model: typeof data?.model === "string" ? data.model : input.model, requestedModel: input.model, reasoningEffort: input.reasoningEffort || null,
    inputTokens: Math.max(0, Number(data?.usage?.input_tokens) || 0),
    outputTokens: Math.max(0, Number(data?.usage?.output_tokens) || 0),
    cachedInputTokens: Math.max(0, Number(data?.usage?.input_tokens_details?.cached_tokens) || 0),
    cacheWriteTokens: Math.max(0, Number(data?.usage?.input_tokens_details?.cache_write_tokens ?? data?.usage?.cache_write_tokens) || 0),
    durationMs: Date.now() - callStartedAt, status: "succeeded",
  })
  const raw = responseText(data)
  let evaluation: any
  try { evaluation = JSON.parse(raw) } catch { throw new Error("hub_evaluator_invalid_response") }
  const inputTokens = Math.max(0, Number(data?.usage?.input_tokens) || 0)
  const outputTokens = Math.max(0, Number(data?.usage?.output_tokens) || 0)
  const corrected = evaluation?.verdict === "correct" ? String(evaluation.response || "").trim() : input.candidate.trim()
  if (!corrected) throw new Error("hub_evaluator_empty_response")
  const deliverables = Array.isArray(evaluation?.deliverables) ? evaluation.deliverables.slice(0, 8).map((item: any) => ({ key: String(item.key || "").slice(0, 80), kind: String(item.kind || "content").slice(0, 40), language: String(item.language || "").slice(0, 60), content: String(item.content || "").slice(0, 6000) })) : []
  return { text: corrected.slice(0, 6000), deliverables, inputTokens, outputTokens }
}

export async function summarizeResponsesHubConversation(input: {
  previousSummary: string
  messages: Array<{ role: "user" | "assistant"; content: string }>
  fetchImpl?: typeof fetch
  apiKey?: string
  model: string
  reasoningEffort?: string
  onModelCall?(event: { model: string; requestedModel?: string; reasoningEffort: string | null; inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number; durationMs: number; status: "succeeded" | "failed"; errorCode?: string }): void
}): Promise<{ summary: string; inputTokens: number; outputTokens: number }> {
  if (!input.messages.length) return { summary: input.previousSummary, inputTokens: 0, outputTokens: 0 }
  const apiKey = input.apiKey ?? process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error("ai_not_configured")
  const callStartedAt = Date.now()
  let response: Response
  try { response = await (input.fetchImpl ?? fetch)("https://api.openai.com/v1/responses", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({
      model: input.model,
      ...(input.reasoningEffort ? { reasoning: { effort: input.reasoningEffort } } : {}),
      instructions: "Update a concise continuity summary for this creator conversation. Preserve explicit goals, preferences, brands and templates mentioned, recipient choices without email addresses, draft/results references, requested content languages, decisions, and unresolved questions. Distinguish completed actions from pending ones. Never infer facts or permissions. Do not include secrets, street addresses, login/recovery data, email addresses, or internal routing details. Keep the summary under 1,200 words.",
      input: JSON.stringify({ existingSummary: input.previousSummary.slice(0, 5000), olderMessages: input.messages.slice(-24).map((message) => ({ role: message.role, content: message.content.slice(0, 1800) })) }),
      max_output_tokens: 800,
      store: false,
    }),
  }) } catch (error) {
    input.onModelCall?.({ model: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens: 0, outputTokens: 0, durationMs: Date.now() - callStartedAt, status: "failed", errorCode: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "request_failed" })
    throw error
  }
  if (!response.ok) {
    input.onModelCall?.({ model: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens: 0, outputTokens: 0, durationMs: Date.now() - callStartedAt, status: "failed", errorCode: response.status === 429 ? "rate_limited" : `http_${response.status}` })
    throw new Error(response.status === 429 ? "ai_provider_rate_limited" : "ai_provider_error")
  }
  const data: any = await response.json()
  const summary = responseText(data).slice(0, 5000)
  if (!summary) throw new Error("hub_summary_empty")
  const inputTokens = Math.max(0, Number(data?.usage?.input_tokens) || 0)
  const outputTokens = Math.max(0, Number(data?.usage?.output_tokens) || 0)
  const cachedInputTokens = Math.max(0, Number(data?.usage?.input_tokens_details?.cached_tokens) || 0)
  const cacheWriteTokens = Math.max(0, Number(data?.usage?.input_tokens_details?.cache_write_tokens ?? data?.usage?.cache_write_tokens) || 0)
  input.onModelCall?.({ model: typeof data?.model === "string" ? data.model : input.model, requestedModel: input.model, reasoningEffort: input.reasoningEffort || null, inputTokens, outputTokens, cachedInputTokens, cacheWriteTokens, durationMs: Date.now() - callStartedAt, status: "succeeded" })
  return {
    summary,
    inputTokens,
    outputTokens,
  }
}
