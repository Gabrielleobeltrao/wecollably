import { randomUUID } from "node:crypto"
import { User, PLAN_LIMITS, hasPlanFeature, normalizePlan } from "../models/user.js"
import { AiCreditEvent } from "../models/aiCreditEvent.js"
import { getQuotaPeriodKey, getNextResetDate } from "../lib/quotaPeriod.js"
import { AI_TARIFF_VERSION } from "./aiModelCosts.js"
import { notifyUsageThresholdAlerts } from "./webPush.js"

/** One credit is $0.01. Store provider cost in integer micro-USD. */
export const AI_CREDIT_MICRO_USD = 10_000
export const AI_CREDIT_SCHEME_VERSION = 2
let usageAlertDispatcher: (userId: string) => Promise<void> = notifyUsageThresholdAlerts
export function setAiCreditUsageAlertDispatcherForTests(dispatcher: (userId: string) => Promise<void>) { usageAlertDispatcher = dispatcher }

export type AiCreditsStatus = {
  limit: number
  used: number
  reserved: number
  remaining: number
  suspended: boolean
  monthKey: string
  resetAt: string
}

const roundMicroUsd = (usd: number) => Math.max(0, Math.round((Number(usd) || 0) * 1_000_000))
const microUsdToCredits = (microUsd: number) => Number((Math.max(0, microUsd) / AI_CREDIT_MICRO_USD).toFixed(6))
const creditsToMicroUsd = (credits: number) => Math.max(0, Math.round((Number(credits) || 0) * AI_CREDIT_MICRO_USD))

function policyActive(user: any) {
  return !user?.aiCreditsPolicy?.expiresAt || new Date(user.aiCreditsPolicy.expiresAt).getTime() > Date.now()
}

function planLimit(plan: string | null | undefined, user?: any): number {
  const base = PLAN_LIMITS[normalizePlan(plan)].aiCredits
  const override = Number(user?.aiCreditsPolicy?.monthlyLimit)
  const standard = policyActive(user) && user?.aiCreditsPolicy?.monthlyLimit != null && Number.isFinite(override)
    ? Math.max(0, override)
    : typeof base === "number" ? base : 0
  const usage = user?.aiCreditsUsage
  const bonusActive = usage?.monthKey === getQuotaPeriodKey(user) && Number(usage?.schemeVersion || 1) === AI_CREDIT_SCHEME_VERSION
    && (!usage?.bonusExpiresAt || new Date(usage.bonusExpiresAt).getTime() > Date.now())
  return standard + (bonusActive ? Math.max(0, Number(usage?.bonusCredits) || 0) : 0)
}

export function getAiCreditsStatus(user: any): AiCreditsStatus {
  const monthKey = getQuotaPeriodKey(user)
  const matches = user?.aiCreditsUsage?.monthKey === monthKey && Number(user?.aiCreditsUsage?.schemeVersion || 1) === AI_CREDIT_SCHEME_VERSION
  const used = matches ? Math.max(0, Number(user?.aiCreditsUsage?.used) || 0) : 0
  const reservedMicroUsd = matches ? Math.max(0, Number(user?.aiCreditsUsage?.reservedMicroUsd) || 0) : 0
  const limit = planLimit(user?.plan || "free", user)
  const reserved = microUsdToCredits(reservedMicroUsd)
  return {
    limit,
    used: Number(used.toFixed(6)),
    reserved,
    remaining: Math.max(0, Number((limit - used - reserved).toFixed(6))),
    suspended: policyActive(user) && user?.aiCreditsPolicy?.suspended === true,
    monthKey,
    resetAt: getNextResetDate(user).toISOString(),
  }
}

export function usdToAiCredits(costUsd: number): number {
  return microUsdToCredits(roundMicroUsd(costUsd))
}

export function precheckAiCredits(user: any, options: { allowDraftPilot?: boolean } = {}): { allowed: boolean; planRequired: boolean; status: AiCreditsStatus } {
  const status = getAiCreditsStatus(user)
  const planRequired = !hasPlanFeature(user?.plan, "aiWriting") && !(options.allowDraftPilot && user?.aiStudioAccess?.pitchWriterPilot === true)
  return { allowed: !planRequired && !status.suspended && status.remaining > 0, planRequired, status }
}

async function getUserBillingState(userId: string, allowDraftPilot = false) {
  const user = await User.findById(userId)
    .select({ plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1, aiCreditsUsage: 1, aiCreditsPolicy: 1, aiStudioAccess: 1 })
    .lean() as any
  if (!user) throw new Error("user_not_found")
  if (!hasPlanFeature(user.plan, "aiWriting") && !(allowDraftPilot && user.aiStudioAccess?.pitchWriterPilot === true)) throw new Error("ai_plan_required")
  if (policyActive(user) && user.aiCreditsPolicy?.suspended === true) throw new Error("ai_access_suspended")
  return { user, monthKey: getQuotaPeriodKey(user), limit: planLimit(user.plan, user) }
}

