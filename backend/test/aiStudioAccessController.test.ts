import assert from "node:assert/strict"
import test from "node:test"
import { hasPlanFeature, User } from "../src/models/user.js"
import { AiTeamConversation } from "../src/models/aiTeamConversation.js"
import { AiTeamExecution } from "../src/models/aiTeamExecution.js"
import { AiTeamPlatformControl } from "../src/models/aiTeamPlatformControl.js"
import {
  createCreatorManagerConversation,
  deleteCreatorManagerConversation,
  getCreatorAiLearningConsent,
  getCreatorManagerConversation,
  listCreatorManagerCollabs,
  listCreatorManagerConversations,
  renameCreatorManagerConversation,
  sendCreatorManagerMessage,
} from "../src/controllers/aiTeam.controller.js"
import { canAccessCreatorCollabScope } from "../src/services/aiTeamChatScopes.js"
import { isActiveMaxInboxPlan } from "../src/services/creatorPlanEntitlement.js"
import { precheckAiCredits } from "../src/services/aiCredits.js"
import { getQuotaPeriodKey } from "../src/lib/quotaPeriod.js"

const USER_ID = "507f1f77bcf86cd799439011"
const CONVERSATION_ID = "507f1f77bcf86cd799439012"
const DRAFT = "specialist:pitch-writer"
const FOLLOW_UP = "specialist:follow-up-writer"

function response() {
  return { statusCode: 200, body: null as any, status(code: number) { this.statusCode = code; return this }, json(value: any) { this.body = value; return this } }
}

function copySelectedFields(user: any, projection: Record<string, unknown>) {
  return Object.fromEntries(Object.keys(projection).filter((key) => projection[key] === 1).map((key) => [key, user[key]]))
}

function mockUser(t: any, user: any, onProjection?: (projection: Record<string, unknown>) => void) {
  t.mock.method(User, "findById", (() => {
    let projection: Record<string, unknown> = {}
    return {
      select(value: Record<string, unknown>) { projection = value; onProjection?.(value); return this },
      async lean() { return copySelectedFields(user, projection) },
    }
  }) as any)
}

function mockEnabledPlatform(t: any) {
  t.mock.method(AiTeamPlatformControl, "findOneAndUpdate", (() => ({ lean: async () => null })) as any)
}

function user(plan: string, access: any = {}) {
  return { _id: USER_ID, role: "Creator", plan, stripe: { status: "active" }, aiStudioAccess: { usePlanDefaults: true, collabIds: [], pitchWriterPilot: false, ...access } }
}

test("plan defaults and custom Collab selections match the backend scope policy", () => {
  const maxDefault = user("max")
  assert.equal(isActiveMaxInboxPlan(maxDefault), true)
  assert.equal(canAccessCreatorCollabScope(maxDefault, DRAFT, true), true)
  assert.equal(canAccessCreatorCollabScope(maxDefault, FOLLOW_UP, true), true)

  const maxCustom = user("max", { usePlanDefaults: false, collabIds: ["pitch-writer"] })
  assert.equal(canAccessCreatorCollabScope(maxCustom, DRAFT, true), true)
  assert.equal(canAccessCreatorCollabScope(maxCustom, FOLLOW_UP, true), false)
  assert.equal(canAccessCreatorCollabScope(user("max", { usePlanDefaults: false, collabIds: [] }), DRAFT, true), false)
})

test("Plus, Pro, and Free pilot access remains Draft-only and still checks AI Credits", () => {
  for (const plan of ["plus", "pro", "free"]) {
    const pilot = user(plan, { pitchWriterPilot: true })
    assert.equal(canAccessCreatorCollabScope(pilot, DRAFT, false), true, `${plan} pilot gets Draft`)
    assert.equal(canAccessCreatorCollabScope(pilot, FOLLOW_UP, false), false, `${plan} pilot does not get other Collabs`)
    const creditAccount = { ...pilot, aiCreditsUsage: { schemeVersion: 2, monthKey: getQuotaPeriodKey(pilot), bonusCredits: 20, used: 0, reservedMicroUsd: 0 } }
    assert.equal(precheckAiCredits(creditAccount, { allowDraftPilot: true }).allowed, true)
    assert.equal(precheckAiCredits(creditAccount, { allowDraftPilot: false }).planRequired, !hasPlanFeature(plan, "aiWriting"))
  }
})

test("a Creator without Max or an individual grant cannot open another Collab", () => {
  const noGrant = user("free", { pitchWriterPilot: true })
  assert.equal(canAccessCreatorCollabScope(noGrant, FOLLOW_UP, false), false)
  assert.equal(canAccessCreatorCollabScope(user("free"), DRAFT, false), false)
})

