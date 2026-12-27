import assert from "node:assert/strict"
import test from "node:test"
import { getPendingManagerInteraction, isNewBrandCategoryLookup, normalizeManagerRouterOutput, shouldResumeVisibleBrandSearchForSend } from "../src/services/aiTeamManager.js"

const brandId = "507f1f77bcf86cd799439031"
const recent = () => new Date(Date.now() - 60_000)

function message(role: "user" | "assistant", content: string, metadata?: any) {
  return { role, content, metadata, createdAt: recent() }
}

test("Manager keeps a server-owned brand search result set through outreach clarifications", () => {
  const conversation = { messages: [
    message("assistant", "I found 92 fashion brands.", { kind: "brand_search_results", brandCount: 92, availableBrandIds: [brandId], brands: [{ id: brandId, name: "Example Fashion" }] }),
    message("user", "Pitch all of them"),
    message("assistant", "Do you want every contact or selected contacts?", { kind: "text_choice", purpose: "brand_send_recipient_policy" }),
    message("user", "Every contact"),
    message("assistant", "Send from your saved template?", { kind: "brand_send_clarification", field: "template" }),
    message("user", "Use my saved initial template"),
  ] }

  const pending = getPendingManagerInteraction(conversation)
  assert.equal(pending?.kind, "brand_search_results")
  assert.equal(pending?.brandSendContinuation, true)
  assert.deepEqual(pending?.availableBrandIds, [brandId])
  assert.match(pending?.originalRequest || "", /Pitch all of them/i)
})

test("Manager does not revive an expired or unrelated brand search task", () => {
  const expired = { messages: [
    { ...message("assistant", "I found a brand.", { kind: "brand_search_results", availableBrandIds: [brandId] }), createdAt: new Date(Date.now() - 21 * 60_000) },
    message("user", "Send a pitch to all of them"),
    message("assistant", "Done", null),
    message("user", "Use the template"),
  ] }
  assert.equal(getPendingManagerInteraction(expired), null)

  const unrelated = { messages: [
    message("assistant", "I found a brand.", { kind: "brand_search_results", availableBrandIds: [brandId] }),
    message("user", "Send a pitch to all of them"),
    message("assistant", "Here are inbox results.", { kind: "inbox_search" }),
    message("user", "Use the template"),
  ] }
  assert.equal(getPendingManagerInteraction(unrelated), null)
})

test("pending template confirmation is recoverable, and expiry is explicit", () => {
  const actionId = "template-action-1"
  const active = {
    messages: [
      message("assistant", "Save this template?", { kind: "creator_template_change", pendingAction: { actionId, status: "pending", operation: "update", expiresAt: new Date(Date.now() + 60_000).toISOString() } }),
      message("user", "sim"),
    ],
    pendingActions: [{ actionId, type: "template_change", status: "pending", templateOperation: "update", templateName: "Spring pitch", expiresAt: new Date(Date.now() + 60_000) }],
  }
  const pending = getPendingManagerInteraction(active)
  assert.equal(pending?.kind, "creator_template_change")
  assert.equal(pending?.pendingActionId, actionId)
  assert.equal(pending?.expired, false)

  const expiredAction = { ...active.pendingActions[0], status: "expired", expiresAt: new Date(Date.now() - 60_000) }
  const expired = getPendingManagerInteraction({
    messages: active.messages,
    pendingActions: [expiredAction],
  })
  assert.equal(expired?.kind, "creator_template_change")
  assert.equal(expired?.expired, true)
})

test("an active outreach question survives an intervening side exchange and is recoverable by its action id", () => {
  const actionId = "brand-send-active-1"
  const conversation = {
    activeWorkflow: { status: "awaiting_input", interactionKind: "brand_send_clarification", pendingActionId: actionId, taskId: "task-outreach-1" },
    messages: [
      message("assistant", "Which saved template should I use?", { kind: "brand_send_clarification", field: "template", pendingActionId: actionId, workflowTaskId: "task-outreach-1" }),
      message("user", "One quick question: what time is it?"),
      message("assistant", "It is 3 PM.", { kind: "date_answer" }),
      message("user", "Use Pitch Writer"),
    ],
    pendingActions: [{
      actionId, type: "brand_email_batch_send", status: "pending", expiresAt: new Date(Date.now() + 60_000),
      brandSendBrandIds: [brandId], brandSendBrandNames: ["Example Fashion"], brandSendGoal: "Pitch a paid partnership",
    }],
  }
  const pending = getPendingManagerInteraction(conversation)
  assert.equal(pending?.kind, "brand_send_clarification")
  assert.equal(pending?.pendingActionId, actionId)
  assert.deepEqual(pending?.brandIds, [brandId])
  assert.equal(pending?.outreachGoal, "Pitch a paid partnership")
})

