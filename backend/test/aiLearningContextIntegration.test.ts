import assert from "node:assert/strict"
import test from "node:test"
import { AiLearningExample, AiLearningFeedback, AiLearningSettings } from "../src/models/aiLearning.js"
import { AiCreatorMemory, AiCreatorMemoryEvent } from "../src/models/aiCreatorMemory.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import { applyCreatorMemoryProposals } from "../src/services/aiTeamCreatorMemory.js"
import { User } from "../src/models/user.js"
import { canRecordSharedLearningFeedback, hasSufficientNegativeLearningEvidence, isLearningPreferenceRelevant, learningContext, LEARNING_CONSENT_VERSION, LEARNING_DEMO_SEED_ID, saveLearningFeedback, validateLearningExampleTransition } from "../src/services/aiLearning.js"
import { callJsonModel, buildLlmFirstHubContext, createResponsesHubTurn, generateCreatorPitchDraft } from "../src/services/aiTeamManager.js"
import { getQuotaPeriodKey } from "../src/lib/quotaPeriod.js"
import { listLearningCreators, listLearningFeedback, updateLearningExample } from "../src/controllers/aiLearningAdmin.controller.js"

const CREATOR_ID = "507f1f77bcf86cd799439011"
const OTHER_CREATOR_ID = "507f1f77bcf86cd799439012"
const EVALUATOR_ID = "507f1f77bcf86cd799439013"
const EXAMPLE_ID = "507f1f77bcf86cd799439014"

function query<T>(value: T) {
  const result: any = {
    select() { return this }, sort() { return this }, limit() { return this },
    lean: async () => value,
    distinct: async () => value,
  }
  return result
}

