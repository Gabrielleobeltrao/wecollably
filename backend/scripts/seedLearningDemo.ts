import "dotenv/config"
import crypto from "node:crypto"
import mongoose, { type Model } from "mongoose"
import { User } from "../src/models/user.js"
import { AiCreatorMemory } from "../src/models/aiCreatorMemory.js"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import { AiLearningExample, AiLearningFeedback } from "../src/models/aiLearning.js"
import { learningFeedbackWeight, learningSettings, LEARNING_CONSENT_VERSION, LEARNING_DEMO_SEED_ID } from "../src/services/aiLearning.js"
import { getLearningAgents, getLearningOverview, listLearningCreators, listLearningExamples, listLearningFeedback } from "../src/controllers/aiLearningAdmin.controller.js"

const SEED_ID = LEARNING_DEMO_SEED_ID
const MODE = process.argv.includes("--apply") ? "apply" : process.argv.includes("--remove") ? "remove" : process.argv.includes("--verify") ? "verify" : process.argv.includes("--dry-run") ? "dry-run" : ""
const DAY = 86_400_000
const now = new Date()
const adminId = stableId("reviewer:admin")
const talentId = stableId("reviewer:talent")

function stableId(key: string) {
  return new mongoose.Types.ObjectId(crypto.createHash("sha256").update(`${SEED_ID}:${key}`).digest("hex").slice(0, 24))
}

function daysAgo(days: number, hour = 12) {
  const value = new Date(now.getTime() - days * DAY)
  value.setUTCHours(hour, (days * 7) % 60, 0, 0)
  return value
}

