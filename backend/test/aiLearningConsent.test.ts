import assert from "node:assert/strict"
import test from "node:test"
import { AiLearningExample, AiLearningFeedback } from "../src/models/aiLearning.js"
import { User } from "../src/models/user.js"
import { getCreatorAiLearningConsent, updateCreatorAiLearningConsent } from "../src/controllers/aiTeam.controller.js"
import { LEARNING_CONSENT_VERSION } from "../src/services/aiLearning.js"

const CREATOR_ID = "507f1f77bcf86cd799439021"

function consentResponse() {
  return { statusCode: 200, body: null as any, status(code: number) { this.statusCode = code; return this }, json(value: any) { this.body = value; return this } }
}

test("creator grants distinct personal and shared permissions with version and timestamps, then revokes shared use", async (t) => {
  const user: any = { _id: CREATOR_ID, role: "Creator", plan: "free", aiStudioAccess: { pitchWriterPilot: true }, aiLearningConsent: {}, async save() { this.saveCount = (this.saveCount || 0) + 1 } }
  user.select = function () { return this }; user.lean = async function () { return this }
  t.mock.method(User, "findById", () => user as any)
  const feedback: any = { active: true, history: [], async save() { this.saved = true } }
  t.mock.method(AiLearningExample, "deleteMany", (async (filter: any) => { assert.equal(String(filter.sourceCreatorId), CREATOR_ID); return { deletedCount: 1 } }) as any)
  t.mock.method(AiLearningFeedback, "find", (async (filter: any) => { assert.equal(String(filter.creatorId), CREATOR_ID); return [feedback] }) as any)

  const grant = consentResponse()
  await updateCreatorAiLearningConsent({ user: { _id: CREATOR_ID }, body: { personalizationAuthorized: true, sharedLearningAuthorized: true } } as any, grant as any)
  assert.equal(grant.statusCode, 200)
  assert.equal(grant.body.personalization.authorized, true)
  assert.equal(grant.body.sharedLearning.authorized, true)
  assert.equal(grant.body.sharedLearning.version, LEARNING_CONSENT_VERSION)
  assert.ok(grant.body.sharedLearning.grantedAt)

  const revoke = consentResponse()
  await updateCreatorAiLearningConsent({ user: { _id: CREATOR_ID }, body: { sharedLearningAuthorized: false } } as any, revoke as any)
  assert.equal(revoke.body.personalization.authorized, true, "personal permission stays separate")
  assert.equal(revoke.body.sharedLearning.authorized, false)
  assert.ok(revoke.body.sharedLearning.revokedAt)
  assert.equal(feedback.active, false)
  assert.equal(feedback.saved, true)
})

test("shared consent cannot be granted without current administrative pilot participation", async (t) => {
  const user: any = { _id: CREATOR_ID, role: "Creator", plan: "max", aiStudioAccess: { pitchWriterPilot: false }, aiLearningConsent: {}, async save() {} }
  t.mock.method(User, "findById", () => ({ select() { return this }, lean: async () => user, ...user }) as any)
  const response = consentResponse()
  await updateCreatorAiLearningConsent({ user: { _id: CREATOR_ID }, body: { sharedLearningAuthorized: true } } as any, response as any)
  assert.equal(response.statusCode, 403)
  assert.equal(response.body.error, "learning_pilot_participation_required")
})

test("consent status reports Draft access separately from both Learning permissions", async (t) => {
  t.mock.method(User, "findById", () => ({ select() { return this }, lean: async () => ({ aiStudioAccess: { pitchWriterPilot: true }, aiLearningConsent: { personalization: { authorized: false }, sharedLearning: { authorized: false } } }) }) as any)
  const response = consentResponse()
  await getCreatorAiLearningConsent({ user: { _id: CREATOR_ID } } as any, response as any)
  assert.equal(response.body.canAccessDraft, true)
  assert.equal(response.body.pilotParticipation, true)
  assert.equal(response.body.personalization.authorized, false)
  assert.equal(response.body.sharedLearning.authorized, false)
})
