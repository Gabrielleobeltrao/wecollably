import test from "node:test"
import assert from "node:assert/strict"
import { PLAN_LIMITS } from "../src/models/user.js"
import { getQuotaPeriodKey } from "../src/lib/quotaPeriod.js"
import mongoose from "mongoose"
import { User } from "../src/models/user.js"
import { AiCreditEvent } from "../src/models/aiCreditEvent.js"
import { estimateAiModelCostUsd, estimateAiProviderMeteredCostUsd, AI_TARIFF_VERSION } from "../src/services/aiModelCosts.js"
import { getAiCreditsStatus, precheckAiCredits, usdToAiCredits, reserveAiCredits, reconcileAiCreditReservation, setAiCreditUsageAlertDispatcherForTests } from "../src/services/aiCredits.js"

test("plan credit allowances are central and Max is no longer unlimited", () => {
  assert.equal(PLAN_LIMITS.free.aiCredits, 0)
  assert.equal(PLAN_LIMITS.pro.aiCredits, 0)
  assert.equal(PLAN_LIMITS.plus.aiCredits, 450)
  assert.equal(PLAN_LIMITS.max.aiCredits, 900)
})

test("cost based credits are fractional and preserve a cent per credit", () => {
  assert.equal(usdToAiCredits(0.01), 1)
  assert.equal(usdToAiCredits(0.001), 0.1)
  assert.equal(usdToAiCredits(0.00005), 0.005)
  assert.equal(usdToAiCredits(0), 0)
})

test("model costs use effective model and cached input rates", () => {
  assert.equal(AI_TARIFF_VERSION, "2026-12-29.1")
  assert.equal(estimateAiModelCostUsd("gpt-6.1-sol", 1_000, 100), 0.003)
  assert.equal(estimateAiModelCostUsd("gpt-6.1-sol", 1_000, 100, { cachedInputTokens: 500 }), 0.00205)
  assert.equal(estimateAiModelCostUsd("gpt-6-luna", 1_000_000, 0), 0.1)
  assert.equal(estimateAiModelCostUsd("unlisted-model", 100, 100), null)
})

test("metered transcription and Voyage costs use central tariff estimates", () => {
  assert.equal(estimateAiProviderMeteredCostUsd("openai", "gpt-transcribe", "minute", 2), 0.009)
  assert.equal(estimateAiProviderMeteredCostUsd("voyage", "voyage-4-lite", "token", 1_000_000), 0.02)
  assert.equal(estimateAiProviderMeteredCostUsd("openai", "unknown", "minute", 1), null)
})

test("legacy token-era balance is not translated into retroactive v2 charges", () => {
  const user = { plan: "max", aiCreditsUsage: { monthKey: getQuotaPeriodKey({ plan: "max" }), used: 99, charged: 40, schemeVersion: 1 } }
  const status = getAiCreditsStatus(user)
  assert.equal(status.limit, 900)
  assert.equal(status.used, 0)
  assert.equal(status.remaining, 900)
})

test("plan permission and account suspension are independent from credit balance", () => {
  const periodKey = getQuotaPeriodKey({ plan: "max" })
  const max = { plan: "max", aiCreditsUsage: { monthKey: periodKey, schemeVersion: 2, used: 899.5 } }
  assert.equal(precheckAiCredits(max).allowed, true)
  assert.equal(precheckAiCredits({ ...max, aiCreditsUsage: { ...max.aiCreditsUsage, used: 900 } }).allowed, false)
  assert.equal(precheckAiCredits({ ...max, aiCreditsPolicy: { suspended: true } }).allowed, false)
  assert.equal(precheckAiCredits({ plan: "pro", aiCreditsUsage: {} }).planRequired, true)
  const custom = getAiCreditsStatus({ plan: "plus", aiCreditsPolicy: { monthlyLimit: 20 }, aiCreditsUsage: { monthKey: periodKey, schemeVersion: 2, used: 2, bonusCredits: 5 } })
  assert.equal(custom.limit, 25)
  assert.equal(custom.remaining, 23)
})

