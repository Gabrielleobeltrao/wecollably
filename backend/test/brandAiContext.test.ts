import test from "node:test"
import assert from "node:assert/strict"
import { searchBrandKnowledge } from "../src/services/brandAiContext.js"

test("brand semantic search reports which configuration gate made vectors unavailable", async () => {
  const oldKey = process.env.VOYAGE_API_KEY
  const oldEnabled = process.env.VOYAGE_BRAND_VECTOR_SEARCH_ENABLED
  try {
    delete process.env.VOYAGE_API_KEY
    process.env.VOYAGE_BRAND_VECTOR_SEARCH_ENABLED = "true"
    assert.equal((await searchBrandKnowledge("wellness")).reason, "voyage_not_configured")
    process.env.VOYAGE_API_KEY = "test-key-not-used"
    process.env.VOYAGE_BRAND_VECTOR_SEARCH_ENABLED = "false"
    assert.equal((await searchBrandKnowledge("wellness")).reason, "brand_vector_search_disabled")
  } finally {
    if (oldKey === undefined) delete process.env.VOYAGE_API_KEY
    else process.env.VOYAGE_API_KEY = oldKey
    if (oldEnabled === undefined) delete process.env.VOYAGE_BRAND_VECTOR_SEARCH_ENABLED
    else process.env.VOYAGE_BRAND_VECTOR_SEARCH_ENABLED = oldEnabled
  }
})
