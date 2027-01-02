import { presentHubOperationalFallback } from "./aiTeamConversationPolicy.js"

/**
 * Small server-owned driver for existing Hub domain tools. Tool results decide
 * whether another deterministic step is safe; the loop never infers authority
 * from conversation text and never retries a side effect with the same key.
 */
export type AiTeamToolDisposition = "continue" | "needs_input" | "awaiting_confirmation" | "completed" | "failed"

export type AiTeamToolResult<T = unknown> = {
  disposition: AiTeamToolDisposition
  value?: T
  /** Compact durable receipt; the full value is returned to the UI but not stored for idempotency. */
  receiptValue?: unknown
  nextTool?: string | null
  idempotencyKey?: string | null
}

export type AiTeamTypedTool<TState = unknown, TResult = unknown> = {
  name: string
  permission: string
  idempotencyKey(state: TState): string | null
  execute(state: TState, previousResults: readonly AiTeamToolResult[]): Promise<AiTeamToolResult<TResult>>
}

export type AiTeamAgentLoopResult = {
  disposition: Exclude<AiTeamToolDisposition, "continue">
  steps: Array<{ tool: string; disposition: AiTeamToolDisposition; value?: unknown }>
  stopReason: "tool_stop" | "step_limit" | "missing_tool" | "permission_denied" | "duplicate_idempotency_key" | "idempotency_in_progress" | "invalid_continuation"
}

export type AiTeamPersistentIdempotency = {
  begin(input: { toolName: string; key: string; state: unknown }): Promise<
    | { status: "claimed" }
    | { status: "completed"; result: AiTeamToolResult }
    | { status: "in_progress" }
  >
  complete(input: { toolName: string; key: string; state: unknown; result: AiTeamToolResult }): Promise<void>
  fail?(input: { toolName: string; key: string; state: unknown }): Promise<void>
}

export type AiTeamDomainHandlerResult = {
  text?: string
  errorCode?: string
  execution?: { status?: string; errorCode?: string; steps?: Array<{ status?: string; kind?: string; toolName?: string }> }
  metadata?: Record<string, any> | null
  [key: string]: unknown
}

const NON_OPERATIONAL_ROUTE_TOOLS = new Set(["dispatch_registered_route", "search_platform_knowledge"])

/**
 * Convert a registered domain handler's structured result into task lifecycle
 * state. Natural-language text is intentionally never used as evidence that a
 * tool ran or that an operational task completed.
 */
export function classifyAiTeamDomainOutcome(input: {
  action: string
  executionStatus?: unknown
  metadata?: Record<string, any> | null
  steps?: Array<{ status?: string; kind?: string; toolName?: string }>
}): "active" | "awaiting_input" | "awaiting_confirmation" | "completed" | "failed" | "blocked" {
  const status = String(input.executionStatus || "").toLowerCase()
  if (status === "failed") return "failed"
  if (status === "blocked") return "blocked"
  const explicit = String(input.metadata?.workflowDisposition || "").toLowerCase()
  if (["active", "awaiting_input", "awaiting_confirmation", "completed", "failed", "blocked"].includes(explicit)) {
    return explicit as ReturnType<typeof classifyAiTeamDomainOutcome>
  }
  const kind = String(input.metadata?.kind || "")
  if (kind === "hub_workflow_handoff") return "active"
  if (["brand_send_input_expired", "pending_confirmation_expired"].includes(kind)) return "active"
  if (["profile_bio_draft", "brand_send_contact_picker", "pending_username_change", "pending_affiliate_support_change", "pending_template_change", "creator_template_change", "workflow_settings_review", "workflow_settings_change", "inbox_action"].includes(kind)) {
    return "awaiting_confirmation"
  }
  if (["brand_send_clarification", "brand_search_results", "inbox_search_results", "inbox_reply_clarification", "inbox_compose_clarification", "inbox_category_picker", "inbox_conversation_picker", "inbox_thread_preview", "text_choice", "account_request_clarification", "manager_action_clarification", "profile_banner_picker"].includes(kind)) {
    return "awaiting_input"
  }
  if (["email_draft_created", "brand_email_sent", "brand_email_batch_sent", "profile_updated", "account_profile_answer", "account_plan_answer", "affiliate_account_answer", "creator_templates", "creator_template_detail", "inbox_category_created", "inbox_indexed", "inbox_action_completed"].includes(kind)) {
    return "completed"
  }
  if (status === "partial") return "active"
  const completedTool = (input.steps || []).some((step) => step.status === "succeeded"
    && ["tool", "workflow"].includes(String(step.kind || ""))
    && !NON_OPERATIONAL_ROUTE_TOOLS.has(String(step.toolName || "")))
  if (completedTool) return "completed"
  if (String(input.action || "") === "clarify") return "awaiting_input"
  // A routed domain task with no structured interaction and no successful
  // operational tool cannot be reported as completed. Keep it open for input.
  if (["account_request", "template_request", "signature_request", "workflow_request", "find_brands", "recommend_brands", "index_inbox", "search_inbox", "inbox_request", "draft_brand_pitch", "update_brand_pitch_draft", "send_brand_email"].includes(String(input.action || ""))) {
    return "awaiting_input"
  }
  return "completed"
}

