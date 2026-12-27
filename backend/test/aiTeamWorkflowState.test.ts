import assert from "node:assert/strict"
import test from "node:test"
import { aiTeamWorkflowMemory, buildAiTeamTaskCheckpoint, transitionAiTeamWorkflow } from "../src/services/aiTeamWorkflowState.js"

const fixedNow = new Date("2026-12-26T12:00:00.000Z")

test("workflow checkpoint continues one task through a clarification and final review", () => {
  const first = transitionAiTeamWorkflow({
    prompt: "Pitch the fashion brands I found",
    action: "send_brand_email",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_clarification", pendingActionId: "action-1" },
    now: fixedNow,
  }).workflow
  assert.equal(first.status, "awaiting_input")

  const second = transitionAiTeamWorkflow({
    current: first,
    prompt: "Use the saved template",
    action: "send_brand_email",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_contact_picker", pendingAction: { actionId: "action-1", status: "pending" } },
    now: new Date(fixedNow.getTime() + 1000),
  })
  assert.equal(second.workflow.taskId, first.taskId)
  assert.equal(second.workflow.version, first.version + 1)
  assert.equal(second.workflow.status, "awaiting_confirmation")
  assert.equal(second.workflow.pendingActionId, "action-1")
  assert.equal(second.workflow.objective, first.objective)
  assert.equal(second.transition, "awaiting_input->awaiting_confirmation")
})

test("a category pivot supersedes the current search rather than carrying old results", () => {
  const first = transitionAiTeamWorkflow({
    prompt: "Find fashion brands",
    action: "find_brands",
    executionStatus: "succeeded",
    metadata: { kind: "brand_search_results" },
    now: fixedNow,
  }).workflow
  const next = transitionAiTeamWorkflow({
    current: first,
    prompt: "Search with a different category: beauty",
    action: "find_brands",
    executionStatus: "succeeded",
    metadata: { kind: "brand_search_results" },
    isNewTaskPivot: true,
    now: new Date(fixedNow.getTime() + 1000),
  })
  assert.notEqual(next.workflow.taskId, first.taskId)
  assert.equal(next.workflow.objective, "Search with a different category: beauty")
  assert.equal(next.transition, "superseded->awaiting_input")
})

test("search results stay in an input-waiting state until the user chooses a next step", () => {
  const brandSearch = transitionAiTeamWorkflow({
    prompt: "Find beauty brands",
    action: "find_brands",
    executionStatus: "succeeded",
    metadata: { kind: "brand_search_results" },
    now: fixedNow,
  }).workflow
  const inboxSearch = transitionAiTeamWorkflow({
    prompt: "Find unread messages",
    action: "search_inbox",
    executionStatus: "succeeded",
    metadata: { kind: "inbox_search_results" },
    now: fixedNow,
  }).workflow
  assert.equal(brandSearch.status, "awaiting_input")
  assert.equal(inboxSearch.status, "awaiting_input")
  assert.equal(aiTeamWorkflowMemory(brandSearch)?.status, "awaiting_user")
})

