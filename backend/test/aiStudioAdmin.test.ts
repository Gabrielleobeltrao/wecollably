import assert from "node:assert/strict"
import { test } from "node:test"
import mongoose from "mongoose"
import { buildAdminAiTeamExecutionFilter, safeAdminExecutionOutcomeSummary, serializeAiStudioModelUsage } from "../src/controllers/aiTeam.controller.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import aiTeamRoutes, { managerFeedbackLimiter, managerWriteLimiter } from "../src/routes/aiTeam.routes.js"
import { requireAdm, requireAuth } from "../src/middleware/requireAuth.js"

const accountId = "507f1f77bcf86cd799439011"
const executionId = "507f1f77bcf86cd799439012"
const conversationId = "507f1f77bcf86cd799439013"

test("AI Studio execution filters combine identifiers, model, capability, status, period, and escaped search", () => {
  const filter: any = buildAdminAiTeamExecutionFilter({
    accountId, executionId, conversationId, traceId: "trace-safe-123", model: "gpt-6.1-sol",
    capability: "recommend_brands", agentId: "pitch-writer", status: "partial", window: "24h", search: "brand.*",
  } as any)

  assert.ok(filter._id instanceof mongoose.Types.ObjectId)
  assert.equal(String(filter._id), executionId)
  assert.equal(String(filter.userId), accountId)
  assert.equal(String(filter.conversationId), conversationId)
  assert.equal(filter.traceId, "trace-safe-123")
  assert.equal(filter.status, "partial")
  assert.ok(filter.createdAt.$gte instanceof Date)
  assert.deepEqual(filter.steps.$elemMatch.toolName, "recommend_brands")
  assert.ok(filter.steps.$elemMatch.agentId.$in.includes("pitch-writer"))
  assert.ok(filter.$and.some((term: any) => term.$or?.some((entry: any) => entry["modelCalls.model"] === "gpt-6.1-sol")))
  const search = filter.$and.find((term: any) => term.$or?.some((entry: any) => entry.requestSummary))
  assert.ok(search.$or[0].requestSummary instanceof RegExp)
  assert.equal(search.$or[0].requestSummary.test("brand.*"), true)
  assert.equal(search.$or[0].requestSummary.test("brandXYZ"), false, "search syntax is treated as literal text")
  assert.ok(filter.$nor, "the existing empty categorization poll exclusion remains in place")
})

test("AI Studio malformed account filter returns no rows instead of silently broadening the query", () => {
  const filter: any = buildAdminAiTeamExecutionFilter({ accountId: "not-an-object-id" } as any)
  assert.deepEqual(filter.userId, { $in: [] })
  assert.ok(filter.$nor)
  assert.ok(AiTeamExecution.schema.path("userId"), "account scoping uses the execution owner field")
})

test("AI Studio execution, usage, catalog, and knowledge endpoints stay behind admin authentication", () => {
  const protectedPaths = ["/admin/catalog", "/admin/knowledge", "/admin/executions", "/admin/executions/:id", "/admin/usage"]
  for (const path of protectedPaths) {
    const layer: any = (aiTeamRoutes as any).stack.find((item: any) => item.route?.path === path && item.route?.methods?.get)
    assert.ok(layer, `${path} route exists`)
    assert.ok(layer.route.stack.some((handler: any) => handler.handle === requireAuth), `${path} requires authentication`)
    assert.ok(layer.route.stack.some((handler: any) => handler.handle === requireAdm), `${path} requires administrator role`)
  }
})

test("chat execution feedback is authenticated and has a separate rate limit from chat writes", () => {
  const layer: any = (aiTeamRoutes as any).stack.find((item: any) => item.route?.path === "/manager/executions/:executionId/feedback" && item.route?.methods?.put)
  assert.ok(layer, "feedback route exists")
  assert.ok(layer.route.stack.some((handler: any) => handler.handle === requireAuth), "feedback remains authenticated")
  assert.ok(layer.route.stack.some((handler: any) => handler.handle === managerFeedbackLimiter), "feedback has its own limiter")
  assert.ok(layer.route.stack.every((handler: any) => handler.handle !== managerWriteLimiter), "chat-write limiter is not shared with feedback")
})

test("AI Studio model usage serializer preserves effective model, reasoning, cache, and unknown-cost state", () => {
  const rows = serializeAiStudioModelUsage([
    { _id: { model: "gpt-6.1-sol", reasoningEffort: "medium" }, calls: 3, inputTokens: 300, outputTokens: 30, cachedInputTokens: 80, cacheWriteTokens: 10, knownCostCalls: 3, estimatedCostUsd: 0.004 },
    { _id: { model: "gpt-6-luna", reasoningEffort: null }, calls: 1, inputTokens: 50, outputTokens: 5, cachedInputTokens: 0, cacheWriteTokens: 0, knownCostCalls: 0, estimatedCostUsd: 0 },
  ])
  assert.deepEqual(rows, [
    { _id: "gpt-6.1-sol", reasoningEffort: "medium", calls: 3, inputTokens: 300, outputTokens: 30, cachedInputTokens: 80, cacheWriteTokens: 10, credits: 0, estimatedCostUsd: 0.004 },
    { _id: "gpt-6-luna", reasoningEffort: null, calls: 1, inputTokens: 50, outputTokens: 5, cachedInputTokens: 0, cacheWriteTokens: 0, credits: 0, estimatedCostUsd: null },
  ])
})

test("AI Studio admin outcome summaries do not expose generated message or email content", () => {
  const privateDraft = "Subject: personal pitch\n\nFull email body contains private details."
  const summary = safeAdminExecutionOutcomeSummary("succeeded", null)
  assert.equal(summary.includes(privateDraft), false)
  assert.match(safeAdminExecutionOutcomeSummary("partial"), /persisted receipts/)
  assert.match(safeAdminExecutionOutcomeSummary("succeeded", "awaiting_confirmation"), /final confirmation/)
})
