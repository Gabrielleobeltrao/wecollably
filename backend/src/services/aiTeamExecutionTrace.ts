import { getRuntimeIdentity } from "./runtimeIdentity.js"

export type AiExecutionTraceStatus = "started" | "succeeded" | "partial" | "awaiting_input" | "awaiting_confirmation" | "failed" | "blocked"

type SafeTraceError = {
  component?: string | null
  stage?: string | null
  type?: string | null
  code?: string | null
  message?: string | null
  cause?: { type?: string | null; code?: string | null; message?: string | null } | null
  httpStatus?: number | null
  providerRequestId?: string | null
  recoverable?: boolean | null
  retryAttempt?: number | null
  stack?: string | null
}

function label(value: unknown, max = 100): string | null {
  return typeof value === "string" ? value.replace(/[^A-Za-z0-9_.:/-]/g, "_").slice(0, max) || null : null
}

function safeDiagnosticText(value: string, max: number) {
  return value
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|rk|proj|org)-[a-z0-9_-]{8,}\b/gi, "[credential redacted]")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "[email redacted]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url redacted]")
    .replace(/(?:\/Users\/[^:\s]+|\/home\/[^:\s]+|\/app\/[^:\s]+)/g, "[path]")
    .replace(/(?:\/[A-Za-z0-9._-]+){2,}(?=[:\s]|$)/g, "[path]")
    .replace(/\b(?:task|conv|user|acct)_[a-z0-9_-]{8,}\b/gi, "[id redacted]")
    .replace(/\b[a-f\d]{24}\b/gi, "[id redacted]")
    .replace(/"[^"\r\n]{48,}"|'[^'\r\n]{48,}'/g, "[content redacted]")
    .slice(0, max)
}

function safeSummary(value: unknown, depth = 0): unknown {
  if (depth > 3 || value == null) return value == null ? value : undefined
  if (typeof value === "string") return safeDiagnosticText(value, 240)
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "boolean") return value
  if (Array.isArray(value)) return value.slice(0, 16).map((item) => safeSummary(item, depth + 1))
  if (typeof value !== "object") return undefined
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !/(?:password|secret|credential|email|address|prompt|body|content|rawtext)/i.test(key))
    .slice(0, 24)
    .flatMap(([key, child]) => {
      const safe = safeSummary(child, depth + 1)
      return safe === undefined ? [] : [[label(key, 80) || "field", safe]]
    }))
}

function compactError(error: SafeTraceError | null | undefined) {
  if (!error) return null
  return {
    component: label(error.component), stage: label(error.stage), type: label(error.type), code: label(error.code),
    message: typeof error.message === "string" ? safeDiagnosticText(error.message, 400) : null,
    cause: error.cause ? {
      type: label(error.cause.type), code: label(error.cause.code),
      message: typeof error.cause.message === "string" ? safeDiagnosticText(error.cause.message, 240) : null,
    } : null,
    httpStatus: Number.isInteger(error.httpStatus) ? error.httpStatus : null,
    providerRequestId: label(error.providerRequestId, 120),
    recoverable: typeof error.recoverable === "boolean" ? error.recoverable : null,
    retryAttempt: Number.isInteger(error.retryAttempt) ? Math.max(0, Number(error.retryAttempt)) : null,
    // Stack is kept on the administrator-only execution record, not emitted to application logs.
    stack: typeof error.stack === "string" ? safeDiagnosticText(error.stack.split("\n").slice(0, 8).join("\n"), 1800) : null,
  }
}

/** Append a compact, account-safe trace event to the existing execution record.
 * Keep at most 64 events per execution; event payloads contain no prompt text. */
export function recordAiTeamExecutionTrace(execution: any, input: {
  component: string
  stage: string
  status: AiExecutionTraceStatus
  durationMs?: number
  callId?: string | null
  callIndex?: number | null
  capability?: string | null
  handler?: string | null
  workflowId?: string | null
  disposition?: string | null
  model?: string | null
  requestedModel?: string | null
  reasoningEffort?: string | null
  contextVersion?: string | null
  inputTokens?: number
  outputTokens?: number
  cachedInputTokens?: number
  cacheWriteTokens?: number
  estimatedCostUsd?: number | null
  providerRequestId?: string | null
  contextMetrics?: Record<string, unknown> | null
  argumentSummary?: Record<string, unknown> | null
  evidenceToolNames?: string[]
  error?: SafeTraceError | null
}) {
  if (!execution || typeof execution !== "object") return null
  const runtime = getRuntimeIdentity()
  const executionId = String(execution._id || "")
  const traceId = String(execution.traceId || executionId).slice(0, 80)
  if (!execution.traceId && traceId) execution.traceId = traceId
  execution.traceEventCount = Number(execution.traceEventCount || 0) + 1
  const event = {
    sequence: execution.traceEventCount,
    traceId,
    executionId: executionId || null,
    conversationId: execution.conversationId ? String(execution.conversationId) : null,
    taskId: String(execution.workflowTaskId || "") || null,
    at: new Date(),
    component: label(input.component) || "ai_engine",
    stage: label(input.stage) || "unknown",
    status: input.status,
    durationMs: input.durationMs == null ? null : Math.max(0, Number(input.durationMs) || 0),
    callId: label(input.callId, 120), callIndex: Number.isInteger(input.callIndex) ? input.callIndex : null,
    capability: label(input.capability), handler: label(input.handler), workflowId: label(input.workflowId),
    disposition: label(input.disposition),
    model: label(input.model), requestedModel: label(input.requestedModel), reasoningEffort: label(input.reasoningEffort), contextVersion: label(input.contextVersion),
    inputTokens: Math.max(0, Number(input.inputTokens) || 0), outputTokens: Math.max(0, Number(input.outputTokens) || 0),
    cachedInputTokens: Math.max(0, Number(input.cachedInputTokens) || 0), cacheWriteTokens: Math.max(0, Number(input.cacheWriteTokens) || 0),
    estimatedCostUsd: input.estimatedCostUsd == null ? null : Math.max(0, Number(input.estimatedCostUsd) || 0),
    providerRequestId: label(input.providerRequestId, 120),
    contextMetrics: safeSummary(input.contextMetrics) || null,
    argumentSummary: safeSummary(input.argumentSummary) || null,
    evidenceToolNames: (input.evidenceToolNames || []).map((name) => label(name, 100)).filter(Boolean).slice(0, 12),
    error: compactError(input.error),
    runtimeId: runtime.runtimeId, commitSha: runtime.commitSha, architectureVersion: runtime.architectureVersion,
  }
  if (Buffer.byteLength(JSON.stringify(event), "utf8") > 8_192) {
    event.contextMetrics = { truncated: true }
    event.argumentSummary = { truncated: true }
    if (Buffer.byteLength(JSON.stringify(event), "utf8") > 8_192 && event.error?.stack) {
      event.error.stack = event.error.stack.slice(0, 600)
    }
  }
  execution.traceEvents = [...(Array.isArray(execution.traceEvents) ? execution.traceEvents : []), event].slice(-64)
  console.info(JSON.stringify({ event: "ai_execution_trace", ...event, error: event.error ? { ...event.error, stack: null, cause: event.error.cause ? { ...event.error.cause, message: event.error.cause.message ? "[sanitized cause]" : null } : null } : null }))
  return event
}
