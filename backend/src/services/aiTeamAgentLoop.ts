/**
 * Small server-owned driver for existing Hub domain tools. Tool results decide
 * whether another deterministic step is safe; the loop never infers authority
 * from conversation text and never retries a side effect with the same key.
 */
export type AiTeamToolDisposition = "continue" | "needs_input" | "awaiting_confirmation" | "completed" | "failed"

export type AiTeamToolResult<T = unknown> = {
  disposition: AiTeamToolDisposition
  value?: T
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
  stopReason: "tool_stop" | "step_limit" | "missing_tool" | "permission_denied" | "duplicate_idempotency_key" | "invalid_continuation"
}

export async function runAiTeamAgentLoop<TState>(input: {
  initialTool: string
  state: TState
  tools: ReadonlyMap<string, AiTeamTypedTool<TState>>
  canRun(permission: string, state: TState): boolean | Promise<boolean>
  maxSteps?: number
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
    const result = await tool.execute(input.state, results)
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
