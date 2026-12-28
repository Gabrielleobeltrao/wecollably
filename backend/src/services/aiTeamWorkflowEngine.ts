import {
  runAiTeamAgentLoop,
  type AiTeamAgentLoopResult,
  type AiTeamDomainHandlerResult,
  type AiTeamPersistentIdempotency,
  type AiTeamToolResult,
  type AiTeamTypedTool,
} from "./aiTeamAgentLoop.js"
import { presentHubOperationalFallback } from "./aiTeamConversationPolicy.js"
import { getAiTeamWorkflowDefinition, type AiTeamWorkflowCompletionEvidence, type AiTeamWorkflowDefinition } from "./aiTeamWorkflowRegistry.js"

export type AiTeamRegisteredOutcome = "active" | "awaiting_input" | "awaiting_confirmation" | "completed" | "failed" | "blocked"

function evidenceMatches(evidence: AiTeamWorkflowCompletionEvidence, metadata: Record<string, any> | null, steps: Array<{ status?: string; kind?: string; toolName?: string }>) {
  if (!metadata || (evidence.metadataKind && String(metadata.kind || "") !== evidence.metadataKind)) return false
  if (evidence.metadataField && !(Array.isArray(metadata.fields) && metadata.fields.map(String).includes(evidence.metadataField))) return false
  if (evidence.metadataKey && String(metadata[evidence.metadataKey] || "") !== String(evidence.metadataValue || "")) return false
  if (evidence.metadataFields && Object.entries(evidence.metadataFields).some(([key, value]) => String(metadata[key] || "") !== value)) return false
  return steps.some((step) => String(step.toolName || "") === evidence.toolName
    && step.status === "succeeded"
    && ["tool", "workflow"].includes(String(step.kind || "")))
}

/** Resolve a registered handler result only against the selected workflow's
 * declared stops and operation receipts. This deliberately does not inspect
 * the conversational text or infer completion from a generic action name. */
export function resolveAiTeamRegisteredOutcome(input: {
  workflowId: string
  operation?: string | null
  executionStatus?: unknown
  metadata?: Record<string, any> | null
  steps?: Array<{ status?: string; kind?: string; toolName?: string }>
}): { disposition: AiTeamRegisteredOutcome; errorCode?: string } {
  const workflow = getAiTeamWorkflowDefinition(input.workflowId)
  const metadata = input.metadata && typeof input.metadata === "object" ? input.metadata : null
  const steps = input.steps || []
  const status = String(input.executionStatus || "").toLowerCase()
  if (status === "failed") return { disposition: "failed", errorCode: "workflow_handler_failed" }
  if (status === "blocked") return { disposition: "blocked", errorCode: "workflow_handler_blocked" }
  if (status === "partial") return { disposition: "active" }

  const declared = new Set(workflow.completion)
  const explicit = String(metadata?.workflowDisposition || "").toLowerCase()
  if (explicit === "failed" || explicit === "blocked") return { disposition: explicit }
  if (explicit === "active" && declared.has("user_input")) return { disposition: "active" }
  if (explicit === "awaiting_input" && declared.has("user_input")) return { disposition: "awaiting_input" }
  if (explicit === "awaiting_confirmation" && declared.has("user_confirmation")) return { disposition: "awaiting_confirmation" }
  const operationEvidence = String(input.operation || "").trim()
    ? workflow.operationCompletionEvidence?.[String(input.operation).trim()]
    : undefined
  const evidence = operationEvidence || workflow.completionEvidence || []
  const hasEvidence = evidence.some((item) => evidenceMatches(item, metadata, steps))
  // A completed operation receipt takes precedence over an interaction kind
  // that may still be present in response metadata (for example a search that
  // returned a selectable result list).
  if (hasEvidence && declared.has("tool_result")) return { disposition: "completed" }
  const kind = String(metadata?.kind || "")
  if (kind && declared.has("user_input") && (workflow.interactionKinds?.awaiting_input || []).includes(kind)) {
    return { disposition: "awaiting_input" }
  }
  if (kind && declared.has("user_confirmation") && (workflow.interactionKinds?.awaiting_confirmation || []).includes(kind)) {
    return { disposition: "awaiting_confirmation" }
  }

  const terminalRequested = explicit === "completed" || status === "succeeded"
  if (terminalRequested) {
    if (hasEvidence) return { disposition: "completed" }
    // A workflow that accepts more user input can safely pause when a
    // registered handler asks for missing information. It cannot be reported
    // complete merely because its handler returned HTTP/application success.
    if (declared.has("user_input") && steps.length === 0) return { disposition: "awaiting_input" }
    return { disposition: "failed", errorCode: "workflow_completion_evidence_missing" }
  }
  if (hasEvidence && declared.has("tool_result")) return { disposition: "completed" }
  return { disposition: "failed", errorCode: "workflow_completion_evidence_missing" }
}

