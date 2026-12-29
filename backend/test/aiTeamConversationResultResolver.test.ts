import test from "node:test"
import assert from "node:assert/strict"
import {
  acceptedAiTeamResultKinds,
  preserveAiTeamResultReferenceOrder,
  resolveAiTeamConversationResult,
  summarizeAiTeamResultCollections,
} from "../src/services/aiTeamConversationResultResolver.js"
import { getAiTeamWorkflowForManagerAction } from "../src/services/aiTeamWorkflowRegistry.js"
import {
  bindResolvedConversationResultToPlan,
  buildLlmFirstHubContext,
  createLlmFirstResponsesHubTools,
  normalizeManagerEmailBody,
} from "../src/services/aiTeamManager.js"

const conversationId = "conv-1"
const userId = "creator-1"
const brandRows = [
  { id: "507f1f77bcf86cd799439011", name: "North Studio", fit: "beauty" },
  { id: "507f1f77bcf86cd799439012", name: "Cedar Labs", fit: "lifestyle" },
  { id: "507f1f77bcf86cd799439013", name: "Morrow", fit: "fashion" },
  { id: "507f1f77bcf86cd799439014", name: "Daylily", fit: "wellness" },
]

test("resolved item order survives database result reordering", () => {
  const requested = [brandRows[0]!.id, brandRows[1]!.id, brandRows[2]!.id]
  const databaseRows = [brandRows[2]!, brandRows[0]!, brandRows[1]!]
  assert.deepEqual(preserveAiTeamResultReferenceOrder(requested, databaseRows, (row) => row.id), brandRows.slice(0, 3))
})

function fixture(overrides: Record<string, unknown> = {}) {
  return {
    _id: conversationId,
    userId,
    messages: [{
      _id: "result-brands-1", role: "assistant", content: "Four brands matched your profile.",
      metadata: { kind: "brand_search_results", brands: brandRows, availableBrandIds: brandRows.map((row) => row.id) },
    }],
    ...overrides,
  }
}

test("typed resolver supports one result, all items, exact indexes, and exact IDs", () => {
  const pitchContract = getAiTeamWorkflowForManagerAction("draft_brand_pitch")?.resultInputs?.find((item) => item.kind === "brand_search_results")
  assert.equal(pitchContract?.selection, "many")
  assert.deepEqual(pitchContract?.collections, ["brands", "availableBrandIds"])
  const conversation = fixture()
  const result = resolveAiTeamConversationResult({ conversation, expectedUserId: userId, action: "answer", reference: "result-brands-1", selection: { mode: "result" } })
  assert.equal(result.ok, true)
  assert.equal(result.kind, "brand_search_results")

  const all = resolveAiTeamConversationResult({ conversation, expectedUserId: userId, action: "draft_brand_pitch", reference: "result-brands-1", selection: { mode: "all", collection: "brands" } })
  assert.equal(all.ok, true)
  if (all.ok) assert.deepEqual(all.items, brandRows)

  const firstThree = resolveAiTeamConversationResult({ conversation, expectedUserId: userId, action: "draft_brand_pitch", reference: "result-brands-1", selection: { mode: "indexes", collection: "brands", indexes: [0, 1, 2] } })
  assert.equal(firstThree.ok, true)
  if (firstThree.ok) assert.deepEqual(firstThree.items, brandRows.slice(0, 3))

  const byId = resolveAiTeamConversationResult({ conversation, expectedUserId: userId, action: "send_brand_email", reference: "result-brands-1", selection: { mode: "ids", collection: "brands", ids: [brandRows[1].id] } })
  assert.equal(byId.ok, true)
  if (byId.ok) assert.deepEqual(byId.items, [brandRows[1]])
})

test("resolver rejects foreign owners, missing references, incompatible result kinds, and fabricated selections", () => {
  const conversation = fixture()
  assert.deepEqual(resolveAiTeamConversationResult({ conversation, expectedUserId: "another-user", action: "answer", reference: "result-brands-1", selection: { mode: "result" } }), { ok: false, error: "result_scope_mismatch" })
  assert.deepEqual(resolveAiTeamConversationResult({ conversation, action: "answer", reference: "foreign-conversation-ref", selection: { mode: "result" } }), { ok: false, error: "result_not_found" })
  assert.deepEqual(resolveAiTeamConversationResult({ conversation, action: "search_inbox", reference: "result-brands-1", selection: { mode: "result" } }), { ok: false, error: "result_type_not_allowed" })
  assert.deepEqual(resolveAiTeamConversationResult({ conversation, action: "draft_brand_pitch", reference: "result-brands-1", selection: { mode: "indexes", collection: "brands", indexes: [0, 99] } }), { ok: false, error: "result_selection_invalid" })
  assert.deepEqual(resolveAiTeamConversationResult({ conversation, action: "draft_brand_pitch", reference: "result-brands-1", selection: { mode: "ids", collection: "brands", ids: ["not-in-result"] } }), { ok: false, error: "result_selection_invalid" })
  assert.deepEqual(acceptedAiTeamResultKinds("search_inbox"), ["inbox_search"])
})

