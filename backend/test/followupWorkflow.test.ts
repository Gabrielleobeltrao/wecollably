import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { afterEach, beforeEach, test } from "node:test"
import mongoose from "mongoose"
import { Message } from "../src/models/message.js"
import { Conversation } from "../src/models/conversation.js"
import { EmailQuotaAddon } from "../src/models/emailQuotaAddon.js"
import { MarketingSend } from "../src/models/marketing.js"
import { User } from "../src/models/user.js"
import { TalentRelationship } from "../src/models/talentRelationship.js"
import { recordAcceptedFollowupUsage } from "../src/services/followupSendAccounting.js"
import { assertQueuedEmailWithinQuota, getEmailLimitForUser } from "../src/services/emailQuotaUsage.js"
import { finishAcceptedRegularFollowup, isFollowupSendEligible, recordFollowupSendFailure, sendFollowupProviderAttempt } from "../src/scheduler/followupSender.js"
import { resendEventsWebhook } from "../src/controllers/resendEvents.controller.js"

const originalStartSession = mongoose.startSession
const originalMessageFindOne = Message.findOne
const originalMessageUpdateOne = Message.updateOne
const originalMessageCountDocuments = Message.countDocuments
const originalConversationFindOne = Conversation.findOne
const originalConversationUpdateOne = Conversation.updateOne
const originalEmailAddonFindOneAndUpdate = EmailQuotaAddon.findOneAndUpdate
const originalUserFindById = User.findById
const originalUserUpdateOne = User.updateOne
const originalMarketingSendFindOne = MarketingSend.findOne
const originalTalentRelationshipAggregate = TalentRelationship.aggregate
const originalWebhookSecret = process.env.RESEND_WEBHOOK_SECRET
const originalResendApiKey = process.env.RESEND_API_KEY

afterEach(() => {
  mongoose.startSession = originalStartSession
  Message.findOne = originalMessageFindOne
  Message.updateOne = originalMessageUpdateOne
  Message.countDocuments = originalMessageCountDocuments
  Conversation.findOne = originalConversationFindOne
  Conversation.updateOne = originalConversationUpdateOne
  EmailQuotaAddon.findOneAndUpdate = originalEmailAddonFindOneAndUpdate
  User.findById = originalUserFindById
  User.updateOne = originalUserUpdateOne
  MarketingSend.findOne = originalMarketingSendFindOne
  TalentRelationship.aggregate = originalTalentRelationshipAggregate
  if (originalWebhookSecret === undefined) delete process.env.RESEND_WEBHOOK_SECRET
  else process.env.RESEND_WEBHOOK_SECRET = originalWebhookSecret
  if (originalResendApiKey === undefined) delete process.env.RESEND_API_KEY
  else process.env.RESEND_API_KEY = originalResendApiKey
})

beforeEach(() => {
  // The follow-up suite's creator fixtures are not Talent assignments. Avoid
  // allowing async usage-alert side work to depend on an external MongoDB.
  TalentRelationship.aggregate = (async () => []) as typeof TalentRelationship.aggregate
})

test("regular follow-up final guard blocks reply, pause, and plan downgrade", () => {
  const user = { _id: "creator-1", plan: "plus", followupSettings: { enabled: true } }
  const conversation = {
    status: "open",
    deletedAt: null,
    repliedAt: null,
    nextFollowupAt: new Date(),
    followupIndex: 0,
  }
  const input = { conversation, user, mode: "regular" as const, maxCount: 2 }

  assert.equal(isFollowupSendEligible(input), true)
  assert.equal(isFollowupSendEligible({ ...input, conversation: { ...conversation, status: "replied" } }), false)
  assert.equal(isFollowupSendEligible({ ...input, conversation: { ...conversation, nextFollowupAt: null } }), false)
  assert.equal(isFollowupSendEligible({ ...input, user: { ...user, followupSettings: { enabled: false } } }), false)
  assert.equal(isFollowupSendEligible({ ...input, user: { ...user, plan: "free" } }), false)
})