test("brand search results resume after a parallel question when the active task has no pending action", () => {
  const taskId = "task-brand-search-1"
  const conversation = {
    activeWorkflow: { status: "active", taskId, pendingActionId: null },
    messages: [
      message("assistant", "I found one brand.", {
        kind: "brand_search_results", workflowTaskId: taskId,
        availableBrandIds: [brandId], brands: [{ id: brandId, name: "Example Fashion" }],
      }),
      message("user", "Quick question: what time is it?"),
      message("assistant", "It is 3 PM.", { kind: "date_answer" }),
      message("user", "Send a pitch to all of them"),
    ],
    pendingActions: [],
  }
  const pending = getPendingManagerInteraction(conversation)
  assert.equal(pending?.kind, "brand_search_results")
  assert.deepEqual(pending?.availableBrandIds, [brandId])
  assert.equal(shouldResumeVisibleBrandSearchForSend("Send a pitch to all of them", pending), true)
})

test("a no-action task cannot recover brand results owned by a different task", () => {
  const conversation = {
    activeWorkflow: { status: "active", taskId: "task-current", pendingActionId: null },
    messages: [
      message("assistant", "I found one brand.", {
        kind: "brand_search_results", workflowTaskId: "task-previous", availableBrandIds: [brandId],
      }),
      message("user", "Send a pitch to all of them"),
    ],
    pendingActions: [],
  }
  assert.equal(getPendingManagerInteraction(conversation), null)
})

test("a pending outreach answer cannot be consumed by another task's action", () => {
  const actionId = "brand-send-task-bound"
  const conversation = {
    // Even a stale activeWorkflow pointer must not override the persisted
    // workflowTaskId mismatch and leak an old task's pending action.
    activeWorkflow: { status: "awaiting_input", interactionKind: "brand_send_clarification", pendingActionId: actionId, taskId: "task-new" },
    messages: [
      message("assistant", "Which template should I use?", { kind: "brand_send_clarification", field: "template", pendingActionId: actionId, workflowTaskId: "task-old" }),
      message("user", "Use my saved template"),
    ],
    pendingActions: [{ actionId, type: "brand_email_batch_send", status: "pending", workflowTaskId: "task-old", expiresAt: new Date(Date.now() + 60_000) }],
  }
  assert.equal(getPendingManagerInteraction(conversation), null)
})

test("an explicit category pivot starts a fresh search instead of resuming old outreach results", () => {
  assert.equal(isNewBrandCategoryLookup("Search again using a different category: Beauty"), true)
  assert.equal(isNewBrandCategoryLookup("Repete com outra categoria: beleza"), true)
  assert.equal(isNewBrandCategoryLookup("Use my saved template for all these brands"), false)
})

test("short send confirmations resume one saved brand result without a second search", () => {
  const pending = { kind: "brand_search_results", brandCount: 1, availableBrandIds: [brandId] }
  assert.equal(shouldResumeVisibleBrandSearchForSend("send the email", pending), true)
  assert.equal(shouldResumeVisibleBrandSearchForSend("send it", pending), true)
  assert.equal(shouldResumeVisibleBrandSearchForSend("don't send the email", pending), false)
  assert.equal(shouldResumeVisibleBrandSearchForSend("search again using a different category: Beauty", pending), false)
})

test("sending all saved brand results requires an explicit all signal", () => {
  const pending = { kind: "brand_search_results", brandCount: 12, availableBrandIds: [brandId, "507f1f77bcf86cd799439032"] }
  assert.equal(shouldResumeVisibleBrandSearchForSend("SEND TO ALL", pending), true)
  assert.equal(shouldResumeVisibleBrandSearchForSend("pitch all of them", pending), true)
  assert.equal(shouldResumeVisibleBrandSearchForSend("send the email", pending), false)
  assert.equal(shouldResumeVisibleBrandSearchForSend("don't send to all", pending), false)
})

test("invalid optional planner arguments are ignored instead of failing the route", () => {
  const plan = normalizeManagerRouterOutput({
    action: "find_brands",
    actionArgsJson: JSON.stringify({ searchTerms: ["wellness"], brandResultLimit: "twelve", inboxFolder: "inbox" }),
    hubTaskMemoryJson: "{}",
    creatorMemoryUpdatesJson: "[]",
    response: "I found the matching brands.",
    responseLanguage: "en",
    routeConfidence: "high",
  })
  assert.equal(plan.action, "find_brands")
  assert.deepEqual(plan.searchTerms, ["wellness"])
  assert.equal(plan.brandResultLimit, 0)
  assert.equal(plan.plannerWarnings?.length, 2)
})

test("planner legacy aliases normalize brands and choiceOptions once at the routing boundary", () => {
  const plan = normalizeManagerRouterOutput({
    action: "send_brand_email",
    actionArgsJson: JSON.stringify({ brand: { name: "Northstar" }, brands: ["Northstar", "Juniper"], choices: [{ name: "Pitch Writer", id: "pitch-writer", description: "Write a custom pitch" }] }),
    response: "Choose a writing option.",
    responseLanguage: "en",
  })
  assert.equal(plan.brandName, "Northstar")
  assert.deepEqual(plan.brandNames, ["Northstar", "Juniper"])
  assert.deepEqual(plan.choiceOptions, [{ label: "Pitch Writer", value: "pitch-writer", description: "Write a custom pitch" }])
})
