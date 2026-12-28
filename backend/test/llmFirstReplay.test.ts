import test from "node:test"
import assert from "node:assert/strict"
import { buildBudgetedReplayContext, ConversationResultStore, estimateReplayContextSegments, InMemoryConversationResultRepository } from "../evals/llmFirstReplay.js"

test("experimental result store binds structured results to one conversation instance", () => {
  const repository = new InMemoryConversationResultRepository()
  const left = new ConversationResultStore("conversation-a", "user-a", repository)
  const right = new ConversationResultStore("conversation-b", "user-b", repository)
  const otherUser = new ConversationResultStore("conversation-a", "user-b", repository)
  const receipt = left.put("brand_search", { items: [{ name: "Sample Brand" }], sandboxOnly: true })
  assert.equal(receipt.resultRef, "r1")
  assert.equal(left.references().length, 1)
  assert.equal(right.references().length, 0)
  assert.equal(otherUser.references().length, 0)
  assert.match(String(left.references()[0].summary), /Sample Brand/)
  const rehydrated = new ConversationResultStore("conversation-a", "user-a", repository)
  assert.equal(rehydrated.get("r1")?.kind, "brand_search")
  assert.match(JSON.stringify(rehydrated.get("r1")?.result), /Sample Brand/)
})

test("experimental context keeps long current requests intact and bounds old conversation context", () => {
  const store = new ConversationResultStore("conversation-a", "user-a")
  const request = { id: "pivot", user: `${"precise request ".repeat(100)}make a bio draft`, recordedAssistant: "", expectedCapability: "draft_bio" }
  const history = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" as const : "user" as const, content: `message ${i} ${"context ".repeat(80)}` }))
  const context = buildBudgetedReplayContext(request, history, "llm_first", store)
  const parsed = JSON.parse(context.json)
  assert.equal(parsed.currentRequest, request.user)
  assert.ok(parsed.recentConversation.length < history.length)
  assert.ok(Object.hasOwn(parsed, "operationalState"))
  assert.ok(Object.hasOwn(parsed, "persistentMemory"))
  assert.ok(Object.values(context.counts).reduce((sum, value) => sum + value, 0) <= 7000)
})

test("budgeted context restores the creator memory supplied by the persistent-context adapter", () => {
  const store = new ConversationResultStore("conversation-a", "user-a")
  const context = buildBudgetedReplayContext({ id: "memory", user: "recommend a fit", recordedAssistant: "", expectedCapability: "recommend" }, [], "llm_first", store, ["Creator niche: home cooking"])
  assert.deepEqual(JSON.parse(context.json).persistentMemory, ["Creator niche: home cooking"])
})

test("per-call replay telemetry separates prompt context categories without retaining their text", () => {
  const input = [{ role: "user", content: JSON.stringify({
    currentRequest: "Find Wellness brands",
    recentConversation: [{ role: "assistant", content: "Earlier question" }],
    creatorMemory: [{ key: "niche", value: "wellness" }],
    publishedPlatformKnowledge: [{ title: "Guide", body: "Published text" }],
    activeWorkflow: { status: "awaiting_input" },
    availableCapabilities: { findVisibleBrands: true },
  }) }]
  const counts = estimateReplayContextSegments(input)
  assert.ok(counts.request > 0)
  assert.ok(counts.history > 0)
  assert.ok(counts.persistentMemory > 0)
  assert.ok(counts.retrievedKnowledge > 0)
  assert.ok(counts.operationalState > 0)
  assert.ok(counts.capabilityAndRules > 0)
  assert.equal(counts.previousToolResults, 0)
})