test("credit reservations are concurrency-safe and reconciliation is idempotent", async () => {
  const originals = {
    userFind: User.findById, userFindOne: User.findOne, userFindOneAndUpdate: User.findOneAndUpdate, userUpdateOne: User.updateOne,
    eventCreate: AiCreditEvent.create, eventFind: AiCreditEvent.findById, eventUpdate: AiCreditEvent.updateOne,
  }
  const userId = new mongoose.Types.ObjectId()
  const monthKey = getQuotaPeriodKey({ plan: "plus" })
  const user: any = { _id: userId, plan: "plus", aiCreditsUsage: { monthKey, schemeVersion: 2, used: 447, charged: 447, reservedMicroUsd: 0, reservationIds: [], settledReservationIds: [] } }
  const events = new Map<string, any>()
  const chain = (value: any) => ({ select() { return this }, lean: async () => value })
  try {
    setAiCreditUsageAlertDispatcherForTests(async () => undefined)
    ;(User as any).findById = () => chain(user)
    ;(User as any).findOne = () => chain(user)
    ;(User as any).findOneAndUpdate = (filter: any, pipeline: any[]) => {
      const incomingCredits = Number(filter?.$expr?.$lte?.[0]?.$add?.at(-1) || 0)
      if (user.aiCreditsUsage.used + user.aiCreditsUsage.reservedMicroUsd / 10_000 + incomingCredits > 450) return null
      user.aiCreditsUsage.reservedMicroUsd += Math.round(incomingCredits * 10_000)
      const eventId = pipeline[0].$set["aiCreditsUsage.reservationIds"].$concatArrays[1][0]
      user.aiCreditsUsage.reservationIds.push(eventId)
      user.aiCreditsUsage.schemeVersion = 2
      return chain(user)
    }
    ;(User as any).updateOne = async (filter: any, pipeline: any[]) => {
      const id = String(filter?.["aiCreditsUsage.settledReservationIds"]?.$ne || "")
      const update = pipeline[0].$set
      if (id && user.aiCreditsUsage.settledReservationIds.some((value: any) => String(value) === id)) return { modifiedCount: 0 }
      const event = events.get(id)
      if (event && update["aiCreditsUsage.used"]?.$add) {
        user.aiCreditsUsage.used += Number(update["aiCreditsUsage.used"].$add[1] || 0)
        user.aiCreditsUsage.reservedMicroUsd = Math.max(0, user.aiCreditsUsage.reservedMicroUsd - Number(event.reservedMicroUsd || 0))
        user.aiCreditsUsage.reservationIds = user.aiCreditsUsage.reservationIds.filter((item: any) => String(item) !== id)
        user.aiCreditsUsage.settledReservationIds.push(event._id)
      }
      return { modifiedCount: 1 }
    }
    ;(AiCreditEvent as any).create = async (doc: any) => {
      if ([...events.values()].some((event) => String(event.userId) === String(doc.userId) && event.eventKey === doc.eventKey)) throw Object.assign(new Error("duplicate"), { code: 11000 })
      const event = { ...doc, _id: new mongoose.Types.ObjectId() }
      events.set(String(event._id), event)
      return event
    }
    ;(AiCreditEvent as any).findById = (id: any) => chain(events.get(String(id)) || null)
    ;(AiCreditEvent as any).updateOne = async (filter: any, update: any) => {
      const event = events.get(String(filter._id))
      if (event) Object.assign(event, update.$set || {})
      return { modifiedCount: event ? 1 : 0 }
    }

    const results = await Promise.allSettled([
      reserveAiCredits({ userId: String(userId), estimatedCostUsd: 0.02, eventKey: "parallel-a", category: "hub", model: "gpt-6.1-sol" }),
      reserveAiCredits({ userId: String(userId), estimatedCostUsd: 0.02, eventKey: "parallel-b", category: "hub", model: "gpt-6.1-sol" }),
    ])
    assert.equal(results.filter((item) => item.status === "fulfilled").length, 1, JSON.stringify(results.map((item: any) => ({ status: item.status, reason: item.reason?.stack || item.reason }))))
    assert.equal(results.filter((item) => item.status === "rejected").length, 1)
    const reservation = (results.find((item): item is PromiseFulfilledResult<any> => item.status === "fulfilled"))!.value
    const reconciled = await reconcileAiCreditReservation({ reservationId: reservation.reservationId, actualCostUsd: 0.015, inputTokens: 1_000, cachedInputTokens: 500, outputTokens: 100 })
    const replayed = await reconcileAiCreditReservation({ reservationId: reservation.reservationId, actualCostUsd: 0.015, inputTokens: 1_000, cachedInputTokens: 500, outputTokens: 100 })
    assert.equal(reconciled?.used, 448.5)
    assert.equal(replayed?.used, 448.5)
    assert.equal(reconciled?.reserved, 0)

    const platformFailure = await reserveAiCredits({ userId: String(userId), estimatedCostUsd: 0.01, eventKey: "platform-invalid-output", category: "inbox-classifier", model: "gpt-6.1-sol" })
    const afterPlatformFailure = await reconcileAiCreditReservation({ reservationId: platformFailure.reservationId, actualCostUsd: 0.005, inputTokens: 500, outputTokens: 10, failureCode: "ai_invalid_response", chargeToUser: false })
    const failedEvent = events.get(platformFailure.reservationId)
    assert.equal(afterPlatformFailure?.used, 448.5)
    assert.equal(afterPlatformFailure?.reserved, 0)
    assert.equal(failedEvent?.actualCostMicroUsd, 5_000)
    assert.equal(failedEvent?.userAttributed, false)

    const smallCosts = []
    for (const key of ["small-cost-a", "small-cost-b"]) {
      const small = await reserveAiCredits({ userId: String(userId), estimatedCostUsd: 0.000013, eventKey: key, category: "template_writer", model: "gpt-6-luna" })
      smallCosts.push(await reconcileAiCreditReservation({ reservationId: small.reservationId, actualCostUsd: 0.000013 }))
    }
    assert.equal(smallCosts[0]?.used, 448.5013)
    assert.equal(smallCosts[1]?.used, 448.5026)

    const subMicro = await reserveAiCredits({ userId: String(userId), estimatedCostUsd: 0.0000002, eventKey: "voyage-sub-micro-query", category: "embedding", provider: "voyage", model: "voyage-4-lite" })
    assert.equal(events.get(subMicro.reservationId)?.reservedMicroUsd, 1)
    assert.equal(subMicro.status.reserved, 0.0001)
    const subMicroSettled = await reconcileAiCreditReservation({ reservationId: subMicro.reservationId, actualCostUsd: 0 })
    assert.equal(subMicroSettled?.reserved, 0)
    assert.equal(events.get(subMicro.reservationId)?.actualCostMicroUsd, 0)

    // The UI may show a rounded 0, but a positive fractional balance remains
    // authorized for calls whose worst-case reservation fits that balance.
    user.aiCreditsUsage.used = 449.6
    assert.equal(precheckAiCredits(user).allowed, true)
    await assert.rejects(
      reserveAiCredits({ userId: String(userId), estimatedCostUsd: 0.005, eventKey: "fractional-insufficient", category: "template_writer", model: "gpt-6-luna" }),
      /ai_credits_exhausted/,
    )
    assert.equal(getAiCreditsStatus(user).remaining, 0.4)
  } finally {
    setAiCreditUsageAlertDispatcherForTests(async () => undefined)
    ;(User as any).findById = originals.userFind
    ;(User as any).findOne = originals.userFindOne
    ;(User as any).findOneAndUpdate = originals.userFindOneAndUpdate
    ;(User as any).updateOne = originals.userUpdateOne
    ;(AiCreditEvent as any).create = originals.eventCreate
    ;(AiCreditEvent as any).findById = originals.eventFind
    ;(AiCreditEvent as any).updateOne = originals.eventUpdate
  }
})