test("opened-no-reply requires the same actionable-open trigger and current plan", () => {
  const user = { _id: "creator-1", plan: "plus" }
  const conversation = {
    status: "open",
    deletedAt: null,
    repliedAt: null,
    openedNoreplyEnabled: true,
    onrSent: false,
    nextOnrFollowupAt: new Date(),
    onrTriggerMessageId: "trigger-1",
  }
  const input = { conversation, user, mode: "opened_no_reply" as const, triggerMessageId: "trigger-1" }

  assert.equal(isFollowupSendEligible(input), true)
  assert.equal(isFollowupSendEligible({ ...input, triggerMessageId: "other-trigger" }), false)
  assert.equal(isFollowupSendEligible({ ...input, conversation: { ...conversation, repliedAt: new Date() } }), false)
  assert.equal(isFollowupSendEligible({ ...input, user: { ...user, plan: "free" } }), false)
})

test("provider timeout after acceptance retries the stored follow-up with the same idempotency key", async () => {
  const messageId = new mongoose.Types.ObjectId()
  const conversationId = new mongoose.Types.ObjectId()
  const message: any = {
    _id: messageId,
    status: "queued",
    providerIdempotencyKey: `followup/${conversationId}/1`,
    providerIdempotencyStartedAt: null,
    providerLastAttemptAt: null,
    html: "<p>Saved exact follow-up copy</p>",
    toAddress: "brand@example.com",
  }
  const conversation: any = { _id: conversationId, nextFollowupAt: new Date(), status: "open" }
  const writes: Array<{ filter: any; update: any }> = []
  const providerAccepted = new Map<string, { providerMsgId: string; messageId: string }>()
  const attempts: Array<{ key: string; html: string; to: string }> = []
  let acceptedCount = 0
  let attemptCount = 0
  let acceptedHandlerCount = 0

  Message.updateOne = (async (filter: any, update: any) => {
    const statusCondition = filter.status
    const statusMatches = statusCondition == null
      || statusCondition === message.status
      || (Array.isArray(statusCondition.$in) && statusCondition.$in.includes(message.status))
    const idempotencyMarkerMatches = filter.providerIdempotencyStartedAt !== null || message.providerIdempotencyStartedAt == null
    if (String(filter._id) !== String(messageId) || !statusMatches || !idempotencyMarkerMatches) {
      return { matchedCount: 0, modifiedCount: 0 } as any
    }
    writes.push({ filter, update })
    Object.assign(message, update.$set || {})
    return { matchedCount: 1, modifiedCount: 1 } as any
  }) as typeof Message.updateOne
  Conversation.updateOne = (async (_filter: any, update: any) => {
    Object.assign(conversation, update.$set || {})
    return { matchedCount: 1, modifiedCount: 1 } as any
  }) as typeof Conversation.updateOne

  const runAttempt = () => sendFollowupProviderAttempt({
    assertQuota: async () => undefined,
    revalidate: async () => true,
    markProviderAttemptStarted: async () => {
      const attemptAt = new Date()
      await Message.updateOne({ _id: messageId, status: "queued", providerIdempotencyStartedAt: null }, { $set: { providerIdempotencyStartedAt: attemptAt } })
      await Message.updateOne({ _id: messageId, status: "queued" }, { $set: { providerLastAttemptAt: attemptAt } })
    },
    send: async () => {
      attemptCount += 1
      const input = { key: message.providerIdempotencyKey, html: message.html, to: message.toAddress }
      attempts.push(input)
      let accepted = providerAccepted.get(input.key)
      if (!accepted) {
        accepted = { providerMsgId: "provider-accepted-once", messageId: "<accepted@example.test>" }
        providerAccepted.set(input.key, accepted)
        acceptedCount += 1
      }
      if (attemptCount === 1) throw new Error("connection timed out after provider acceptance")
      return accepted
    },
    persistAccepted: async (result) => {
      const sentTransition = await Message.updateOne({ _id: messageId, status: "queued" }, { $set: { status: "sent", providerMsgId: result.providerMsgId, messageId: result.messageId } })
      return sentTransition
    },
    onAccepted: async () => { acceptedHandlerCount += 1 },
    onFailure: (error, requestStarted) => recordFollowupSendFailure({ error, message, conversationId, nextAtField: "nextFollowupAt", requestStarted }),
  })

  assert.equal(await runAttempt(), "failed")
  assert.equal(message.status, "queued")
  assert.ok(message.providerIdempotencyStartedAt instanceof Date)
  assert.match(String(message.error), /delivery_status_uncertain/)
  assert.ok(conversation.nextFollowupAt instanceof Date)

  assert.equal(await runAttempt(), "accepted")
  assert.equal(message.status, "sent")
  assert.equal(message.providerMsgId, "provider-accepted-once")
  assert.equal(providerAccepted.size, 1)
  assert.equal(acceptedCount, 1)
  assert.equal(acceptedHandlerCount, 1)
  assert.equal(writes.filter(({ update }) => update.$set?.providerIdempotencyStartedAt).length, 1)
  assert.deepEqual(attempts[1], attempts[0])
})