/** Run an existing registered handler through the same typed loop used by multi-step workflows. */
export async function runAiTeamDomainHandler<T extends AiTeamDomainHandlerResult>(input: {
  name: string
  permission: string
  action: string
  execute: () => Promise<T>
  canRun?: (permission: string) => boolean | Promise<boolean>
}): Promise<T> {
  const tool: AiTeamTypedTool<null, T> = {
    name: input.name,
    permission: input.permission,
    idempotencyKey: () => null,
    execute: async () => {
      const value = await input.execute()
      const disposition = classifyAiTeamDomainOutcome({
        action: input.action,
        executionStatus: value.execution?.status,
        metadata: value.metadata,
        steps: value.execution?.steps,
      })
      const workflowDisposition = disposition === "failed" || disposition === "blocked"
        ? undefined
        : disposition
      if (workflowDisposition && value.metadata && typeof value.metadata === "object") {
        value.metadata.workflowDisposition = workflowDisposition
      } else if (workflowDisposition && disposition === "awaiting_input" && value.metadata == null) {
        value.metadata = { kind: "manager_action_clarification", workflowDisposition }
        value.text = presentHubOperationalFallback({ responseLanguage: "en", disposition: "awaiting_input" })
      }
      const loopDisposition: AiTeamToolDisposition = disposition === "active" || disposition === "awaiting_input"
        ? "needs_input"
        : disposition === "blocked" ? "failed" : disposition
      return { disposition: loopDisposition, value }
    },
  }
  const loop = await runAiTeamAgentLoop({
    initialTool: input.name,
    state: null,
    tools: new Map([[tool.name, tool]]),
    canRun: (permission) => input.canRun ? input.canRun(permission) : permission === input.permission,
    maxSteps: 1,
  })
  const result = loop.steps[0]?.value as T | undefined
  if (!result) throw new Error(`Domain workflow ${input.name} did not return a structured result (${loop.stopReason}).`)
  return result
}

export async function runAiTeamAgentLoop<TState>(input: {
  initialTool: string
  state: TState
  tools: ReadonlyMap<string, AiTeamTypedTool<TState>>
  canRun(permission: string, state: TState): boolean | Promise<boolean>
  maxSteps?: number
  /** Optional database-backed claim. The in-memory guard remains as a second line of defense. */
  persistentIdempotency?: AiTeamPersistentIdempotency
}): Promise<AiTeamAgentLoopResult> {
  const maxSteps = Math.max(1, Math.min(6, Math.floor(Number(input.maxSteps) || 4)))
  const executedKeys = new Set<string>()
  const steps: AiTeamAgentLoopResult["steps"] = []
  const results: AiTeamToolResult[] = []
  let nextTool: string | null = input.initialTool

  while (nextTool && steps.length < maxSteps) {
    const tool = input.tools.get(nextTool)
    if (!tool) return { disposition: "failed", steps, stopReason: "missing_tool" }
    if (!(await input.canRun(tool.permission, input.state))) {
      return { disposition: "failed", steps, stopReason: "permission_denied" }
    }
    const key = String(tool.idempotencyKey(input.state) || "").trim()
    if (key && executedKeys.has(`${tool.name}:${key}`)) {
      return { disposition: "failed", steps, stopReason: "duplicate_idempotency_key" }
    }
    if (key) executedKeys.add(`${tool.name}:${key}`)
    let persistentClaimed = false
    if (key && input.persistentIdempotency) {
      const persisted = await input.persistentIdempotency.begin({ toolName: tool.name, key, state: input.state })
      if (persisted.status === "in_progress") return { disposition: "failed", steps, stopReason: "idempotency_in_progress" }
      if (persisted.status === "completed") {
        results.push(persisted.result)
        steps.push({ tool: tool.name, disposition: persisted.result.disposition, value: persisted.result.value })
        if (persisted.result.disposition !== "continue") {
          return { disposition: persisted.result.disposition, steps, stopReason: "tool_stop" }
        }
        nextTool = String(persisted.result.nextTool || "").trim() || null
        if (!nextTool) return { disposition: "failed", steps, stopReason: "invalid_continuation" }
        continue
      }
      persistentClaimed = true
    }
    let result: AiTeamToolResult
    try {
      result = await tool.execute(input.state, results)
    } catch (error) {
      if (persistentClaimed) await input.persistentIdempotency?.fail?.({ toolName: tool.name, key, state: input.state }).catch(() => undefined)
      throw error
    }
    // Keep a durable claim if persisting the receipt itself fails. Releasing
    // it here could allow a later request to repeat a side effect which may
    // already have succeeded; recovery is handled by the bounded claim lease.
    if (persistentClaimed) {
      const { receiptValue, ...publicResult } = result
      const durableResult: AiTeamToolResult = receiptValue === undefined
        ? publicResult
        : { ...publicResult, value: receiptValue }
      await input.persistentIdempotency!.complete({ toolName: tool.name, key, state: input.state, result: durableResult })
    }
    results.push(result)
    steps.push({ tool: tool.name, disposition: result.disposition, value: result.value })
    if (result.disposition !== "continue") {
      return { disposition: result.disposition, steps, stopReason: "tool_stop" }
    }
    nextTool = String(result.nextTool || "").trim() || null
    if (!nextTool) return { disposition: "failed", steps, stopReason: "invalid_continuation" }
  }
  return { disposition: "failed", steps, stopReason: "step_limit" }
}