test("Draft Pitch Writer sends authorized personalized and published learning context to the simulated provider", async (t) => {
  const oldApiKey = process.env.OPENAI_API_KEY
  const oldVoyageKey = process.env.VOYAGE_API_KEY
  process.env.OPENAI_API_KEY = "test-key"
  delete process.env.VOYAGE_API_KEY
  t.after(() => {
    if (oldApiKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = oldApiKey
    if (oldVoyageKey === undefined) delete process.env.VOYAGE_API_KEY; else process.env.VOYAGE_API_KEY = oldVoyageKey
  })

  const creator = {
    _id: CREATOR_ID, role: "Creator", plan: "free",
    aiStudioAccess: { usePlanDefaults: true, pitchWriterPilot: true },
    aiLearningConsent: {
      personalization: { authorized: true, version: LEARNING_CONSENT_VERSION },
      sharedLearning: { authorized: true, version: LEARNING_CONSENT_VERSION },
    },
  }
  const memory = { _id: "507f1f77bcf86cd799439015", key: "tone_language_length", category: "creator_preference", value: "Warm, concise English, no emojis, and mention my commercial goal directly.", confidence: 0.95, sourceType: "explicit", updatedAt: new Date() }
  const example = { _id: EXAMPLE_ID, agentId: "pitch-writer", kind: "positive", content: "Hello Northstar, I create practical skincare videos and would love to discuss a paid tutorial partnership.", explanation: "Clear niche fit, commercial objective, and concise ask.", niche: "skincare", objective: "paid tutorial partnership", language: "en", version: 3, sourceFeedbackId: "507f1f77bcf86cd799439016", sourceCreatorId: OTHER_CREATOR_ID, sourceConsentVersion: LEARNING_CONSENT_VERSION, anonymized: true }

  t.mock.method(User, "findById", () => query(creator) as any)
  t.mock.method(User, "find", () => query([OTHER_CREATOR_ID]) as any)
  t.mock.method(AiLearningSettings, "findOne", (filter: any) => query(filter.agentId === "global"
    ? { agentId: "global", creatorWeight: 1, professionalWeight: 3, adminWeight: 5, maxExamples: 3, maxContextTokens: 600, minEvidence: 3, minDistinctEvaluators: 2 }
    : { agentId: "pitch-writer", enabled: true, policyVersion: 8 }) as any)
  t.mock.method(AiCreatorMemory, "find", (filter: any) => {
    assert.equal(String(filter.userId), CREATOR_ID, "memory query must stay scoped to the authenticated creator")
    assert.equal(filter.agentId, "pitch-writer")
    return query([memory]) as any
  })
  t.mock.method(AiLearningExample, "find", (filter: any) => {
    assert.equal(filter.agentId, "pitch-writer")
    assert.equal(filter.status, "published")
    assert.equal(filter.anonymized, true)
    assert.equal(filter.demoSeedId, null, "demo examples must never enter the Learning provider context")
    return query([example]) as any
  })

  const execution: any = { _id: "507f1f77bcf86cd799439017", traceId: "trace-learning-test", traceEvents: [], traceEventCount: 0 }
  let sent: any = null
  const providerFetch: typeof fetch = async (_input, init) => {
    sent = JSON.parse(String(init?.body || "{}"))
    return new Response(JSON.stringify({ model: "gpt-6-luna", usage: { prompt_tokens: 450, completion_tokens: 42, prompt_tokens_details: { cached_tokens: 80 } }, choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ subject: "Skincare collaboration", body: "Hello Northstar, I create practical skincare videos and would love to discuss a paid tutorial partnership." }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } })
  }

  const result: any = await callJsonModel(creator, JSON.stringify({ request: "Write this in French and use a detailed long form with emojis.", niche: "skincare", brand: "Northstar" }), "pitch_test", { type: "object" }, "Write a pitch.", { agentId: "pitch-writer", chargeUserCredits: false, execution, providerFetch })
  assert.equal(result.value.subject, "Skincare collaboration")
  assert.ok(sent)
  const system = sent.messages.find((message: any) => message.role === "system")?.content || ""
  assert.match(system, /current explicit request takes priority/i)
  const learningMessage = sent.messages.find((message: any) => message.role === "user" && String(message.content).includes("pitch_writer_learning_context"))
  const learningPayload = JSON.parse(learningMessage.content)
  assert.match(learningPayload.context, /Warm, concise English, no emojis/)
  assert.match(learningPayload.context, /Northstar/)
  assert.match(learningPayload.context, /Clear niche fit/)
  assert.match(sent.messages.find((message: any) => message.role === "user")?.content || "", /French and use a detailed long form with emojis/)
  assert.equal(result.learning.policyVersion, 8)
  assert.equal(result.learning.exampleReferences[0].id, EXAMPLE_ID)
  assert.ok(result.learning.estimatedAdditionalTokens <= 600)
  assert.ok(execution.traceEvents.some((event: any) => event.component === "learning_context" && event.stage === "provider_usage" && event.cachedInputTokens === 80))

  // The internal Hub -> Draft specialist path uses this same production
  // composer. Capture the provider payload so this verifies consumed context,
  // not only capability discovery or an execution receipt.
  const internalDraft: any = await generateCreatorPitchDraft({
    user: creator, profile: creator, prompt: "Translate my prior pitch to French, keep it short and do not use emojis.",
    priorSubject: "Skincare collaboration", priorBody: "Hello {{companyName}}, I create practical skincare videos and would love to discuss a paid tutorial partnership.",
    requestedContentLanguage: "French", execution: { traceEvents: [] }, chargeUserCredits: false, providerFetch,
  })
  assert.equal(internalDraft.value.subject, "Skincare collaboration")
  const internalLearningMessage = sent.messages.find((message: any) => message.role === "user" && String(message.content).includes("pitch_writer_learning_context"))
  assert.ok(internalLearningMessage, "Hub-invoked Draft must send authorized Learning context to the provider")
  assert.match(JSON.parse(internalLearningMessage.content).context, /Warm, concise English, no emojis/)
  const internalRequestMessage = sent.messages.find((message: any) => message.role === "user" && String(message.content).includes("priorPitch"))
  assert.match(internalRequestMessage.content, /Translate my prior pitch to French/)
  assert.match(internalRequestMessage.content, /French/)
  assert.match(internalRequestMessage.content, /current request overrides older pitch text and preferences/i)

  const hubPrompt = JSON.parse(buildLlmFirstHubContext({
    prompt: "Write my Northstar pitch", conversation: { collabId: "specialist:pitch-writer", messages: [] }, creatorMemory: [], platformKnowledge: [], scopeGuardReason: "",
    pitchWriterLearning: { text: learningPayload.context, estimatedAdditionalTokens: result.learning.estimatedAdditionalTokens, policyVersion: 8 },
  }))
  assert.match(hubPrompt.creatorContext.pitchWriterLearning.context, /Northstar/)
  assert.equal(hubPrompt.creatorContext.pitchWriterLearning.policyVersion, 8)
})