/** Reserve worst-case estimated cost before a paid provider request. */
export async function reserveAiCredits(input: {
  userId: string
  estimatedCostUsd: number
  eventKey?: string
  category: string
  provider?: string
  model?: string
  agentId?: string | null
  allowDraftPilot?: boolean
}): Promise<{ reservationId: string; reservedCredits: number; status: AiCreditsStatus }> {
  const { user, monthKey, limit } = await getUserBillingState(input.userId, input.allowDraftPilot === true && input.agentId === "pitch-writer")
  const estimatedCostUsd = Number(input.estimatedCostUsd)
  if (!Number.isFinite(estimatedCostUsd) || estimatedCostUsd <= 0) throw new Error("invalid_ai_credit_reservation")
  // A positive metered request can cost less than half a micro-dollar (for
  // example, a short Voyage query). Preserve a minimal positive reservation
  // so it reaches the provider; settlement still charges the measured cost.
  const reservedMicroUsd = Math.max(1, roundMicroUsd(estimatedCostUsd))
  const eventKey = String(input.eventKey || randomUUID()).slice(0, 180)
  let event: any
  try {
    event = await AiCreditEvent.create({
      userId: user._id, eventKey, kind: "reservation", status: "pending", periodKey: monthKey,
      category: String(input.category || "other").slice(0, 64), provider: input.provider || null,
      model: input.model || null, agentId: input.agentId || null, tariffVersion: AI_TARIFF_VERSION,
      estimatedCostMicroUsd: reservedMicroUsd, reservedMicroUsd,
    })
  } catch (error: any) {
    if (error?.code !== 11000) throw error
    event = await AiCreditEvent.findOne({ userId: user._id, eventKey }).lean()
    if (event?.status === "reserved" || event?.status === "reconciled") {
      return { reservationId: String(event._id), reservedCredits: microUsdToCredits(Number(event.reservedMicroUsd || 0)), status: await loadStatus(input.userId) }
    }
    if (event?.status === "pending") {
      const current: any = await User.findById(user._id).select({ "aiCreditsUsage.reservationIds": 1 }).lean()
      const reservationApplied = (current?.aiCreditsUsage?.reservationIds || []).some((id: any) => String(id) === String(event._id))
      if (reservationApplied) {
        await AiCreditEvent.updateOne({ _id: event._id, status: "pending" }, { $set: { status: "reserved" } })
        return { reservationId: String(event._id), reservedCredits: microUsdToCredits(Number(event.reservedMicroUsd || 0)), status: await loadStatus(input.userId) }
      }
    }
    throw new Error("ai_credit_reservation_in_progress")
  }

  const priorUsed = user.aiCreditsUsage?.monthKey === monthKey && user.aiCreditsUsage?.schemeVersion === AI_CREDIT_SCHEME_VERSION
    ? Math.max(0, Number(user.aiCreditsUsage.used) || 0) : 0
  const priorReserved = user.aiCreditsUsage?.monthKey === monthKey && user.aiCreditsUsage?.schemeVersion === AI_CREDIT_SCHEME_VERSION
    ? Math.max(0, Number(user.aiCreditsUsage.reservedMicroUsd) || 0) / AI_CREDIT_MICRO_USD : 0
  if (priorUsed + priorReserved + microUsdToCredits(reservedMicroUsd) > limit) {
    await AiCreditEvent.updateOne({ _id: event._id, status: "pending" }, { $set: { status: "failed", failureCode: "ai_credits_exhausted" } })
    throw new Error("ai_credits_exhausted")
  }
  const updated: any = await User.findOneAndUpdate(
    {
      _id: user._id,
      "aiCreditsPolicy.suspended": { $ne: true },
      $expr: { $lte: [{ $add: [
        { $cond: [{ $and: [{ $eq: ["$aiCreditsUsage.monthKey", { $literal: monthKey }] }, { $eq: ["$aiCreditsUsage.schemeVersion", AI_CREDIT_SCHEME_VERSION] }] }, { $ifNull: ["$aiCreditsUsage.used", 0] }, 0] },
        { $divide: [{ $cond: [{ $and: [{ $eq: ["$aiCreditsUsage.monthKey", { $literal: monthKey }] }, { $eq: ["$aiCreditsUsage.schemeVersion", AI_CREDIT_SCHEME_VERSION] }] }, { $ifNull: ["$aiCreditsUsage.reservedMicroUsd", 0] }, 0] }, AI_CREDIT_MICRO_USD] },
        microUsdToCredits(reservedMicroUsd),
      ] }, limit] },
    },
    [{ $set: {
      "aiCreditsUsage.monthKey": { $literal: monthKey },
      "aiCreditsUsage.schemeVersion": AI_CREDIT_SCHEME_VERSION,
      "aiCreditsUsage.used": { $cond: [{ $and: [{ $eq: ["$aiCreditsUsage.monthKey", { $literal: monthKey }] }, { $eq: ["$aiCreditsUsage.schemeVersion", AI_CREDIT_SCHEME_VERSION] }] }, { $ifNull: ["$aiCreditsUsage.used", 0] }, 0] },
      "aiCreditsUsage.reservedMicroUsd": { $add: [{ $cond: [{ $and: [{ $eq: ["$aiCreditsUsage.monthKey", { $literal: monthKey }] }, { $eq: ["$aiCreditsUsage.schemeVersion", AI_CREDIT_SCHEME_VERSION] }] }, { $ifNull: ["$aiCreditsUsage.reservedMicroUsd", 0] }, 0] }, reservedMicroUsd] },
      "aiCreditsUsage.reservationIds": { $concatArrays: [{ $cond: [{ $eq: ["$aiCreditsUsage.monthKey", { $literal: monthKey }] }, { $ifNull: ["$aiCreditsUsage.reservationIds", []] }, []] }, [event._id]] },
    } }], { new: true },
  ).select({ aiCreditsUsage: 1 }).lean()
  if (!updated) {
    await AiCreditEvent.updateOne({ _id: event._id, status: "pending" }, { $set: { status: "failed", failureCode: "ai_credit_reservation_failed" } })
    throw new Error("ai_credits_exhausted")
  }
  await AiCreditEvent.updateOne({ _id: event._id }, { $set: { status: "reserved" } })
  return { reservationId: String(event._id), reservedCredits: microUsdToCredits(reservedMicroUsd), status: await loadStatus(input.userId) }
}

