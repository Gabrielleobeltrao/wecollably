import assert from "node:assert/strict"
import test from "node:test"
import {
  applyHubConversationalPolicy,
  buildHubQueryRecoveryPrompt,
  presentHubClarification,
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
  assert.equal(result.workflowTaskDecision, "continue_current")
  assert.equal(result.workflowResumeTaskId, "")
  assert.notEqual(result.action, "send_brand_email")
})

test("a conversational turn can explicitly start a separate task", () => {
  const result = applyHubConversationalPolicy(plan({
    turnIntent: "conversation", action: "answer", workflowTaskDecision: "start_new",
  }), { hasActiveTask: true, hasPendingInteraction: true })

  assert.equal(result.action, "answer")
  assert.equal(result.workflowTaskDecision, "start_new")
  assert.equal(result.workflowResumeTaskId, "")
})

test("content and language revisions retain the active task without interpreting revision wording", () => {
  for (const turnIntent of ["conversation", "query"] as const) {
    const result = applyHubConversationalPolicy(plan({
      turnIntent, action: "answer", workflowTaskDecision: "none",
      response: "I’ll revise the prepared message in English.",
      requestedContentLanguage: "English",
      hubTaskMemory: { status: "awaiting_confirmation", objective: "Send the reviewed brand pitch", decisions: [{ key: "brand", value: "Northstar" }] },
    }), { hasActiveTask: true, hasPendingInteraction: true })
    assert.equal(result.workflowTaskDecision, "continue_current")
    assert.equal(result.requestedContentLanguage, "English")
    assert.equal((result.hubTaskMemory as any).objective, "Send the reviewed brand pitch")
  }
})

test("a Hub-selected new task is not rewritten into continuation by conversation policy", () => {
  const result = applyHubConversationalPolicy(plan({
    turnIntent: "query", action: "search_inbox", workflowTaskDecision: "start_new",
  }), { hasActiveTask: true, hasPendingInteraction: true })
  assert.equal(result.action, "search_inbox")
  assert.equal(result.workflowTaskDecision, "start_new")
})

test("a question or opinion misrouted as send is answered without dispatch", () => {
  const result = applyHubConversationalPolicy(plan({
    turnIntent: "query", action: "send_brand_email", workflowTaskDecision: "continue_current",
  }), { hasActiveTask: true, hasPendingInteraction: true })

  assert.equal(result.action, "answer")
  assert.equal(result.workflowTaskDecision, "continue_current")
  assert.equal(result.conversationRecoveryRequired, true)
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
  assert.equal(applyHubConversationalPolicy(plan({
    turnIntent: "query", action: "inbox_request", inboxOperation: "filter",
  }), { hasActiveTask: false, hasPendingInteraction: false }).action, "inbox_request")

  for (const candidate of [
    plan({ turnIntent: "query", action: "account_request", accountOperation: "update_profile" }),
    plan({ turnIntent: "query", action: "template_request", templateOperation: "create" }),
    plan({ turnIntent: "query", action: "inbox_request", inboxOperation: "send_reply" }),
  ]) {
    const result = applyHubConversationalPolicy(candidate, { hasActiveTask: false, hasPendingInteraction: false })
    assert.equal(result.action, "answer")
    assert.equal(result.conversationRecoveryRequired, true)
  }
})

test("a query mislabeled as an operation is recovered as an answer to the original turn", () => {
  const rawModelClassification = plan({
    turnIntent: "query", action: "send_brand_email", response: "Vou enviar um e-mail para essas marcas.",
    workflowTaskDecision: "continue_current",
  })
  const recoveredRoute = applyHubConversationalPolicy(rawModelClassification, { hasActiveTask: true, hasPendingInteraction: true })
  assert.equal(recoveredRoute.action, "answer")
  assert.equal(recoveredRoute.workflowTaskDecision, "continue_current")
  assert.equal(recoveredRoute.conversationRecoveryRequired, true)
  assert.equal(recoveredRoute.response, "Vou enviar um e-mail para essas marcas.", "the manager must replace this unsafe text through conversational recovery")

  const recoveryPrompt = buildHubQueryRecoveryPrompt({
    currentMessage: "Me dá sua opinião: quais marcas combinam mais com meu perfil e costumam investir em creators?",
    recentMessages: [
      { role: "assistant", content: "Quer que eu envie uma proposta para a marca selecionada?" },
      { role: "user", content: "Antes disso, me dá sua opinião sobre quais marcas pagam melhor." },
    ],
    creatorContext: [{ key: "niche", category: "profile", value: "beauty and skincare" }],
    platformKnowledge: [{ title: "Brand outreach", content: "Recommendations are not a guarantee of paid work." }],
    responseLanguage: "pt",
  })
  const parsed = JSON.parse(recoveryPrompt)
  assert.match(parsed.currentUserMessage, /quais marcas combinam mais/i)
  assert.equal(parsed.recentConversation.length, 2)
  assert.equal(parsed.creatorContext[0].value, "beauty and skincare")
  assert.equal(parsed.creatorContext[0].value, "beauty and skincare")
  assert.match(parsed.verifiedPlatformKnowledge[0].content, /guarantee/)
  assert.match(parsed.instruction, /Do not execute/)
})

test("clarification names the missing input instead of repeating a generic request", () => {
  assert.match(presentHubClarification({ responseLanguage: "pt", field: "search_terms" }), /marca, produto ou assunto/i)
  assert.match(presentHubClarification({ responseLanguage: "pt", field: "profile_values" }), /campo e o novo valor/i)
  assert.match(presentHubClarification({ responseLanguage: "en", field: "recipients" }), /Which contacts/i)
})

test("fallback communication stays natural and does not expose internal execution vocabulary", () => {
  for (const responseLanguage of ["pt", "en"] as const) {
    const text = presentHubOperationalFallback({ responseLanguage, disposition: "awaiting_input", errorCode: "internal_execution_error" })
    assert.doesNotMatch(text, /workflow|handler|routing|execution error/i)
  }
})
