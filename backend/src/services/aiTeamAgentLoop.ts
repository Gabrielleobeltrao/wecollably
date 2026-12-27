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