/** Checklist rows are derived from registered steps, then marked only by
 * structured per-step receipts. */
export function buildAiTeamRegisteredChecklist(input: {
  workflowId: string
  disposition: AiTeamRegisteredOutcome
  steps?: Array<{ tool?: string; disposition?: string }>
}): Array<{ key: string; label: string; state: "pending" | "current" | "complete" }> {
  const workflow = getAiTeamWorkflowDefinition(input.workflowId)
  const executed = new Map((input.steps || []).map((step) => [String(step.tool || ""), String(step.disposition || "")]))
  return workflow.steps.map((step) => {
    const result = executed.get(step.id)
    const isComplete = input.disposition === "completed" || result === "continue"
    const isCurrent = input.disposition === "awaiting_input" || input.disposition === "awaiting_confirmation"
      ? !isComplete && (result === "needs_input" || result === "awaiting_confirmation" || !result)
      : input.disposition === "active" && !isComplete && !result
    return {
      key: step.id,
      label: step.label || step.id.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
      state: isComplete ? "complete" : isCurrent ? "current" : "pending",
    }
  })
}

export type AiTeamRegisteredLoopInput<TState> = {
  workflowId: string
  initialStep: string
  state: TState
  tools: ReadonlyMap<string, AiTeamTypedTool<TState>>
  canRun(permission: string, state: TState): boolean | Promise<boolean>
  maxSteps?: number
  persistentIdempotency?: AiTeamPersistentIdempotency
}

/** Execute only steps and transitions declared by the central workflow catalog. */
export async function runAiTeamRegisteredWorkflow<TState>(input: AiTeamRegisteredLoopInput<TState>): Promise<AiTeamAgentLoopResult> {
  const workflow = getAiTeamWorkflowDefinition(input.workflowId)
  const steps = new Map(workflow.steps.map((step) => [step.id, step]))
  if (!steps.has(input.initialStep)) throw new Error(`Workflow ${workflow.id} has no initial step ${input.initialStep}`)

  const guardedTools = new Map<string, AiTeamTypedTool<TState>>()
  for (const [name, tool] of input.tools) {
    const declared = steps.get(name)
    if (!declared) throw new Error(`Tool ${name} is not registered in workflow ${workflow.id}`)
    if (declared.permission !== tool.permission) throw new Error(`Permission contract mismatch for ${workflow.id}:${name}`)
    guardedTools.set(name, {
      ...tool,
      execute: async (state, previousResults) => {
        const result = await tool.execute(state, previousResults)
        // A catalog step with outgoing edges is intermediate. It may advance
        // only through `continue`; returning completed cannot close the whole
        // task just because this one operation succeeded.
        if (result.disposition === "completed" && declared.next.length > 0) {
          return { disposition: "failed", value: {
            reason: "intermediate_workflow_step_cannot_complete",
            workflowId: workflow.id,
            step: name,
          } }
        }
        const allowedCompletion = new Set(workflow.completion)
        const dispositionRequirement: Partial<Record<AiTeamToolResult["disposition"], string[]>> = {
          needs_input: ["user_input"],
          awaiting_confirmation: ["user_confirmation"],
          completed: ["tool_result", "explicit_terminal"],
        }
        const required = dispositionRequirement[result.disposition]
        if (required && !required.some((condition) => allowedCompletion.has(condition as any))) {
          return { disposition: "failed", value: {
            reason: "workflow_completion_condition_not_registered",
            workflowId: workflow.id,
            step: name,
            disposition: result.disposition,
          } }
        }
        if (result.disposition === "completed"
          && !allowedCompletion.has("explicit_terminal")
          && allowedCompletion.has("tool_result")
          && result.value === undefined) {
          return { disposition: "failed", value: {
            reason: "workflow_tool_result_missing",
            workflowId: workflow.id,
            step: name,
          } }
        }
        if (result.disposition === "continue") {
          const next = String(result.nextTool || "")
          if (!declared.next.includes(next)) {
            return { disposition: "failed", value: { reason: "workflow_transition_not_registered", workflowId: workflow.id, step: name } }
          }
        }
        return result
      },
    })
  }

  for (const step of workflow.steps) {
    if (!guardedTools.has(step.id)) throw new Error(`Registered workflow ${workflow.id} is missing step implementation ${step.id}`)
  }

  return runAiTeamAgentLoop({
    initialTool: input.initialStep,
    state: input.state,
    tools: guardedTools,
    canRun: (permission, state) => {
      const step = [...steps.values()].find((item) => item.permission === permission && guardedTools.has(item.id))
      return Boolean(step && input.canRun(permission, state))
    },
    maxSteps: input.maxSteps,
    persistentIdempotency: input.persistentIdempotency,
  })
}

