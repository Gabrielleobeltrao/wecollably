import assert from "node:assert/strict"
import { test } from "node:test"
import { recordAiTeamExecutionTrace } from "../src/services/aiTeamExecutionTrace.js"

test("execution trace keeps a bounded diagnostic timeline and never writes stack details to application logs", () => {
  const execution: any = { _id: "execution-123", conversationId: "conversation-456", traceEvents: [] }
  const originalInfo = console.info
  const logLines: string[] = []
  console.info = (...values: any[]) => { logLines.push(values.map(String).join(" ")) }
  try {
    for (let index = 0; index < 66; index += 1) {
      recordAiTeamExecutionTrace(execution, {
        component: "model_provider", stage: "responses_api", status: index === 65 ? "failed" : "succeeded",
        callIndex: index + 1, model: "gpt-6.1-sol", reasoningEffort: "medium", inputTokens: 10, outputTokens: 2,
        contextMetrics: index === 65 ? Object.fromEntries(Array.from({ length: 24 }, (_, key) => [`segment${key}`, Array(16).fill("x".repeat(240))])) : null,
        error: index === 65 ? {
          component: "model_provider", stage: "responses_api", type: "ProviderError", code: "http_400",
          message: "Sanitized provider failure.", providerRequestId: "req-test", stack: "Error: private content must not enter stdout\n at /private/path.js:1:1",
        } : null,
      })
    }
  } finally {
    console.info = originalInfo
  }
  assert.equal(execution.traceId, "execution-123")
  assert.equal(execution.traceEventCount, 66)
  assert.equal(execution.traceEvents.length, 64)
  assert.equal(execution.traceEvents[0].sequence, 3)
  assert.equal(execution.traceEvents.at(-1).sequence, 66)
  assert.equal(execution.traceEvents.at(-1).error.providerRequestId, "req-test")
  assert.match(execution.traceEvents.at(-1).error.stack, /private content/)
  assert.equal(Buffer.byteLength(JSON.stringify(execution.traceEvents.at(-1)), "utf8") <= 8_192, true)
  assert.deepEqual(execution.traceEvents.at(-1).contextMetrics, { truncated: true })
  assert.equal(logLines.length, 66)
  assert.ok(logLines.every((line) => !line.includes("private content must not enter stdout")))
  assert.ok(logLines.every((line) => !line.includes("/private/path.js")))
  assert.ok(logLines.every((line) => line.includes('"traceId":"execution-123"')))
})
