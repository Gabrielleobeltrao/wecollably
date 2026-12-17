import assert from "node:assert/strict"
import test from "node:test"
import mongoose from "mongoose"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import { AiTeamSettings } from "../src/models/aiTeamSettings.js"
import { Brand } from "../src/models/brand.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"
import { User } from "../src/models/user.js"
import { replyToConversationHandler } from "../src/controllers/inbox.controller.js"

const userId = "65a000000000000000000001"
const conversationId = "65a000000000000000000002"
const sourceMessageId = "65a000000000000000000003"
const outboundMessageId = "65a000000000000000000004"

function query(value: any) {
  const result = Promise.resolve(value)
  return {
    select() { return this },
    sort() { return this },
    lean() { return result },
    then(resolve: any, reject: any) { return result.then(resolve, reject) },
  } as any
}

test("Manager auto-reply rechecks consent immediately before delivery and blocks without provider dispatch", async (t) => {
  const previousMailDomain = process.env.MAIL_FROM_DOMAIN
  process.env.MAIL_FROM_DOMAIN = "wecollably.com"
  t.after(() => {
    if (previousMailDomain == null) delete process.env.MAIL_FROM_DOMAIN
    else process.env.MAIL_FROM_DOMAIN = previousMailDomain
  })

  const sourceObjectId = new mongoose.Types.ObjectId(sourceMessageId)
  const outboundObjectId = new mongoose.Types.ObjectId(outboundMessageId)
  const conversation = {
    _id: new mongoose.Types.ObjectId(conversationId),
    userId: new mongoose.Types.ObjectId(userId),
    brandId: new mongoose.Types.ObjectId("65a000000000000000000005"),
    brandEmail: "hello@wecollably.com",
    replyAddress: "reply@wecollably.com",
    subject: "Gift offer",
    status: "open",
    deletedAt: null,
    managerPrGiftAutoReplySourceMessageId: sourceObjectId,
  }
  const user = { _id: new mongoose.Types.ObjectId(userId), role: "creator", plan: "max", firstName: "Demo", lastName: "Creator", username: "demo" }
  let settingsReads = 0
  let providerSendCount = 0
  let outboundCreateCount = 0
  let outboundFailureMarked = false

  t.mock.method(Conversation, "findOne", (filter: any) => query(conversation))
  t.mock.method(Conversation, "updateOne", async () => ({ modifiedCount: 1 }))
  t.mock.method(Message, "findOne", (filter: any) => {
    if (filter.managerAutoReplySourceMessageId) return query(null)
    if (String(filter._id || "") === sourceMessageId) return query({ _id: sourceObjectId, managerReplyTriageStatus: "processing" })
    return query({ _id: sourceObjectId, direction: "inbound", createdAt: new Date() })
  })
  t.mock.method(Message, "create", async () => {
    outboundCreateCount += 1
    return { _id: outboundObjectId }
  })
  t.mock.method(Message, "updateOne", async (_filter: any, update: any) => {
    if (update?.$set?.error?.startsWith("manager_auto_reply_policy_changed:")) outboundFailureMarked = true
    return { modifiedCount: 1 }
  })
  t.mock.method(User, "findById", () => query(user))
  t.mock.method(AiTeamSettings, "findOne", () => {
    settingsReads += 1
    return query({
      automationsEnabled: true,
      inboxReadEnabled: true,
      inboxReplyTriageEnabled: true,
      inboxReplyEnabled: settingsReads === 1,
      inboxAutoReplyGiftOnlyEnabled: true,
      inboxAutoSharePrimaryAddressEnabled: false,
    })
  })
  t.mock.method(AiTeamPlatformControl, "findOne", () => query({ automationsEnabled: true }))
  t.mock.method(Brand, "findOne", () => query({ emailList: [{ email: "hello@wecollably.com" }] }))

  let responseStatus = 200
  let responseBody: any = null
  const response = {
    status(code: number) { responseStatus = code; return this },
    json(payload: any) {
      responseBody = payload
      if (payload?.ok) providerSendCount += 1
      return this
    },
  }

  await replyToConversationHandler({
    user: { _id: userId },
    params: { id: conversationId },
    body: { html: "<p>Thanks for the gift offer.</p>", text: "Thanks for the gift offer." },
    managerAutoReplySourceMessageId: sourceMessageId,
  } as any, response as any)

  assert.equal(settingsReads, 2, "initial eligibility and final delivery boundary both read account settings")
  assert.equal(outboundCreateCount, 1, "an outbound record is reserved before the final boundary check")
  assert.equal(outboundFailureMarked, true, "the reserved outbound is marked failed when consent changed")
  assert.equal(providerSendCount, 0, "the handler must not dispatch after consent is revoked")
  assert.equal(responseStatus, 409)
  assert.deepEqual(responseBody, { error: "manager_auto_reply_policy_changed", reason: "auto_reply_disabled" })
})
