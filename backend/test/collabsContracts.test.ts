import assert from "node:assert/strict"
import { test } from "node:test"
import { getRecentInboxReplyTarget, inferInboxSelectionOperation } from "../src/services/aiTeamInboxSelection.js"
import { makeAiTeamActivityHistoryEventId, parseAiTeamActivityCursor, serializeAiTeamActivityEvent } from "../src/services/aiTeamActivity.js"
import {
  aiTeamChatScopeAllowsAction,
  aiTeamChatScopeAllowsInboxOperation,
  aiTeamChatScopeAllowsPendingAction,
  isAiTeamChatScopeId,
} from "../src/services/aiTeamChatScopes.js"

test("focused Collab chats allow only their declared inbox operations and pending actions", () => {
  assert.equal(isAiTeamChatScopeId("inbox-classifier"), true)
  assert.equal(isAiTeamChatScopeId("unknown-collab"), false)
  assert.equal(aiTeamChatScopeAllowsAction("inbox-classifier", "search_inbox"), true)
  assert.equal(aiTeamChatScopeAllowsAction("inbox-classifier", "send_brand_email"), false)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("inbox-classifier", "read"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("inbox-classifier", "categorize"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("inbox-classifier", "reply"), false)
  assert.equal(aiTeamChatScopeAllowsPendingAction("inbox-classifier", { type: "inbox_action", inboxOperation: "categorize" }), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction("inbox-classifier", { type: "inbox_action", inboxOperation: "reply" }), false)

  assert.equal(aiTeamChatScopeAllowsInboxOperation("follow-up-operations-manager", "reply", "followup"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("follow-up-operations-manager", "reply", "opened_noreply"), true)
  assert.equal(aiTeamChatScopeAllowsInboxOperation("follow-up-operations-manager", "reply", "compose"), false)
  assert.equal(aiTeamChatScopeAllowsPendingAction("follow-up-operations-manager", {
    type: "inbox_action", inboxOperation: "reply", inboxDraftPurpose: "opened_noreply",
  }), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction("follow-up-operations-manager", {
    type: "inbox_action", inboxOperation: "reply", inboxDraftPurpose: "compose",
  }), false)
  assert.equal(aiTeamChatScopeAllowsPendingAction("creator-writing-manager", { type: "brand_email_batch_send" }), true)
  assert.equal(aiTeamChatScopeAllowsPendingAction("brand-intelligence-manager", { type: "brand_email_send" }), false)
})

test("Collabs activity serialization includes safe fields only", () => {
  const event = serializeAiTeamActivityEvent({
    _id: "507f1f77bcf86cd799439011",
    executionId: "507f1f77bcf86cd799439012",
    conversationId: null,
    assignmentId: null,
    sequence: 3,
    eventType: "entity_changed",
    collabId: "inbox-classifier",
    collabName: "Bia",
    collabRole: "SPECIALIST",
    stepKind: "tool",
    toolName: "assign_creator_inbox_category",
    stepStatus: "succeeded",
    executionStatus: "succeeded",
    entityType: "inbox_conversation",
    entityId: "507f1f77bcf86cd799439013",
    changeType: "categorized",
    entityLabel: "Team",
    createdAt: new Date("2026-12-15T12:00:00.000Z"),
    prompt: "private prompt",
    subject: "private email subject",
    body: "private email body",
    recipient: "private@example.com",
  }) as Record<string, unknown>

  assert.equal(event.eventType, "entity_changed")
  assert.equal(event.entityLabel, "Team")
  assert.equal(event.sequence, 3)
  assert.equal("prompt" in event, false)
  assert.equal("subject" in event, false)
  assert.equal("body" in event, false)
  assert.equal("recipient" in event, false)
})

test("Collabs activity cursors resume by monotonic account sequence and retain legacy replay IDs", () => {
  const eventId = "507f1f77bcf86cd799439011"
  assert.deepEqual(parseAiTeamActivityCursor("17"), { sequence: 17 })
  const replayId = makeAiTeamActivityHistoryEventId(17, 3, eventId)
  assert.equal(replayId, `history:17:3:${eventId}`)
  assert.deepEqual(parseAiTeamActivityCursor(replayId), { sequence: 17, replay: { highWater: 17, offset: 3 } })
  assert.deepEqual(parseAiTeamActivityCursor(`history:17:${eventId}`), { sequence: 17, replay: { highWater: 17, offset: -1 } })
  assert.equal(parseAiTeamActivityCursor("old-object-id-without-sequence"), null)
  assert.equal(parseAiTeamActivityCursor("-1"), null)
  assert.equal(parseAiTeamActivityCursor(`history:invalid:0:${eventId}`), null)
})

test("inbox result selectors preserve an explicit reply intent, including common typos", () => {
  assert.equal(inferInboxSelectionOperation("hi can you awnser the last email?"), "reply")
  assert.equal(inferInboxSelectionOperation("responda essa mensagem"), "reply")
  assert.equal(inferInboxSelectionOperation("open the latest conversation"), "read")
})

test("a short reply follow-up reuses only the fresh, most recent inbox preview", () => {
  const now = Date.parse("2026-12-15T12:00:00.000Z")
  const threadId = "507f1f77bcf86cd799439011"
  const preview = [{
    role: "assistant",
    content: "Opened the selected conversation.",
    metadata: { kind: "inbox_thread_preview", conversationId: threadId },
    createdAt: new Date(now - 30_000),
  }]

  assert.deepEqual(getRecentInboxReplyTarget(preview, "can you answer?", now), { conversationId: threadId })
  assert.deepEqual(getRecentInboxReplyTarget(preview, "pode responder?", now), { conversationId: threadId })
  assert.equal(getRecentInboxReplyTarget(preview, "what is my plan?", now), null)
  assert.equal(getRecentInboxReplyTarget([{ ...preview[0], createdAt: new Date(now - 21 * 60_000) }], "can you answer?", now), null)
  assert.equal(getRecentInboxReplyTarget([{ ...preview[0], role: "user" }], "can you answer?", now), null)
})
