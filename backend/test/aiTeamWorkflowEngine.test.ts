import test from "node:test"
import assert from "node:assert/strict"
import { runAiTeamRegisteredWorkflow } from "../src/services/aiTeamWorkflowEngine.js"
import { getAiTeamWorkflowDefinition, listAiTeamWorkflowDefinitions, validateAiTeamWorkflowRegistry } from "../src/services/aiTeamWorkflowRegistry.js"
import type { AiTeamToolResult, AiTeamTypedTool } from "../src/services/aiTeamAgentLoop.js"

test("workflow registry declares unique steps and valid deterministic edges", () => {
  assert.deepEqual(validateAiTeamWorkflowRegistry(), [])
  assert.ok(listAiTeamWorkflowDefinitions().length >= 7)
  const bio = getAiTeamWorkflowDefinition("creator.bio.draft")
  assert.deepEqual(bio.steps.map((step) => step.id), ["read_creator_profile_for_bio", "write_profile_bio"])
  assert.deepEqual(bio.steps[0]?.next, ["write_profile_bio"])
  assert.deepEqual(bio.completion, ["user_confirmation"])
})

test("registered workflow advances through allowed tool results then pauses at confirmation", async () => {
  const calls: string[] = []
  type State = { profile?: string }
  const read: AiTeamTypedTool<State> = {
    name: "read_creator_profile_for_bio", permission: "creator.profile.read", idempotencyKey: () => null,
    execute: async (state) => { calls.push("read"); state.profile = "allowlisted facts"; return { disposition: "continue", nextTool: "write_profile_bio" } },
  }
  const write: AiTeamTypedTool<State> = {
    name: "write_profile_bio", permission: "creator.profile.bio.draft", idempotencyKey: () => null,
    execute: async (state) => { calls.push(`write:${state.profile}`); return { disposition: "awaiting_confirmation", value: { draft: "A reviewed bio draft" } } },
  }
  const result = await runAiTeamRegisteredWorkflow({
    workflowId: "creator.bio.draft", initialStep: read.name, state: {}, tools: new Map([[read.name, read], [write.name, write]]),
    canRun: () => true, maxSteps: 2,
  })
  assert.equal(result.disposition, "awaiting_confirmation")
  assert.deepEqual(calls, ["read", "write:allowlisted facts"])
  assert.equal((result.steps.at(-1)?.value as any).draft, "A reviewed bio draft")
})

test("registered workflow rejects undeclared transitions and permission substitutions", async () => {
  const invalidTransition: AiTeamTypedTool<null> = {
    name: "search_brand_directory", permission: "creator.brand_search", idempotencyKey: () => null,
    execute: async (): Promise<AiTeamToolResult> => ({ disposition: "continue", nextTool: "creator_brand_outreach_workflow" }),
  }
  const transition = await runAiTeamRegisteredWorkflow({
    workflowId: "creator.brand.recommendations", initialStep: invalidTransition.name, state: null,
    tools: new Map([[invalidTransition.name, invalidTransition]]), canRun: () => true,
  })
  assert.equal(transition.disposition, "failed")
  assert.equal((transition.steps[0]?.value as any).reason, "workflow_transition_not_registered")

  const wrongPermission: AiTeamTypedTool<null> = { ...invalidTransition, permission: "brand_chat_send" }
  await assert.rejects(() => runAiTeamRegisteredWorkflow({
    workflowId: "creator.brand.recommendations", initialStep: wrongPermission.name, state: null,
    tools: new Map([[wrongPermission.name, wrongPermission]]), canRun: () => true,
  }), /Permission contract mismatch/)
})

test("new task requests cannot add implementation steps outside the registry", async () => {
  const extra: AiTeamTypedTool<null> = { name: "old_task_send", permission: "brand_chat_send", idempotencyKey: () => null, execute: async () => ({ disposition: "completed" }) }
  await assert.rejects(() => runAiTeamRegisteredWorkflow({
    workflowId: "creator.brand.recommendations", initialStep: "search_brand_directory", state: null,
    tools: new Map([["search_brand_directory", { ...extra, name: "search_brand_directory", permission: "creator.brand_search" }], [extra.name, extra]]),
    canRun: () => true,
  }), /not registered/)
})