/** Adapter for existing domain handlers. Their server-side authorization and
 * business validation remain authoritative; registry membership is an extra
 * orchestration contract, not a replacement for those checks. */
export async function runAiTeamRegisteredDomainHandler<T extends AiTeamDomainHandlerResult>(input: {
  workflowId: string
  name: string
  permission: string
  action: string
  responseLanguage?: "pt" | "en"
  operation?: string | (() => string)
  execute: () => Promise<T>
  canRun?: (permission: string) => boolean | Promise<boolean>
}): Promise<T> {
  const workflow = getAiTeamWorkflowDefinition(input.workflowId)
  const declared = workflow.steps.find((step) => step.id === input.name)
  if (!declared || declared.kind !== "handler" || declared.permission !== input.permission) {
    throw new Error(`Domain handler contract is not registered for ${input.workflowId}:${input.name}`)
  }
  const tool: AiTeamTypedTool<null, T> = {
    name: input.name,
    permission: declared.permission,
    idempotencyKey: () => null,
    execute: async () => {
      const value = await input.execute()
      const operation = typeof input.operation === "function" ? input.operation() : input.operation
      const outcome = resolveAiTeamRegisteredOutcome({
        workflowId: workflow.id,
        operation,
        executionStatus: value.execution?.status,
        metadata: value.metadata,
        steps: value.execution?.steps,
      })
      const publicDisposition = outcome.disposition
      value.metadata = {
        ...(value.metadata && typeof value.metadata === "object" ? value.metadata : publicDisposition === "awaiting_input" ? { kind: "manager_action_clarification" } : {}),
        workflowId: workflow.id,
        ...(operation ? { operation } : {}),
        workflowDisposition: publicDisposition,
        workflowDomain: workflow.domain,
        workflowChecklist: buildAiTeamRegisteredChecklist({ workflowId: workflow.id, disposition: publicDisposition, steps: [] }),
      }
      if (publicDisposition === "failed" || publicDisposition === "blocked") {
        if (value.execution && value.execution.status === "succeeded") value.execution.status = publicDisposition
        value.errorCode = outcome.errorCode || "workflow_completion_evidence_missing"
        if (!value.text || value.execution?.status === "failed") {
          value.text = presentHubOperationalFallback({
            responseLanguage: input.responseLanguage || "en",
            disposition: publicDisposition,
            errorCode: value.errorCode,
          })
        }
      }
      if (publicDisposition === "awaiting_input" && !value.metadata.kind) {
        value.metadata.kind = "manager_action_clarification"
        value.text = presentHubOperationalFallback({ responseLanguage: input.responseLanguage || "en", disposition: "awaiting_input" })
      }
      const loopDisposition: AiTeamToolResult["disposition"] = publicDisposition === "active" || publicDisposition === "awaiting_input"
        ? "needs_input" : publicDisposition === "blocked" ? "failed" : publicDisposition
      return { disposition: loopDisposition, value }
    },
  }
  const loop = await runAiTeamRegisteredWorkflow({
    workflowId: input.workflowId,
    initialStep: input.name,
    state: null,
    tools: new Map([[tool.name, tool]]),
    canRun: (permission) => input.canRun ? input.canRun(permission) : permission === input.permission,
    maxSteps: 1,
  })
  const result = loop.steps[0]?.value as T | undefined
  if (!result) throw new Error(`Domain workflow ${input.workflowId} did not return a structured result (${loop.stopReason}).`)
  if (loop.disposition === "failed" && result.execution?.status === "succeeded") {
    result.execution.status = "failed"
    result.execution.errorCode = result.errorCode || "registered_workflow_execution_failed"
  }
  return result
}