test("accepted in-flight follow-up clears its next step after reply, pause, or downgrade", async () => {
  const scenarios = [
    { name: "reply", reason: "replied_by_brand", update: (state: any) => { state.conversation.status = "replied"; state.conversation.repliedAt = new Date() } },
    { name: "pause", reason: "disabled_by_user", update: (state: any) => { state.user.followupSettings.enabled = false } },
    { name: "downgrade", reason: "plan_feature_unavailable", update: (state: any) => { state.user.plan = "free" } },
  ]

  for (const scenario of scenarios) {
    const conversationId = new mongoose.Types.ObjectId()
    const userId = new mongoose.Types.ObjectId()
    const state: any = {
      conversation: { _id: conversationId, userId, status: "open", deletedAt: null, repliedAt: null, nextFollowupAt: new Date(), followupIndex: 0 },
      user: { _id: userId, plan: "plus", followupSettings: { enabled: true } },
    }
    let savedUpdate: any = null

    Conversation.findOne = (() => ({ lean: async () => state.conversation }) as any) as typeof Conversation.findOne
    Conversation.updateOne = (async (_filter: any, update: any) => {
      savedUpdate = update.$set
      Object.assign(state.conversation, update.$set || {})
      return { matchedCount: 1, modifiedCount: 1 } as any
    }) as typeof Conversation.updateOne
    User.findById = (() => ({ lean: async () => state.user }) as any) as typeof User.findById

    const result = await sendFollowupProviderAttempt({
      assertQuota: async () => undefined,
      revalidate: async () => true,
      markProviderAttemptStarted: async () => undefined,
      send: async () => {
        scenario.update(state)
        return { providerMsgId: `accepted-${scenario.name}`, messageId: null }
      },
      persistAccepted: async () => ({ modifiedCount: 1 }),
      onAccepted: async () => {
        await finishAcceptedRegularFollowup({ conversationId, userId, nextIndex: 1, maxCount: 3, delayDays: 5 })
      },
      onFailure: async () => assert.fail("the accepted provider request should not enter failure handling"),
    })

    assert.equal(result, "accepted")
    assert.equal(savedUpdate.followupIndex, 1)
    assert.equal(savedUpdate.nextFollowupAt, null)
    assert.equal(savedUpdate.stopReason, scenario.reason)
  }
})

test("accepted follow-up usage is counted once when worker and webhook race", async () => {
  const messageId = new mongoose.Types.ObjectId()
  const userId = new mongoose.Types.ObjectId()
  const message = {
    _id: messageId,
    userId,
    provider: "resend",
    providerIdempotencyKey: "followup/conversation/1",
    isFollowup: true,
    followupIndex: 1,
    status: "sent",
  }
  const user = { _id: userId, plan: "free" }
  let usageMarkerAvailable = true
  let emailCount = 0
  let followupCount = 0

  mongoose.startSession = (async () => ({
    withTransaction: async (callback: () => Promise<void>) => callback(),
    endSession: async () => undefined,
  } as any)) as typeof mongoose.startSession

  Message.findOne = (() => ({
    session: () => ({ lean: async () => usageMarkerAvailable ? message : null }),
  } as any)) as typeof Message.findOne

  Message.updateOne = (async (_filter: any, _update: any) => {
    if (!usageMarkerAvailable) return { modifiedCount: 0 } as any
    usageMarkerAvailable = false
    return { modifiedCount: 1 } as any
  }) as typeof Message.updateOne

  User.findById = (() => ({
    session: () => ({ lean: async () => user }),
  } as any)) as typeof User.findById

  User.updateOne = (async (_filter: any, update: any) => {
    emailCount += Number(update.$inc.totalEmailsSent || 0)
    followupCount += Number(update.$inc.totalFollowupEmailsSent || 0)
    return { modifiedCount: 1 } as any
  }) as typeof User.updateOne

  const notify = async () => undefined
  const outcomes = await Promise.all([
    recordAcceptedFollowupUsage(messageId, notify),
    recordAcceptedFollowupUsage(messageId, notify),
  ])

  assert.equal(outcomes.filter(Boolean).length, 1)
  assert.equal(emailCount, 1)
  assert.equal(followupCount, 1)
})

