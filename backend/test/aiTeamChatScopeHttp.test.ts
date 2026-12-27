import assert from "node:assert/strict"
import { test } from "node:test"
import express from "express"
import mongoose from "mongoose"
import { sendCreatorManagerMessage } from "../src/controllers/aiTeam.controller.js"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import { Conversation } from "../src/models/conversation.js"
import { User } from "../src/models/user.js"

const userId = "507f1f77bcf86cd799439011"
const chatId = "507f1f77bcf86cd799439012"
const inboxId = "507f1f77bcf86cd799439013"
const selectorId = "507f1f77bcf86cd799439014"

test("HTTP chat controller rejects inbox operations outside focused Collab scope before dispatch", async () => {
  const originals = {
    platformControlFindOneAndUpdate: AiTeamPlatformControl.findOneAndUpdate,
    userFindById: User.findById,
    aiConversationFindOne: AiTeamConversation.findOne,
    inboxFindOne: Conversation.findOne,
    executionFindOne: AiTeamExecution.findOne,
  }
  // inbox-classifier is intentionally hidden from creator-facing chat, so an
  // operation check never reveals its narrower permissions. Use the visible
  // categorization workflow to exercise its read/categorize-only contract.
  let activeScope = "workflow:inbox-auto-categorize"
  let checkedChatOwner = false
  const app = express()
  app.use(express.json())
  app.post("/manager/conversations/:id/messages", async (req, res) => {
    ;(req as any).user = { _id: userId, role: "Creator", plan: "max" }
    await sendCreatorManagerMessage(req as any, res as any)
  })
  const server = app.listen(0, "127.0.0.1")

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve)
      server.once("error", reject)
    })
    ;(AiTeamPlatformControl as any).findOneAndUpdate = () => ({ lean: async () => ({ managerChatEnabled: true }) })
    ;(User as any).findById = () => ({
      select() { return this },
      lean: async () => ({ _id: new mongoose.Types.ObjectId(userId), role: "Creator", plan: "max" }),
    })
    ;(AiTeamConversation as any).findOne = async (filter: any) => {
      assert.equal(String(filter.userId), userId, "focused chat lookup must remain owner-scoped")
      checkedChatOwner = true
      return { _id: new mongoose.Types.ObjectId(chatId), userId: new mongoose.Types.ObjectId(userId), collabId: activeScope, messages: [] }
    }
    ;(Conversation as any).findOne = () => { throw new Error("out-of-scope request must not load an inbox thread") }
    ;(AiTeamExecution as any).findOne = () => { throw new Error("out-of-scope request must not enter replay or execution") }

    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const endpoint = `http://127.0.0.1:${address.port}/manager/conversations/${chatId}/messages`
    const cases = [
      { scope: "workflow:inbox-auto-categorize", operation: "reply" },
      { scope: "workflow:inbox-auto-categorize", operation: "archive" },
      { scope: "follow-up-operations-manager", operation: "archive" },
      { scope: "brand-intelligence-manager", operation: "read" },
      { scope: "creator-writing-manager", operation: "read" },
    ]

    for (const item of cases) {
      activeScope = item.scope
      checkedChatOwner = false
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          content: "Continue with this inbox item",
          context: {
            selectedInboxConversationId: inboxId,
            selectedInboxOperation: item.operation,
            selectorResponseSourceMessageId: selectorId,
            selectorResponseLabel: "Selected inbox conversation",
          },
        }),
      })
      assert.equal(response.status, 403, `${item.scope} must reject ${item.operation}`)
      assert.deepEqual(await response.json(), { error: "manager_chat_scope_action_forbidden" })
      assert.equal(checkedChatOwner, true)
    }
  } finally {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = originals.platformControlFindOneAndUpdate
    ;(User as any).findById = originals.userFindById
    ;(AiTeamConversation as any).findOne = originals.aiConversationFindOne
    ;(Conversation as any).findOne = originals.inboxFindOne
    ;(AiTeamExecution as any).findOne = originals.executionFindOne
    const closing = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    await closing
  }
})