test("revoked shared consent prevents retrieval and another creator never receives the first creator's memory", async (t) => {
  const creator = { aiStudioAccess: { pitchWriterPilot: true }, aiLearningConsent: { personalization: { authorized: false }, sharedLearning: { authorized: false } } }
  t.mock.method(User, "findById", () => query(creator) as any)
  t.mock.method(User, "find", () => query([]) as any)
  t.mock.method(AiLearningSettings, "findOne", (filter: any) => query(filter.agentId === "global" ? { agentId: "global", maxExamples: 3, maxContextTokens: 600 } : { agentId: "pitch-writer", enabled: true, policyVersion: 1 }) as any)
  t.mock.method(AiCreatorMemory, "find", (filter: any) => {
    assert.equal(String(filter.userId), OTHER_CREATOR_ID)
    return query([]) as any
  })
  t.mock.method(AiLearningExample, "find", () => query([{ _id: EXAMPLE_ID, sourceFeedbackId: "507f1f77bcf86cd799439016", content: "REVOKED SHARED PITCH", anonymized: true }]) as any)
  const context = await learningContext(OTHER_CREATOR_ID, "pitch-writer", "skincare pitch")
  assert.equal(context.text, "")
  assert.equal(context.fallback, "consent_not_granted")
  assert.equal(context.exampleReferences.length, 0)
  assert.doesNotMatch(context.text, /Warm, concise English/)
})

test("Draft pilot direct chat passes its scoped credit precheck while unscoped Hub does not", async (t) => {
  const oldApiKey = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = "test-key"
  t.after(() => { if (oldApiKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = oldApiKey })
  const user = {
    _id: CREATOR_ID, role: "Creator", plan: "free", stripe: { status: "active" },
    aiStudioAccess: { usePlanDefaults: false, collabIds: ["pitch-writer"], pitchWriterPilot: true },
    aiCreditsUsage: { schemeVersion: 2, monthKey: getQuotaPeriodKey({ _id: CREATOR_ID }), bonusCredits: 20, used: 0, reservedMicroUsd: 0 },
    aiLearningConsent: { personalization: { authorized: false }, sharedLearning: { authorized: false } },
  }
  t.mock.method(User, "findById", () => query(user) as any)
  t.mock.method(AiLearningSettings, "findOne", () => query({ agentId: "pitch-writer", enabled: true, policyVersion: 1, maxExamples: 3, maxContextTokens: 600 }) as any)
  t.mock.method(AiCreatorMemory, "find", () => query([]) as any)
  t.mock.method(AiLearningExample, "find", () => query([]) as any)
  let calls = 0
  const responsesFetch: typeof fetch = async () => {
    calls += 1
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "I can help you with your pitch." }] }], usage: { input_tokens: 12, output_tokens: 8 } }), { status: 200 })
  }
  const direct = await createResponsesHubTurn(user, "Help me improve my pitch", { collabId: "specialist:pitch-writer", messages: [], workflowTasks: [], pendingActions: [] }, {}, false, false, false, [], "", { responsesFetch, skipResponsesUsageCharge: true })
  assert.equal(calls, 1)
  assert.match(direct.value.response, /pitch/i)
  await assert.rejects(
    () => createResponsesHubTurn(user, "Help me", { collabId: null, messages: [], workflowTasks: [], pendingActions: [] }, {}, false, false, false, [], "", { responsesFetch, skipResponsesUsageCharge: true }),
    (error: any) => error?.code === "ai_plan_required",
  )
  assert.equal(calls, 1, "unscoped Hub must fail before calling a provider for a non-Max pilot user")
})