async function loadStatus(userId: string): Promise<AiCreditsStatus> {
  const user: any = await User.findById(userId).lean()
  if (!user) throw new Error("user_not_found")
  const monthKey = getQuotaPeriodKey(user)
  try {
    await AiCreditEvent.create({
      userId: user._id, eventKey: `cycle:${monthKey}:${normalizePlan(user.plan)}`,
      kind: "cycle_grant", status: "recorded", periodKey: monthKey,
      plan: normalizePlan(user.plan), allowanceCredits: planLimit(user.plan, user),
      category: "cycle_entitlement", tariffVersion: AI_TARIFF_VERSION,
    })
  } catch (error: any) {
    if (error?.code !== 11000) throw error
  }
  return getAiCreditsStatus(user)
}

export async function getAiCreditsStatusByUserId(userId: string): Promise<AiCreditsStatus> {
  return loadStatus(userId)
}

/** Reconcile a reserved provider call using its reported usage/cost. */
export async function reconcileAiCreditReservation(input: {
  reservationId: string
  actualCostUsd: number
  inputTokens?: number
  cachedInputTokens?: number
  outputTokens?: number
  failureCode?: string | null
  chargeToUser?: boolean
}): Promise<AiCreditsStatus | null> {
  const actualMicroUsd = roundMicroUsd(input.actualCostUsd)
  const event: any = await AiCreditEvent.findById(input.reservationId).lean()
  if (!event) throw new Error("ai_credit_reservation_not_found")
  if (event.status === "reconciled" || event.status === "released") return loadStatus(String(event.userId))
  if (event.status !== "reserved") throw new Error("ai_credit_reservation_not_active")
  const userId = String(event.userId)
  const reservedMicroUsd = Math.max(0, Number(event.reservedMicroUsd) || 0)
  // Entitlement adjustments can move the active period key while a call is in
  // flight. The reservation ID remains the authority for releasing it.
  const activeReservation: any = await User.findOne({
    _id: event.userId,
    "aiCreditsUsage.schemeVersion": AI_CREDIT_SCHEME_VERSION,
    "aiCreditsUsage.reservationIds": event._id,
  }).select({ _id: 1 }).lean()
  const chargeToUser = input.chargeToUser !== false
  if (activeReservation) {
    const result: any = await User.updateOne(
      { _id: event.userId, "aiCreditsUsage.schemeVersion": AI_CREDIT_SCHEME_VERSION, "aiCreditsUsage.reservationIds": event._id, "aiCreditsUsage.settledReservationIds": { $ne: event._id } },
      [{ $set: {
        "aiCreditsUsage.used": { $add: [{ $ifNull: ["$aiCreditsUsage.used", 0] }, chargeToUser ? microUsdToCredits(actualMicroUsd) : 0] },
        "aiCreditsUsage.charged": { $add: [{ $ifNull: ["$aiCreditsUsage.used", 0] }, chargeToUser ? microUsdToCredits(actualMicroUsd) : 0] },
        "aiCreditsUsage.reservedMicroUsd": { $max: [0, { $subtract: [{ $ifNull: ["$aiCreditsUsage.reservedMicroUsd", 0] }, reservedMicroUsd] }] },
        "aiCreditsUsage.reservationIds": { $filter: { input: { $ifNull: ["$aiCreditsUsage.reservationIds", []] }, as: "id", cond: { $ne: ["$$id", event._id] } } },
        "aiCreditsUsage.settledReservationIds": { $slice: [{ $concatArrays: [{ $ifNull: ["$aiCreditsUsage.settledReservationIds", []] }, [event._id]] }, -1000] },
      } }],
    )
    if (result.modifiedCount === 0) {
      const current: any = await User.findById(event.userId).select({ "aiCreditsUsage.settledReservationIds": 1 }).lean()
      const alreadySettled = (current?.aiCreditsUsage?.settledReservationIds || []).some((id: any) => String(id) === String(event._id))
      if (!alreadySettled) throw new Error("ai_credit_reservation_reconcile_conflict")
    }
  }
  await AiCreditEvent.updateOne({ _id: event._id, status: "reserved" }, { $set: {
    status: "reconciled", kind: "reservation_reconcile", actualCostMicroUsd: actualMicroUsd,
    userAttributed: chargeToUser,
    inputTokens: Math.max(0, Number(input.inputTokens) || 0),
    cachedInputTokens: Math.max(0, Number(input.cachedInputTokens) || 0),
    outputTokens: Math.max(0, Number(input.outputTokens) || 0),
    failureCode: input.failureCode ? String(input.failureCode).slice(0, 100) : null,
  } })
  const status = await loadStatus(userId)
  if (!status.suspended) void usageAlertDispatcher(userId)
  return status
}