const creators = [
  { key: "beauty", firstName: "Maya", lastName: "Chen", niche: "Beauty", contentStyle: "Ingredient explainers, soft glam tutorials, and honest product tests", bio: "Beauty creator focused on practical routines and ingredient education.", languages: ["English", "Mandarin"], tone: "Warm and reassuring", length: "Concise", language: "English", format: "Email with a clear subject", emoji: "Avoid emojis", goal: "Paid skincare tutorial campaign", personality: "Thoughtful, calm, and evidence minded", stage: "newcomer", memories: [] },
  { key: "fashion", firstName: "Jordan", lastName: "Rivera", niche: "Fashion", contentStyle: "Thrift styling, outfit transitions, and capsule wardrobe edits", bio: "Fashion creator making expressive everyday styling accessible.", languages: ["English", "Spanish"], tone: "Confident and playful", length: "Short", language: "English", format: "Short email with a direct ask", emoji: "One emoji at most", goal: "Paid styling video and usage rights", personality: "Bold, energetic, and direct", stage: "early", memories: [
    { key: "tone", category: "creator_preference", value: "Confident, playful, never overly formal.", confidence: 0.84, source: "explicit", day: 23, evidence: "Asked to keep outreach confident and playful.", revisions: [] },
    { key: "deal_scope_question", category: "business_rule", value: "Ask whether paid usage rights are included before accepting a flat fee.", confidence: 0.78, source: "inferred", day: 18, evidence: "Repeatedly separated content fee from paid usage rights.", revisions: [{ value: "Clarify usage rights if relevant.", day: 25 }] },
  ] },
  { key: "technology", firstName: "Avery", lastName: "Patel", niche: "Technology", contentStyle: "Hands-on reviews, desk setups, and accessible product walkthroughs", bio: "Technology creator translating product details into useful everyday demos.", languages: ["English", "Hindi"], tone: "Clear and analytical", length: "Medium detail", language: "English", format: "Structured pitch with a product fit sentence", emoji: "No emojis", goal: "Paid review and affiliate partnership", personality: "Curious, precise, and pragmatic", stage: "developing", memories: [
    { key: "tone", category: "creator_preference", value: "Clear, analytical, and friendly rather than hype driven.", confidence: 0.91, source: "explicit", day: 26, evidence: "Explicitly requested a factual but friendly tone.", revisions: [{ value: "Professional and clear.", day: 29 }] },
    { key: "length", category: "creator_preference", value: "Two compact paragraphs with one specific product fit.", confidence: 0.82, source: "inferred", day: 22, evidence: "Accepted several concise two-paragraph drafts.", revisions: [] },
    { key: "commercial_objective", category: "goal", value: "Prefer a paid review; mention affiliate only as a secondary option.", confidence: 0.88, source: "explicit", day: 19, evidence: "Asked to lead with paid review scope and keep affiliate optional.", revisions: [] },
    { key: "technical_claim_boundary", category: "business_rule", value: "Do not claim measured performance without a supplied test result.", confidence: 0.94, source: "explicit", day: 14, evidence: "Corrected an unsupported benchmark claim.", revisions: [{ value: "Keep claims grounded in the brief.", day: 20 }] },
  ] },
  { key: "lifestyle", firstName: "Sam", lastName: "Okafor", niche: "Lifestyle", contentStyle: "Home resets, realistic routines, and sustainable everyday habits", bio: "Lifestyle creator sharing approachable routines for busy households.", languages: ["English", "French"], tone: "Warm and conversational", length: "Medium", language: "English", format: "Personal opening followed by one clear proposal", emoji: "Occasional friendly emoji", goal: "Recurring paid home and wellness partnerships", personality: "Encouraging, relatable, and grounded", stage: "established", memories: [
    { key: "tone", category: "creator_preference", value: "Warm, conversational, and never pushy.", confidence: 0.93, source: "explicit", day: 27, evidence: "Repeatedly requested natural, non-pushy wording.", revisions: [] },
    { key: "length", category: "creator_preference", value: "Medium length with enough context to explain audience fit.", confidence: 0.86, source: "inferred", day: 24, evidence: "Approved drafts with a short personal opening and one rationale.", revisions: [] },
    { key: "commercial_objective", category: "goal", value: "Prioritize recurring paid partnerships over one-off gifting.", confidence: 0.96, source: "explicit", day: 21, evidence: "Explicitly stated recurring paid work is the current goal.", revisions: [{ value: "Paid home and wellness campaigns.", day: 28 }] },
    { key: "gifted_campaign_boundary", category: "business_rule", value: "Do not imply gifted product is enough compensation for deliverables.", confidence: 0.91, source: "explicit", day: 17, evidence: "Asked to keep compensation expectations clear on a gifting offer.", revisions: [] },
    { key: "audience_context", category: "representation", value: "Describe routines as realistic for busy households; do not assume a specific family structure.", confidence: 0.76, source: "inferred", day: 12, evidence: "Asked to avoid assumptions about household roles.", revisions: [] },
  ] },
  { key: "travel", firstName: "Riley", lastName: "Morgan", niche: "Travel", contentStyle: "Slow travel diaries, local food guides, and accessible itineraries", bio: "Travel creator documenting thoughtful, locally grounded trips.", languages: ["English", "Portuguese"], tone: "Story-led and curious", length: "Detailed but skimmable", language: "English", format: "Personal hook, itinerary fit, and partnership idea", emoji: "Use sparingly", goal: "Paid destination campaigns with clear deliverables", personality: "Observant, curious, and values led", stage: "advanced", memories: [
    { key: "tone", category: "creator_preference", value: "Story-led and curious, without sounding like a tourism brochure.", confidence: 0.95, source: "explicit", day: 28, evidence: "Explicitly described preferred voice for travel pitches.", revisions: [{ value: "Curious and vivid.", day: 30 }] },
    { key: "length", category: "creator_preference", value: "Detailed enough for fit, still easy to scan.", confidence: 0.89, source: "inferred", day: 25, evidence: "Repeated approvals favor short paragraphs and specific details.", revisions: [] },
    { key: "language", category: "creator_preference", value: "Use English unless the current request specifies another language.", confidence: 0.98, source: "explicit", day: 22, evidence: "Saved language preference from a direct instruction.", revisions: [] },
    { key: "commercial_objective", category: "goal", value: "Prioritize paid destination campaigns with defined deliverables and usage terms.", confidence: 0.96, source: "explicit", day: 20, evidence: "Asked to lead with paid scope and clarify usage.", revisions: [] },
    { key: "sustainable_travel_fit", category: "representation", value: "Only mention sustainability when the supplied brief supports it.", confidence: 0.83, source: "inferred", day: 15, evidence: "Requested evidence before using sustainability language.", revisions: [{ value: "Avoid unsupported sustainability claims.", day: 23 }] },
    { key: "accessibility_detail", category: "other", value: "Ask for accessibility details when an itinerary proposal depends on them.", confidence: 0.72, source: "observed", day: 10, evidence: "Added accessibility questions to two trip proposals.", revisions: [] },
  ] },
]