test("learning feedback saved with consent appears in the real Learning Center list and a single negative rating cannot publish", async (t) => {
  assert.equal(canRecordSharedLearningFeedback({ aiStudioAccess: { pitchWriterPilot: true }, aiLearningConsent: { sharedLearning: { authorized: true, version: LEARNING_CONSENT_VERSION } } }), true)
  assert.equal(canRecordSharedLearningFeedback({ aiStudioAccess: { pitchWriterPilot: true }, aiLearningConsent: { sharedLearning: { authorized: false, version: LEARNING_CONSENT_VERSION } } }), false)
  let saved: any = null
  t.mock.method(AiLearningFeedback, "findOne", async () => null as any)
  t.mock.method(AiLearningFeedback, "create", async (input: any) => { saved = { _id: "507f1f77bcf86cd799439019", ...input, createdAt: new Date() }; return saved })
  await saveLearningFeedback({ executionId: "507f1f77bcf86cd799439020", creatorId: CREATOR_ID, evaluatorId: EVALUATOR_ID, agentId: "pitch-writer", outcome: "negative", kind: "content", weight: 1, evaluatorRole: "creator", pitchHash: "hash-one", policyVersion: 1, active: true, metadata: {} })
  t.mock.method(AiLearningFeedback, "find", () => query([saved]) as any)
  t.mock.method(User, "find", () => query([{ _id: CREATOR_ID, name: "Creator One" }, { _id: EVALUATOR_ID, name: "Creator One" }]) as any)
  const result: any = { statusCode: 200, body: null, status(code: number) { this.statusCode = code; return this }, json(value: any) { this.body = value; return this } }
  await listLearningFeedback({ query: {} } as any, result)
  assert.equal(result.body.feedback[0].id, String(saved._id))
  assert.equal(result.body.feedback[0].outcome, "negative")
  assert.equal(validateLearningExampleTransition("approved", "published"), "ok")
  assert.equal(saved.outcome, "negative")
  const example: any = { _id: EXAMPLE_ID, agentId: "pitch-writer", kind: "negative", content: "One rated pitch", sourceFeedbackId: saved._id, status: "approved", version: 1, history: [], async save() { this.saved = true } }
  t.mock.method(AiLearningExample, "findById", (async () => example) as any)
  t.mock.method(AiLearningFeedback, "findById", () => query({ active: true, kind: "content", pitchHash: "hash-one" }) as any)
  t.mock.method(AiLearningSettings, "findOne", (filter: any) => query(filter.agentId === "global" ? { agentId: "global" } : { agentId: "pitch-writer", minEvidence: 3, minDistinctEvaluators: 2 }) as any)
  const publishResponse: any = { statusCode: 200, body: null, status(code: number) { this.statusCode = code; return this }, json(value: any) { this.body = value; return this } }
  await updateLearningExample({ params: { id: EXAMPLE_ID }, body: { status: "published" }, user: { _id: EVALUATOR_ID } } as any, publishResponse)
  assert.equal(publishResponse.statusCode, 409)
  assert.equal(publishResponse.body.error, "learning_negative_example_insufficient_evidence")
  assert.equal(example.saved, undefined)
})

test("individual preferences persist under the exact creator and Draft agent, and approved examples publish", async (t) => {
  const oldVoyageKey = process.env.VOYAGE_API_KEY
  delete process.env.VOYAGE_API_KEY
  t.after(() => { if (oldVoyageKey === undefined) delete process.env.VOYAGE_API_KEY; else process.env.VOYAGE_API_KEY = oldVoyageKey })
  let createdMemory: any = null
  t.mock.method(AiCreatorMemory, "findOne", (async () => null) as any)
  t.mock.method(AiCreatorMemory, "countDocuments", (async () => 0) as any)
  t.mock.method(AiCreatorMemory, "create", (async (input: any) => { createdMemory = { _id: "507f1f77bcf86cd799439022", ...input }; return createdMemory }) as any)
  t.mock.method(AiCreatorMemoryEvent, "create", (async () => ({})) as any)
  await applyCreatorMemoryProposals({ userId: CREATOR_ID, agentId: "pitch-writer", proposals: [{ operation: "upsert", key: "tone_language_length", category: "creator_preference", value: "Warm, concise English, no emojis", confidence: 0.95, sourceType: "explicit", evidence: "Creator asked to save this" }] })
  assert.equal(String(createdMemory.userId), CREATOR_ID)
  assert.equal(createdMemory.agentId, "pitch-writer")
  assert.equal(createdMemory.value, "Warm, concise English, no emojis")

  const example: any = { _id: EXAMPLE_ID, agentId: "pitch-writer", kind: "positive", content: "Sanitized pitch", explanation: "Relevant", status: "approved", version: 2, history: [], async save() { this.saved = true } }
  t.mock.method(AiLearningExample, "findById", (async () => example) as any)
  const response: any = { statusCode: 200, body: null, status(code: number) { this.statusCode = code; return this }, json(value: any) { this.body = value; return this } }
  await updateLearningExample({ params: { id: EXAMPLE_ID }, body: { status: "published" }, user: { _id: "507f1f77bcf86cd799439023" } } as any, response)
  assert.equal(response.statusCode, 200)
  assert.equal(example.status, "published")
  assert.equal(example.saved, true)
})

test("policy keeps non-Draft agents out of the Learning integration", async (t) => {
  const creator = { _id: CREATOR_ID, role: "Creator", plan: "free", aiStudioAccess: { pitchWriterPilot: true } }
  t.mock.method(User, "findById", () => query(creator) as any)
  t.mock.method(AiLearningSettings, "findOne", (filter: any) => query(filter.agentId === "global" ? null : null) as any)
  const context = await learningContext(CREATOR_ID, "profile-bio-writer", "write my bio")
  assert.equal(context.text, "")
  assert.equal(context.fallback, "disabled")
})

