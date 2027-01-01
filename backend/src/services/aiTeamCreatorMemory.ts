import mongoose from "mongoose"
import { AiCreatorMemory, AiCreatorMemoryEvent } from "../models/aiCreatorMemory.js"

export type CreatorMemoryProposal = { operation: "upsert" | "forget"; key: string; category: string; value: string; confidence: number; sourceType?: "explicit" | "inferred" | "observed"; evidence?: string }

const ALLOWED_CATEGORIES = new Set(["creator_preference", "representation", "communication", "business_rule", "goal", "other"])

function memoryKey(value: unknown) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80)
}

function looksSensitive(value: string) {
  return /\b(address|home address|street|apartment|phone|telephone|password|passcode|credential|bank|routing number|credit card|social security|ssn|health|medical|diagnosis|endereco|endereço|rua|telefone|senha|credencial|banco|cartao de credito|cartão de crédito|saude|saúde|medico|médico|diagnostico|diagnóstico)\b/i.test(value)
    || /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(value)
    || /(?:\+?\d[\d ().-]{7,}\d)/.test(value)
}

function memoryTokens(value: unknown) {
  return new Set(String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .split(/[^a-z0-9]+/).filter((token) => token.length >= 3))
}

export async function getCreatorMemoryContext(userId: string, limit = 20, relevanceQuery = "", agentId = "general-manager") {
  if (!mongoose.isValidObjectId(userId)) return []
  const agentFilter = agentId === "general-manager" ? { $or: [{ agentId }, { agentId: { $exists: false } }] } : { agentId }
  const rows: any[] = await AiCreatorMemory.find({ userId: new mongoose.Types.ObjectId(userId), status: "active", enabled: { $ne: false }, disabledAt: null, ...agentFilter })
    .sort({ updatedAt: -1 }).limit(100).select({ key: 1, category: 1, value: 1, confidence: 1, sourceType: 1, evidenceCount: 1, updatedAt: 1 }).lean()
  const queryTokens = memoryTokens(relevanceQuery)
  const ranked = rows.map((row) => {
    const tokens = memoryTokens(`${row.key} ${row.category} ${row.value}`)
    let matches = 0
    for (const token of queryTokens) if (tokens.has(token)) matches += 1
    const updatedAt = new Date(row.updatedAt || 0).getTime()
    return { row, matches, updatedAt }
  }).sort((a, b) => b.matches - a.matches || b.updatedAt - a.updatedAt || Number(b.row.confidence || 0) - Number(a.row.confidence || 0))
  return ranked.slice(0, Math.min(20, Math.max(1, limit))).map(({ row }) => ({ id: String(row._id), key: row.key, category: row.category, value: row.value, confidence: row.confidence, sourceType: row.sourceType || "legacy", evidenceCount: row.evidenceCount || 0 }))
}