const pitches = [
  ["Luma Botanics", "a paid spring skincare tutorial featuring a sensitive-skin routine"],
  ["Thread & Form", "a paid capsule wardrobe styling video with clear usage terms"],
  ["Orbit Mobile", "a hands-on phone camera review based on the supplied product brief"],
  ["Kindred Home", "a recurring paid home reset partnership for busy households"],
  ["Northline Journeys", "a paid locally grounded destination itinerary series"],
  ["Dewdrop Labs", "an ingredient education video for a new moisturizer"],
  ["Common Thread Studio", "a seasonal outfit transition campaign"],
  ["Pixel Harbor", "a practical desk setup and device walkthrough"],
  ["Morrow Living", "a realistic morning routine partnership"],
  ["Atlas & Tide", "a slow travel food guide with defined deliverables"],
  ["Bloom Metric", "a routine-focused skincare product demonstration"],
  ["Sunday Archive", "a thrifted occasion-wear styling series"],
  ["Signal Works", "a product explainer with claims limited to the supplied brief"],
  ["Good Enough Goods", "a home organization series with a clear paid scope"],
  ["Wayfarer Collective", "an accessible city itinerary with local recommendations"],
  ["Calm Current", "a sensitive-skin routine with an honest product fit"],
  ["Forma Everyday", "a capsule wardrobe edit for everyday wear"],
  ["Circuit Grove", "a practical creator desk accessory review"],
  ["Little Habitat", "a sustainable living routine using details from the brief"],
  ["Open Road House", "a paid weekend travel diary with clear usage boundaries"],
]

const feedbackPlan: Array<null | { outcome: "positive" | "negative"; role: "creator" | "talent_manager" | "admin" } | { kind: "technical"; role: "admin" }> = [
  { outcome: "positive", role: "creator" }, { outcome: "positive", role: "talent_manager" }, { outcome: "negative", role: "admin" }, null, { outcome: "positive", role: "creator" },
  { outcome: "negative", role: "creator" }, { outcome: "positive", role: "talent_manager" }, { outcome: "negative", role: "creator" }, null, { outcome: "positive", role: "admin" },
  { outcome: "positive", role: "creator" }, { outcome: "negative", role: "talent_manager" }, { outcome: "positive", role: "creator" }, { kind: "technical", role: "admin" }, { outcome: "positive", role: "admin" },
  { outcome: "negative", role: "creator" }, { outcome: "positive", role: "talent_manager" }, { outcome: "positive", role: "creator" }, null, { outcome: "positive", role: "creator" },
]

function fictionalPitch(creator: typeof creators[number], brand: string, objective: string) {
  return `Hello ${brand} team,\n\nI create ${creator.niche.toLowerCase()} content around ${creator.contentStyle.toLowerCase()}. I would love to discuss ${objective}, with deliverables and usage terms agreed in advance.\n\nWould you be open to exploring a paid collaboration?\n\nBest,\n${creator.firstName}`
}

async function assertSafeConnection() {
  if (process.env.NODE_ENV !== "development") throw new Error("SAFETY ABORT: set NODE_ENV=development; this seed refuses all other environments.")
  const selectedModes = ["--apply", "--remove", "--verify", "--dry-run"].filter((flag) => process.argv.includes(flag))
  if (selectedModes.length !== 1) throw new Error("Choose exactly one of --dry-run, --apply, --remove, or --verify.")
  if (!MODE) throw new Error("Choose exactly one of --dry-run, --apply, --remove, or --verify.")
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required.")
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 8_000 })
  if (mongoose.connection.name !== "wecollably_dev") throw new Error(`SAFETY ABORT: connected database is '${mongoose.connection.name}', expected 'wecollably_dev'.`)
  console.log(`Connected only to ${mongoose.connection.name} in development mode.`)
}

