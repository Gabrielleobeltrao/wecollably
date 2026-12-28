import {
  runAiTeamAgentLoop,
  classifyAiTeamDomainOutcome,
  type AiTeamAgentLoopResult,
  type AiTeamDomainHandlerResult,
  type AiTeamPersistentIdempotency,
  type AiTeamToolResult,
  type AiTeamTypedTool,
} from "./aiTeamAgentLoop.js"
import { getAiTeamWorkflowDefinition } from "./aiTeamWorkflowRegistry.js"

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
      const disposition = classifyAiTeamDomainOutcome({
        action: input.action,
        executionStatus: value.execution?.status,
        metadata: value.metadata,
        steps: value.execution?.steps,
      })
      const publicDisposition = disposition === "failed" || disposition === "blocked" ? undefined : disposition
      if (publicDisposition && value.metadata && typeof value.metadata === "object") {
        value.metadata.workflowDisposition = publicDisposition
        value.metadata.workflowDomain = workflow.domain
      } else if (publicDisposition && disposition === "awaiting_input" && value.metadata == null) {
        value.metadata = { kind: "manager_action_clarification", workflowDisposition: publicDisposition, workflowDomain: workflow.domain }
        value.text = "I need one more detail before I can run that workflow. No changes or messages were sent."
      }
      const loopDisposition: AiTeamToolResult["disposition"] = disposition === "active" || disposition === "awaiting_input"
        ? "needs_input" : disposition === "blocked" ? "failed" : disposition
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
  return result
}
