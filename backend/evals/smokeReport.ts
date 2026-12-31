import { mkdir, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { sanitizeAiHubException, summarizeCapabilityArguments } from "../src/services/aiTeamResponsesHub.js"

export function sanitizeSmokeResponse(value: unknown) {
  return String(value || "")
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|rk|proj|org)-[a-z0-9_-]{8,}\b/gi, "[credential redacted]")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "[email redacted]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url redacted]")
    .replace(/\b[a-f\d]{24}\b/gi, "[id redacted]")
    .replace(/\b(password|secret|api[_ -]?key|access[_ -]?token)\s*[:=]\s*[^\s,;]+/gi, "$1: [redacted]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .slice(0, 4000)
}

/** Persist a compact, privacy-safe report before an isolated smoke database is dropped. */
export async function persistSmokeReport(path: string, input: {
  status: "passed" | "failed"
  model?: string
  reasoningEffort?: string
  error?: unknown
  capabilities?: Array<{ name: string; args?: Record<string, unknown>; argumentSummary?: Record<string, unknown>; result?: any; status?: string; disposition?: string; errorCode?: string; workflowId?: string | null; evidenceToolNames?: string[]; durationMs?: number }>
  modelCalls?: Array<Record<string, any>>
  providerRequests?: Array<Record<string, any>>
  creditEvents?: Array<Record<string, any>>
  turns?: Array<{ turn: number; checks: Record<string, boolean>; failedChecks?: string[]; response?: string; [key: string]: unknown }>
  assertions?: Record<string, unknown>
}) {
  const report = {
    generatedAt: new Date().toISOString(),
    status: input.status,
    model: input.model || null,
    reasoningEffort: input.reasoningEffort || null,
    error: sanitizeAiHubException(input.error) || null,
    capabilities: (input.capabilities || []).slice(0, 40).map((event) => ({
      name: String(event.name || "unknown").slice(0, 100),
      status: String(event.status || event.result?.disposition || (event.result?.ok === false ? "failed" : "unknown")).slice(0, 40),
      durationMs: Number(event.durationMs) || 0,
      workflowId: typeof event.workflowId === "string" ? event.workflowId.slice(0, 100) : null,
      arguments: event.argumentSummary || summarizeCapabilityArguments(event.args || {}),
      receipt: {
        ok: typeof event.result?.ok === "boolean" ? event.result.ok : null,
        disposition: typeof event.result?.disposition === "string" ? event.result.disposition.slice(0, 40) : null,
        workflowId: typeof event.result?.workflowId === "string" ? event.result.workflowId.slice(0, 100) : null,
        metadataKind: typeof event.result?.metadata?.kind === "string" ? event.result.metadata.kind.slice(0, 80) : null,
        errorCode: typeof (event.errorCode || event.result?.errorCode || event.result?.error) === "string"
          ? String(event.errorCode || event.result.errorCode || event.result.error).replace(/[^a-z0-9_.-]/gi, "_").slice(0, 100) : null,
        errorDetails: event.errorDetails ? sanitizeAiHubException(event.errorDetails) || null : null,
        evidenceToolNames: Array.isArray(event.evidenceToolNames) ? event.evidenceToolNames.slice(0, 20).map((name) => String(name).slice(0, 100)) : [],
        evidence: Array.isArray(event.result?.evidenceSteps) ? event.result.evidenceSteps.slice(0, 20).map((step: any) => ({
          kind: String(step?.kind || "").slice(0, 40), toolName: String(step?.toolName || "").slice(0, 100), status: String(step?.status || "").slice(0, 40),
        })) : [],
      },
    })),
    modelCalls: (input.modelCalls || []).slice(0, 40).map((call) => ({
      callIndex: Number.isFinite(Number(call.callIndex)) ? Number(call.callIndex) : null,
      model: typeof call.model === "string" ? call.model.slice(0, 80) : null,
      reasoningEffort: typeof call.reasoningEffort === "string" ? call.reasoningEffort.slice(0, 20) : null,
      status: String(call.status || "unknown").slice(0, 30),
      errorCode: typeof call.errorCode === "string" ? call.errorCode.slice(0, 100) : null,
      inputTokens: Number(call.inputTokens) || 0,
      cachedInputTokens: Number(call.cachedInputTokens) || 0,
      outputTokens: Number(call.outputTokens) || 0,
      estimatedInputTokens: Number(call.estimatedInputTokens) || 0,
      budgetUsedTokens: Number(call.budgetUsedTokens) || 0,
      budgetRemainingTokens: Number(call.budgetRemainingTokens) || 0,
      requestOutputTokens: Number(call.requestOutputTokens) || 0,
      finalizationCall: call.finalizationCall === true,
      durationMs: Number(call.durationMs) || 0,
      estimatedCostUsd: Number.isFinite(Number(call.estimatedCostUsd)) ? Number(call.estimatedCostUsd) : null,
      providerError: call.providerError ? sanitizeAiHubException(call.providerError) || null : null,
    })),
    providerRequests: (input.providerRequests || []).slice(0, 40).map((call) => ({
      callIndex: Number.isFinite(Number(call.callIndex)) ? Number(call.callIndex) : null,
      model: typeof call.model === "string" ? call.model.slice(0, 80) : null,
      reasoningEffort: typeof call.reasoningEffort === "string" ? call.reasoningEffort.slice(0, 20) : null,
      status: String(call.status || "unknown").slice(0, 30), httpStatus: Number(call.httpStatus) || null,
      estimatedInputTokens: Number(call.estimatedInputTokens) || 0,
      requestOutputTokens: Number(call.requestOutputTokens) || 0,
      inputTokens: Number(call.inputTokens) || 0, cachedInputTokens: Number(call.cachedInputTokens) || 0,
      outputTokens: Number(call.outputTokens) || 0, durationMs: Number(call.durationMs) || 0,
      projectedCostUsd: Number(call.projectedCostUsd) || 0,
      actualCostUsd: Number.isFinite(Number(call.actualCostUsd)) ? Number(call.actualCostUsd) : null,
      providerRequestId: typeof call.providerRequestId === "string" ? call.providerRequestId.replace(/[^a-z0-9_.-]/gi, "").slice(0, 100) : null,
      errorCode: typeof call.errorCode === "string" ? call.errorCode.replace(/[^a-z0-9_.-]/gi, "_").slice(0, 100) : null,
    })),
    turns: (input.turns || []).slice(0, 8).map((turn) => ({
      ...turn,
      response: sanitizeSmokeResponse(turn.response),
    })),
    creditEvents: (input.creditEvents || []).slice(0, 80).map((event) => ({
      kind: String(event.kind || "").slice(0, 40), status: String(event.status || "").slice(0, 30),
      category: String(event.category || "").slice(0, 64), model: String(event.model || "").slice(0, 80),
      estimatedCostMicroUsd: Number(event.estimatedCostMicroUsd) || 0,
      actualCostMicroUsd: Number(event.actualCostMicroUsd) || 0,
      reservedMicroUsd: Number(event.reservedMicroUsd) || 0,
      inputTokens: Number(event.inputTokens) || 0, cachedInputTokens: Number(event.cachedInputTokens) || 0, outputTokens: Number(event.outputTokens) || 0,
      failureCode: typeof event.failureCode === "string" ? event.failureCode.slice(0, 100) : null,
    })),
    assertions: input.assertions || {},
  }
  const destination = String(path || "").trim()
  if (!destination) throw new Error("smoke_report_path_required")
  await mkdir(dirname(destination), { recursive: true, mode: 0o700 })
  await writeFile(destination, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" })
  return destination
}