export async function applyCreatorMemoryProposals(input: {
  userId: string; conversationId?: string | null; messageId?: string | null; agentId?: string; proposals: CreatorMemoryProposal[]
}) {
  const { userId, proposals } = input
  if (!mongoose.isValidObjectId(userId) || !Array.isArray(proposals)) return
  const ownerId = new mongoose.Types.ObjectId(userId)
  const agentId = String(input.agentId || "general-manager").slice(0, 80)
  for (const proposal of proposals.slice(0, 3)) {
    const key = memoryKey(proposal?.key)
    const operation = proposal?.operation
    const category = ALLOWED_CATEGORIES.has(proposal?.category) ? proposal.category : "other"
    const value = String(proposal?.value || "").trim().replace(/\s+/g, " ").slice(0, 500)
    const confidence = Math.max(0, Math.min(1, Number(proposal?.confidence || 0)))
    if (!key || !["upsert", "forget"].includes(operation) || (operation === "upsert" && (!value || confidence < 0.7 || looksSensitive(value)))) {
      if (operation && key) await AiCreatorMemoryEvent.create({ userId: ownerId, action: operation, key, status: "skipped", detail: "Proposal did not meet memory validation rules.", conversationId: validObjectIdOrNull(input.conversationId) })
      continue
    }
    try {
    const existing: any = await AiCreatorMemory.findOne({ userId: ownerId, agentId, key })
      if (operation === "forget") {
        if (!existing || existing.status === "forgotten") {
          await AiCreatorMemoryEvent.create({ userId: ownerId, action: "forget", key, status: "skipped", detail: "No active memory item matched this key.", conversationId: validObjectIdOrNull(input.conversationId), memoryId: existing?._id || null })
          continue
        }
        existing.status = "forgotten"
        existing.forgottenAt = new Date()
        existing.enabled = false
        existing.disabledAt = new Date()
        await existing.save()
        await AiCreatorMemoryEvent.create({ userId: ownerId, action: "forget", key, status: "succeeded", detail: "Creator memory marked as forgotten.", conversationId: validObjectIdOrNull(input.conversationId), memoryId: existing._id })
        continue
      }
      if (existing) {
        if (existing.value !== value) {
          existing.revisions = [...(existing.revisions || []).slice(-7), { value: existing.value, changedAt: new Date(), sourceConversationId: validObjectIdOrNull(input.conversationId) }]
        }
        existing.value = value
        existing.category = category
        existing.status = "active"
        existing.confidence = confidence
        existing.sourceType = proposal.sourceType || "inferred"
        existing.evidenceCount = Number(existing.evidenceCount || 0) + (proposal.evidence ? 1 : 0)
        if (proposal.evidence) existing.evidence = [...(existing.evidence || []).slice(-9), { kind: proposal.sourceType || "inferred", sourceId: input.messageId || "", note: String(proposal.evidence).slice(0, 240), observedAt: new Date() }]
        existing.enabled = true
        existing.sourceConversationId = validObjectIdOrNull(input.conversationId)
        existing.sourceMessageId = validObjectIdOrNull(input.messageId)
        existing.lastMentionedAt = new Date()
        existing.forgottenAt = null
        await existing.save()
      } else {
        const count = await AiCreatorMemory.countDocuments({ userId: ownerId, status: "active" })
        if (count >= 30) {
          await AiCreatorMemoryEvent.create({ userId: ownerId, action: "upsert", key, status: "skipped", detail: "The 30 active-memory item limit was reached.", conversationId: validObjectIdOrNull(input.conversationId) })
          continue
        }
        const created: any = await AiCreatorMemory.create({ userId: ownerId, agentId, sourceType: proposal.sourceType || "inferred", evidenceCount: proposal.evidence ? 1 : 0, evidence: proposal.evidence ? [{ kind: proposal.sourceType || "inferred", sourceId: input.messageId || "", note: String(proposal.evidence).slice(0, 240) }] : [], key, category, value, confidence, sourceConversationId: validObjectIdOrNull(input.conversationId), sourceMessageId: validObjectIdOrNull(input.messageId), lastMentionedAt: new Date() })
        await AiCreatorMemoryEvent.create({ userId: ownerId, action: "upsert", key, status: "succeeded", detail: "Creator memory saved.", conversationId: validObjectIdOrNull(input.conversationId), memoryId: created._id })
        continue
      }
      await AiCreatorMemoryEvent.create({ userId: ownerId, action: "upsert", key, status: "succeeded", detail: "Creator memory updated.", conversationId: validObjectIdOrNull(input.conversationId), memoryId: existing._id })
    } catch (error: any) {
      await AiCreatorMemoryEvent.create({ userId: ownerId, action: operation, key, status: "failed", detail: String(error?.message || "Memory write failed").slice(0, 300), conversationId: validObjectIdOrNull(input.conversationId) }).catch(() => undefined)
    }
  }
}

function validObjectIdOrNull(value?: string | null) {
  return value && mongoose.isValidObjectId(value) ? new mongoose.Types.ObjectId(value) : null
}
