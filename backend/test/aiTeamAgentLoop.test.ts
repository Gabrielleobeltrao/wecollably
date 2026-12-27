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

test("durable idempotency replays completed results across separate loop executions", async () => {
  const records = new Map<string, any>()
  const durable = {
    async begin({ toolName, key }: { toolName: string; key: string }) {
      const id = `${toolName}:${key}`
      const existing = records.get(id)
      if (existing?.status === "completed") return { status: "completed" as const, result: existing.result }
      if (existing?.status === "processing") return { status: "in_progress" as const }
      records.set(id, { status: "processing" })
      return { status: "claimed" as const }
    },
    async complete({ toolName, key, result }: { toolName: string; key: string; result: any }) {
      records.set(`${toolName}:${key}`, { status: "completed", result })
    },
  }
  let sideEffects = 0
  const send: AiTeamTypedTool<{ actionId: string }> = {
    name: "send_existing_reviewed_action", permission: "outreach.send", idempotencyKey: (state) => state.actionId,
    execute: async () => { sideEffects += 1; return { disposition: "completed", value: { sent: true } } },
  }
  const run = () => runAiTeamAgentLoop({
    initialTool: send.name, state: { actionId: "action-123" }, tools: new Map([[send.name, send]]),
    canRun: () => true, persistentIdempotency: durable,
  })
  const first = await run()
  const replay = await run()
  assert.equal(first.disposition, "completed")
  assert.equal(replay.disposition, "completed")
  assert.deepEqual(replay.steps[0]?.value, { sent: true })
  assert.equal(sideEffects, 1, "durable replay returns the prior receipt without invoking the side effect")
})

test("durable idempotency stores a compact receipt while returning the full UI payload", async () => {
  const records = new Map<string, any>()
  const durable = {
    async begin({ toolName, key }: { toolName: string; key: string }) {
      const saved = records.get(`${toolName}:${key}`)
      return saved ? { status: "completed" as const, result: saved } : { status: "claimed" as const }
    },
    async complete({ toolName, key, result }: { toolName: string; key: string; result: any }) {
      records.set(`${toolName}:${key}`, result)
    },
  }
  const privateAddress = "private.creator@example.com"
  const fullUiPayload = {
    kind: "brand_send_contact_picker",
    pendingActionId: "action-private-1",
    choices: [{ label: privateAddress, value: privateAddress }],
  }
  const tool: AiTeamTypedTool<{ actionId: string }> = {
    name: "prepare_contact_picker", permission: "outreach.prepare", idempotencyKey: (state) => state.actionId,
    execute: async () => ({
      disposition: "awaiting_confirmation",
      value: { text: "Choose a recipient", metadata: fullUiPayload },
      receiptValue: { text: "Choose a recipient", metadata: { kind: fullUiPayload.kind, pendingActionId: fullUiPayload.pendingActionId } },
    }),
  }
  const run = () => runAiTeamAgentLoop({
    initialTool: tool.name, state: { actionId: "action-private-1" }, tools: new Map([[tool.name, tool]]),
    canRun: () => true, persistentIdempotency: durable,
  })

  const first = await run()
  const persisted = records.get("prepare_contact_picker:action-private-1")
  assert.deepEqual(first.steps[0]?.value, { text: "Choose a recipient", metadata: fullUiPayload })
  assert.equal(JSON.stringify(persisted).includes(privateAddress), false)
  assert.deepEqual(persisted.value, {
    text: "Choose a recipient",
    metadata: { kind: "brand_send_contact_picker", pendingActionId: "action-private-1" },
  })
  const replay = await run()
  assert.deepEqual(replay.steps[0]?.value, persisted.value)
})

test("durable continuation receipts resume the remaining typed tool chain", async () => {
  const records = new Map<string, any>()
  const durable = {
    async begin({ toolName, key }: { toolName: string; key: string }) {
      const saved = records.get(`${toolName}:${key}`)
      return saved ? { status: "completed" as const, result: saved } : { status: "claimed" as const }
    },
    async complete({ toolName, key, result }: { toolName: string; key: string; result: any }) {
      records.set(`${toolName}:${key}`, result)
    },
  }
  let firstToolRuns = 0
  let finishRuns = 0
  const resolve: AiTeamTypedTool<{}> = {
    name: "resolve", permission: "read", idempotencyKey: () => "stable",
    execute: async () => { firstToolRuns += 1; return { disposition: "continue", nextTool: "finish", value: { selected: true } } },
  }
  const finish: AiTeamTypedTool<{}> = {
    name: "finish", permission: "read", idempotencyKey: () => null,
    execute: async (_state, prior) => { finishRuns += 1; assert.deepEqual(prior[0]?.value, { selected: true }); return { disposition: "completed" } },
  }
  const run = () => runAiTeamAgentLoop({
    initialTool: resolve.name, state: {}, tools: new Map([[resolve.name, resolve], [finish.name, finish]]),
    canRun: () => true, persistentIdempotency: durable,
  })
  assert.equal((await run()).disposition, "completed")
  assert.equal((await run()).disposition, "completed")
  assert.equal(firstToolRuns, 1)
  assert.equal(finishRuns, 2, "each execution continues after replaying the completed deterministic step")
})
