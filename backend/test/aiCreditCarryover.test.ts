import test from "node:test"
import assert from "node:assert/strict"
import { Message } from "../src/models/message.js"
import { buildQuotaUsageCarryoverSet } from "../src/services/emailQuotaUsage.js"
import { getQuotaPeriodKey } from "../src/lib/quotaPeriod.js"

test("entitlement carryover ignores token-era balances and preserves current v2 use/reservations", async () => {
  const originalCount = Message.countDocuments
  ;(Message as any).countDocuments = async () => 0
  try {
    const now = Date.now()
    const oldStart = new Date(now - 20 * 24 * 60 * 60 * 1000)
    const newStart = new Date(now - 10 * 24 * 60 * 60 * 1000)
    const previousBase = { plan: "plus", stripe: { status: "active", currentPeriodStart: oldStart } }
    const nextBase = { plan: "max", stripe: { status: "active", currentPeriodStart: newStart } }
    const previousKey = getQuotaPeriodKey(previousBase)
    const legacy = await buildQuotaUsageCarryoverSet("000000000000000000000001", {
      ...previousBase,
      aiCreditsUsage: { monthKey: previousKey, schemeVersion: 1, used: 87, charged: 42 },
    }, nextBase)
    assert.equal(legacy["aiCreditsUsage.schemeVersion"], 2)
    assert.equal(legacy["aiCreditsUsage.used"], 0)
    assert.equal(legacy["aiCreditsUsage.reservedMicroUsd"], 0)

    const reservationId = "000000000000000000000002"
    const v2 = await buildQuotaUsageCarryoverSet("000000000000000000000001", {
      ...previousBase,
      aiCreditsUsage: { monthKey: previousKey, schemeVersion: 2, used: 12.75, charged: 12.75, reservedMicroUsd: 42_000, reservationIds: [reservationId], settledReservationIds: ["settled-id"], bonusCredits: 25, bonusExpiresAt: null },
    }, nextBase)
    assert.equal(v2["aiCreditsUsage.used"], 12.75)
    assert.equal(v2["aiCreditsUsage.charged"], 12.75)
    assert.equal(v2["aiCreditsUsage.reservedMicroUsd"], 42_000)
    assert.deepEqual(v2["aiCreditsUsage.reservationIds"], [reservationId])
    assert.deepEqual(v2["aiCreditsUsage.settledReservationIds"], ["settled-id"])
    assert.equal(v2["aiCreditsUsage.bonusCredits"], 25)
  } finally {
    ;(Message as any).countDocuments = originalCount
  }
})
