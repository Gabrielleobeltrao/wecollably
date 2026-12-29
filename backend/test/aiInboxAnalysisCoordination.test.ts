import test from "node:test"
import assert from "node:assert/strict"
import {
  acquireInboxAnalysisLease,
  buildAutoCategoryWriteFilter,
  inboxCategoryDecisionContextHash,
  inboxCategoryDecisionNeedsRefresh,
  shouldWriteInboxCategories,
} from "../src/services/aiInboxAnalysisCoordination.js"
import { resolveEnabledInboxWorkflowRoutes } from "../src/services/aiInboxWorkflowRouter.js"
import { inboxAnalysisNeedsOpenAi } from "../src/services/aiInboxEmbeddingWorker.js"

test("category decision validity follows the current category set and create permission, independent of semantic validity", () => {
  const original = inboxCategoryDecisionContextHash(["Partnerships", "Marketing"], false)
  assert.equal(original, inboxCategoryDecisionContextHash(["Marketing", "Partnerships"], false))
  assert.equal(inboxCategoryDecisionNeedsRefresh({ categoryDecisionContextHash: original }, original), false)
  assert.equal(inboxCategoryDecisionNeedsRefresh({ categoryDecisionContextHash: original }, inboxCategoryDecisionContextHash(["Partnerships"], false)), true)
  assert.equal(inboxCategoryDecisionNeedsRefresh({ categoryDecisionContextHash: original }, inboxCategoryDecisionContextHash(["Partnerships", "Marketing"], true)), true)
  assert.equal(inboxAnalysisNeedsOpenAi({ provider: "openai", replyTriage: { triageVersion: 4 } }, { requireReplyTriage: true, requiredReplyTriageVersion: 4 }), false)
})

test("Auto Categorize off blocks automation writes while explicit authorized Hub categorization remains allowed", () => {
  assert.equal(shouldWriteInboxCategories({ requestedBy: "automation", categoryWriteEnabled: true, autoCategorizeEnabled: false }), false)
  assert.equal(shouldWriteInboxCategories({ requestedBy: "chat", categoryWriteEnabled: true, autoCategorizeEnabled: false }), true)
  assert.equal(shouldWriteInboxCategories({ requestedBy: "chat", categoryWriteEnabled: false, autoCategorizeEnabled: true }), false)
})

test("manual labels are excluded from automatic updates while an AI-owned needs-review label can be refreshed", () => {
  const manual = buildAutoCategoryWriteFilter({ conversationId: "conversation", userId: "owner", currentCategoryId: "manual-category", managerAutoCategorizedCategoryId: null })
  assert.deepEqual(manual.$or, [{ categoryId: null }])
  const aiOwned = buildAutoCategoryWriteFilter({ conversationId: "conversation", userId: "owner", currentCategoryId: "ai-category", managerAutoCategorizedCategoryId: "ai-category" })
  assert.equal(aiOwned.$or.length, 2)
  assert.deepEqual(aiOwned.$or[1], { categoryId: "ai-category", managerAutoCategorizedCategoryId: "ai-category", managerAutoCategoryNeedsReview: true })
})

test("competing indexer and classifier calls share one durable analysis lease and reuse its result", async () => {
  let leaseOwner = false
  let ready = false
  let providerCalls = 0
  const run = () => acquireInboxAnalysisLease({
    claim: async () => {
      if (leaseOwner) return null
      leaseOwner = true
      return { leaseId: "one" }
    },
    read: async () => ready ? { provider: "openai" } : null,
    isReady: (row) => row?.provider === "openai",
    release: async () => { leaseOwner = false },
    pollIntervalMs: 2,
    waitTimeoutMs: 250,
  })
  const first = run().then(async (result) => {
    if (!result.claim) return result
    providerCalls += 1
    await new Promise((resolve) => setTimeout(resolve, 30))
    ready = true
    leaseOwner = false
    return result
  })
  const second = run().then((result) => {
    if (result.claim) providerCalls += 1
    return result
  })
  await Promise.all([first, second])
  assert.equal(providerCalls, 1)
})

test("indexer metadata reuses a valid embedding and does not re-open semantic analysis", () => {
  const row = {
    provider: "openai", replyTriage: { triageVersion: 4 },
    embedding: Array(1024).fill(0), embeddingModel: "voyage-4-lite", embeddingDimensions: 1024,
  }
  assert.equal(inboxAnalysisNeedsOpenAi(row, { requireReplyTriage: true, requiredReplyTriageVersion: 4 }), false)
  assert.equal(row.embedding.length, 1024)
  assert.equal(row.embeddingModel, "voyage-4-lite")
})

test("saved analysis can route to Inbox Reply, Brand Opportunity and Outreach Follow-up independently of Auto Categorize", () => {
  const settings = {
    inboxReplyWorkflowEnabled: true,
    brandOpportunityWorkflowEnabled: true,
    outreachFollowupWorkflowEnabled: true,
    autoCategorizeEnabled: false,
  }
  assert.deepEqual(resolveEnabledInboxWorkflowRoutes({ route: "simple_question" }, settings), ["inbox-reply"])
  assert.deepEqual(resolveEnabledInboxWorkflowRoutes({ route: "brand_opportunity" }, settings), ["brand-opportunity"])
  assert.deepEqual(resolveEnabledInboxWorkflowRoutes({ route: "out_of_office" }, settings), ["outreach-followup"])
  assert.deepEqual(resolveEnabledInboxWorkflowRoutes({ route: "brand_opportunity", isOutOfOffice: true }, settings), ["brand-opportunity", "outreach-followup"])
})
