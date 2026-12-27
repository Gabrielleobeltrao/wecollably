import assert from "node:assert/strict"
import test from "node:test"
import { runAiTeamAgentLoop, type AiTeamTypedTool } from "../src/services/aiTeamAgentLoop.js"
import { mergeAiTeamTaskOperationalState } from "../src/services/aiTeamWorkflowState.js"

const brandA = "aaaaaaaaaaaaaaaaaaaaaaaa"
const brandB = "bbbbbbbbbbbbbbbbbbbbbbbb"
const templateA = "cccccccccccccccccccccccc"

test("multi-turn outreach loop consumes persisted brand/template decisions and stops at real confirmation", async () => {
  const operation = {
    pendingActionId: "pending-1",
    operational: mergeAiTeamTaskOperationalState(null, {
      pendingAction: {
        brandSendBrandIds: [brandA], brandSendTemplateId: templateA,
        brandSendWritingMode: "saved_template", brandSendGoal: "Pitch a paid partnership",
        brandSendContactEmails: ["creator@example.com"],
      },
      metadata: { kind: "brand_send_clarification", field: "template" },
    }),
  }
  const calls: string[] = []
  const resolve: AiTeamTypedTool<typeof operation> = {
    name: "resolve_selection", permission: "outreach.read",
    idempotencyKey: (state) => state.pendingActionId,
    execute: async (state) => {
      calls.push(`resolve:${state.operational.brandIds.join(",")}:${state.operational.templateId}`)
      return { disposition: "continue", nextTool: "prepare_review", value: { resolved: true } }
    },
  }
  const prepare: AiTeamTypedTool<typeof operation> = {
    name: "prepare_review", permission: "outreach.prepare",
    idempotencyKey: (state) => `${state.pendingActionId}:review`,
    execute: async (state, results) => {
      calls.push(`prepare:${state.operational.objective}:${results.length}`)
      assert.equal(state.operational.recipients[0], "creator@example.com")
      return { disposition: "awaiting_confirmation", value: { recipientCount: state.operational.recipientCount } }
    },
  }
  const result = await runAiTeamAgentLoop({
    initialTool: "resolve_selection", state: operation,
    tools: new Map([[resolve.name, resolve], [prepare.name, prepare]]),
    canRun: () => true,
  })
  assert.equal(result.disposition, "awaiting_confirmation")
  assert.deepEqual(calls, [
    `resolve:${brandA}:${templateA}`,
    "prepare:Pitch a paid partnership:1",
  ])
  assert.equal(result.steps.length, 2)
})

test("changing the selected brand and writing mode replaces stale operational data", () => {
  const before = mergeAiTeamTaskOperationalState(null, {
    pendingAction: { brandSendBrandIds: [brandA], brandSendTemplateId: templateA, brandSendWritingMode: "saved_template" },
  })
  const after = mergeAiTeamTaskOperationalState(before, {
    pendingAction: { brandSendBrandIds: [brandB], brandSendTemplateId: null, brandSendWritingMode: "ai_personalized" },
    metadata: { brandIds: [brandA] },
  })
  assert.deepEqual(after.brandIds, [brandB])
  assert.equal(after.templateId, null)
  assert.equal(after.writingMode, "ai_personalized")
})

test("loop enforces permission, step limit, and repeated idempotency protection", async () => {
  let runs = 0
  const repeat: AiTeamTypedTool<{}> = {
    name: "repeat", permission: "safe.read", idempotencyKey: () => "same-key",
    execute: async () => { runs += 1; return { disposition: "continue", nextTool: "repeat" } },
  }
  const repeated = await runAiTeamAgentLoop({ initialTool: "repeat", state: {}, tools: new Map([["repeat", repeat]]), canRun: () => true })
  assert.equal(repeated.stopReason, "duplicate_idempotency_key")
  assert.equal(runs, 1)

  const denied = await runAiTeamAgentLoop({ initialTool: "repeat", state: {}, tools: new Map([["repeat", repeat]]), canRun: () => false })
  assert.equal(denied.stopReason, "permission_denied")

  const changingKey: AiTeamTypedTool<{ n: number }> = {
    name: "step", permission: "safe.read", idempotencyKey: (state) => String(state.n++),
    execute: async () => ({ disposition: "continue", nextTool: "step" }),
  }
  const limited = await runAiTeamAgentLoop({ initialTool: "step", state: { n: 0 }, tools: new Map([["step", changingKey]]), canRun: () => true, maxSteps: 2 })
  assert.equal(limited.stopReason, "step_limit")
  assert.equal(limited.steps.length, 2)
})

test("loop rejects an unbounded continue without a typed next tool", async () => {
  const incomplete: AiTeamTypedTool<{}> = {
    name: "incomplete", permission: "safe.read", idempotencyKey: () => null,
    execute: async () => ({ disposition: "continue" }),
  }
  const result = await runAiTeamAgentLoop({ initialTool: "incomplete", state: {}, tools: new Map([["incomplete", incomplete]]), canRun: () => true })
  assert.equal(result.disposition, "failed")
  assert.equal(result.stopReason, "invalid_continuation")
})
