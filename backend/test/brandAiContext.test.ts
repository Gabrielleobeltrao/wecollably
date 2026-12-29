import test from "node:test"
import assert from "node:assert/strict"
import { searchBrandKnowledge } from "../src/services/brandAiContext.js"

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