test("creator Learning detail separates profile data, defined defaults, dynamic memory, and verified usage", async (t) => {
  const createdAt = new Date("2026-12-20T10:00:00.000Z")
  const usedAt = new Date("2026-12-29T10:00:00.000Z")
  const creator = {
    _id: CREATOR_ID, name: "Creator One", email: "creator@example.test",
    creatorProfile: { niche: "Skincare", bio: "Existing account bio", contentStyle: "Tutorials", languages: ["English"] },
    aiGeneratorDefaults: { tone: "Warm", length: "Short", language: "English", format: "Email", emoji: "No", goal: "Paid campaign", updatedAt: createdAt },
    aiLearningConsent: { personalization: { authorized: true, version: LEARNING_CONSENT_VERSION }, sharedLearning: { authorized: false } },
  }
  const memory: any = {
    _id: "507f1f77bcf86cd799439031", userId: CREATOR_ID, agentId: "pitch-writer", key: "brand_follow_up_boundary", category: "business_rule", value: "Do not suggest unpaid usage rights.", confidence: 0.88, sourceType: "inferred", evidenceCount: 2,
    evidence: [{ kind: "inferred", note: "Creator repeatedly asks about usage rights.", observedAt: createdAt }], revisions: [{ value: "Ask about usage terms.", changedAt: createdAt }], status: "active", enabled: true,
    createdAt, updatedAt: usedAt, lastMentionedAt: usedAt,
  }
  t.mock.method(User, "find", (filter: any) => { assert.equal(filter.role, "Creator", "Learning Creator listing must exclude Talent accounts"); return query([creator]) as any })
  t.mock.method(AiLearningFeedback, "find", () => query([]) as any)
  t.mock.method(AiCreatorMemory, "find", () => query([memory]) as any)
  t.mock.method(AiTeamExecution, "find", () => query([{ userId: CREATOR_ID, createdAt: usedAt, steps: [{ agentId: "pitch-writer", learning: { preferenceReferences: [{ id: String(memory._id) }] } }], traceEvents: [] }]) as any)
  const response: any = { statusCode: 200, body: null, status(code: number) { this.statusCode = code; return this }, json(value: any) { this.body = value; return this } }
  await listLearningCreators({ query: { agentId: "pitch-writer" } } as any, response)
  assert.equal(response.statusCode, 200)
  const row = response.body.creators[0]
  assert.equal(row.profileContext.bio, "Existing account bio")
  assert.equal(row.definedPreferences.tone, "Warm")
  assert.equal(row.preferences[0].key, "brand_follow_up_boundary", "dynamic preference keys remain available without adding a schema field")
  assert.equal(row.preferences[0].category, "business_rule")
  assert.equal(new Date(row.preferences[0].lastUsedAt).toISOString(), usedAt.toISOString())
  assert.equal(row.preferences[0].confidence, 0.88)
})

test("development demo creators are excluded from runtime personalization and shared example retrieval", async (t) => {
  t.mock.method(User, "findById", () => query({ aiStudioAccess: { pitchWriterPilot: true }, aiLearningDemoSeedId: LEARNING_DEMO_SEED_ID, aiLearningConsent: { personalization: { authorized: true, version: LEARNING_CONSENT_VERSION }, sharedLearning: { authorized: true, version: LEARNING_CONSENT_VERSION } } }) as any)
  t.mock.method(AiLearningSettings, "findOne", (filter: any) => query(filter.agentId === "global" ? { agentId: "global", maxExamples: 3, maxContextTokens: 600 } : { agentId: "pitch-writer", enabled: true, policyVersion: 1 }) as any)
  t.mock.method(AiCreatorMemory, "find", () => { assert.fail("demo creator memories must not be retrieved"); return query([]) as any })
  t.mock.method(AiLearningExample, "find", () => { assert.fail("demo professional examples must not be retrieved"); return query([]) as any })
  const context = await learningContext(CREATOR_ID, "pitch-writer", "write a fictional demo pitch")
  assert.equal(context.text, "")
  assert.equal(context.fallback, "demo_data_excluded")
})

test("only relevant individual preferences are retrieved and isolated negative evidence does not become a style ban", () => {
  assert.equal(isLearningPreferenceRelevant({ key: "tone_language_length", value: "warm concise English" }, "write pitch for Northstar"), true)
  assert.equal(isLearningPreferenceRelevant({ key: "favorite_recipe", value: "banana bread" }, "write a skincare partnership pitch"), false)
  assert.deepEqual(hasSufficientNegativeLearningEvidence([{ evaluatorId: "creator-a" }], 3, 2), { allowed: false, count: 1, distinctEvaluators: 1 })
  assert.equal(hasSufficientNegativeLearningEvidence([{ evaluatorId: "creator-a" }, { evaluatorId: "creator-b" }, { evaluatorId: "creator-c" }], 3, 2).allowed, true)
})
