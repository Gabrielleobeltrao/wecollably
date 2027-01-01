import test from "node:test"
import assert from "node:assert/strict"
import { classifyPitchFeedback, learningFeedbackWeight, mergeLearningPolicy, validateLearningExampleTransition } from "../src/services/aiLearning.js"
import { AiLearningFeedback } from "../src/models/aiLearning.js"
import { saveLearningFeedback } from "../src/services/aiLearning.js"
import { AiCreatorMemory } from "../src/models/aiCreatorMemory.js"
import { getCreatorMemoryContext } from "../src/services/aiTeamCreatorMemory.js"

test("feedback weights use server policy defaults and configured overrides", () => {
  assert.equal(learningFeedbackWeight("creator", {}), 1)
  assert.equal(learningFeedbackWeight("talent_manager", {}), 3)
  assert.equal(learningFeedbackWeight("admin", {}), 5)
  assert.equal(learningFeedbackWeight("talent_manager", { professionalWeight: 4 }), 4)
})

test("technical failures and responses without a pitch are not content ratings", () => {
  assert.equal(classifyPitchFeedback({ succeededPitch: true, responseText: "draft", failed: false }), "content")
  assert.equal(classifyPitchFeedback({ succeededPitch: true, responseText: "", failed: false }), "no_pitch")
  assert.equal(classifyPitchFeedback({ succeededPitch: false, responseText: "error", failed: true }), "technical")
})

test("editing feedback updates one evaluator record and preserves its audit snapshot", async () => {
  const originalFind = AiLearningFeedback.findOne
  const record: any = { outcome: "positive", kind: "content", active: true, weight: 1, evaluatorRole: "creator", policyVersion: 1, policySnapshot: { creatorWeight: 1 }, pitchHash: "abc", metadata: { model: "m" }, history: [], save: async () => record }
  ;(AiLearningFeedback as any).findOne = async () => record
  try {
    const result: any = await saveLearningFeedback({ executionId: "e", evaluatorId: "u", outcome: "negative", policyVersion: 2, weight: 3 })
    assert.equal(result, record)
    assert.equal(record.outcome, "negative")
    assert.equal(record.history.length, 1)
    assert.equal(record.history[0].pitchHash, "abc")
    assert.equal(record.history[0].policyVersion, 1)
  } finally { (AiLearningFeedback as any).findOne = originalFind }
})

test("personal memory retrieval is filtered by creator and specialist", async () => {
  const originalFind = AiCreatorMemory.find
  let filter: any
  ;(AiCreatorMemory as any).find = (query: any) => {
    filter = query
    return { sort() { return this }, limit() { return this }, select() { return this }, lean: async () => [] }
  }
  try {
    await getCreatorMemoryContext("507f1f77bcf86cd799439011", 10, "pitch", "pitch-writer")
    assert.equal(String(filter.userId), "507f1f77bcf86cd799439011")
    assert.equal(filter.agentId, "pitch-writer")
    assert.equal(filter.enabled.$ne, false)
  } finally { (AiCreatorMemory as any).find = originalFind }
})

test("Learning policies inherit global values, support agent overrides, and keep non-Draft agents disabled", () => {
  const global = { creatorWeight: 2, professionalWeight: 4, adminWeight: 6, maxExamples: 2, maxContextTokens: 500 }
  const inherited = mergeLearningPolicy("pitch-writer", global, null)
  assert.equal(inherited.enabled, true)
  assert.equal(inherited.creatorWeight, 2)
  const overridden = mergeLearningPolicy("pitch-writer", global, { enabled: true, overrides: { professionalWeight: 7 } })
  assert.equal(overridden.professionalWeight, 7)
  assert.equal(overridden.adminWeight, 6)
  assert.equal(mergeLearningPolicy("follow-up-writer", global, { enabled: true }).enabled, false)
  assert.equal(mergeLearningPolicy("global", null, { creatorWeight: 9 }).creatorWeight, 9)
})

test("professional examples require approval before publication", () => {
  assert.equal(validateLearningExampleTransition("draft", "published"), "approval_required")
  assert.equal(validateLearningExampleTransition("draft", "approved"), "ok")
  assert.equal(validateLearningExampleTransition("approved", "published"), "ok")
  assert.equal(validateLearningExampleTransition("published", "archived"), "ok")
  assert.equal(validateLearningExampleTransition("draft", "unknown"), "invalid")
})
