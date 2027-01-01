import { Request, Response } from "express"
import mongoose from "mongoose"
import { AiLearningExample, AiLearningFeedback } from "../models/aiLearning.js"
import { AiCreatorMemory } from "../models/aiCreatorMemory.js"
import { AiTeamConversation } from "../models/aiTeamConversation.js"
import { AiTeamExecution } from "../models/aiTeamExecution.js"
import { User } from "../models/user.js"
import { AI_TEAM_AGENTS } from "../services/aiTeamCatalog.js"
import { hasSufficientNegativeLearningEvidence, LEARNING_AGENTS, LEARNING_CONSENT_VERSION, LEARNING_DEMO_SEED_ID, learningSettings, validateLearningExampleTransition } from "../services/aiLearning.js"
import { embedAiKnowledgeContent } from "../services/aiPlatformKnowledge.js"

const oid = (value: unknown) => mongoose.isValidObjectId(value) ? new mongoose.Types.ObjectId(String(value)) : null
const actorId = (req: Request) => new mongoose.Types.ObjectId(String((req.user as any)?._id || (req.user as any)?.id))

function filteredFeedback(query: any) {
  const filter: any = {}
  if (query.agentId) filter.agentId = String(query.agentId)
  for (const key of ["creatorId", "evaluatorId"]) { const id = oid(query[key]); if (id) filter[key] = id }
  for (const key of ["outcome", "kind", "evaluatorRole"]) if (query[key]) filter[key] = String(query[key])
  if (query.model) filter["metadata.model"] = String(query.model)
  if (query.language) filter["metadata.language"] = String(query.language)
  if (query.niche) filter["metadata.niche"] = String(query.niche)
  if (query.from || query.to) filter.createdAt = { ...(query.from ? { $gte: new Date(String(query.from)) } : {}), ...(query.to ? { $lte: new Date(String(query.to)) } : {}) }
  if (query.active !== undefined) filter.active = String(query.active) !== "false"
  return filter
}

export async function getLearningAgents(_req: Request, res: Response) {
  const agents = await Promise.all(AI_TEAM_AGENTS.map(async (agent) => {
    const policy: any = await learningSettings(agent.id)
    return { id: agent.id, name: agent.name, department: agent.department, enabled: agent.id === "pitch-writer" && policy.enabled === true, policyVersion: policy.policyVersion }
  }))
  return res.json({ agents })
}

