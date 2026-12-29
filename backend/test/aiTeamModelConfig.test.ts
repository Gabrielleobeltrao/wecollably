import test from "node:test"
import assert from "node:assert/strict"
import { getResponsesHubModelConfig } from "../src/services/aiTeamCatalog.js"

test("temporary test-account override is bounded and leaves Luna Low as default", () => {
  const now = new Date("2026-12-28T12:00:00.000Z")
  assert.deepEqual(getResponsesHubModelConfig({}, now), { model: "gpt-6-luna", reasoningEffort: "low" })
  const active = { hubModelOverride: "gpt-6.1-sol", hubReasoningEffortOverride: "medium", hubModelOverrideExpiresAt: "2026-12-29T12:00:00.000Z" }
  assert.deepEqual(getResponsesHubModelConfig(active, now), { model: "gpt-6.1-sol", reasoningEffort: "medium" })
  assert.deepEqual(getResponsesHubModelConfig({ ...active, hubModelOverrideExpiresAt: "2026-12-27T12:00:00.000Z" }, now), { model: "gpt-6-luna", reasoningEffort: "low" })
  assert.deepEqual(getResponsesHubModelConfig({ ...active, hubReasoningEffortOverride: "high" }, now), { model: "gpt-6-luna", reasoningEffort: "low" })
})
