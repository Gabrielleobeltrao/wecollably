import assert from "node:assert/strict"
import test from "node:test"
import { isActiveMaxCreatorPlan, isActiveMaxInboxPlan } from "../src/services/creatorPlanEntitlement.js"

const now = Date.parse("2026-12-15T12:00:00.000Z")

test("Max inbox entitlement respects plan expiry and Creator workspace roles", () => {
  assert.equal(isActiveMaxInboxPlan({ plan: "max" }, now), true)
  assert.equal(isActiveMaxCreatorPlan({ role: "Creator", plan: "max" }, now), true)
  assert.equal(isActiveMaxCreatorPlan({ role: "Adm", plan: "max" }, now), true)
  assert.equal(isActiveMaxCreatorPlan({ role: "Business", plan: "max" }, now), false)
  assert.equal(isActiveMaxInboxPlan({ plan: "max", planExpiresAt: "2026-12-15T11:59:59.000Z" }, now), false)
  assert.equal(isActiveMaxInboxPlan({ plan: "plus" }, now), false)
})

test("Max entitlement respects Stripe cancellation but honors an active paid period or admin grant", () => {
  assert.equal(isActiveMaxInboxPlan({ plan: "max", stripe: { status: "canceled" } }, now), false)
  assert.equal(isActiveMaxInboxPlan({ plan: "max", stripe: { cancelAtPeriodEnd: true, currentPeriodEnd: "2026-12-15T11:00:00.000Z" } }, now), false)
  assert.equal(isActiveMaxInboxPlan({ plan: "max", stripe: { cancelAtPeriodEnd: true, currentPeriodEnd: "2026-12-15T13:00:00.000Z" } }, now), true)
  assert.equal(isActiveMaxInboxPlan({ plan: "max", planGrantedAt: "2026-01-01", stripe: { status: "canceled" } }, now), true)
})
