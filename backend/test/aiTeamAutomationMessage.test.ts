import assert from "node:assert/strict"
import test from "node:test"
import mongoose from "mongoose"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { appendAutomationMessage } from "../src/services/aiTeamManager.js"

const userId = "507f1f77bcf86cd799439031"
const executionId = new mongoose.Types.ObjectId("507f1f77bcf86cd799439032")

test("Hub conversation schema keeps durable system-thread uniqueness without restricting creator Collab chats", () => {
  const indexes = AiTeamConversation.schema.indexes()
  const systemThreadIndex = indexes.find(([keys, options]: any) =>
    keys.userId === 1 && keys.systemKey === 1 && options?.unique === true,
  )
  assert.ok(systemThreadIndex, "account-scoped automation thread key must be unique")
  assert.deepEqual((systemThreadIndex as any)[1].partialFilterExpression, { systemKey: { $type: "string" } })
  const collabIndex = indexes.find(([keys, options]: any) =>
    keys.userId === 1 && keys.collabId === 1 && options?.unique !== true,
  )
  assert.ok(collabIndex, "a creator can own multiple conversations for one Collab")
})

test("proactive Manager messages are account-scoped and deduplicated across retries", async (t) => {
  const existingThread = {
    _id: new mongoose.Types.ObjectId("507f1f77bcf86cd799439033"),
    userId: new mongoose.Types.ObjectId(userId),
    systemKey: "inbox-digest",
    messages: [{ metadata: { dedupeKey: "digest:2026-12-15" } }],
  }
  let updateCount = 0
  let duplicateLookupCount = 0

  t.mock.method(AiTeamConversation, "findOneAndUpdate", async (filter: any, update: any, options: any) => {
    updateCount += 1
    assert.equal(String(filter.userId), userId)
    assert.equal(filter.systemKey, "inbox-digest")
    assert.deepEqual(filter["messages.metadata.dedupeKey"], { $ne: "digest:2026-12-15" })
    assert.equal(update.$push.messages.metadata.dedupeKey, "digest:2026-12-15")
    assert.equal(update.$inc.unreadCount, 1)
    assert.equal(options.upsert, true)
    const duplicateKeyError: any = new Error("concurrent upsert hit the unique system-thread index")
    duplicateKeyError.code = 11000
    throw duplicateKeyError
  })
  t.mock.method(AiTeamConversation, "findOne", async (filter: any) => {
    duplicateLookupCount += 1
    assert.equal(String(filter.userId), userId)
    assert.equal(filter.systemKey, "inbox-digest")
    return existingThread
  })

  const result = await appendAutomationMessage({
    userId,
    systemKey: "inbox-digest",
    title: "Inbox digest",
    text: "You have new messages to review.",
    executionId,
    metadata: { kind: "inbox_digest" },
    dedupeKey: "digest:2026-12-15",
  })

  assert.equal(result, existingThread, "a concurrent duplicate resolves to the existing account-scoped thread")
  assert.equal(updateCount, 1, "the retry does not append another message")
  assert.equal(duplicateLookupCount, 1, "the duplicate-key recovery reads the existing thread once")
})
