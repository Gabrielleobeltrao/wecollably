import assert from "node:assert/strict"
import test from "node:test"
import { getPendingManagerInteraction, normalizeResponsesHubRouteOutput, sanitizePendingInteractionForPlanner } from "../src/services/aiTeamManager.js"
import { mergeAiTeamTaskOperationalState } from "../src/services/aiTeamWorkflowState.js"
import { scopeAiTeamConversationToTask } from "../src/services/aiTeamTaskScope.js"

const brandId = "507f1f77bcf86cd799439031"
const templateId = "507f1f77bcf86cd799439032"
const recent = () => new Date(Date.now() - 30_000)

test("real manager interaction handler resumes a task after a side question without importing an old task", () => {
  const actionId = "outreach-task-a"
  const conversation: any = {
    activeWorkflow: {
      taskId: "task-outreach-a", status: "awaiting_input", interactionKind: "brand_send_clarification",
      pendingActionId: actionId,
      operationalState: mergeAiTeamTaskOperationalState(null, {
        taskId: "task-outreach-a", objective: "Pitch a paid partnership",
        pendingAction: { brandSendBrandIds: [brandId], brandSendTemplateId: templateId, brandSendWritingMode: "saved_template" },
      }),
    },
    messages: [
      { role: "assistant", content: "Which saved template should I use?", createdAt: recent(), metadata: { kind: "brand_send_clarification", field: "template", pendingActionId: actionId, workflowTaskId: "task-outreach-a" } },
      { role: "user", content: "Quick question: what time is it?", createdAt: recent() },
      { role: "assistant", content: "It is 3 PM.", createdAt: recent(), metadata: { kind: "date_answer" } },
      { role: "user", content: "Use Pitch Writer", createdAt: recent() },
    ],
    pendingActions: [{
      actionId, type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-outreach-a",
      expiresAt: new Date(Date.now() + 60_000), brandSendBrandIds: [brandId],
      brandSendBrandNames: ["Northstar"], brandSendGoal: "Pitch a paid partnership",
    }],
  }
  const interaction = getPendingManagerInteraction(conversation)
  assert.equal(interaction?.pendingActionId, actionId)
  assert.deepEqual(interaction?.brandIds, [brandId])
  assert.equal(interaction?.outreachGoal, "Pitch a paid partnership")

  const newTaskState = mergeAiTeamTaskOperationalState(conversation.activeWorkflow.operationalState, {
    taskId: "task-inbox-b", objective: "Find receipts", recipientsChange: { mode: "add", values: ["new@example.com"] },
  })
  assert.deepEqual(newTaskState.brandIds, [])
  assert.equal(newTaskState.templateId, null)
  assert.equal(newTaskState.objective, "Find receipts")
  assert.deepEqual(newTaskState.recipients, ["new@example.com"])
})

test("real routing normalizer replaces old brand and choice aliases with canonical action inputs", () => {
  const routed = normalizeResponsesHubRouteOutput({
    action: "send_brand_email",
    actionArgsJson: JSON.stringify({ brand: "Northstar", brands: ["Northstar"], choices: [{ label: "Custom pitch", value: "ai_personalized" }] }),
    response: "Choose the message.",
    responseLanguage: "en",
  })
  assert.equal(routed.brandName, "Northstar")
  assert.deepEqual(routed.brandNames, ["Northstar"])
  assert.deepEqual(routed.choiceOptions, [{ label: "Custom pitch", value: "ai_personalized", description: "" }])

  const singular = normalizeResponsesHubRouteOutput({
    action: "send_brand_email",
    actionArgsJson: JSON.stringify({ brand: { name: "Northstar" }, choice: ["All eligible contacts", "Choose contacts"] }),
    response: "Choose recipients.",
    responseLanguage: "en",
  })
  assert.equal(singular.brandName, "Northstar")
  assert.deepEqual(singular.brandNames, ["Northstar"])
  assert.deepEqual(singular.choiceOptions.map((choice: any) => choice.value), ["All eligible contacts", "Choose contacts"])
})

test("recipient-policy text choice survives a side question and remains task-scoped", () => {
  const actionId = "recipient-policy-task"
  const taskId = "task-recipient-policy"
  const conversation: any = {
    activeWorkflow: { taskId, status: "awaiting_input", interactionKind: "text_choice", pendingActionId: actionId },
    messages: [
      { role: "assistant", content: "Send to all eligible contacts or choose specific contacts?", createdAt: recent(), metadata: { kind: "text_choice", purpose: "brand_send_recipient_policy", pendingActionId: actionId, workflowTaskId: taskId, choices: [{ label: "All eligible", value: "all_eligible_contacts" }] } },
      { role: "user", content: "What is the weather?", createdAt: recent() },
      { role: "assistant", content: "I can’t check live weather here.", createdAt: recent(), metadata: { kind: "answer" } },
      { role: "user", content: "All eligible contacts", createdAt: recent() },
    ],
    pendingActions: [{
      actionId, type: "brand_email_batch_send", status: "pending", workflowTaskId: taskId,
      expiresAt: new Date(Date.now() + 60_000), brandSendBrandIds: [brandId], brandSendBrandNames: ["Northstar"],
      brandSendBatchItems: [{ brandId, brandName: "Northstar", eligibleContactEmails: ["private@example.com"] }],
    }],
  }

  const interaction = getPendingManagerInteraction(conversation)
  assert.equal(interaction?.kind, "brand_send_clarification")
  assert.equal(interaction?.pendingActionId, actionId)
  assert.equal(interaction?.field, "details")
  assert.deepEqual(interaction?.choiceOptions, [{ label: "All eligible", value: "all_eligible_contacts" }])
})

