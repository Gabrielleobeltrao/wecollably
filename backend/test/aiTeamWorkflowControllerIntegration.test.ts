import assert from "node:assert/strict"
import { test } from "node:test"
import express from "express"
import mongoose from "mongoose"
import { sendCreatorManagerMessage } from "../src/controllers/aiTeam.controller.js"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import { AiTeamSettings } from "../src/models/aiTeamSettings.js"
import { Conversation } from "../src/models/conversation.js"
import { InboxCategory } from "../src/models/inboxCategory.js"
import { Message } from "../src/models/message.js"
import { User } from "../src/models/user.js"

const userId = "507f1f77bcf86cd799439101"
const chatId = "507f1f77bcf86cd799439102"
const inboxId = "507f1f77bcf86cd799439103"
const selectorId = "507f1f77bcf86cd799439104"
const categoryId = "507f1f77bcf86cd799439105"

test("HTTP controller → real Manager → inbox handler → persistence isolates a new task", async () => {
  const originals = {
    platform: AiTeamPlatformControl.findOneAndUpdate,
    user: User.findById,
    settings: AiTeamSettings.findOneAndUpdate,
    chat: AiTeamConversation.findOne,
    executionFind: AiTeamExecution.findOne,
    executionCreate: AiTeamExecution.create,
    inbox: Conversation.findOne,
    category: InboxCategory.findOne,
    categoryList: InboxCategory.find,
    messageFind: Message.find,
  }
  const priorAction: any = {
    actionId: "pending-prior-outreach-action",
    type: "brand_email_batch_send",
    status: "pending",
    workflowTaskId: "task_prior_outreach",
    brandSendBrandIds: ["507f1f77bcf86cd799439199"],
    brandSendTemplateId: "507f1f77bcf86cd799439198",
    brandSendContactEmails: ["private@example.com"],
    expiresAt: new Date(Date.now() + 60_000),
  }
  let conversationSaveCount = 0
  const chat: any = {
    _id: new mongoose.Types.ObjectId(chatId),
    userId: new mongoose.Types.ObjectId(userId),
    collabId: null,
    title: "Existing task",
    messages: [{
      _id: new mongoose.Types.ObjectId(selectorId),
      role: "assistant",
      content: "Choose a conversation to categorize.",
      createdAt: new Date(),
      metadata: { kind: "inbox_search", results: [{ conversationId: inboxId }] },
    }],
    pendingActions: [priorAction],
    activeWorkflow: {
      taskId: "task_prior_outreach", version: 1, status: "awaiting_input", domain: "brand_outreach",
      action: "send_brand_email", objective: "Send outreach to the selected brand",
      interactionKind: "brand_send_clarification", pendingActionId: priorAction.actionId,
      operationalState: {
        taskId: "task_prior_outreach", stage: "writing_mode", brandIds: ["507f1f77bcf86cd799439199"],
        templateId: "507f1f77bcf86cd799439198", objective: "Send outreach to the selected brand",
        writingMode: "saved_template", recipients: ["private@example.com"], recipientCount: 1,
      },
    },
    workflowTasks: [],
    async save() { conversationSaveCount += 1 },
  }
  const inboxQuery = {
    select() { return this },
    lean: async () => ({ _id: new mongoose.Types.ObjectId(inboxId), subject: "Partnership request", deletedAt: null, status: "open" }),
  }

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
    ;(User as any).findById = () => ({ select() { return this }, lean: async () => ({ _id: new mongoose.Types.ObjectId(userId), role: "Creator", plan: "max" }) })
    ;(AiTeamSettings as any).findOneAndUpdate = () => ({ lean: async () => ({
      maxInboxDataEligibleSince: new Date(Date.now() - 60_000), inboxReadEnabled: true, inboxCategoryWriteEnabled: true,
    }) })
    ;(AiTeamConversation as any).findOne = async (filter: any) => {
      assert.equal(String(filter.userId), userId)
      assert.equal(String(filter._id), chatId)
      return chat
    }
    ;(AiTeamExecution as any).findOne = () => ({ lean: async () => null })
    ;(AiTeamExecution as any).create = async (input: any) => ({
      ...input,
      userId: "test-user",
      // An intentionally non-ObjectId keeps this isolated test from starting
      // the independent activity-event transaction. The execution lifecycle
      // and its save calls still run through the real controller and Manager.
      _id: "test-execution",
      steps: [],
      async save() {},
    })
    ;(Conversation as any).findOne = () => inboxQuery
    ;(InboxCategory as any).find = () => ({ sort() { return this }, select() { return this }, lean: async () => [{ _id: new mongoose.Types.ObjectId(categoryId), name: "Partnerships", color: "#5e51a8", icon: "tag" }] })
    ;(InboxCategory as any).findOne = () => ({
      select() { return this },
      lean: async () => ({ _id: new mongoose.Types.ObjectId(categoryId), name: "Partnerships" }),
    })
    ;(Message as any).find = () => ({ sort() { return this }, limit() { return this }, select() { return this }, lean: async () => [{ direction: "inbound", subject: "Partnership request", text: "Could we discuss a collaboration?", createdAt: new Date(), attachments: [] }] })

    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const response = await fetch(`http://127.0.0.1:${address.port}/manager/conversations/${chatId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        content: "Move the selected conversation to Partnerships",
        context: {
          selectedInboxConversationId: inboxId,
          selectedInboxOperation: "categorize",
          selectedInboxCategoryName: "Partnerships",
          selectorResponseSourceMessageId: selectorId,
          selectorResponseLabel: "Partnership request",
        },
      }),
    })

    assert.equal(response.status, 200)
    const payload: any = await response.json()
    assert.equal(payload.message?.metadata?.kind, "inbox_action", JSON.stringify(payload))
    const newActionId = payload.message.metadata.pendingAction.actionId
    assert.ok(newActionId)
    assert.equal(conversationSaveCount >= 2, true, "user turn and final workflow are persisted")
    assert.equal(chat.pendingActions.length, 2)
    assert.equal(chat.pendingActions.find((action: any) => action.actionId === priorAction.actionId).status, "pending")
    const newAction = chat.pendingActions.find((action: any) => action.actionId === newActionId)
    assert.ok(newAction)
    assert.notEqual(newAction.workflowTaskId, priorAction.workflowTaskId)
    assert.equal(chat.activeWorkflow.domain, "inbox")
    assert.deepEqual(chat.activeWorkflow.operationalState.brandIds, [])
    assert.equal(chat.activeWorkflow.operationalState.templateId, null)
    assert.deepEqual(chat.activeWorkflow.operationalState.recipients, [])
  } finally {
    ;(AiTeamPlatformControl as any).findOneAndUpdate = originals.platform
    ;(User as any).findById = originals.user
    ;(AiTeamSettings as any).findOneAndUpdate = originals.settings
    ;(AiTeamConversation as any).findOne = originals.chat
    ;(AiTeamExecution as any).findOne = originals.executionFind
    ;(AiTeamExecution as any).create = originals.executionCreate
    ;(Conversation as any).findOne = originals.inbox
    ;(InboxCategory as any).findOne = originals.category
    ;(InboxCategory as any).find = originals.categoryList
    ;(Message as any).find = originals.messageFind
    const closing = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    await closing
  }
})