test("aborted transaction retry does not emit a usage alert without a committed count", async () => {
  const messageId = new mongoose.Types.ObjectId()
  const userId = new mongoose.Types.ObjectId()
  const message = {
    _id: messageId,
    userId,
    provider: "resend",
    providerIdempotencyKey: "followup/conversation/1",
    isFollowup: true,
    followupIndex: 1,
    status: "sent",
  }
  const user = { _id: userId, plan: "free" }
  let usageMarkerAvailable = true
  let emailCount = 0
  let usageAlerts = 0

  mongoose.startSession = (async () => ({
    withTransaction: async (callback: () => Promise<void>) => {
      await callback()
      // Simulate a write conflict: the first attempt is rolled back while a
      // competing transaction commits the idempotency marker.
      usageMarkerAvailable = false
      emailCount = 0
      await callback()
    },
    endSession: async () => undefined,
  } as any)) as typeof mongoose.startSession

  Message.findOne = (() => ({
    session: () => ({ lean: async () => usageMarkerAvailable ? message : null }),
  } as any)) as typeof Message.findOne

  Message.updateOne = (async () => {
    if (!usageMarkerAvailable) return { modifiedCount: 0 } as any
    usageMarkerAvailable = false
    return { modifiedCount: 1 } as any
  }) as typeof Message.updateOne

  User.findById = (() => ({
    session: () => ({ lean: async () => user }),
  } as any)) as typeof User.findById

  User.updateOne = (async (_filter: any, update: any) => {
    emailCount += Number(update.$inc.totalEmailsSent || 0)
    return { modifiedCount: 1 } as any
  }) as typeof User.updateOne

  const counted = await recordAcceptedFollowupUsage(messageId, async () => { usageAlerts += 1 })

  assert.equal(counted, false)
  assert.equal(emailCount, 0)
  assert.equal(usageAlerts, 0)
})

