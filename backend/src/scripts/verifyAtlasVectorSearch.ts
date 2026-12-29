import "dotenv/config"
import mongoose from "mongoose"
import { Brand } from "../models/brand.js"
import { AiEmailAnalysis } from "../models/aiEmailAnalysis.js"
import { AiTeamSettings } from "../models/aiTeamSettings.js"
import { User } from "../models/user.js"
import { AiProviderUsage } from "../models/aiProviderUsage.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"
import { searchBrandKnowledge } from "../services/brandAiContext.js"
import { createVoyageEmbedding, getVoyageEmbeddingModel, getVoyageExpectedEmbeddingDimensions, getVoyageVectorIndexName, inspectAtlasVectorIndex } from "../services/voyageEmbeddings.js"
import { isActiveMaxCreatorPlan } from "../services/creatorPlanEntitlement.js"

async function main() {
  if (!process.env.MONGO_URI) throw new Error("mongo_configuration_missing")
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10_000 })
  const started = new Date()
  const dims = getVoyageExpectedEmbeddingDimensions()
  const [brandIndex, inboxIndex, visible, complete] = await Promise.all([
    inspectAtlasVectorIndex({ collection: Brand.collection, indexName: process.env.VOYAGE_BRAND_VECTOR_INDEX?.trim() || "brand_ai_context_vector", vectorPath: "aiContext.embedding", expectedDimensions: dims }),
    inspectAtlasVectorIndex({ collection: AiEmailAnalysis.collection, indexName: getVoyageVectorIndexName(), vectorPath: "embedding", expectedDimensions: dims }),
    Brand.countDocuments(creatorVisibleBrandFilter()),
    Brand.countDocuments({ ...creatorVisibleBrandFilter(), "aiContext.embeddingProvider": "voyage", "aiContext.embeddingModel": getVoyageEmbeddingModel(), "aiContext.embeddingDimensions": dims, "aiContext.embedding.1023": { $exists: true } }),
  ])
  const searches: any[] = []
  for (const [language, query] of [
    ["pt", "marcas de cosméticos e cuidados com a pele adequadas para criadores de conteúdo"],
    ["en", "cosmetics and skincare brands suitable for content creators"],
  ] as const) {
    const before = Date.now()
    const result = await searchBrandKnowledge(query, 10)
    const ids = Object.keys(result.scores).slice(0, 5)
    const brands: any[] = ids.length ? await Brand.find({ _id: { $in: ids } }).select("name").lean() : []
    const byId = new Map(brands.map((brand: any) => [String(brand._id), String(brand.name || "")] as const))
    searches.push({ language, semantic: result.semantic, reason: result.reason, count: Object.keys(result.scores).length, top: ids.map((id) => ({ name: byId.get(id) || "", score: Number(result.scores[id].toFixed(4)) })), latencyMs: Date.now() - before })
  }

  const eligibleSettings: any[] = await AiTeamSettings.find({ inboxReadEnabled: true, inboxEmbeddingEnabled: true, maxInboxDataEligibleSince: { $type: "date" } }).limit(20).lean()
  let inbox: any = { tested: false, reason: "no_consenting_eligible_account_with_saved_embeddings" }
  for (const settings of eligibleSettings) {
    const user: any = await User.findById(settings.userId).lean()
    if (!user || !isActiveMaxCreatorPlan(user)) continue
    const ownerId = new mongoose.Types.ObjectId(String(settings.userId))
    const hasRows = await AiEmailAnalysis.exists({ userId: ownerId, userScope: String(settings.userId), embeddingModel: getVoyageEmbeddingModel(), embeddingDimensions: dims })
    if (!hasRows) continue
    const vector = await createVoyageEmbedding("collaboration opportunity message requiring a response", "query", { userId: String(settings.userId), operation: "inbox_vector_isolation_validation" })
    if (!vector || vector.dimensions !== dims) { inbox = { tested: false, reason: "query_embedding_unavailable" }; break }
    const rows: any[] = await AiEmailAnalysis.aggregate([
      { $vectorSearch: { index: getVoyageVectorIndexName(), path: "embedding", queryVector: vector.vector, numCandidates: 30, limit: 20, filter: { userScope: String(settings.userId) } } },
      { $match: { userId: ownerId, userScope: String(settings.userId), embeddingModel: vector.model, embeddingDimensions: vector.dimensions } },
      { $project: { userId: 1, userScope: 1 } },
    ])
    inbox = { tested: true, returned: rows.length, allRowsMatchOwner: rows.every((row) => String(row.userId) === String(ownerId) && row.userScope === String(settings.userId)) }
    break
  }
  const usage: any[] = await AiProviderUsage.find({ provider: "voyage", createdAt: { $gte: started } }).select("operation model quantity estimatedCostUsd").lean()
  console.log(JSON.stringify({
    indexes: { brands: brandIndex, inbox: inboxIndex },
    brandCoverage: { totalVisible: visible, validVectors: complete, ratio: visible ? Number((complete / visible).toFixed(4)) : 0 },
    semanticSearches: searches,
    inboxIsolation: inbox,
    validationProviderUsage: usage.reduce((sum, row) => ({ tokens: sum.tokens + Number(row.quantity || 0), estimatedCostUsd: sum.estimatedCostUsd + Number(row.estimatedCostUsd || 0), calls: sum.calls + 1 }), { tokens: 0, estimatedCostUsd: 0, calls: 0 }),
  }))
  if (!brandIndex.ready || !inboxIndex.ready || complete !== visible || searches.some((result) => !result.semantic) || !inbox.tested || !inbox.allRowsMatchOwner) process.exitCode = 2
}

main().catch((error: any) => {
  console.error(JSON.stringify({ phase: "failed", reason: String(error?.message || "verification_failed").slice(0, 160) }))
  process.exitCode = 1
}).finally(async () => { await mongoose.disconnect().catch(() => undefined) })