test("pending interaction recovery selects the latest message for the active task and exact action", () => {
  const conversation: any = {
    activeWorkflow: { taskId: "task-current", status: "awaiting_input", interactionKind: "brand_send_clarification", pendingActionId: "action-current" },
    messages: [
      { role: "assistant", content: "Which brand?", createdAt: recent(), metadata: { kind: "brand_send_clarification", field: "brands", pendingActionId: "action-old", workflowTaskId: "task-current" } },
      { role: "assistant", content: "Which brand should I use?", createdAt: recent(), metadata: { kind: "brand_send_clarification", field: "brands", pendingActionId: "action-current", workflowTaskId: "task-current" } },
      { role: "user", content: "What time is it?", createdAt: recent() },
      { role: "assistant", content: "It is 3 PM.", createdAt: recent(), metadata: { kind: "date_answer" } },
      { role: "user", content: "Use Pitch Writer", createdAt: recent() },
    ],
    pendingActions: [
      { actionId: "action-old", type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-current", brandSendBrandNames: ["Old brand"] },
      { actionId: "action-current", type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-current", brandSendBrandNames: ["Current brand"] },
    ],
  }
  const interaction = getPendingManagerInteraction(conversation)
  assert.equal(interaction?.pendingActionId, "action-current")
  assert.equal(interaction?.field, "brand")
  assert.deepEqual(interaction?.brandNames, ["Current brand"])
})

test("new task scope blocks old history recovery, including saved brand results", () => {
  const conversation: any = {
    activeWorkflow: { taskId: "task-old", status: "awaiting_input", interactionKind: "brand_search_results", pendingActionId: null },
    messages: [
      { role: "assistant", content: "I found Northstar.", createdAt: recent(), metadata: { kind: "brand_search_results", workflowTaskId: "task-old", brandCount: 1, availableBrandIds: [brandId], brands: [{ id: brandId, name: "Northstar" }] } },
      { role: "user", content: "Find new beauty brands", createdAt: recent() },
    ],
    pendingActions: [],
  }
  const scoped = scopeAiTeamConversationToTask(conversation, "request-new", [], { allowHistoricalRecovery: false })
  assert.equal(getPendingManagerInteraction(scoped), null)
})

test("real pending interaction handler retains a contact picker across a parallel exchange for the same task", () => {
  const actionId = "picker-task-a"
  const conversation: any = {
    activeWorkflow: {
      taskId: "task-picker-a", status: "awaiting_input", interactionKind: "brand_send_contact_picker",
      pendingActionId: actionId,
      operationalState: mergeAiTeamTaskOperationalState(null, {
        taskId: "task-picker-a", objective: "Send the approved pitch to selected brands",
        pendingAction: { brandSendBrandIds: [brandId], brandSendTemplateId: templateId, brandSendWritingMode: "saved_template" },
      }),
    },
    messages: [
      { role: "assistant", content: "Choose eligible contacts for Northstar.", createdAt: recent(), metadata: { kind: "brand_send_contact_picker", pendingActionId: actionId, workflowTaskId: "task-picker-a", choices: [{ label: "one", value: "one@example.com" }] } },
      { role: "user", content: "What time is it in New York?", createdAt: recent() },
      { role: "assistant", content: "It is 3 PM.", createdAt: recent(), metadata: { kind: "date_answer" } },
      { role: "user", content: "Use the first contact.", createdAt: recent() },
    ],
    pendingActions: [{
      actionId, type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-picker-a",
      expiresAt: new Date(Date.now() + 60_000), brandSendBrandIds: [brandId], brandSendBrandNames: ["Northstar"],
      brandSendBatchItems: [{ brandId, brandName: "Northstar", eligibleContactEmails: ["one@example.com"] }],
    }],
  }
  const interaction = getPendingManagerInteraction(conversation)
  assert.equal(interaction?.kind, "brand_send_contact_picker")
  assert.equal(interaction?.pendingActionId, actionId)
  assert.deepEqual(interaction?.brandNames, ["Northstar"])

  conversation.activeWorkflow.taskId = "task-new-subject"
  conversation.activeWorkflow.pendingActionId = "another-action"
  assert.equal(getPendingManagerInteraction(conversation), null)
})

test("Hub receives recipient choices without contact addresses", () => {
  const rawAddress = "private.contact@example.com"
  const safe = sanitizePendingInteractionForPlanner({
    kind: "brand_send_contact_picker",
    assistantQuestion: `Choose ${rawAddress}`,
    choiceOptions: [{ label: rawAddress, value: rawAddress, description: "eligible" }],
  })
  assert.equal(JSON.stringify(safe).includes(rawAddress), false)
  assert.equal(safe.choiceOptions[0].value, "eligible_contact_1")
  assert.match(safe.assistantQuestion, /\[email address\]/)
})