test("signed Resend email.sent reconciles a saved follow-up by messageId tag", async () => {
  const secret = `whsec_${Buffer.from("collabs-test-webhook-secret").toString("base64")}`
  const webhookId = "msg_test_collabs_reconcile"
  const timestamp = String(Math.floor(Date.now() / 1000))
  const messageId = new mongoose.Types.ObjectId()
  const message = {
    _id: messageId,
    status: "queued",
    userId: new mongoose.Types.ObjectId(),
    conversationId: new mongoose.Types.ObjectId(),
    toAddress: "brand@example.com",
    provider: "resend",
    providerMsgId: null,
    providerIdempotencyKey: "followup/conversation/1",
    isFollowup: true,
    followupIndex: 1,
  }
  const event = {
    type: "email.sent",
    created_at: new Date().toISOString(),
    data: {
      email_id: "re_accepted_after_timeout",
      message_id: "<smtp-id@example.com>",
      to: ["brand@example.com"],
      tags: { messageId: String(messageId), kind: "followup" },
    },
  }
  const payload = JSON.stringify(event)
  const secretBytes = Buffer.from(secret.slice("whsec_".length), "base64")
  const signature = `v1,${createHmac("sha256", secretBytes).update(`${webhookId}.${timestamp}.${payload}`).digest("base64")}`
  let lookupCount = 0
  let write: { filter: any; update: any } | null = null
  let usageMarkerWrites = 0
  let usageCounterWrites = 0

  mongoose.startSession = (async () => ({
    withTransaction: async (callback: () => Promise<void>) => callback(),
    endSession: async () => undefined,
  } as any)) as typeof mongoose.startSession

  process.env.RESEND_WEBHOOK_SECRET = secret
  process.env.RESEND_API_KEY = "re_test_local_only"
  Message.findOne = ((filter: any) => {
    lookupCount += 1
    const result = lookupCount === 1 ? null : message
    return {
      select: () => ({ lean: async () => result }),
      session: () => ({ lean: async () => message }),
    } as any
  }) as typeof Message.findOne
  MarketingSend.findOne = (() => ({ select: () => ({ lean: async () => null }) } as any)) as typeof MarketingSend.findOne
  Message.updateOne = (async (filter: any, update: any) => {
    if (update.$set?.providerUsageCountedAt) usageMarkerWrites += 1
    else write = { filter, update }
    return { matchedCount: 1, modifiedCount: 1 } as any
  }) as typeof Message.updateOne
  const testUser = { _id: message.userId, plan: "max" }
  User.findById = (() => ({
    session: () => ({ lean: async () => testUser }),
    select: () => ({ lean: async () => testUser }),
  } as any)) as typeof User.findById
  User.updateOne = (async () => { usageCounterWrites += 1; return { modifiedCount: 1 } as any }) as typeof User.updateOne
  Message.countDocuments = (async () => 0) as typeof Message.countDocuments

  const req = {
    rawBody: payload,
    header: (name: string) => ({
      "svix-id": webhookId,
      "svix-timestamp": timestamp,
      "svix-signature": signature,
    }[name.toLowerCase()]),
  } as any
  const res = {
    statusCode: 200,
    status(code: number) { this.statusCode = code; return this },
    json(body: any) { return { statusCode: this.statusCode, body } },
  } as any

  const response = await resendEventsWebhook(req, res)

  assert.deepEqual(response, { statusCode: 200, body: { ok: true } })
  assert.equal(lookupCount, 3)
  assert.ok(write)
  assert.deepEqual(write.filter.status.$in, ["queued", "uncertain"])
  assert.equal(write.update.$set.providerMsgId, "re_accepted_after_timeout")
  assert.equal(write.update.$set.messageId, "<smtp-id@example.com>")
  assert.equal(write.update.$set.status, "sent")
  assert.equal(usageMarkerWrites, 1)
  assert.equal(usageCounterWrites, 1)
})

test("monthly email allowance is used before an add-on reservation", async () => {
  const userId = new mongoose.Types.ObjectId()
  const messageId = new mongoose.Types.ObjectId()
  const user = { _id: userId, plan: "free" }
  const limit = getEmailLimitForUser(user)
  let addonReservations = 0
  let messageAllocation: any = null

  // This quota test covers a regular creator account. Keep it independent of
  // a live Mongo connection and make the Talent exemption explicitly absent.
  TalentRelationship.aggregate = (async () => []) as typeof TalentRelationship.aggregate

  Message.countDocuments = (async () => limit) as typeof Message.countDocuments
  await assertQueuedEmailWithinQuota(messageId, userId, user)
  assert.equal(addonReservations, 0)

  Message.countDocuments = (async () => limit + 1) as typeof Message.countDocuments
  Message.findOne = (() => ({
    select: () => ({ lean: async () => ({ status: "queued", emailQuotaAddonLotId: null, emailQuotaAddonReleasedAt: null }) }),
  } as any)) as typeof Message.findOne
  EmailQuotaAddon.findOneAndUpdate = (() => {
    addonReservations += 1
    return { select: () => ({ lean: async () => ({ _id: new mongoose.Types.ObjectId() }) }) } as any
  }) as typeof EmailQuotaAddon.findOneAndUpdate
  Message.updateOne = (async (_filter: any, update: any) => {
    messageAllocation = update.$set.emailQuotaAddonLotId
    return { modifiedCount: 1 } as any
  }) as typeof Message.updateOne

  await assertQueuedEmailWithinQuota(messageId, userId, user)
  assert.equal(addonReservations, 1)
  assert.ok(messageAllocation)
})
