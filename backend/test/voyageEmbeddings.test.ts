import test from "node:test"
import assert from "node:assert/strict"
import { hasCompatibleVoyageEmbeddings, inspectAtlasVectorIndex } from "../src/services/voyageEmbeddings.js"

const expectedDefinition = { fields: [{ type: "vector", path: "embedding", numDimensions: 1024 }] }

test("Atlas vector readiness is discovered from the configured index without an activation flag", async () => {
  const oldKey = process.env.VOYAGE_API_KEY
  try {
    process.env.VOYAGE_API_KEY = "test-key"
    const ready = await inspectAtlasVectorIndex({
      collection: { listSearchIndexes: () => ({ toArray: async () => [{ name: "ai_email_analysis_vector", status: "READY", queryable: true, latestDefinition: expectedDefinition }] }) },
      indexName: "ai_email_analysis_vector",
      vectorPath: "embedding",
      expectedDimensions: 1024,
    })
    assert.deepEqual(ready, { ready: true, reason: "atlas_vector_index_ready", indexName: "ai_email_analysis_vector", dimensions: 1024 })
  } finally {
    if (oldKey === undefined) delete process.env.VOYAGE_API_KEY
    else process.env.VOYAGE_API_KEY = oldKey
  }
})

test("Atlas vector readiness reports missing, unready, path, and dimension failures", async () => {
  const oldKey = process.env.VOYAGE_API_KEY
  try {
    process.env.VOYAGE_API_KEY = "test-key"
    const inspect = (indexes: unknown[]) => inspectAtlasVectorIndex({
      collection: { listSearchIndexes: () => ({ toArray: async () => indexes }) },
      indexName: "ai_email_analysis_vector",
      vectorPath: "embedding",
      expectedDimensions: 1024,
    })
    assert.equal((await inspect([])).reason, "atlas_vector_index_missing")
    assert.equal((await inspect([{ name: "ai_email_analysis_vector", status: "BUILDING", queryable: false, latestDefinition: expectedDefinition }])).reason, "atlas_vector_index_not_ready")
    assert.equal((await inspect([{ name: "ai_email_analysis_vector", status: "READY", latestDefinition: { fields: [{ type: "vector", path: "other", numDimensions: 1024 }] } }])).reason, "atlas_vector_path_missing")
    assert.equal((await inspect([{ name: "ai_email_analysis_vector", status: "READY", latestDefinition: { fields: [{ type: "vector", path: "embedding", numDimensions: 1536 }] } }])).reason, "atlas_vector_dimensions_mismatch")
  } finally {
    if (oldKey === undefined) delete process.env.VOYAGE_API_KEY
    else process.env.VOYAGE_API_KEY = oldKey
  }
})

test("semantic lookup requires compatible saved embedding coverage", async () => {
  const queries: Record<string, unknown>[] = []
  const collection = { countDocuments: async (query: Record<string, unknown>) => { queries.push(query); return 2 } }
  const result = await hasCompatibleVoyageEmbeddings({
    collection,
    match: { userScope: "owner-id" },
    dimensionsField: "embeddingDimensions",
    embeddingField: "embedding",
    modelField: "embeddingModel",
    model: "voyage-4-lite",
    dimensions: 1024,
  })
  assert.equal(result, true)
  assert.deepEqual(queries[0], {
    userScope: "owner-id",
    embedding: { $exists: true },
    embeddingDimensions: 1024,
    embeddingModel: "voyage-4-lite",
  })
})