test("Hub answer capability can analyze an explicitly selected inbox collection", () => {
  const inboxRows = [
    { conversationId: "507f1f77bcf86cd799439021", subject: "Rates and usage", urgency: "high" },
    { conversationId: "507f1f77bcf86cd799439022", subject: "Product update", urgency: "normal" },
  ]
  const result = resolveAiTeamConversationResult({
    conversation: { _id: conversationId, userId, messages: [{ _id: "inbox-result", role: "assistant", content: "Two matches.", metadata: { kind: "inbox_search", results: inboxRows } }] },
    action: "answer", reference: "inbox-result", selection: { mode: "all", collection: "results" },
  })
  assert.equal(result.ok, true)
  if (result.ok) assert.deepEqual(result.items, inboxRows)
})

test("capability contracts resolve source references before dispatch and do not expand unselected items", async () => {
  let dispatched: any = null
  const tools = createLlmFirstResponsesHubTools({
    userId,
    settings: { brandSearchEnabled: true, brandPitchDraftEnabled: true },
    conversation: fixture(),
    executeRoute: async (action, args) => { dispatched = { action, args }; return { ok: true } },
  })
  const draft = tools.find((tool) => tool.name === "hub_capability_draft_brand_pitch")!
  const schema = draft.parameters.properties as Record<string, unknown>
  assert.equal(Object.hasOwn(schema, "sourceResultReference"), true)
  await draft.execute({ sourceResultReference: "result-brands-1", sourceResultSelection: "indexes", sourceResultCollection: "brands", sourceResultIndexes: [0, 1, 2] })
  assert.equal(dispatched.action, "draft_brand_pitch")
  assert.deepEqual(dispatched.args.__hubResolvedResult.items, brandRows.slice(0, 3))
  assert.deepEqual(dispatched.args.brandNames, undefined)
})

test("resolved brand selections bind exact IDs and names to draft or outreach contracts", () => {
  const result = resolveAiTeamConversationResult({ conversation: fixture(), action: "draft_brand_pitch", reference: "result-brands-1", selection: { mode: "indexes", collection: "brands", indexes: [0, 1, 2] } })
  assert.equal(result.ok, true)
  const plan: any = { action: "draft_brand_pitch", brandNames: [], pitchSubject: "", pitchBody: "", brandWritingMode: "", usePreviousBrandResults: false }
  const context: any = {}
  bindResolvedConversationResultToPlan(plan, context, result)
  assert.deepEqual(context.selectedBrandIds, brandRows.slice(0, 3).map((row) => row.id))
  assert.deepEqual(plan.brandNames, brandRows.slice(0, 3).map((row) => row.name))
  assert.equal(context.resolvedBrandResultItems.length, 3)
  const recommended = resolveAiTeamConversationResult({
    conversation: { _id: conversationId, userId, messages: [{ _id: "recommendations-1", role: "assistant", content: "Three matched recommendations.", metadata: { kind: "brand_recommendations", brands: brandRows.slice(0, 3) } }] },
    action: "draft_brand_pitch", reference: "recommendations-1", selection: { mode: "all", collection: "brands" },
  })
  const recommendedPlan: any = { action: "draft_brand_pitch", brandNames: [], pitchSubject: "", pitchBody: "", brandWritingMode: "" }
  const recommendedContext: any = {}
  bindResolvedConversationResultToPlan(recommendedPlan, recommendedContext, recommended)
  assert.deepEqual(recommendedContext.selectedBrandIds, brandRows.slice(0, 3).map((row) => row.id))
  assert.equal(recommendedContext.resolvedBrandResultItems.length, 3)
  const sendPlan: any = { action: "send_brand_email", brandNames: [], pitchSubject: "", pitchBody: "", brandWritingMode: "", usePreviousBrandResults: false }
  const sendContext: any = {}
  bindResolvedConversationResultToPlan(sendPlan, sendContext, result)
  assert.deepEqual(sendContext.selectedBrandIds, brandRows.slice(0, 3).map((row) => row.id))
  assert.equal(sendPlan.usePreviousBrandResults, true)

  const pitchResult = resolveAiTeamConversationResult({
    conversation: { _id: conversationId, userId, messages: [{ _id: "pitch-1", role: "assistant", content: "Draft prepared", metadata: { kind: "email_draft_created", subject: "A subject", body: "A reusable pitch body with enough text for a draft." } }] },
    action: "template_request", reference: "pitch-1", selection: { mode: "result" },
  })
  const templatePlan: any = { action: "template_request", templateTitle: "", templateBody: "", templateContentRequested: false }
  bindResolvedConversationResultToPlan(templatePlan, {}, pitchResult)
  assert.equal(templatePlan.templateTitle, "A subject")
  assert.equal(templatePlan.templateBody, "A reusable pitch body with enough text for a draft.")
  assert.equal(templatePlan.templateContentRequested, true)

  const translationPlan: any = { action: "draft_brand_pitch", pitchSubject: "Objet", pitchBody: "Corpo revisado em francês.", requestedContentLanguage: "French" }
  bindResolvedConversationResultToPlan(translationPlan, {}, pitchResult)
  assert.equal(translationPlan.requestedContentLanguage, "French")
  assert.equal(translationPlan.pitchBody, "Corpo revisado em francês.")
})