test("frontend Collabs list is built from the same effective scope authorization", async (t) => {
  mockEnabledPlatform(t)
  mockUser(t, user("free", { pitchWriterPilot: true }))
  const res = response()
  await listCreatorManagerCollabs({ user: user("free", { pitchWriterPilot: true }) } as any, res as any)
  const ids = [...res.body.managers, ...res.body.specialists].map((collab: any) => collab.id)
  assert.deepEqual(ids, [DRAFT])
})

test("conversation lifecycle uses complete access fields; revocation blocks continuation", async (t) => {
  const pilot = user("free", { pitchWriterPilot: true })
  let capturedProjection: Record<string, unknown> = {}
  mockUser(t, pilot, (projection) => { capturedProjection = projection })
  mockEnabledPlatform(t)

  let stored: any = null
  t.mock.method(AiTeamConversation, "countDocuments", (async () => 0) as any)
  t.mock.method(AiTeamConversation, "create", (async (input: any) => {
    stored = { _id: CONVERSATION_ID, ...input, updatedAt: new Date("2026-12-31T00:00:00Z") }
    return stored
  }) as any)
  const created = response()
  await createCreatorManagerConversation({ user: pilot, body: { collabId: DRAFT } } as any, created as any)
  assert.equal(created.statusCode, 201)
  assert.equal(created.body.conversation.collabId, DRAFT)
  for (const required of ["plan", "stripe", "planGrantedAt", "planExpiresAt", "aiStudioAccess", "affiliateEnabled", "affiliateAccessSetByAdmin"]) {
    assert.equal(capturedProjection[required], 1, `create projection includes ${required}`)
  }

  t.mock.method(AiTeamConversation, "find", (() => ({
    sort() { return this }, limit() { return this }, lean: async () => [stored],
  })) as any)
  const listed = response()
  await listCreatorManagerConversations({ user: pilot, query: {} } as any, listed as any)
  assert.equal(listed.body.conversations[0].collabId, DRAFT)

  t.mock.method(AiTeamConversation, "findOneAndUpdate", (async (_filter: any, update: any) => {
    if (update?.$set?.unreadCount !== undefined) stored.unreadCount = update.$set.unreadCount
    if (update?.$set?.title !== undefined) stored.title = update.$set.title
    return stored
  }) as any)
  t.mock.method(AiTeamConversation, "findOne", (() => ({ select() { return this }, lean: async () => ({ collabId: stored.collabId }) })) as any)
  t.mock.method(AiTeamExecution, "find", (() => ({ lean: async () => [] })) as any)
  const opened = response()
  await getCreatorManagerConversation({ user: pilot, params: { id: CONVERSATION_ID } } as any, opened as any)
  assert.equal(opened.statusCode, 200)
  assert.equal(opened.body.conversation.collabId, DRAFT)

  const renamed = response()
  await renameCreatorManagerConversation({ user: pilot, params: { id: CONVERSATION_ID }, body: { title: "Draft conversation" } } as any, renamed as any)
  assert.equal(renamed.statusCode, 200)
  assert.equal(renamed.body.conversation.title, "Draft conversation")

  t.mock.method(AiTeamConversation, "findOneAndDelete", (async () => stored) as any)
  const deleted = response()
  await deleteCreatorManagerConversation({ user: pilot, params: { id: CONVERSATION_ID } } as any, deleted as any)
  assert.equal(deleted.body.ok, true)

  const revoked = { ...pilot, aiStudioAccess: { ...pilot.aiStudioAccess, pitchWriterPilot: false } }
  const continuation = response()
  await sendCreatorManagerMessage({ user: revoked, params: { id: CONVERSATION_ID }, body: { content: "Continue the draft" } } as any, continuation as any)
  assert.equal(continuation.statusCode, 403)
  assert.equal(continuation.body.error, "ai_max_plan_required")
})

test("an authorized Draft pilot passes the existing-conversation continuation gate without calling a provider", async (t) => {
  const pilot = user("free", { pitchWriterPilot: true })
  mockUser(t, pilot)
  mockEnabledPlatform(t)
  let conversationLookupReached = false
  t.mock.method(AiTeamConversation, "findOne", (async () => { conversationLookupReached = true; return null }) as any)
  const res = response()
  await sendCreatorManagerMessage({ user: pilot, params: { id: CONVERSATION_ID }, body: { content: "Continue the Draft conversation" } } as any, res as any)
  assert.equal(conversationLookupReached, true)
  assert.equal(res.statusCode, 404, "authorized access reached conversation lookup; no provider was invoked")
  assert.equal(res.body.error, "manager_conversation_not_found")
})

test("Max plan is retained when checking Learning consent status without a pilot grant", async (t) => {
  mockUser(t, user("max", { pitchWriterPilot: false }))
  const res = response()
  await getCreatorAiLearningConsent({ user: { _id: USER_ID } } as any, res as any)
  assert.equal(res.body.canAccessDraft, true)
})
