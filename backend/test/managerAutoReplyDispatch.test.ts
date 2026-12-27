import assert from "node:assert/strict"
import test from "node:test"
import mongoose from "mongoose"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import { AiTeamSettings } from "../src/models/aiTeamSettings.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"
import { User } from "../src/models/user.js"
import { tryAutoReplyPublicSocial } from "../src/services/aiInboxWorkflowRouter.js"

const userId = "65a000000000000000000001"
const conversationId = "65a000000000000000000002"
const sourceMessageId = "65a000000000000000000003"

function query(value: any) {
  const result = Promise.resolve(value)
  return {
    select() { return this },
    sort() { return this },
    lean() { return result },
    then(resolve: any, reject: any) { return result.then(resolve, reject) },
  } as any
}

test("public-social auto-reply rechecks current consent before dispatch", async (t) => {
  const originalPlatformControl = AiTeamPlatformControl.findOneAndUpdate
  t.after(() => { AiTeamPlatformControl.findOneAndUpdate = originalPlatformControl })

  let settingsReads = 0
  let providerDispatches = 0
  t.mock.method(AiTeamPlatformControl, "findOneAndUpdate", () => query({ automationsEnabled: true }) as any)
  t.mock.method(AiTeamSettings, "findOne", () => {
    settingsReads += 1
    // The event was queued while enabled, but the user disabled replies before
    // delivery. The final boundary must honor this current account value.
    return query({ autoReplyPublicSocialEnabled: false, inboxReplyEnabled: true, inboxReplyWorkflowEnabled: true })
  })
  t.mock.method(Message, "findOne", (filter: any) => {
    if (String(filter?._id || "") === sourceMessageId) {
      return query({ _id: new mongoose.Types.ObjectId(sourceMessageId), text: "What is your Instagram?", html: "", attachments: [] })
    }
    return query({ _id: new mongoose.Types.ObjectId(sourceMessageId), direction: "inbound" })
  })
  t.mock.method(Conversation, "findOne", () => query({
    subject: "Social handle request", brandEmail: "hello@example.com", status: "open", deletedAt: null,
  }))
  t.mock.method(User, "findById", () => query({
    _id: new mongoose.Types.ObjectId(userId), role: "Creator", plan: "max", firstName: "Demo",
    socialAccounts: { instagram: { connected: true, handle: "demo_creator" } },
  }))
  t.mock.method(Message, "create", async () => { providerDispatches += 1; return { _id: new mongoose.Types.ObjectId() } })

  const result = await tryAutoReplyPublicSocial({
    userId,
    event: {
      userId: new mongoose.Types.ObjectId(userId),
      conversationId: new mongoose.Types.ObjectId(conversationId),
      messageId: new mongoose.Types.ObjectId(sourceMessageId),
    },
    settings: {
      autoReplyPublicSocialEnabled: true, inboxReplyEnabled: true, inboxReplyWorkflowEnabled: true,
      maxInboxDataEligibleSince: new Date(Date.now() - 60_000),
    },
    analysis: { replyTriage: {
      route: "simple_question", asksForPublicSocialHandle: true, requiresCreatorAction: false,
      confidence: 0.99, hasCollaborationProposal: false, requestsShippingAddress: false,
      hasPaymentOrCompensation: false, hasRequiredContentDeliverable: false,
      hasContractOrLegalTerms: false, hasUsageRightsOrExclusivity: false, hasDeadlineOrCommitment: false,
      requestedSocialPlatforms: ["instagram"], responseLanguage: "en",
    } },
  })

  assert.deepEqual(result, { attempted: false, sent: false, code: "auto_reply_permission_changed" })
  assert.equal(settingsReads, 1, "the latest account opt-in is checked at the delivery boundary")
  assert.equal(providerDispatches, 0, "revoked consent cannot dispatch a reply")
})