test("profile capabilities accept typed prior bio results while keeping approval arguments separate", async () => {
  let dispatched: any = null
  const conversation = {
    _id: conversationId, userId,
    messages: [{ _id: "bio-result-1", role: "assistant", content: "Drafted a bio.", metadata: { kind: "profile_bio_draft", bio: "Creator bio content" } }],
    pendingActions: [], workflowTasks: [],
  }
  const tools = createLlmFirstResponsesHubTools({
    userId, settings: {}, conversation,
    executeRoute: async (action, args, workflowId) => { dispatched = { action, args, workflowId }; return { ok: true } },
  })
  const update = tools.find((tool) => tool.name === "hub_capability_creator_profile_update")!
  await update.execute({
    fields: ["bio"], exactValues: { bio: "" }, responseLanguage: "en", workflowResumeTaskId: "",
    sourceResultReference: "bio-result-1", sourceResultSelection: "result", sourceResultCollection: "", sourceResultIndexes: [], sourceResultItemIds: [],
  })
  assert.equal(dispatched.args.profileBio, "Creator bio content")
  const apply = tools.find((tool) => tool.name === "hub_capability_creator_bio_apply")!
  assert.equal((apply.parameters.properties as any).pendingActionDecision.enum.includes("confirm"), true)
})

test("context exposes compact collection selectors without embedding every item payload", () => {
  const context = JSON.parse(buildLlmFirstHubContext({
    prompt: "Use the top three recommendations.", conversation: fixture({ messages: fixture().messages }),
    creatorMemory: [], platformKnowledge: [], scopeGuardReason: "",
  }))
  const prior = context.conversationContext.previousStructuredResults[0]
  assert.deepEqual(prior.collections.find((row: any) => row.key === "brands").selectableIndexes, [0, 1, 2, 3])
  assert.deepEqual(prior.collections.find((row: any) => row.key === "brands").itemIds, brandRows.map((row) => row.id))
  assert.equal(Object.hasOwn(prior, "metadata"), false)
  assert.equal(JSON.stringify(prior).includes("North Studio"), false)
})

test("email content transfers safely between plain Pitch Writer output and HTML templates", () => {
  const plain = normalizeManagerEmailBody("Hello team,\n\nI would love to discuss a collaboration.")
  assert.equal(plain.html, "<p>Hello team,</p><p>I would love to discuss a collaboration.</p>")
  assert.equal(plain.text, "Hello team,\n\nI would love to discuss a collaboration.")

  const html = normalizeManagerEmailBody("<p>Hello <strong>team</strong>,</p><p>Let's talk.</p>")
  assert.equal(html.html, "<p>Hello <strong>team</strong>,</p><p>Let's talk.</p>")
  assert.equal(html.text, "Hello team,\n\nLet's talk.")
  assert.equal(html.html.includes("&lt;p&gt;"), false)

  const unsafe = normalizeManagerEmailBody("<p>Safe</p><script>alert(1)</script>")
  assert.equal(unsafe.html.includes("<script"), false)
})