test("unrelated workflow creates its own task while previous task context remains non-authoritative", () => {
  const first = transitionAiTeamWorkflow({
    prompt: "Update my profile bio",
    action: "account_request",
    executionStatus: "succeeded",
    metadata: { kind: "pending_username_change", pendingAction: { actionId: "action-profile", status: "pending" } },
    now: fixedNow,
  }).workflow
  const next = transitionAiTeamWorkflow({
    current: first,
    prompt: "Search my inbox for the latest receipt",
    action: "search_inbox",
    executionStatus: "succeeded",
    metadata: { kind: "inbox_search_results" },
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  assert.notEqual(next.taskId, first.taskId)
  assert.equal(next.domain, "inbox")
})

test("cancel closes the active task and does not leave a pending checkpoint", () => {
  const current = transitionAiTeamWorkflow({
    prompt: "Send the batch",
    action: "send_brand_email",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_contact_picker", pendingAction: { actionId: "action-send", status: "pending" } },
    now: fixedNow,
  }).workflow
  const cancelled = transitionAiTeamWorkflow({
    current,
    prompt: "Cancela esse envio",
    action: "answer",
    executionStatus: "succeeded",
    metadata: null,
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  assert.equal(cancelled.taskId, current.taskId)
  assert.equal(cancelled.status, "cancelled")
  assert.equal(cancelled.pendingActionId, null)
  assert.equal(aiTeamWorkflowMemory(cancelled)?.status, "completed")
})

test("failed tasks keep a stable error checkpoint but never imply authorization", () => {
  const failed = transitionAiTeamWorkflow({
    prompt: "Send the approved message",
    action: "send_brand_email",
    executionStatus: "failed",
    errorCode: "provider_timeout",
    metadata: null,
    now: fixedNow,
  }).workflow
  assert.equal(failed.status, "failed")
  assert.equal(failed.lastErrorCode, "provider_timeout")
  assert.equal(aiTeamWorkflowMemory(failed)?.nextStep, "")
})

test("canonical task checkpoint retains decisions and open questions across turns", () => {
  const workflow = transitionAiTeamWorkflow({
    prompt: "Prepare outreach to Sol de Janeiro",
    action: "send_brand_email",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_clarification", field: "template", pendingActionId: "action-outreach" },
    now: fixedNow,
  }).workflow
  const checkpoint = buildAiTeamTaskCheckpoint(workflow, {
    taskId: workflow.taskId,
    objective: "Prepare personalized outreach",
    decisions: [{ key: "brand", value: "Sol de Janeiro" }, { key: "goal", value: "Pitch organic posts" }],
    openQuestions: [{ key: "writing_mode", question: "Use a saved template or write a custom pitch?" }],
    nextStep: "Get the creator's writing preference.",
  })
  const nextWorkflow = transitionAiTeamWorkflow({
    current: { ...workflow, checkpoint },
    prompt: "Write it individually for each contact",
    action: "send_brand_email",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_contact_picker", pendingActionId: "action-outreach" },
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  const nextCheckpoint = buildAiTeamTaskCheckpoint(nextWorkflow, {
    taskId: nextWorkflow.taskId,
    decisions: [{ key: "writing_mode", value: "personalized pitch per contact" }],
    openQuestions: [{ key: "recipients", question: "Which eligible contacts should receive the pitch?" }],
    nextStep: "Select eligible recipients.",
  }, nextWorkflow.checkpoint)
  assert.equal(nextWorkflow.taskId, workflow.taskId)
  assert.equal(nextCheckpoint?.decisions.find((item) => item.key === "brand")?.value, "Sol de Janeiro")
  assert.equal(nextCheckpoint?.decisions.find((item) => item.key === "goal")?.value, "Pitch organic posts")
  assert.equal(nextCheckpoint?.decisions.find((item) => item.key === "writing_mode")?.value, "personalized pitch per contact")
  assert.equal(nextCheckpoint?.openQuestions[0]?.key, "recipients")
})

test("checkpoint data never crosses into a new task or another task id", () => {
  const oldWorkflow = transitionAiTeamWorkflow({
    prompt: "Find beauty brands",
    action: "find_brands",
    executionStatus: "succeeded",
    metadata: { kind: "brand_search_results" },
    now: fixedNow,
  }).workflow
  const oldCheckpoint = buildAiTeamTaskCheckpoint(oldWorkflow, {
    taskId: oldWorkflow.taskId,
    decisions: [{ key: "category", value: "beauty" }],
  })
  const newWorkflow = transitionAiTeamWorkflow({
    current: { ...oldWorkflow, checkpoint: oldCheckpoint },
    prompt: "Search inbox for receipts",
    action: "search_inbox",
    executionStatus: "succeeded",
    metadata: { kind: "inbox_search_results" },
    isNewTaskPivot: true,
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  const newCheckpoint = buildAiTeamTaskCheckpoint(newWorkflow, {
    taskId: "stale-task-id",
    decisions: [{ key: "category", value: "should-not-leak" }],
  }, oldCheckpoint)
  assert.notEqual(newWorkflow.taskId, oldWorkflow.taskId)
  assert.equal(newCheckpoint?.decisions.length, 0)
})

test("resuming a paused task carries its checkpoint but not its authorization", () => {
  const paused = transitionAiTeamWorkflow({
    prompt: "Prepare a draft for the selected brands",
    action: "draft_brand_pitch",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_clarification", field: "template", pendingActionId: "pending-draft" },
    now: fixedNow,
  }).workflow
  const checkpoint = buildAiTeamTaskCheckpoint(paused, {
    taskId: paused.taskId,
    decisions: [{ key: "brands", value: "selected search results" }],
    nextStep: "Choose a writing approach.",
  })
  const resumed = transitionAiTeamWorkflow({
    current: { taskId: "other-task", status: "awaiting_input", domain: "inbox", objective: "Find receipts" },
    resumeTask: { ...paused, status: "paused", checkpoint },
    prompt: "Back to the pitch",
    action: "draft_brand_pitch",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_clarification", field: "template", pendingActionId: "pending-draft" },
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  assert.equal(resumed.taskId, paused.taskId)
  assert.equal(resumed.checkpoint?.decisions[0]?.value, "selected search results")
  assert.equal(resumed.pendingActionId, "pending-draft")
})