async function replaceSeeded(model: Model<any>, key: string, doc: Record<string, any>) {
  const _id = doc._id || stableId(key)
  const existing = await model.collection.findOne({ _id })
  const isUser = model === User
  const existingMarker = isUser ? existing?.aiLearningDemoSeedId || existing?.demoSeedId : existing?.demoSeedId
  const existingKey = isUser ? existing?.aiLearningDemoSeedKey || existing?.demoSeedKey : existing?.demoSeedKey
  if (existing && (existingMarker !== SEED_ID || existingKey !== key)) throw new Error(`SAFETY ABORT: deterministic id collision in ${model.collection.collectionName} for ${key}.`)
  if (model === User) {
    const emailOwner = await User.collection.findOne({ email: doc.email })
    if (emailOwner && String(emailOwner._id) !== String(_id) && emailOwner.aiLearningDemoSeedId !== SEED_ID && emailOwner.demoSeedId !== SEED_ID) throw new Error(`SAFETY ABORT: demo email is already owned by a non-demo account.`)
  }
  const { seedKey: _seedKey, ...baseDoc } = doc
  const record = isUser ? { ...baseDoc, _id, aiLearningDemoSeedId: SEED_ID, aiLearningDemoSeedKey: key } : { ...baseDoc, _id, demoSeedId: SEED_ID, demoSeedKey: key }
  await model.collection.replaceOne({ _id }, record, { upsert: true })
}

async function removeSeed() {
  const models: Model<any>[] = [AiLearningFeedback, AiLearningExample, AiCreatorMemory, AiTeamConversation, AiTeamExecution, User]
  const counts: Record<string, number> = {}
  for (const model of models) {
    const filter = model === User ? { $or: [{ aiLearningDemoSeedId: SEED_ID }, { demoSeedId: SEED_ID }] } : { demoSeedId: SEED_ID }
    if (MODE === "dry-run") counts[model.collection.collectionName] = await model.countDocuments(filter)
    else counts[model.collection.collectionName] = (await model.deleteMany(filter)).deletedCount || 0
  }
  console.log(`${MODE === "dry-run" ? "Would remove" : "Removed"} only records with demoSeedId=${SEED_ID}:`, counts)
}

