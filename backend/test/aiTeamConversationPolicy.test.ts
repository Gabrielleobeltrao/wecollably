import assert from "node:assert/strict"
import test from "node:test"
import {
  applyHubConversationalPolicy,
  presentHubOperationalFallback,
  type HubConversationalPlan,
} from "../src/services/aiTeamConversationPolicy.js"

function plan(overrides: Partial<HubConversationalPlan> = {}): HubConversationalPlan {
  return {
    turnIntent: "conversation", action: "answer", workflowTaskDecision: "continue_current",
    workflowResumeTaskId: "", response: "Claro, posso ajudar.", responseLanguage: "pt", ...overrides,
  }
}

test("a side question during a pending outreach conversation does not consume or execute the old task", () => {
  const result = applyHubConversationalPolicy(plan({
    turnIntent: "query", action: "recommend_brands", workflowTaskDecision: "continue_current",
  }), { hasActiveTask: true, hasPendingInteraction: true })

  assert.equal(result.action, "recommend_brands")
  assert.equal(result.workflowTaskDecision, "start_new")
  assert.equal(result.workflowResumeTaskId, "")
  assert.notEqual(result.action, "send_brand_email")
})

test("a question or opinion misrouted as send is answered without dispatch", () => {
  const result = applyHubConversationalPolicy(plan({
    turnIntent: "query", action: "send_brand_email", workflowTaskDecision: "continue_current",
  }), { hasActiveTask: true, hasPendingInteraction: true })

  assert.equal(result.action, "answer")
  assert.equal(result.workflowTaskDecision, "start_new")
  assert.match(result.response, /peça essa ação diretamente/)
})

test("only an exact pending reply can continue a task", () => {
  const valid = applyHubConversationalPolicy(plan({
    turnIntent: "pending_reply", action: "send_brand_email", workflowTaskDecision: "continue_current",
  }), { hasActiveTask: true, hasPendingInteraction: true })
  assert.equal(valid.action, "send_brand_email")
  assert.equal(valid.workflowTaskDecision, "continue_current")

  const stale = applyHubConversationalPolicy(plan({
    turnIntent: "pending_reply", action: "send_brand_email", workflowTaskDecision: "continue_current",
  }), { hasActiveTask: false, hasPendingInteraction: false })
  assert.equal(stale.action, "answer")
  assert.equal(stale.workflowTaskDecision, "none")
  assert.match(stale.response, /Não há uma pergunta pendente/)
})

test("conversation intent cannot dispatch an operational route, while explicit execution remains routable", () => {
  const conversation = applyHubConversationalPolicy(plan({ action: "account_request" }), {
    hasActiveTask: false, hasPendingInteraction: false,
  })
  assert.equal(conversation.action, "answer")

  const execution = applyHubConversationalPolicy(plan({
    turnIntent: "execute", action: "account_request", accountOperation: "draft_bio",
  }), { hasActiveTask: false, hasPendingInteraction: false })
  assert.equal(execution.action, "account_request")
  assert.equal(execution.accountOperation, "draft_bio")
})

test("queries allow read operations but not account/template/inbox mutations", () => {
  assert.equal(applyHubConversationalPolicy(plan({
    turnIntent: "query", action: "account_request", accountOperation: "read_profile",
  }), { hasActiveTask: false, hasPendingInteraction: false }).action, "account_request")

  for (const candidate of [
    plan({ turnIntent: "query", action: "account_request", accountOperation: "update_profile" }),
    plan({ turnIntent: "query", action: "template_request", templateOperation: "create" }),
    plan({ turnIntent: "query", action: "inbox_request", inboxOperation: "send_reply" }),
  ]) {
    const result = applyHubConversationalPolicy(candidate, { hasActiveTask: false, hasPendingInteraction: false })
    assert.equal(result.action, "answer")
    assert.match(result.response, /Para eu fazer uma alteração/)
  }
})

test("fallback communication stays natural and does not expose internal execution vocabulary", () => {
  for (const responseLanguage of ["pt", "en"] as const) {
    const text = presentHubOperationalFallback({ responseLanguage, disposition: "awaiting_input", errorCode: "internal_execution_error" })
    assert.doesNotMatch(text, /workflow|handler|routing|execution error/i)
  }
})
