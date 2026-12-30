import assert from "node:assert/strict"
import test from "node:test"
import { aiTeamWorkflowMemory, buildAiTeamTaskCheckpoint, mergeAiTeamTaskOperationalState, restorePausedAiTeamWorkflow, transitionAiTeamWorkflow } from "../src/services/aiTeamWorkflowState.js"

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

test("successful response delivery does not complete a bio workflow before approval and update", () => {
  const draft = transitionAiTeamWorkflow({
    prompt: "Improve my profile bio",
    action: "account_request",
    executionStatus: "succeeded",
    metadata: { kind: "profile_bio_draft", workflowDisposition: "awaiting_confirmation", workflowStage: "review" },
    now: fixedNow,
  }).workflow
  assert.equal(draft.status, "awaiting_confirmation")
  assert.equal(aiTeamWorkflowMemory(draft)?.status, "awaiting_user")

  const applied = transitionAiTeamWorkflow({
    current: draft,
    prompt: "Use this bio",
    action: "account_request",
    executionStatus: "succeeded",
    metadata: { kind: "profile_updated", fields: ["bio"], workflowDisposition: "completed" },
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  assert.equal(applied.taskId, draft.taskId)
  assert.equal(applied.status, "completed")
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
  assert.match(aiTeamWorkflowMemory(failed)?.nextStep || "", /retry the current task/i)
})

test("failed execution remains resumable and its task memory is not marked completed", () => {
  const failed = transitionAiTeamWorkflow({
    prompt: "Prepare a pitch and send it after review",
    action: "send_brand_email",
    executionStatus: "failed",
    errorCode: "provider_timeout",
    metadata: null,
    now: fixedNow,
  }).workflow
  failed.operationalState = mergeAiTeamTaskOperationalState(null, {
    objective: failed.objective,
    metadata: { workflowStage: "message" },
    now: fixedNow,
  })
  const retry = transitionAiTeamWorkflow({
    current: failed,
    prompt: "Tente novamente",
    action: "send_brand_email",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_contact_picker", pendingActionId: "fresh-action" },
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  assert.equal(retry.taskId, failed.taskId)
  assert.equal(retry.status, "awaiting_input")
  assert.equal(aiTeamWorkflowMemory(failed)?.status, "active")
  assert.equal(aiTeamWorkflowMemory(failed)?.taskId, failed.taskId)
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

test("saved decisions are stable unless a trusted explicit update names the decision", () => {
  const workflow = transitionAiTeamWorkflow({ prompt: "Prepare outreach", action: "send_brand_email", executionStatus: "succeeded", metadata: { kind: "brand_send_clarification", field: "template" }, now: fixedNow }).workflow
  const prior = buildAiTeamTaskCheckpoint(workflow, {
    taskId: workflow.taskId,
    decisions: [{ key: "objective", value: "Pitch organic content" }, { key: "brand", value: "Northstar" }],
  })
  const unchanged = buildAiTeamTaskCheckpoint(workflow, {
    taskId: workflow.taskId,
    decisions: [{ key: "objective", value: "Generic unrelated planner guess" }, { key: "brand", value: "Another brand" }],
  }, prior)
  assert.equal(unchanged?.decisions.find((item) => item.key === "objective")?.value, "Pitch organic content")
  assert.equal(unchanged?.decisions.find((item) => item.key === "brand")?.value, "Northstar")
  const explicitlyChanged = buildAiTeamTaskCheckpoint(workflow, {
    taskId: workflow.taskId,
    decisions: [{ key: "brand", value: "Another brand" }],
  }, prior, new Date(fixedNow.getTime() + 1000), ["brand"])
  assert.equal(explicitlyChanged?.decisions.find((item) => item.key === "brand")?.value, "Another brand")
})

test("operational state normalizes brand/brands and persists the outreach fields", () => {
  const state = mergeAiTeamTaskOperationalState(null, {
    objective: "Pitch a product launch",
    metadata: { kind: "brand_send_contact_picker", brandId: "aaaaaaaaaaaaaaaaaaaaaaaa" },
    pendingAction: {
      brandIds: ["bbbbbbbbbbbbbbbbbbbbbbbb"],
      brandSendTemplateId: "cccccccccccccccccccccccc",
      brandSendGoal: "Pitch a product launch",
      brandSendBatchItems: [{ brandId: "dddddddddddddddddddddddd", eligibleContactEmails: ["one@example.com", "two@example.com"] }],
    },
    now: fixedNow,
  })
  assert.deepEqual(state.brandIds.sort(), ["bbbbbbbbbbbbbbbbbbbbbbbb", "dddddddddddddddddddddddd"])
  assert.equal(state.templateId, "cccccccccccccccccccccccc")
  assert.equal(state.objective, "Pitch a product launch")
  assert.equal(state.stage, "recipient_selection")
  assert.equal(state.writingMode, "saved_template")
  assert.deepEqual(state.recipients, ["one@example.com", "two@example.com"])
  assert.equal(state.recipientCount, 2)
})

test("a new task cannot inherit prior brands, template, recipients, objective, or writing mode", () => {
  const prior = mergeAiTeamTaskOperationalState(null, {
    taskId: "task-old",
    objective: "Pitch the old launch",
    pendingAction: {
      brandSendBrandIds: ["aaaaaaaaaaaaaaaaaaaaaaaa"],
      brandSendTemplateId: "bbbbbbbbbbbbbbbbbbbbbbbb",
      brandSendWritingMode: "saved_template",
      brandSendContactEmails: ["old@example.com"],
    },
  })
  const next = mergeAiTeamTaskOperationalState(prior, {
    taskId: "task-new",
    objective: "Find wellness brands",
    recipientsChange: { mode: "add", values: ["new@example.com"] },
  })
  assert.equal(next.taskId, "task-new")
  assert.deepEqual(next.brandIds, [])
  assert.equal(next.templateId, null)
  assert.equal(next.objective, "Find wellness brands")
  assert.equal(next.writingMode, "unspecified")
  assert.deepEqual(next.recipients, ["new@example.com"], "selection deltas start from the new task, not the prior task")
})

test("a tagged task does not adopt untagged legacy operational state", () => {
  const legacy = mergeAiTeamTaskOperationalState(null, {
    brandIdsChange: { mode: "replace", values: ["aaaaaaaaaaaaaaaaaaaaaaaa"] },
    templateIdChange: { mode: "replace", value: "bbbbbbbbbbbbbbbbbbbbbbbb" },
    objective: "Old task objective",
    recipientsChange: { mode: "replace", values: ["old@example.com"] },
  })
  const next = mergeAiTeamTaskOperationalState(legacy, { taskId: "task-new" })
  assert.deepEqual(next.brandIds, [])
  assert.equal(next.templateId, null)
  assert.equal(next.objective, "")
  assert.deepEqual(next.recipients, [])
  assert.equal(next.writingMode, "unspecified")
})

test("operational selections support replacement, addition, removal, and explicit template clearing", () => {
  const first = mergeAiTeamTaskOperationalState(null, {
    pendingAction: { brandSendBrandIds: ["aaaaaaaaaaaaaaaaaaaaaaaa"], brandSendTemplateId: "bbbbbbbbbbbbbbbbbbbbbbbb", brandSendWritingMode: "saved_template", brandSendContactEmails: ["first@example.com", "second@example.com"] },
    metadata: { brandIds: ["cccccccccccccccccccccccc"] }, now: fixedNow,
  })
  assert.deepEqual(first.brandIds, ["aaaaaaaaaaaaaaaaaaaaaaaa"])
  const added = mergeAiTeamTaskOperationalState(first, {
    brandIdsChange: { mode: "add", values: ["dddddddddddddddddddddddd"] },
    recipientsChange: { mode: "remove", values: ["first@example.com"] },
    templateIdChange: { mode: "remove" }, now: fixedNow,
  })
  assert.deepEqual(added.brandIds.sort(), ["aaaaaaaaaaaaaaaaaaaaaaaa", "dddddddddddddddddddddddd"])
  assert.equal(added.templateId, null)
  assert.equal(added.writingMode, "unspecified")
  assert.deepEqual(added.recipients, ["second@example.com"])
  const replaced = mergeAiTeamTaskOperationalState(added, {
    brandIdsChange: { mode: "replace", values: ["eeeeeeeeeeeeeeeeeeeeeeee"] },
    pendingAction: { brandSendBrandIds: ["eeeeeeeeeeeeeeeeeeeeeeee"], brandSendTemplateId: null, brandSendWritingMode: "ai_personalized", brandSendContactEmails: ["third@example.com"] },
    now: fixedNow,
  })
  assert.deepEqual(replaced.brandIds, ["eeeeeeeeeeeeeeeeeeeeeeee"])
  assert.equal(replaced.writingMode, "ai_personalized")
  assert.deepEqual(replaced.recipients, ["third@example.com"])
})

test("successful side answer does not complete an unfinished workflow", () => {
  const current = transitionAiTeamWorkflow({
    prompt: "Draft and send a pitch after I pick a recipient",
    action: "send_brand_email_batch",
    executionStatus: "succeeded",
    metadata: { kind: "brand_send_contact_picker", pendingAction: { actionId: "action-stage", status: "pending" } },
    now: fixedNow,
  }).workflow
  current.operationalState = mergeAiTeamTaskOperationalState(null, { metadata: { kind: "brand_send_contact_picker" }, objective: current.objective, now: fixedNow })
  const next = transitionAiTeamWorkflow({
    current,
    prompt: "Quick question: what day is it?",
    action: "answer",
    executionStatus: "succeeded",
    metadata: null,
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  assert.equal(next.taskId, current.taskId)
  assert.equal(next.status, "awaiting_confirmation")
  assert.equal(next.operationalState?.stage, "recipient_selection")
})

test("partial execution remains open instead of being marked completed", () => {
  const partial = transitionAiTeamWorkflow({
    prompt: "Send the approved batch",
    action: "send_brand_email_batch",
    executionStatus: "partial",
    metadata: { kind: "brand_email_batch_sent" },
    now: fixedNow,
  }).workflow
  assert.equal(partial.status, "active")
  assert.notEqual(partial.completedAt, fixedNow)
})

test("failed capability state can be retried or superseded without consuming a pending send action", () => {
  const failedTask = {
    taskId: "task-recommendation-1", status: "active" as const,
    domain: "brand_directory", action: "recommend_brands", objective: "Recommend brands for the selected category",
  }
  const failed = transitionAiTeamWorkflow({
    current: failedTask, prompt: "Recommend brands for the selected category", action: "recommend_brands",
    executionStatus: "failed", errorCode: "workflow_completion_evidence_missing",
    metadata: { workflowId: "creator.brand.recommendations", workflowDomain: "brand_directory", workflowDisposition: "failed" },
    now: fixedNow,
  }).workflow
  assert.equal(failed.status, "failed")
  assert.equal(failed.taskId, failedTask.taskId)

  const retry = transitionAiTeamWorkflow({
    current: failed, prompt: "Try the brand recommendations again", action: "recommend_brands",
    executionStatus: "succeeded", metadata: { kind: "brand_search_results", workflowDomain: "brand_directory" },
    now: new Date(fixedNow.getTime() + 1000),
  }).workflow
  assert.equal(retry.taskId, failedTask.taskId)
  assert.equal(retry.status, "awaiting_input")

  const pendingOutreach = {
    taskId: "task-outreach-before-pivot", status: "awaiting_confirmation" as const,
    domain: "brand_outreach", action: "send_brand_email", objective: "Send the reviewed draft",
    pendingActionId: "pending-send-1", interactionKind: "brand_send_contact_picker",
  }
  const changedSubject = transitionAiTeamWorkflow({
    current: pendingOutreach, prompt: "Search my inbox for replies", action: "search_inbox",
    executionStatus: "succeeded", isNewTaskPivot: true,
    metadata: { kind: "inbox_search_results", workflowDomain: "inbox" },
    now: new Date(fixedNow.getTime() + 2000),
  }).workflow
  assert.notEqual(changedSubject.taskId, pendingOutreach.taskId)
  assert.equal(changedSubject.domain, "inbox")
  assert.equal(pendingOutreach.pendingActionId, "pending-send-1", "state transition does not confirm or mutate the old pending action")
})

test("expired confirmation resumes context but drops the old action authorization", () => {
  const paused = {
    taskId: "task-expired", status: "paused" as const, domain: "brand_outreach", action: "send_brand_email",
    objective: "Pitch Northstar about a paid campaign", pendingActionId: "old-action", interactionKind: "brand_send_contact_picker",
    operationalState: { stage: "confirmation", brandIds: ["aaaaaaaaaaaaaaaaaaaaaaaa"], templateId: null, objective: "Pitch Northstar about a paid campaign", writingMode: "ai_personalized" as const, recipients: ["creator@example.com"], recipientCount: 1, updatedAt: fixedNow },
  }
  const resumed = restorePausedAiTeamWorkflow(paused, false, new Date(fixedNow.getTime() + 1000))
  assert.equal(resumed.taskId, paused.taskId)
  assert.equal(resumed.status, "active")
  assert.equal(resumed.pendingActionId, null)
  assert.equal(resumed.operationalState?.stage, "confirmation_recreate")
  assert.deepEqual(resumed.operationalState?.brandIds, paused.operationalState.brandIds)
  assert.deepEqual(resumed.operationalState?.recipients, paused.operationalState.recipients)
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

test("generic follow-up keeps the pending workflow domain instead of becoming an account task", () => {
  const current = transitionAiTeamWorkflow({
    prompt: "Find brands for my skincare profile",
    action: "recommend_brands",
    executionStatus: "succeeded",
    metadata: { kind: "brand_search_results", workflowDomain: "brand_directory", workflowDisposition: "awaiting_input" },
    now: fixedNow,
  }).workflow
  const clarification = transitionAiTeamWorkflow({
    current,
    prompt: "Which category do you mean?",
    action: "account_request",
    executionStatus: "succeeded",
    metadata: { kind: "manager_action_clarification", workflowDomain: "brand_directory", workflowDisposition: "awaiting_input" },
    now: new Date(fixedNow.getTime() + 1000),
  })
  assert.equal(clarification.transition, "awaiting_input->awaiting_input")
  assert.equal(clarification.workflow.taskId, current.taskId)
  assert.equal(clarification.workflow.domain, "brand_directory")
  assert.equal(clarification.workflow.status, "awaiting_input")
})