async function seed() {
  const policy: any = await learningSettings("pitch-writer")
  const globalPolicy: any = await learningSettings("global")
  if (MODE === "dry-run") {
    console.log(`Would upsert 5 fictional Creator accounts, 2 fictional evaluators, 25 Draft generations, 16 feedback records, ${creators.reduce((sum, creator) => sum + creator.memories.length, 0)} memories, and 7 examples. Existing Learning Settings remain untouched (Draft ${policy.enabled ? "enabled" : "disabled"}, policy v${policy.policyVersion}; global policy v${globalPolicy.policyVersion}).`)
    return
  }

  const identities = creators.map((creator) => ({
    _id: stableId(`user:${creator.key}`), seedKey: `user:${creator.key}`, role: "Creator", firstName: creator.firstName, lastName: creator.lastName,
    email: `learning-demo-${creator.key}@example.invalid`, plan: "free", status: "active",
    aiStudioAccess: { usePlanDefaults: false, collabIds: ["pitch-writer"], pitchWriterPilot: true },
    aiLearningConsent: {
      personalization: { authorized: true, version: LEARNING_CONSENT_VERSION, grantedAt: daysAgo(30), revokedAt: null },
      sharedLearning: { authorized: true, version: LEARNING_CONSENT_VERSION, grantedAt: daysAgo(30), revokedAt: null },
    },
    creatorProfile: { niche: creator.niche, contentStyle: creator.contentStyle, bio: creator.bio, languages: creator.languages },
    aiGeneratorDefaults: { tone: creator.tone, length: creator.length, goal: creator.goal, language: creator.language, format: creator.format, emoji: creator.emoji, updatedAt: daysAgo(creator.key === "beauty" ? 29 : 11) },
    createdAt: daysAgo(30), updatedAt: daysAgo(2),
  }))
  identities.push({ _id: adminId, seedKey: "reviewer:admin", role: "Admin", firstName: "Demo", lastName: "Reviewer", email: "learning-demo-admin@example.invalid", plan: "free", status: "active", createdAt: daysAgo(30), updatedAt: daysAgo(30) } as any)
  identities.push({ _id: talentId, seedKey: "reviewer:talent", role: "Talent", firstName: "Demo", lastName: "Talent Manager", email: "learning-demo-talent@example.invalid", plan: "free", status: "active", createdAt: daysAgo(30), updatedAt: daysAgo(30) } as any)
  for (const user of identities) await replaceSeeded(User, user.seedKey, user)

  const feedbackIds: mongoose.Types.ObjectId[] = []
  const feedbackByGeneration = new Map<number, mongoose.Types.ObjectId>()
  const executionIds: mongoose.Types.ObjectId[] = []
  const conversationIds = creators.map((creator) => stableId(`conversation:${creator.key}`))
  const pitchMessageIds = Array.from({ length: 25 }, (_, index) => stableId(`pitch-message:${index}`))
  const requestMessageIds = Array.from({ length: 25 }, (_, index) => stableId(`request-message:${index}`))
  const perCreatorMessages = creators.map(() => [] as any[])

  for (let index = 0; index < 25; index += 1) {
    const creatorIndex = index % creators.length
    const creator = creators[creatorIndex]
    const localGeneration = Math.floor(index / creators.length)
    const globalDay = 29 - Math.floor(index * 29 / 24)
    const at = daysAgo(globalDay, 9 + (index % 9))
    const [brand, objective] = pitches[index % pitches.length]
    const request = `Write a ${creator.length.toLowerCase()} ${creator.language} pitch for ${brand}. Goal: ${objective}. Style: ${creator.tone}. ${creator.personality}.`
    const pitch = fictionalPitch(creator, brand, objective)
    const executionId = stableId(`execution:${index}`)
    executionIds.push(executionId)
    const memories = creator.memories
    const usedMemory = memories.length ? memories[localGeneration % memories.length] : null
    const learning = { policyVersion: policy.policyVersion, contextVersion: "learning-demo-fixture", estimatedAdditionalTokens: usedMemory ? 64 + index % 31 : 0, preferenceReferences: usedMemory ? [{ id: String(stableId(`memory:${creator.key}:${usedMemory.key}`)), key: usedMemory.key }] : [], exampleReferences: [{ id: String(stableId(`example:published-positive`)), version: 2, kind: "positive" }] }
    perCreatorMessages[creatorIndex].push(
      { _id: requestMessageIds[index], role: "user", content: request, executionId, model: null, inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: null, createdAt: at },
      { _id: pitchMessageIds[index], role: "assistant", content: pitch, executionId, model: "simulated-gpt-6-luna", inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: null, createdAt: new Date(at.getTime() + 60_000) },
    )
    await replaceSeeded(AiTeamExecution, `execution:${index}`, {
      _id: executionId, userId: identities[creatorIndex]._id, conversationId: conversationIds[creatorIndex], trigger: "chat", status: "succeeded",
      intent: "draft_pitch_generation", requestSummary: request, resultSummary: "DEMO ONLY: a fictional, unsent Draft pitch was prepared.", model: "simulated-gpt-6-luna",
      inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: null, architectureVersion: "learning-demo-fixture", startedAt: at, completedAt: new Date(at.getTime() + 60_000), createdAt: at, durationMs: 60000,
      steps: [{ agentId: "pitch-writer", agentName: "Pitch Writer", kind: "specialist", status: "succeeded", model: "simulated-gpt-6-luna", promptSummary: "DEMO ONLY: generated fictional creator pitch.", outputSummary: "DEMO ONLY: fictional pitch, not sent.", durationMs: 60000, inputTokens: 0, outputTokens: 0, creditsCharged: 0, estimatedCostUsd: null, learning }],
      traceEvents: [{ component: "learning_context", stage: "provider_usage", status: "succeeded", createdAt: at, contextMetrics: { policyVersion: policy.policyVersion, additionalTokensEstimated: learning.estimatedAdditionalTokens, preferenceReferences: learning.preferenceReferences, exampleReferences: learning.exampleReferences, demo: true } }],
    })
  }

  for (let creatorIndex = 0; creatorIndex < creators.length; creatorIndex += 1) {
    const creator = creators[creatorIndex]
    const user = identities[creatorIndex]
    await replaceSeeded(AiTeamConversation, `conversation:${creator.key}`, {
      _id: conversationIds[creatorIndex], userId: user._id, collabId: "specialist:pitch-writer", title: `DEMO · ${creator.niche} Pitch Writer practice`, messages: perCreatorMessages[creatorIndex],
      createdAt: daysAgo(30), updatedAt: daysAgo(1), conversationSummary: "DEMO ONLY. Fictional practice history for the Learning Center; not used by the Learning context retriever.", conversationSummaryThroughMessageCount: perCreatorMessages[creatorIndex].length,
    })
  }

  for (let index = 0; index < feedbackPlan.length; index += 1) {
    const plan = feedbackPlan[index]
    if (!plan) continue
    const creatorIndex = index % creators.length
    const creator = creators[creatorIndex]
    const creatorUser = identities[creatorIndex]
    const role = plan.role
    const evaluatorId = role === "admin" ? adminId : role === "talent_manager" ? talentId : creatorUser._id
    const evaluatorRole = role === "admin" ? "admin_ai_reviewer" : role
    const weight = learningFeedbackWeight(role, policy)
    const feedbackId = stableId(`feedback:${index}`)
    feedbackIds.push(feedbackId)
    feedbackByGeneration.set(index, feedbackId)
    const [brand] = pitches[index % pitches.length]
    const at = daysAgo(29 - Math.floor(index * 29 / 24), 15)
    const outcome = "kind" in plan ? "negative" : plan.outcome
    const kind = "kind" in plan ? plan.kind : "content"
    await replaceSeeded(AiLearningFeedback, `feedback:${index}`, {
      _id: feedbackId, executionId: executionIds[index], conversationId: conversationIds[creatorIndex], messageId: kind === "content" ? pitchMessageIds[index] : null,
      creatorId: creatorUser._id, evaluatorId, agentId: "pitch-writer", outcome, kind, weight, evaluatorRole, pitchHash: kind === "content" ? crypto.createHash("sha256").update(fictionalPitch(creator, brand, pitches[index % pitches.length][1])).digest("hex") : null,
      policyVersion: policy.policyVersion, policySnapshot: { creatorWeight: policy.creatorWeight, professionalWeight: policy.professionalWeight, adminWeight: policy.adminWeight }, active: true,
      metadata: { demo: true, demoSeedId: SEED_ID, niche: creator.niche, language: creator.language, model: "simulated-gpt-6-luna", inputTokens: 720 + index * 19, outputTokens: 120 + index * 7, credits: 0, costUsd: Number((0.00018 + index * 0.000013).toFixed(6)), simulatedAt: at, note: "DEMO ONLY: simulated usage; no provider or credit ledger was used." },
      reviewNote: kind === "technical" ? "DEMO ONLY: simulated timeout before a pitch was returned." : "", createdAt: at, updatedAt: at,
    })
  }

  for (const creator of creators) {
    for (const pref of creator.memories) {
      const createdAt = daysAgo(pref.day)
      const memoryId = stableId(`memory:${creator.key}:${pref.key}`)
      const revisions = (pref.revisions || []).map((revision: any) => ({ value: revision.value, changedAt: daysAgo(revision.day), sourceConversationId: null }))
      await replaceSeeded(AiCreatorMemory, `memory:${creator.key}:${pref.key}`, {
        _id: memoryId, userId: stableId(`user:${creator.key}`), agentId: "pitch-writer", sourceType: pref.source, evidenceCount: 1 + (pref.revisions?.length || 0),
        evidence: [{ kind: pref.source, sourceId: `demo-evidence-${creator.key}-${pref.key}`, note: pref.evidence, observedAt: createdAt }], disabledAt: null, enabled: true,
        key: pref.key, category: pref.category, value: pref.value, status: "active", confidence: pref.confidence,
        sourceConversationId: conversationIds[creators.findIndex((item) => item.key === creator.key)], sourceMessageId: null,
        lastMentionedAt: daysAgo(Math.max(1, pref.day - 3)), forgottenAt: null, revisions, createdAt, updatedAt: daysAgo(Math.max(1, pref.day - 1)),
      })
    }
  }

  const examples = [
    { key: "published-positive", kind: "positive", status: "published", creatorIndex: 0, content: "Hello Luma Botanics team, I create practical beauty tutorials and would love to discuss a paid spring skincare video. Could we align on deliverables and usage terms?", explanation: "Clear creator fit, direct paid objective, and a specific next step." },
    { key: "published-negative", kind: "negative", status: "published", creatorIndex: 2, content: "Your device is guaranteed to be the fastest phone this year, and my audience will definitely buy it.", explanation: "Avoid unsupported superlatives and guaranteed audience outcomes; use only claims supported by the supplied product brief." },
    { key: "published-contextual", kind: "contextual", status: "published", creatorIndex: 4, content: "I document locally grounded travel and can shape an itinerary around the locations and accessibility details in your brief.", explanation: "Contextual reference: connect the creator’s format to concrete campaign details without inventing amenities." },
    { key: "draft-positive", kind: "positive", status: "draft", creatorIndex: 1, content: "I can create a capsule styling series that fits your upcoming collection. Would you share the paid scope and usage terms?", explanation: "Draft awaiting a human review." },
    { key: "draft-contextual", kind: "contextual", status: "draft", creatorIndex: 3, content: "A realistic home reset could show how this product fits into an ordinary weekly routine.", explanation: "Draft awaiting a human review." },
    { key: "review-negative", kind: "negative", status: "approved", creatorIndex: 0, content: "I will make your product go viral and can post unlimited revisions for product only.", explanation: "Avoid guarantees and unclear unpaid deliverables; specify realistic outcomes and scope." },
    { key: "archived-positive", kind: "positive", status: "archived", creatorIndex: 4, content: "I would love to visit and share a trip with your destination.", explanation: "Archived sample retained for review history; too vague to use as guidance." },
  ]
  for (const item of examples) {
    const creator = creators[item.creatorIndex]
    const sourceGeneration = [...feedbackByGeneration.keys()].find((generation) => generation % creators.length === item.creatorIndex && feedbackPlan[generation] !== null && !("kind" in (feedbackPlan[generation] as any)))
    const source = sourceGeneration === undefined ? null : feedbackByGeneration.get(sourceGeneration) || null
    await replaceSeeded(AiLearningExample, `example:${item.key}`, {
      _id: stableId(`example:${item.key}`), agentId: "pitch-writer", kind: item.kind, status: item.status, content: item.content, niche: creator.niche,
      objective: creator.goal, language: creator.language, explanation: item.explanation, anonymized: true, sourceFeedbackId: source, sourceCreatorId: stableId(`user:${creator.key}`), sourceConsentVersion: LEARNING_CONSENT_VERSION,
      version: item.status === "published" ? 2 : 1, history: item.status === "published" ? [{ status: "approved", version: 1, at: daysAgo(6), note: "DEMO ONLY: sample review." }] : [],
      embedding: undefined, embeddingProvider: null, embeddingModel: null, embeddingDimensions: null, embeddedAt: null, createdBy: adminId, updatedBy: adminId,
      createdAt: daysAgo(18), updatedAt: daysAgo(item.status === "published" ? 2 : 4),
    })
  }
  console.log(`Upserted ${creators.length} fictional creators, 2 fictional evaluators, 25 fictional Draft generations, ${feedbackIds.length} feedback records, ${creators.reduce((sum, creator) => sum + creator.memories.length, 0)} preference memories, and ${examples.length} examples. Settings were read only; credits and ledgers were untouched.`)
}

