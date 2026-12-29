import test from "node:test"
import assert from "node:assert/strict"
import { buildBrandKnowledgeText, getBrandKnowledgeFingerprint, searchBrandKnowledge } from "../src/services/brandAiContext.js"
import { Brand } from "../src/models/brand.js"

test("brand semantic search reports which configuration gate made vectors unavailable", async () => {
  const oldKey = process.env.VOYAGE_API_KEY
  try {
    delete process.env.VOYAGE_API_KEY
    assert.equal((await searchBrandKnowledge("wellness")).reason, "voyage_not_configured")
  } finally {
    if (oldKey === undefined) delete process.env.VOYAGE_API_KEY
    else process.env.VOYAGE_API_KEY = oldKey
  }
})

test("brand source fingerprint is stable and changes with searchable content", () => {
  const source = { name: "Example Beauty", tags: ["Skincare"], description: "Creator skincare products", aiContext: { summary: "Public research" } }
  assert.equal(getBrandKnowledgeFingerprint(source), getBrandKnowledgeFingerprint(structuredClone(source)))
  assert.notEqual(getBrandKnowledgeFingerprint(source), getBrandKnowledgeFingerprint({ ...source, description: "Creator makeup products" }))
  assert.match(buildBrandKnowledgeText(source), /Creator skincare products/)
})

test("brand semantic search reports Atlas unavailability for textual fallback", async () => {
  const oldKey = process.env.VOYAGE_API_KEY
  const collection = Brand.collection as any
  const oldListSearchIndexes = collection.listSearchIndexes
  try {
    process.env.VOYAGE_API_KEY = "test-key"
    collection.listSearchIndexes = () => ({ toArray: async () => [] })
    const result = await searchBrandKnowledge("creator skincare")
    assert.equal(result.semantic, false)
    assert.equal(result.reason, "atlas_vector_index_missing")
    assert.deepEqual(result.scores, {})
  } finally {
    collection.listSearchIndexes = oldListSearchIndexes
    if (oldKey === undefined) delete process.env.VOYAGE_API_KEY
    else process.env.VOYAGE_API_KEY = oldKey
  }
})
