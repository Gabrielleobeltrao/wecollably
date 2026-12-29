import test from "node:test"
import assert from "node:assert/strict"
import {
  buildInboxEmbeddingMetricsPipeline,
  buildPendingInboxEmbeddingPipeline,
  inboxAnalysisNeedsOpenAi,
  inboxEmbeddingRetryDelayMs,
  processInboxEmbeddingCandidates,
} from "../src/services/aiInboxEmbeddingWorker.js"

test("thousand-message accounts scan all eligible pending analyses before applying the bounded batch", () => {
  const eligibleSince = new Date("2026-01-01T00:00:00Z")
  const pipeline = buildPendingInboxEmbeddingPipeline({
    userId: "owner-a", eligibleSince, analysisVersion: "v1", model: "voyage-4-lite", dimensions: 1024, limit: 8,
    messageCollection: "messages", now: new Date("2026-12-01T00:00:00Z"),
  })
  const lookupIndex = pipeline.findIndex((stage: any) => stage.$lookup)
  const eligibleMatchIndex = pipeline.findIndex((stage: any) => stage.$match?.["sourceMessage.createdAt"])
  const limitIndex = pipeline.findIndex((stage: any) => stage.$limit)
  assert.equal((pipeline[0] as any).$match.userId, "owner-a")
  assert.equal((pipeline[0] as any).$match.analysisVersion, "v1")
  assert.ok(lookupIndex >= 0 && eligibleMatchIndex > lookupIndex)
  assert.ok(limitIndex > eligibleMatchIndex)
  assert.equal((pipeline[limitIndex] as any).$limit, 8)
  assert.equal((pipeline[lookupIndex] as any).$lookup.from, "messages")

  const simulatedRows = Array.from({ length: 2_500 }, (_, index) => ({
    _id: index + 1,
    userId: "owner-a",
    analysisVersion: "v1",
    embedding: index < 100 ? [0, 0] : undefined,
    embeddingModel: index < 100 ? "voyage-4-lite" : undefined,
    embeddingDimensions: index < 100 ? 2 : undefined,
    message: { userId: "owner-a", direction: "inbound", createdAt: eligibleSince },
  }))
  const pendingAfterOwnerAndEligibilityMatch = simulatedRows
    .filter((row) => row.userId === "owner-a" && row.analysisVersion === "v1")
    .filter((row) => row.message.userId === "owner-a" && row.message.direction === "inbound" && row.message.createdAt >= eligibleSince)
    .filter((row) => row.embeddingModel !== "voyage-4-lite" || row.embeddingDimensions !== 2 || !Array.isArray(row.embedding))
    .sort((a, b) => a._id - b._id)
    .slice(0, 8)
  assert.deepEqual(pendingAfterOwnerAndEligibilityMatch.map((row) => row._id), Array.from({ length: 8 }, (_, index) => index + 101))
})

test("Voyage provider failures are recorded as retryable per-analysis failures", async () => {
  const savedErrors: string[] = []
  const result = await processInboxEmbeddingCandidates({
    candidates: [{ _id: "a", contentHash: "hash", summary: "public metadata" }],
    expectedModel: "voyage-4-lite",
    expectedDimensions: 1024,
    createEmbeddings: async (_texts, onFailure) => { onFailure("voyage_http_429"); return [null] },
    claim: async (row) => ({ ...row, leaseId: "lease", embeddingAttempts: 1 }),
    complete: async () => false,
    fail: async (_row, reason) => { savedErrors.push(reason) },
  })
  assert.equal(result.failed, 1)
  assert.deepEqual(savedErrors, ["voyage_http_429"])
})

test("a Voyage failure on saved analysis does not schedule another OpenAI analysis", () => {
  assert.equal(inboxAnalysisNeedsOpenAi({ replyTriage: { triageVersion: 3 }, embeddingStatus: "failed", embeddingLastError: "voyage_http_429" }, {
    requireReplyTriage: true, requiredReplyTriageVersion: 3,
  }), false)
})

test("expired durable leases can be claimed after a simulated process restart", async () => {
  let leaseUntil = new Date(Date.now() - 1)
  let attempts = 0
  const result = await processInboxEmbeddingCandidates({
    candidates: [{ _id: "a", contentHash: "hash", summary: "saved metadata" }],
    expectedModel: "voyage-4-lite",
    expectedDimensions: 2,
    createEmbeddings: async () => [{ vector: [0.1, 0.2], model: "voyage-4-lite", dimensions: 2 }],
    claim: async (row) => {
      if (leaseUntil > new Date()) return null
      attempts += 1
      leaseUntil = new Date(Date.now() + 120_000)
      return { ...row, leaseId: `lease-${attempts}`, embeddingAttempts: attempts }
    },
    complete: async () => true,
    fail: async () => undefined,
  })
  assert.equal(result.completed, 1)
  assert.equal(attempts, 1)
})

test("retry delay backs off and stays bounded", () => {
  assert.equal(inboxEmbeddingRetryDelayMs(1), 5 * 60_000)
  assert.equal(inboxEmbeddingRetryDelayMs(2), 10 * 60_000)
  assert.equal(inboxEmbeddingRetryDelayMs(20), 6 * 60 * 60_000)
})

test("AI Studio metrics count only the current account's eligible inbound analyses", () => {
  const pipeline = buildInboxEmbeddingMetricsPipeline({
    userId: "owner-a", eligibleSince: new Date("2026-01-01T00:00:00Z"), analysisVersion: "v1",
    model: "voyage-4-lite", dimensions: 1024, messageCollection: "messages",
  })
  assert.equal((pipeline[0] as any).$match.userId, "owner-a")
  assert.equal((pipeline[0] as any).$match.analysisVersion, "v1")
  const eligibleMatch: any = pipeline.find((stage: any) => stage.$match?.["sourceMessage.userId"])
  assert.equal(eligibleMatch.$match["sourceMessage.userId"], "owner-a")
  assert.equal(eligibleMatch.$match["sourceMessage.direction"], "inbound")
  assert.equal(eligibleMatch.$match["sourceMessage.createdAt"].$gte.toISOString(), "2026-01-01T00:00:00.000Z")
  assert.ok(pipeline.some((stage: any) => stage.$group?._id === "$messageId"))
})
