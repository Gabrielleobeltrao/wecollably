import "dotenv/config"
import mongoose from "mongoose"
import { Brand } from "../models/brand.js"
import { creatorVisibleBrandFilter } from "../lib/brandVisibility.js"
import { backfillMissingBrandAiContextEmbeddings } from "../services/brandAiContext.js"
import { getVoyageBrandVectorIndexName, getVoyageEmbeddingModel, getVoyageExpectedEmbeddingDimensions, inspectAtlasVectorIndex, isVoyageConfigured } from "../services/voyageEmbeddings.js"

function ratePerMillion(model: string) {
  const override = Number(process.env.VOYAGE_COST_PER_MILLION_TOKENS_USD)
  if (process.env.VOYAGE_COST_PER_MILLION_TOKENS_USD?.trim() && Number.isFinite(override) && override >= 0) return override
  return model.toLowerCase().includes("lite") ? 0.02 : model.toLowerCase() === "voyage-4" ? 0.06 : 0.12
}

async function main() {
  if (!process.env.MONGO_URI || !isVoyageConfigured()) throw new Error("required_provider_configuration_missing")
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10_000 })
  const index = await inspectAtlasVectorIndex({
    collection: Brand.collection,
    indexName: getVoyageBrandVectorIndexName(),
    vectorPath: "aiContext.embedding",
    expectedDimensions: getVoyageExpectedEmbeddingDimensions(),
  })
  if (!index.ready) throw new Error(`brand_vector_index_unavailable:${index.reason}`)

  const filter = creatorVisibleBrandFilter()
  const [total, before] = await Promise.all([
    Brand.countDocuments(filter),
    Brand.countDocuments({ ...filter, $or: [
      { "aiContext.embedding": { $exists: false } },
      { "aiContext.embeddingDimensions": { $ne: getVoyageExpectedEmbeddingDimensions() } },
      { "aiContext.embeddingModel": { $ne: getVoyageEmbeddingModel() } },
    ] }),
  ])
  const startedAt = Date.now()
  let tokens = 0
  let usageModel = getVoyageEmbeddingModel()
  const result = await backfillMissingBrandAiContextEmbeddings({
    batchSize: 8,
    pauseMs: 250,
    onUsage: (batchTokens, model) => { tokens += batchTokens; usageModel = model },
    onProgress: (stats) => console.log(JSON.stringify({ phase: "embedding_batch", ...stats })),
  })
  const afterMissing = await Brand.countDocuments({ ...filter, $or: [
    { "aiContext.embedding": { $exists: false } },
    { "aiContext.embeddingDimensions": { $ne: getVoyageExpectedEmbeddingDimensions() } },
    { "aiContext.embeddingModel": { $ne: getVoyageEmbeddingModel() } },
  ] })
  const estimatedCostUsd = tokens * ratePerMillion(usageModel) / 1_000_000
  console.log(JSON.stringify({
    phase: "complete",
    index: index.reason,
    model: usageModel,
    dimensions: getVoyageExpectedEmbeddingDimensions(),
    visibleBrands: total,
    missingBefore: before,
    missingAfter: afterMissing,
    ...result,
    inputTokens: tokens,
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(8)),
    latencyMs: Date.now() - startedAt,
    inboxEmbeddingsModified: false,
  }))
  if (result.failed > 0 || afterMissing > 0) process.exitCode = 2
}

main().catch((error: any) => {
  console.error(JSON.stringify({ phase: "failed", reason: String(error?.message || "backfill_failed").slice(0, 160) }))
  process.exitCode = 1
}).finally(async () => {
  await mongoose.disconnect().catch(() => undefined)
})