export async function getLearningOverview(req: Request, res: Response) {
  const requestedAgentId = typeof req.query.agentId === "string" ? req.query.agentId : ""
  if (requestedAgentId && !AI_TEAM_AGENTS.some((agent) => agent.id === requestedAgentId)) return res.status(400).json({ error: "learning_agent_invalid" })
  const agentIds = requestedAgentId ? [requestedAgentId] : AI_TEAM_AGENTS.map((agent) => agent.id)
  const [participants, consentedParticipants, enabledAgents, generationRows, feedback, publishedExamples] = await Promise.all([
    User.countDocuments({ role: "Creator", "aiStudioAccess.pitchWriterPilot": true }),
    User.countDocuments({ role: "Creator", "aiStudioAccess.pitchWriterPilot": true, "aiLearningConsent.sharedLearning.authorized": true, "aiLearningConsent.sharedLearning.version": LEARNING_CONSENT_VERSION }),
    Promise.all(agentIds.map((id) => learningSettings(id))).then((policies) => policies.filter((policy: any) => policy.enabled === true).length),
    AiTeamExecution.aggregate([{ $match: { status: { $in: ["succeeded", "partial"] } } }, { $unwind: "$steps" }, { $match: { "steps.agentId": { $in: [...agentIds, "plus-pitch-writer"] } } }, { $count: "total" }]),
    AiLearningFeedback.find({ active: true, agentId: { $in: agentIds } }).select({ agentId: 1, outcome: 1, kind: 1, weight: 1, metadata: 1, createdAt: 1, demoSeedId: 1 }).lean(),
    AiLearningExample.countDocuments({ agentId: { $in: agentIds }, status: "published" }),
  ])
  const [demoParticipants, demoGenerationRows, demoFeedback, demoExamples] = await Promise.all([
    User.countDocuments({ role: "Creator", aiLearningDemoSeedId: LEARNING_DEMO_SEED_ID, "aiStudioAccess.pitchWriterPilot": true }),
    AiTeamExecution.aggregate([{ $match: { demoSeedId: LEARNING_DEMO_SEED_ID, status: { $in: ["succeeded", "partial"] } } }, { $unwind: "$steps" }, { $match: { "steps.agentId": { $in: [...agentIds, "plus-pitch-writer"] } } }, { $count: "total" }]),
    AiLearningFeedback.countDocuments({ demoSeedId: LEARNING_DEMO_SEED_ID, agentId: { $in: agentIds } }),
    AiLearningExample.countDocuments({ demoSeedId: LEARNING_DEMO_SEED_ID, agentId: { $in: agentIds } }),
  ])
  const generations = Number(generationRows?.[0]?.total || 0)
  const content: any[] = feedback.filter((row: any) => row.kind === "content")
  const positive = content.filter((row) => row.outcome === "positive")
  const totalWeight = content.reduce((sum, row) => sum + Number(row.weight || 0), 0)
  const positiveWeight = positive.reduce((sum, row) => sum + Number(row.weight || 0), 0)
  const demoRows = (feedback as any[]).filter((row) => row.demoSeedId === LEARNING_DEMO_SEED_ID)
  const demoContent = demoRows.filter((row) => row.kind === "content")
  const demoPositive = demoContent.filter((row) => row.outcome === "positive")
  const demoTotalWeight = demoContent.reduce((sum, row) => sum + Number(row.weight || 0), 0)
  const demoPositiveWeight = demoPositive.reduce((sum, row) => sum + Number(row.weight || 0), 0)
  const history = new Map<string, any>()
  const demoHistory = new Map<string, any>()
  for (const row of feedback as any[]) {
    const date = new Date(row.createdAt).toISOString().slice(0, 10)
    const current = history.get(date) || { date, positive: 0, negative: 0, tokens: 0, credits: 0, estimatedCostUsd: 0, costRecords: 0 }
    if (row.kind === "content") row.outcome === "positive" ? current.positive++ : current.negative++
    current.tokens += Number(row.metadata?.inputTokens || 0) + Number(row.metadata?.outputTokens || 0)
    current.credits += Number(row.metadata?.credits || 0)
    if (typeof row.metadata?.costUsd === "number") { current.estimatedCostUsd += row.metadata.costUsd; current.costRecords++ }
    history.set(date, current)
    if (row.demoSeedId === LEARNING_DEMO_SEED_ID) {
      const demo = demoHistory.get(date) || { date, positive: 0, negative: 0, tokens: 0, credits: 0, estimatedCostUsd: 0 }
      if (row.kind === "content") row.outcome === "positive" ? demo.positive++ : demo.negative++
      demo.tokens += Number(row.metadata?.inputTokens || 0) + Number(row.metadata?.outputTokens || 0)
      demo.credits += Number(row.metadata?.credits || 0)
      demo.estimatedCostUsd += Number(row.metadata?.costUsd || 0)
      demoHistory.set(date, demo)
    }
  }
  const demoGenerations = Number(demoGenerationRows?.[0]?.total || 0)
  const demoTokens = [...demoHistory.values()].reduce((sum, row) => sum + row.tokens, 0)
  const demoEstimatedCostUsd = [...demoHistory.values()].reduce((sum, row) => sum + row.estimatedCostUsd, 0)
  return res.json({ participants, consentedParticipants, enabledAgents, generations, positive: positive.length, negative: content.length - positive.length, notEvaluated: Math.max(0, generations - content.length), approvalRate: content.length ? positive.length / content.length : null, weightedApprovalRate: totalWeight ? positiveWeight / totalWeight : null, publishedExamples, demoData: { participants: demoParticipants, generations: demoGenerations, feedback: demoFeedback, positive: demoPositive.length, negative: demoContent.length - demoPositive.length, notEvaluated: Math.max(0, demoGenerations - demoContent.length), approvalRate: demoContent.length ? demoPositive.length / demoContent.length : null, weightedApprovalRate: demoTotalWeight ? demoPositiveWeight / demoTotalWeight : null, tokens: demoTokens, estimatedCostUsd: demoEstimatedCostUsd, examples: demoExamples, history: [...demoHistory.values()].sort((a, b) => a.date.localeCompare(b.date)) }, history: [...history.values()].sort((a, b) => a.date.localeCompare(b.date)) })
}

