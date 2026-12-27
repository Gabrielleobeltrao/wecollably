import assert from "node:assert/strict"
import test from "node:test"
import express from "express"
import mongoose from "mongoose"
import { decideCreatorManagerAction } from "../src/controllers/aiTeam.controller.js"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import { AiTeamSettings } from "../src/models/aiTeamSettings.js"
import { Conversation } from "../src/models/conversation.js"
import { InboxSummaryCache } from "../src/models/inboxSummary.js"
import { Message } from "../src/models/message.js"
import { User } from "../src/models/user.js"
import { ResendProvider } from "../src/services/mailer/resendProvider.js"

const userId = "507f1f77bcf86cd799439021"
const chatId = "507f1f77bcf86cd799439022"
const actionId = "507f1f77bcf86cd799439023"
const threadId = "507f1f77bcf86cd799439024"
const lastMessageId = "507f1f77bcf86cd799439025"
const outboundMessageId = "507f1f77bcf86cd799439026"

function query(value: any) {
  const result = Promise.resolve(value)
  return {
    select() { return this },
    sort() { return this },
    lean() { return result },
    then(resolve: any, reject: any) { return result.then(resolve, reject) },
  } as any
}

test("HTTP confirms and sends an approved Manager inbox reply once through a fake provider", async (t) => {
  const previousMailDomain = process.env.MAIL_FROM_DOMAIN
  const previousResendKey = process.env.RESEND_API_KEY
  process.env.MAIL_FROM_DOMAIN = "wecollably.test"
  process.env.RESEND_API_KEY = "test-only-not-a-real-key"
  t.after(() => {
    if (previousMailDomain == null) delete process.env.MAIL_FROM_DOMAIN
    else process.env.MAIL_FROM_DOMAIN = previousMailDomain
    if (previousResendKey == null) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = previousResendKey
  })

  const action: any = {
    actionId,
    type: "inbox_action",
    status: "pending",
    inboxOperation: "reply",
    inboxConversationId: threadId,
    inboxSubject: "Re: Collaboration details",
    inboxHtml: "<p>Thanks for the details.</p>",
    inboxText: "Thanks for the details.",
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
  }
  let saveCount = 0
  const chat: any = {
    _id: new mongoose.Types.ObjectId(chatId),
    userId: new mongoose.Types.ObjectId(userId),
    // General Manager conversations are unscoped; focused Inbox classifier
    // chats deliberately cannot create a reply action.
    collabId: null,
    pendingActions: [action],
    messages: [{ role: "assistant", content: "Send this reply?", metadata: { pendingAction: { actionId, status: "pending" } } }],
    async save() { saveCount += 1 },
  }
  const projectionQuery = {
    select() { return this },
    lean: async () => ({ collabId: chat.collabId, pendingActions: [{ ...action }] }),
  }
  const thread: any = {
    _id: new mongoose.Types.ObjectId(threadId),
    userId: new mongoose.Types.ObjectId(userId),
    brandEmail: "partnerships@sample-brand.example",
    replyAddress: "demo@wecollably.com",
    subject: "Collaboration details",
  }

  let chatReadCount = 0
  let claimCount = 0
  let outboundCreateCount = 0
  let outboundStatusUpdates = 0
  let threadWriteCount = 0
  let providerSendCount = 0
  let deliveredInput: any = null

  t.mock.method(AiTeamPlatformControl, "findOneAndUpdate", () => ({ lean: async () => ({ managerChatEnabled: true }) }) as any)
  t.mock.method(User, "findById", () => query({
    _id: new mongoose.Types.ObjectId(userId),
    role: "Creator",
    plan: "max",
    firstName: "Demo",
    lastName: "Creator",
    username: "demo",
  }))
  t.mock.method(AiTeamSettings, "findOneAndUpdate", () => ({ lean: async () => ({ inboxReadEnabled: true, inboxReplyEnabled: true }) }) as any)
  t.mock.method(AiTeamConversation, "findOne", (filter: any) => {
    assert.equal(String(filter.userId), userId, "Manager actions must remain owner-scoped")
    chatReadCount += 1
    return (chatReadCount - 1) % 3 === 0 ? projectionQuery : Promise.resolve(chat)
  })
  t.mock.method(AiTeamConversation, "findOneAndUpdate", async (filter: any, update: any) => {
    assert.equal(String(filter.userId), userId)
    assert.equal(update.$set["pendingActions.$[pending].status"], "processing")
    claimCount += 1
    action.status = "processing"
    return chat
  })
  t.mock.method(AiTeamConversation, "updateOne", async () => ({ matchedCount: 1 }))
  t.mock.method(Conversation, "findOne", (filter: any) => {
    assert.equal(String(filter.userId), userId)
    return filter.deletedAt === null
      ? query({ _id: new mongoose.Types.ObjectId(threadId), deletedAt: null, status: "open" })
      : Promise.resolve(thread)
  })
  t.mock.method(Conversation, "updateOne", async () => {
    threadWriteCount += 1
    return { matchedCount: 1 }
  })
  t.mock.method(Message, "aggregate", async () => [])
  // The reply handler applies a burst guard before dispatch. This fixture has
  // no recent replies, so keep the guard in the real path and return zero.
  t.mock.method(Message, "countDocuments", async () => 0)
  t.mock.method(Message, "findOne", (filter: any) => {
    assert.equal(String(filter.conversationId), threadId)
    return query({ _id: new mongoose.Types.ObjectId(lastMessageId), messageId: "<brand-message@sample-brand.example>", references: null })
  })
  t.mock.method(Message, "create", async (document: any) => {
    assert.equal(document.direction, "outbound")
    assert.equal(String(document.userId), userId)
    outboundCreateCount += 1
    return { _id: new mongoose.Types.ObjectId(outboundMessageId) }
  })
  t.mock.method(Message, "updateOne", async (_filter: any, update: any) => {
    if (update?.$set?.status === "sent") outboundStatusUpdates += 1
    return { matchedCount: 1 }
  })
  t.mock.method(InboxSummaryCache, "updateMany", async () => ({ modifiedCount: 1 }))
  t.mock.method(ResendProvider.prototype, "send", async function (input: any) {
    providerSendCount += 1
    deliveredInput = input
    return { providerMsgId: "fake-provider-message", messageId: null }
  })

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
    const address = server.address()
    assert.ok(address && typeof address !== "string")
    const url = `http://127.0.0.1:${address.port}/manager/conversations/${chatId}/actions/${actionId}`
    const confirm = () => fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "confirm" }),
    })

    const response = await confirm()
    const responseBody = await response.json()
    assert.equal(response.status, 200, JSON.stringify(responseBody))
    assert.deepEqual(responseBody, {
      ok: true,
      status: "confirmed",
      operation: "reply",
      message: "Reply sent.",
      failedCount: 0,
    })
    assert.equal(claimCount, 1, "approval atomically claims the pending action once")
    assert.equal(outboundCreateCount, 1, "the existing reply handler creates one outbound message")
    assert.equal(providerSendCount, 1, "the fake provider receives one dispatch and performs no network request")
    assert.equal(outboundStatusUpdates, 1, "the outbound record is marked sent after fake provider acceptance")
    assert.equal(threadWriteCount, 1, "the inbox thread is updated after the accepted reply")
    assert.equal(deliveredInput.to, "partnerships@sample-brand.example")
    assert.equal(deliveredInput.subject, "Re: Collaboration details")
    assert.match(deliveredInput.text, /Thanks for the details\./)
    assert.equal(action.status, "confirmed")
    assert.equal(chat.messages[0].metadata.pendingAction.status, "confirmed")
    assert.equal(saveCount, 1)

    const replay = await confirm()
    assert.equal(replay.status, 200)
    assert.deepEqual(await replay.json(), {
      ok: true,
      status: "confirmed",
      operation: "reply",
      message: "Inbox action completed.",
    })
    assert.equal(claimCount, 1, "replaying approval does not claim the action again")
    assert.equal(providerSendCount, 1, "replaying approval never sends the email twice")
    assert.equal(outboundCreateCount, 1)
  } finally {
    const closing = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    await closing
  }
})
