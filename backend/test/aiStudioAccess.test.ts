import test from "node:test"
import assert from "node:assert/strict"
import { canAccessCreatorCollabScope, userCanAccessCreatorCollab } from "../src/services/aiTeamChatScopes.js"
import { precheckAiCredits } from "../src/services/aiCredits.js"

test("AI Studio individual Collab access defaults to plan-derived access", () => {
  assert.equal(userCanAccessCreatorCollab({}, "pitch-writer"), true)
  assert.equal(userCanAccessCreatorCollab({ aiStudioAccess: { usePlanDefaults: true, collabIds: [] } }, "pitch-writer"), true)
})

test("custom AI Studio access is isolated to explicitly selected Collabs", () => {
  const user = { aiStudioAccess: { usePlanDefaults: false, collabIds: ["pitch-writer"], pitchWriterPilot: true } }
  assert.equal(userCanAccessCreatorCollab(user, "pitch-writer"), true)
  assert.equal(userCanAccessCreatorCollab(user, "specialist:pitch-writer"), true)
  assert.equal(userCanAccessCreatorCollab(user, "specialist:follow-up-writer"), false)
  assert.equal(userCanAccessCreatorCollab(user, "creator-account-manager"), false)
  assert.equal(userCanAccessCreatorCollab(user, "follow-up-writer"), false)
})

test("revoked or empty custom access denies the Draft", () => {
  assert.equal(userCanAccessCreatorCollab({ aiStudioAccess: { usePlanDefaults: false, collabIds: [], pitchWriterPilot: false } }, "pitch-writer"), false)
})

test("Draft pilot can pass plan precheck only while selected and credits remain available", () => {
  const account = { _id: "507f1f77bcf86cd799439011", plan: "free", aiStudioAccess: { pitchWriterPilot: true }, aiCreditsUsage: { schemeVersion: 2, monthKey: "2026-12", bonusCredits: 20, used: 0, reservedMicroUsd: 0 } }
  assert.equal(precheckAiCredits(account, { allowDraftPilot: true }).planRequired, false)
  assert.equal(precheckAiCredits(account, { allowDraftPilot: false }).planRequired, true)
  assert.equal(precheckAiCredits({ ...account, aiStudioAccess: { pitchWriterPilot: false } }, { allowDraftPilot: true }).planRequired, true)
})

test("server scope policy exposes only Draft to a non-Max pilot and honors revocation", () => {
  const pilot = { aiStudioAccess: { usePlanDefaults: true, collabIds: [], pitchWriterPilot: true } }
  assert.equal(canAccessCreatorCollabScope(pilot, "specialist:pitch-writer", false), true)
  assert.equal(canAccessCreatorCollabScope(pilot, "creator-account-manager", false), false)
  assert.equal(canAccessCreatorCollabScope(pilot, "workflow:inbox-auto-categorize", false), false)
  assert.equal(canAccessCreatorCollabScope({ aiStudioAccess: { ...pilot.aiStudioAccess, pitchWriterPilot: false } }, "specialist:pitch-writer", false), false)
  assert.equal(canAccessCreatorCollabScope({}, "creator-account-manager", true), true)
})