export async function listLearningFeedback(req: Request, res: Response) {
  const rows: any[] = await AiLearningFeedback.find(filteredFeedback(req.query)).sort({ createdAt: -1 }).limit(Math.min(100, Math.max(1, Number(req.query.limit) || 40))).lean()
  const ids = [...new Set(rows.flatMap((row) => [String(row.creatorId), String(row.evaluatorId)]))].map((id) => new mongoose.Types.ObjectId(id))
  const users: any[] = await User.find({ _id: { $in: ids } }).select({ name: 1, firstName: 1, lastName: 1, email: 1, creatorProfile: 1 }).lean()
  const userMap = new Map(users.map((user) => [String(user._id), user]))
  const label = (id: string, fallback: string) => { const user: any = userMap.get(id); return user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(" ") || fallback }
  return res.json({ feedback: rows.map((row) => ({ id: String(row._id), executionId: String(row.executionId), conversationId: row.conversationId ? String(row.conversationId) : null, messageId: row.messageId ? String(row.messageId) : null, creatorId: String(row.creatorId), creator: label(String(row.creatorId), "Creator"), evaluatorId: String(row.evaluatorId), evaluator: label(String(row.evaluatorId), "Evaluator"), agentId: row.agentId, outcome: row.outcome, kind: row.kind, weight: row.weight, evaluatorRole: row.evaluatorRole, pitchHash: row.pitchHash, policyVersion: row.policyVersion, active: row.active, isDemo: Boolean(row.demoSeedId), reviewNote: row.reviewNote || "", niche: row.metadata?.niche || userMap.get(String(row.creatorId))?.creatorProfile?.niche || "", language: row.metadata?.language || "", model: row.metadata?.model || "", createdAt: row.createdAt })) })
}

export async function getLearningFeedbackDetail(req: Request, res: Response) {
  const id = oid(req.params.id); if (!id) return res.status(400).json({ error: "feedback_id_invalid" })
  const row: any = await AiLearningFeedback.findById(id).lean()
  if (!row) return res.status(404).json({ error: "feedback_not_found" })
  const consent: any = await User.findById(row.creatorId).select({ aiStudioAccess: 1, aiLearningConsent: 1 }).lean()
  const contentAuthorized = consent?.aiStudioAccess?.pitchWriterPilot === true && consent?.aiLearningConsent?.sharedLearning?.authorized === true && consent?.aiLearningConsent?.sharedLearning?.version === LEARNING_CONSENT_VERSION
  if (!contentAuthorized) return res.json({ feedback: { id: String(row._id), creatorId: String(row.creatorId), evaluatorId: String(row.evaluatorId), agentId: row.agentId, outcome: row.outcome, kind: row.kind, weight: row.weight, evaluatorRole: row.evaluatorRole, pitchHash: row.pitchHash, policyVersion: row.policyVersion, policySnapshot: row.policySnapshot, metadata: row.metadata, active: row.active, isDemo: Boolean(row.demoSeedId), history: row.history, reviewNote: row.reviewNote, request: "Unavailable: shared Learning permission is not active.", pitch: "Unavailable: shared Learning permission is not active.", contentUnavailableReason: "shared_learning_consent_inactive" } })
  const [execution, conversation] = await Promise.all([
    AiTeamExecution.findOne({ _id: row.executionId, userId: row.creatorId }).select({ requestSummary: 1 }).lean() as any,
    row.conversationId ? AiTeamConversation.findOne({ _id: row.conversationId, userId: row.creatorId }).select({ messages: 1 }).lean() as any : null,
  ])
  const message = (conversation?.messages || []).find((item: any) => String(item._id) === String(row.messageId))
  return res.json({ feedback: { id: String(row._id), creatorId: String(row.creatorId), evaluatorId: String(row.evaluatorId), agentId: row.agentId, outcome: row.outcome, kind: row.kind, weight: row.weight, evaluatorRole: row.evaluatorRole, pitchHash: row.pitchHash, policyVersion: row.policyVersion, policySnapshot: row.policySnapshot, metadata: row.metadata, active: row.active, isDemo: Boolean(row.demoSeedId), history: row.history, reviewNote: row.reviewNote, request: execution?.requestSummary || "Unavailable", pitch: message?.content || "Unavailable" } })
}

