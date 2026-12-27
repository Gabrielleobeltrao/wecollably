import assert from "node:assert/strict"
import { test } from "node:test"
import mongoose from "mongoose"
import { AiTeamActivityEvent } from "../src/models/aiTeamActivityEvent.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import { AiTeamSettings } from "../src/models/aiTeamSettings.js"
import { recordAiTeamEntityActivity, serializeAiTeamActivityEvent } from "../src/services/aiTeamActivity.js"

const userId = "507f1f77bcf86cd799439011"
const executionId = "507f1f77bcf86cd799439012"
const inboxConversationId = "507f1f77bcf86cd799439013"

test("Inbox category changes persist safe account-scoped presence events", async () => {
  const originals = {
    startSession: mongoose.startSession,
    executionFindOneAndUpdate: AiTeamExecution.findOneAndUpdate,
    settingsFindOneAndUpdate: AiTeamSettings.findOneAndUpdate,
    activityCreate: AiTeamActivityEvent.create,
  }
  const persisted: any[] = []
  let executionSequence = 0
  let accountSequence = 40
  const session = {
    withTransaction: async (callback: () => Promise<void>) => callback(),
    endSession: async () => undefined,
  }

  try {
    ;(mongoose as any).startSession = async () => session
    ;(AiTeamExecution as any).findOneAndUpdate = (filter: any, update: any) => {
      assert.equal(String(filter._id), executionId)
      assert.equal(String(filter.userId), userId)
      assert.equal(update.$inc.activitySequence, 1)
      executionSequence += 1
      return {
        select() { return this },
        lean: async () => ({ activitySequence: executionSequence, assignmentId: null, conversationId: null }),
      }
    }
    ;(AiTeamSettings as any).findOneAndUpdate = (filter: any, update: any) => {
      assert.equal(String(filter.userId), userId)
      assert.equal(update.$inc.collabsActivitySequence, 1)
      accountSequence += 1
      return { select() { return this }, lean: async () => ({ collabsActivitySequence: accountSequence }) }
    }
    ;(AiTeamActivityEvent as any).create = async (documents: any[], options: any) => {
      assert.equal(options.session, session)
      persisted.push(...documents)
    }

    await recordAiTeamEntityActivity({
      userId,
      executionId,
      collabId: "inbox-classifier",
      entityId: inboxConversationId,
      changeType: "categorized",
      entityLabel: "  Team\n <Team>  ",
    })

    assert.equal(persisted.length, 1)
    const event = persisted[0]
    assert.equal(String(event.userId), userId)
    assert.equal(String(event.executionId), executionId)
    assert.equal(String(event.entityId), inboxConversationId)
    assert.equal(event.eventType, "entity_changed")
    assert.equal(event.entityType, "inbox_conversation")
    assert.equal(event.changeType, "categorized")
    assert.equal(event.entityLabel, "Team Team")
    assert.equal(event.collabName, "Lens", "activity uses the catalog identity for the Inbox Classifier Collab")
    assert.equal(event.streamSequence, 41)
    assert.equal(event.sequence, 1)
    assert.ok(event.expiresAt.getTime() > event.createdAt.getTime())

    const safe = serializeAiTeamActivityEvent(event) as Record<string, unknown>
    assert.equal("subject" in safe, false)
    assert.equal("body" in safe, false)
    assert.equal("recipient" in safe, false)

    await recordAiTeamEntityActivity({
      userId,
      executionId,
      collabId: "brand-intelligence-manager",
      entityId: inboxConversationId,
      changeType: "uncategorized",
    })
    assert.equal(persisted.length, 1, "unsupported Collabs cannot emit Inbox presence")
  } finally {
    ;(mongoose as any).startSession = originals.startSession
    ;(AiTeamExecution as any).findOneAndUpdate = originals.executionFindOneAndUpdate
    ;(AiTeamSettings as any).findOneAndUpdate = originals.settingsFindOneAndUpdate
    ;(AiTeamActivityEvent as any).create = originals.activityCreate
  }
})