async function invoke(handler: (req: any, res: any) => Promise<any>, query: any = {}) {
  const response: any = { statusCode: 200, body: null, status(code: number) { this.statusCode = code; return this }, json(value: any) { this.body = value; return this } }
  await handler({ query } as any, response)
  if (response.statusCode !== 200) throw new Error(`Learning Center endpoint verification failed with HTTP ${response.statusCode}.`)
  return response.body
}

async function verifyEndpoints() {
  const [overview, agents, creatorsResult, feedbackResult, examplesResult, draftPolicy, globalPolicy] = await Promise.all([
    invoke(getLearningOverview), invoke(getLearningAgents), invoke(listLearningCreators, { agentId: "pitch-writer" }),
    invoke(listLearningFeedback, { agentId: "pitch-writer", limit: 100 }), invoke(listLearningExamples, { agentId: "pitch-writer", limit: 100 }),
    learningSettings("pitch-writer"), learningSettings("global"),
  ])
  const creatorsFound = creatorsResult.creators.filter((creator: any) => creator.isDemo)
  const feedbackFound = feedbackResult.feedback.filter((row: any) => row.isDemo)
  const examplesFound = examplesResult.examples.filter((row: any) => row.isDemo)
  const enabled = agents.agents.filter((agent: any) => agent.enabled).map((agent: any) => agent.id)
  const expectedMemoryCount = creators.reduce((sum, creator) => sum + creator.memories.length, 0)
  const actualMemoryCount = creatorsFound.reduce((sum: number, creator: any) => sum + creator.preferences.length, 0)
  const statuses = Object.fromEntries(["draft", "approved", "published", "archived"].map((status) => [status, examplesFound.filter((example: any) => example.status === status).length]))
  const evaluatorRoles = [...new Set(feedbackFound.map((row: any) => row.evaluatorRole))].sort()
  const demoRatings = { positive: feedbackFound.filter((row: any) => row.kind === "content" && row.outcome === "positive").length, negative: feedbackFound.filter((row: any) => row.kind === "content" && row.outcome === "negative").length }
  const lastUseCount = creatorsFound.flatMap((creator: any) => creator.preferences).filter((memory: any) => memory.lastUsedAt).length
  const historicalTokens = Number(overview.demoData.tokens || 0)
  const simulatedCost = Number(overview.demoData.estimatedCostUsd || 0)
  if (creatorsFound.length !== 5 || feedbackFound.length !== feedbackPlan.filter(Boolean).length || examplesFound.length !== 7 || actualMemoryCount !== expectedMemoryCount) throw new Error(`Learning Center endpoint verification counts mismatch: ${JSON.stringify({ creators: creatorsFound.length, feedback: feedbackFound.length, expectedFeedback: feedbackPlan.filter(Boolean).length, examples: examplesFound.length, memories: actualMemoryCount, expectedMemories: expectedMemoryCount })}.`)
  if (overview.demoData.participants !== 5 || overview.demoData.generations !== 25 || overview.demoData.feedback !== feedbackFound.length || overview.demoData.examples !== examplesFound.length) throw new Error("Overview demo counts do not match the marked seed records.")
  if (enabled.length !== 1 || enabled[0] !== "pitch-writer") throw new Error(`Draft-only Learning policy check failed (enabled agents: ${enabled.join(",") || "none"}).`)
  if (statuses.draft !== 2 || statuses.approved !== 1 || statuses.published !== 3 || statuses.archived !== 1) throw new Error("Professional example status distribution did not match the demonstration plan.")
  if (!["creator", "talent_manager", "admin_ai_reviewer"].every((role) => evaluatorRoles.includes(role))) throw new Error("Creator, Talent Manager, and admin reviewer examples are not all present.")
  if (!lastUseCount || !historicalTokens || !simulatedCost || !demoRatings.positive || !demoRatings.negative) throw new Error("Expected demo history, usage telemetry, or both rating directions are missing.")
  console.log(JSON.stringify({ verifiedEndpoints: ["Overview", "Agents", "Creators", "Feedback", "Examples", "Settings read-only"], draftOnlyEnabled: enabled, demoParticipants: creatorsFound.length, demoGenerations: overview.demoData.generations, demoFeedback: feedbackFound.length, evaluatorRoles, demoMemories: actualMemoryCount, memoriesWithVerifiedUse: lastUseCount, demoExamples: statuses, positiveAndNegativeRatings: demoRatings, overviewTotals: { positive: overview.positive, negative: overview.negative, notEvaluated: overview.notEvaluated }, demoOverview: { positive: overview.demoData.positive, negative: overview.demoData.negative, notEvaluated: overview.demoData.notEvaluated }, simulatedHistory: { tokens: historicalTokens, costUsd: Number(simulatedCost.toFixed(6)) }, settings: { draftPolicyVersion: draftPolicy.policyVersion, draftEnabled: draftPolicy.enabled, creatorWeight: draftPolicy.creatorWeight, professionalWeight: draftPolicy.professionalWeight, adminWeight: draftPolicy.adminWeight, maxExamples: draftPolicy.maxExamples, maxContextTokens: draftPolicy.maxContextTokens, globalPolicyVersion: globalPolicy.policyVersion }, creditsWritten: 0, learningSettingsMutated: false }, null, 2))
}

async function main() {
  try {
    await assertSafeConnection()
    if (MODE === "remove") await removeSeed()
    else if (MODE === "verify") await verifyEndpoints()
    else {
      if (MODE === "dry-run") await removeSeed()
      await seed()
    }
  } finally {
    await mongoose.disconnect()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Learning demo seed failed.")
  process.exitCode = 1
})