export async function reviewLearningFeedback(req: Request, res: Response) {
  const id = oid(req.params.id); if (!id) return res.status(400).json({ error: "feedback_id_invalid" })
  const row: any = await AiLearningFeedback.findById(id)
  if (!row) return res.status(404).json({ error: "feedback_not_found" })
  const reviewedAt = new Date()
  row.reviewNote = String(req.body?.reviewNote || "").trim().slice(0, 1000); row.reviewedBy = actorId(req); row.reviewedAt = reviewedAt
  row.history = [...(row.history || []).slice(-49), { action: "admin_review", reviewNote: row.reviewNote, reviewerId: row.reviewedBy, at: reviewedAt }]
  await row.save()
  return res.json({ ok: true })
}

export async function listLearningExamples(req: Request, res: Response) {
  const filter: any = {}
  for (const key of ["agentId", "kind", "status"]) if (req.query[key]) filter[key] = String(req.query[key])
  const rows: any[] = await AiLearningExample.find(filter).sort({ updatedAt: -1 }).limit(Math.min(100, Math.max(1, Number(req.query.limit) || 50))).lean()
  return res.json({ examples: rows.map((row) => ({ id: String(row._id), agentId: row.agentId, kind: row.kind, content: row.content, niche: row.niche, objective: row.objective, language: row.language, explanation: row.explanation, anonymized: row.anonymized, sourceFeedbackId: row.sourceFeedbackId ? String(row.sourceFeedbackId) : null, status: row.status, version: row.version, isDemo: Boolean(row.demoSeedId), updatedAt: row.updatedAt })) })
}

function anonymize(text: string, user: any) {
  let result = text
  for (const value of [user?.email, user?.name, user?.firstName, user?.lastName].filter((item) => typeof item === "string" && item.trim().length > 1)) result = result.split(value).join("[creator]")
  return result
}

export async function createLearningExample(req: Request, res: Response) {
  const agentId = String(req.body?.agentId || "")
  if (!LEARNING_AGENTS.includes(agentId)) return res.status(400).json({ error: "learning_agent_invalid" })
  const kind = String(req.body?.kind || "contextual")
  if (!["positive", "negative", "contextual"].includes(kind)) return res.status(400).json({ error: "learning_example_kind_invalid" })
  let content = String(req.body?.content || "").trim(); let sourceFeedbackId: mongoose.Types.ObjectId | null = null
  if (req.body?.sourceFeedbackId) {
    sourceFeedbackId = oid(req.body.sourceFeedbackId)
    if (!sourceFeedbackId) return res.status(400).json({ error: "feedback_id_invalid" })
    const feedback: any = await AiLearningFeedback.findOne({ _id: sourceFeedbackId, agentId, active: true, kind: "content" }).lean()
    if (!feedback) return res.status(404).json({ error: "feedback_not_found" })
    const participant: any = await User.findOne({ _id: feedback.creatorId, "aiStudioAccess.pitchWriterPilot": true, "aiLearningConsent.sharedLearning.authorized": true, "aiLearningConsent.sharedLearning.version": LEARNING_CONSENT_VERSION }).select({ name: 1, firstName: 1, lastName: 1, email: 1 }).lean()
    if (!participant) return res.status(403).json({ error: "learning_participation_required" })
    const conversation: any = await AiTeamConversation.findOne({ _id: feedback.conversationId, userId: feedback.creatorId }).select({ messages: 1 }).lean()
    content = String((conversation?.messages || []).find((item: any) => String(item._id) === String(feedback.messageId))?.content || "")
    content = anonymize(content, participant)
  } else if (req.body?.anonymized !== true) {
    return res.status(400).json({ error: "learning_example_anonymization_required" })
  }
  if (!content || content.length > 6000) return res.status(400).json({ error: "learning_example_content_invalid" })
  const sourceFeedback: any = sourceFeedbackId ? await AiLearningFeedback.findById(sourceFeedbackId).select({ creatorId: 1, demoSeedId: 1 }).lean() : null
  const example: any = await AiLearningExample.create({ demoSeedId: sourceFeedback?.demoSeedId || null, agentId, kind, content, niche: String(req.body?.niche || "").slice(0, 120), objective: String(req.body?.objective || "").slice(0, 600), language: String(req.body?.language || "").slice(0, 40), explanation: String(req.body?.explanation || "").slice(0, 1000), anonymized: true, sourceFeedbackId, sourceCreatorId: sourceFeedback?.creatorId || null, sourceConsentVersion: sourceFeedbackId ? LEARNING_CONSENT_VERSION : null, status: "draft", createdBy: actorId(req), updatedBy: actorId(req) })
  return res.status(201).json({ example: { id: String(example._id), status: example.status, version: example.version } })
}