export async function releaseAiCreditReservation(reservationId: string, reason = "provider_not_called") {
  const event: any = await AiCreditEvent.findById(reservationId).lean()
  if (!event || event.status !== "reserved") return event ? loadStatus(String(event.userId)) : null
  await User.updateOne(
    { _id: event.userId, "aiCreditsUsage.schemeVersion": AI_CREDIT_SCHEME_VERSION, "aiCreditsUsage.reservationIds": event._id },
    [{ $set: {
      "aiCreditsUsage.reservedMicroUsd": { $max: [0, { $subtract: [{ $ifNull: ["$aiCreditsUsage.reservedMicroUsd", 0] }, Number(event.reservedMicroUsd || 0)] }] },
      "aiCreditsUsage.reservationIds": { $filter: { input: { $ifNull: ["$aiCreditsUsage.reservationIds", []] }, as: "id", cond: { $ne: ["$$id", event._id] } } },
    } }],
  )
  await AiCreditEvent.updateOne({ _id: event._id, status: "reserved" }, { $set: { kind: "reservation_release", status: "released", failureCode: reason.slice(0, 100) } })
  return loadStatus(String(event.userId))
}

/** Record actual provider cost. Event keys make retries idempotent. */
export async function chargeAiCredits(userId: string, credits: number, meta: {
  eventKey?: string; category?: string; provider?: string; model?: string; agentId?: string | null;
  inputTokens?: number; cachedInputTokens?: number; outputTokens?: number; costUsd?: number; failureCode?: string | null;
} = {}): Promise<AiCreditsStatus> {
  const actualCostUsd = meta.costUsd !== undefined ? Math.max(0, Number(meta.costUsd) || 0) : Math.max(0, Number(credits) || 0) / 100
  if (actualCostUsd === 0) return loadStatus(userId)
  const eventKey = String(meta.eventKey || randomUUID()).slice(0, 180)
  const reservation = await reserveAiCredits({
    userId, estimatedCostUsd: actualCostUsd, eventKey: `charge:${eventKey}`,
    category: meta.category || "other", provider: meta.provider || "openai",
    model: meta.model, agentId: meta.agentId,
  })
  const result = await reconcileAiCreditReservation({
    reservationId: reservation.reservationId, actualCostUsd,
    inputTokens: meta.inputTokens, cachedInputTokens: meta.cachedInputTokens,
    outputTokens: meta.outputTokens, failureCode: meta.failureCode,
  })
  if (!result) throw new Error("ai_credit_reconciliation_failed")
  return result
}
