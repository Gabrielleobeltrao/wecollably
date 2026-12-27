import assert from "node:assert/strict"
import { test } from "node:test"
import express from "express"
import mongoose from "mongoose"
import { decideCreatorManagerAction } from "../src/controllers/aiTeam.controller.js"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import { AiTeamSettings } from "../src/models/aiTeamSettings.js"
import { Conversation } from "../src/models/conversation.js"
import { InboxCategory } from "../src/models/inboxCategory.js"
import { InboxSummaryCache } from "../src/models/inboxSummary.js"
import { User } from "../src/models/user.js"

const userId = "507f1f77bcf86cd799439011"
const chatId = "507f1f77bcf86cd799439012"
const actionId = "507f1f77bcf86cd799439013"
const threadId = "507f1f77bcf86cd799439014"
const categoryId = "507f1f77bcf86cd799439015"

test("HTTP confirms an allowed inbox categorization once and persists its result", async () => {
  const originals = {
    platform: AiTeamPlatformControl.findOneAndUpdate,
    user: User.findById,
    settings: AiTeamSettings.findOneAndUpdate,
    chatFind: AiTeamConversation.findOne,
    chatClaim: AiTeamConversation.findOneAndUpdate,
    chatUpdate: AiTeamConversation.updateOne,
    inboxFind: Conversation.findOne,
    inboxUpdate: Conversation.updateOne,
    categoryExists: InboxCategory.exists,
    summaryInvalidate: InboxSummaryCache.updateMany,
  }
  let chatFindCount = 0
  let claimCount = 0
  let inboxWriteCount = 0
  let saveCount = 0
  const action: any = {
    actionId,
    type: "inbox_action",
    status: "pending",
    inboxOperation: "categorize",
    inboxConversationId: threadId,
    inboxCategoryId: categoryId,
    inboxCategoryName: "Team",
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
  }
  const conversation: any = {
    _id: new mongoose.Types.ObjectId(chatId),
    userId: new mongoose.Types.ObjectId(userId),
    collabId: "inbox-classifier",
    pendingActions: [action],
    messages: [{ role: "assistant", content: "Move this conversation to Team?", metadata: { pendingAction: { actionId, status: "pending" } } }],
    async save() { saveCount += 1 },
  }
  const projectionQuery = {
    select() { return this },
    lean: async () => ({ collabId: conversation.collabId, pendingActions: [{ ...action }] }),
  }

  const app = express()
  app.use(express.json())
  app.post("/manager/conversations/:id/actions/:actionId", async (req, res) => {
    ;(req as any).user = { _id: userId, role: "Creator", plan: "max" }
    await decideCreatorManagerAction(req as any, res as any)
  })
  const server = app.listen(0, "127.0.0.1")

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve)
      server.once("error", reject)
    })
    ;(AiTeamPlatformControl as any).findOneAndUpdate = () => ({ lean: async () => ({ managerChatEnabled: true }) })
    ;(User as any).findById = () => ({ select() { return this }, lean: async () => ({ _id: new mongoose.Types.ObjectId(userId), role: "Creator", plan: "max" }) })
    ;(AiTeamSettings as any).findOneAndUpdate = () => ({ lean: async () => ({ inboxReadEnabled: true, inboxCategoryWriteEnabled: true }) })
    ;(AiTeamConversation as any).findOne = (filter: any) => {
      assert.equal(String(filter.userId), userId, "chat reads must stay scoped to the authenticated owner")
      chatFindCount += 1
      return (chatFindCount - 1) % 3 === 0 ? projectionQuery : Promise.resolve(conversation)
    }
    ;(AiTeamConversation as any).findOneAndUpdate = async (filter: any, update: any) => {
      assert.equal(String(filter.userId), userId)
      assert.equal(update.$set["pendingActions.$[pending].status"], "processing")
      claimCount += 1
      action.status = "processing"
      return conversation
    }
    ;(AiTeamConversation as any).updateOne = async (filter: any, update: any) => {
      assert.equal(String(filter.userId), userId)
      assert.equal(String(filter["activeWorkflow.pendingActionId"]), actionId)
      assert.equal(update.$set["activeWorkflow.status"], "completed")
      return { matchedCount: 1 }
    }
    ;(Conversation as any).findOne = () => ({ select() { return this }, lean: async () => ({ _id: new mongoose.Types.ObjectId(threadId), deletedAt: null, status: "open" }) })
    ;(InboxCategory as any).exists = async (filter: any) => {
      assert.equal(String(filter.userId), userId)
      assert.equal(String(filter._id), categoryId)
      return true
    }
    ;(Conversation as any).updateOne = async (filter: any, update: any) => {
      assert.equal(String(filter.userId), userId)
      assert.equal(String(update.$set.categoryId), categoryId)
      inboxWriteCount += 1
      return { matchedCount: 1 }
    }
    ;(InboxSummaryCache as any).updateMany = async () => ({ modifiedCount: 1 })

    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const response = await fetch(`http://127.0.0.1:${address.port}/manager/conversations/${chatId}/actions/${actionId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "confirm" }),
    })

    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      ok: true,
      status: "confirmed",
      operation: "categorize",
      message: "Conversation moved to Team.",
      failedCount: 0,
    })
    assert.equal(claimCount, 1, "the pending action is claimed only once")
    assert.equal(inboxWriteCount, 1, "one confirmed action performs one account-scoped inbox write")
    assert.equal(action.status, "confirmed")
    assert.equal(conversation.messages[0].metadata.pendingAction.status, "confirmed")
    assert.equal(conversation.messages[0].content, "Conversation moved to Team.")
    assert.equal(saveCount, 1, "the completed action is persisted after the atomic processing claim")

    const replay = await fetch(`http://127.0.0.1:${address.port}/manager/conversations/${chatId}/actions/${actionId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "confirm" }),
    })
    assert.equal(replay.status, 200)
    assert.deepEqual(await replay.json(), {
      ok: true,
      status: "confirmed",
      operation: "categorize",
      message: "Inbox action completed.",
    })
    assert.equal(claimCount, 1, "replaying a confirmed decision does not claim it again")
    assert.equal(inboxWriteCount, 1, "replaying a confirmed decision does not repeat its effect")
  } finally {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = originals.platform
    ;(User as any).findById = originals.user
    ;(AiTeamSettings as any).findOneAndUpdate = originals.settings
    ;(AiTeamConversation as any).findOne = originals.chatFind
    ;(AiTeamConversation as any).findOneAndUpdate = originals.chatClaim
    ;(AiTeamConversation as any).updateOne = originals.chatUpdate
    ;(Conversation as any).findOne = originals.inboxFind
    ;(Conversation as any).updateOne = originals.inboxUpdate
    ;(InboxCategory as any).exists = originals.categoryExists
    ;(InboxSummaryCache as any).updateMany = originals.summaryInvalidate
    const closing = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    await closing
  }
})