export async function updateLearningExample(req: Request, res: Response) {
  const id = oid(req.params.id); if (!id) return res.status(400).json({ error: "example_id_invalid" })
  const row: any = await AiLearningExample.findById(id); if (!row) return res.status(404).json({ error: "example_not_found" })
  const body = req.body || {}
  const transition = body.status === undefined ? "ok" : validateLearningExampleTransition(row.status, String(body.status))
  if (transition === "invalid") return res.status(400).json({ error: "learning_example_status_invalid" })
  if (transition === "approval_required") return res.status(409).json({ error: "learning_example_requires_approval" })
  if (body.status === "published" && row.kind === "negative" && row.sourceFeedbackId) {
    const source: any = await AiLearningFeedback.findById(row.sourceFeedbackId).select({ pitchHash: 1, active: 1, kind: 1 }).lean()
    const settings: any = await learningSettings(row.agentId)
    const evidence: any[] = source?.pitchHash ? await AiLearningFeedback.find({ agentId: row.agentId, pitchHash: source.pitchHash, active: true, kind: "content", outcome: "negative" }).select({ evaluatorId: 1 }).limit(1000).lean() : []
    const evidenceCheck = hasSufficientNegativeLearningEvidence(evidence, settings.minEvidence, settings.minDistinctEvaluators)
    if (!source?.active || !evidenceCheck.allowed) return res.status(409).json({ error: "learning_negative_example_insufficient_evidence", evidenceCount: evidenceCheck.count, distinctEvaluators: evidenceCheck.distinctEvaluators, minEvidence: settings.minEvidence, minDistinctEvaluators: settings.minDistinctEvaluators })
  }
  row.history = [...(row.history || []), { status: row.status, content: row.content, explanation: row.explanation, version: row.version, at: new Date() }]
  const contentChanged = body.content !== undefined && String(body.content) !== String(row.content)
  for (const field of ["content", "niche", "objective", "language", "explanation", "kind"] as const) if (body[field] !== undefined) row[field] = String(body[field]).slice(0, field === "content" ? 6000 : field === "explanation" ? 1000 : field === "objective" ? 600 : field === "niche" ? 120 : 40)
  if (body.status !== undefined) row.status = String(body.status)
  else if (contentChanged && row.status === "published") row.status = "draft"
  if (row.status === "published" && (body.status === "published" || contentChanged || !row.embeddingModel)) {
    try {
      const embedding = await embedAiKnowledgeContent({ title: `${row.agentId} ${row.kind}`, topic: row.niche || "professional example", summary: row.objective || row.explanation || "", body: `${row.content}\n\n${row.explanation}`, tags: [row.agentId, row.kind, row.language].filter(Boolean) })
      row.embedding = embedding.vector || undefined; row.embeddingProvider = embedding.vector ? "voyage" : null; row.embeddingModel = embedding.model; row.embeddingDimensions = embedding.dimensions; row.embeddedAt = embedding.vector ? new Date() : null
    } catch { row.embedding = undefined; row.embeddingProvider = null; row.embeddingModel = null; row.embeddingDimensions = null; row.embeddedAt = null }
  } else if (contentChanged || row.status !== "published") {
    row.embedding = undefined; row.embeddingProvider = null; row.embeddingModel = null; row.embeddingDimensions = null; row.embeddedAt = null
  }
  row.version = Number(row.version || 1) + 1; row.updatedBy = actorId(req)
  await row.save()
  return res.json({ example: { id: String(row._id), status: row.status, version: row.version } })
}

export async function listLearningCreators(req: Request, res: Response) {
  const search = String(req.query.search || "").trim().slice(0, 80)
  const agentId = String(req.query.agentId || "pitch-writer")
  const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const users: any[] = await User.find({ role: "Creator", "aiStudioAccess.pitchWriterPilot": true, ...(search ? { $or: [{ email: new RegExp(escaped, "i") }, { firstName: new RegExp(escaped, "i") }, { lastName: new RegExp(escaped, "i") }] } : {}) }).select("name firstName lastName email creatorProfile aiGeneratorDefaults aiLearningConsent +aiLearningDemoSeedId").limit(50).lean()
  const ids = users.map((user) => user._id)
  const [feedback, memories, executions] = await Promise.all([
    AiLearningFeedback.find({ creatorId: { $in: ids }, agentId }).sort({ createdAt: -1 }).limit(300).lean(),
    AiCreatorMemory.find({ userId: { $in: ids }, agentId }).sort({ updatedAt: -1 }).limit(300).lean(),
    AiTeamExecution.find({ userId: { $in: ids }, status: { $in: ["succeeded", "partial"] }, $or: [{ "steps.agentId": agentId }, { "traceEvents.component": "learning_context" }] }).sort({ createdAt: -1 }).limit(1000).select({ userId: 1, createdAt: 1, steps: 1, traceEvents: 1 }).lean(),
  ])
  const lastUseByCreatorMemory = new Map<string, Date>()
  for (const execution of executions as any[]) {
    const creatorId = String(execution.userId)
    const usedIds = new Set<string>()
    for (const step of execution.steps || []) {
      if (step.agentId !== agentId) continue
      for (const ref of step.learning?.preferenceReferences || []) if (ref.id) usedIds.add(String(ref.id))
    }
    for (const event of execution.traceEvents || []) {
      if (event.component !== "learning_context") continue
      const refs = [...(event.contextMetrics?.preferenceReferences || []), ...(event.contextMetrics?.references || [])]
      for (const ref of refs) if (ref.type === "preference" && ref.id) usedIds.add(String(ref.id))
    }
    for (const memoryId of usedIds) {
      const key = `${creatorId}:${memoryId}`
      if (!lastUseByCreatorMemory.has(key)) lastUseByCreatorMemory.set(key, new Date(execution.createdAt))
    }
  }
  return res.json({ creators: users.map((user) => {
    const personalConsent = user.aiLearningConsent?.personalization
    const personalizationAuthorized = personalConsent?.authorized === true && personalConsent?.version === LEARNING_CONSENT_VERSION
    const creatorMemories = personalizationAuthorized ? memories.filter((row: any) => String(row.userId) === String(user._id)) : []
    return {
      id: String(user._id), name: user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || "Creator", email: user.email,
      isDemo: Boolean(user.aiLearningDemoSeedId),
      profileContext: { niche: user.creatorProfile?.niche || "", bio: user.creatorProfile?.bio || "", contentStyle: user.creatorProfile?.contentStyle || "", languages: Array.isArray(user.creatorProfile?.languages) ? user.creatorProfile.languages : [] },
      definedPreferences: user.aiGeneratorDefaults ? { tone: user.aiGeneratorDefaults.tone || "", length: user.aiGeneratorDefaults.length || "", language: user.aiGeneratorDefaults.language || "", format: user.aiGeneratorDefaults.format || "", emoji: user.aiGeneratorDefaults.emoji || "", commercialObjective: user.aiGeneratorDefaults.goal || "", updatedAt: user.aiGeneratorDefaults.updatedAt || null } : null,
      personalizationAuthorized, personalizationConsentVersion: personalConsent?.version || null, sharedLearningAuthorized: user.aiLearningConsent?.sharedLearning?.authorized === true,
      feedback: feedback.filter((row: any) => String(row.creatorId) === String(user._id)).map((row: any) => ({ id: String(row._id), outcome: row.outcome, kind: row.kind, active: row.active, createdAt: row.createdAt })),
      preferences: creatorMemories.map((row: any) => ({ id: String(row._id), agentId: row.agentId, key: row.key, category: row.category, value: row.value, confidence: row.sourceType && row.sourceType !== "legacy" ? row.confidence ?? null : null, sourceType: row.sourceType || "legacy", evidenceCount: row.evidenceCount || 0, evidence: row.evidence || [], revisions: row.revisions || [], status: row.status, enabled: row.enabled !== false, disabledAt: row.disabledAt || null, forgottenAt: row.forgottenAt || null, createdAt: row.createdAt || null, updatedAt: row.updatedAt || null, lastMentionedAt: row.lastMentionedAt || null, lastUsedAt: lastUseByCreatorMemory.get(`${String(user._id)}:${String(row._id)}`) || null })),
    }
  }) })
}
