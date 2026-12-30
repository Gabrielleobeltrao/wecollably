import mongoose from "mongoose"
import { Message } from "../models/message.js"
import { EmailQuotaAddon } from "../models/emailQuotaAddon.js"
import { TalentManager } from "../models/talentManager.js"
import { TalentRelationship } from "../models/talentRelationship.js"
import { PLAN_LIMITS, type PlanName } from "../models/user.js"
import { getQuotaPeriodKey, getQuotaPeriodStart } from "../lib/quotaPeriod.js"

export const EMAIL_MONTH_QUOTA_EXCEEDED = "email_month_quota_exceeded"
export const UNLIMITED_EMAIL_SENDS = Number.MAX_SAFE_INTEGER

/** A Talent User gets uncapped email sending only while both the assignment
 * and its manager access remain active. Pausing either restores plan limits. */
export async function hasActiveTalentUserEmailAccess(userId: string | mongoose.Types.ObjectId): Promise<boolean> {
  const id = typeof userId === "string" ? userId : userId.toString()
  if (!mongoose.isValidObjectId(id)) return false
  const [relationship] = await TalentRelationship.aggregate([
    { $match: { creatorUserId: new mongoose.Types.ObjectId(id), status: "active" } },
    { $lookup: { from: TalentManager.collection.name, localField: "managerUserId", foreignField: "managerUserId", as: "manager" } },
    { $match: { "manager.status": "active" } },
    { $limit: 1 },
    { $project: { _id: 1 } },
  ])
  return Boolean(relationship)
}

export class EmailMonthQuotaExceededError extends Error {
  code = EMAIL_MONTH_QUOTA_EXCEEDED

  constructor(
    public readonly limit: number,
    public readonly used: number,
  ) {
    super(EMAIL_MONTH_QUOTA_EXCEEDED)
    this.name = "EmailMonthQuotaExceededError"
  }

  get remaining() {
    return Math.max(0, this.limit - this.used)
  }
}

export function getEmailLimitForUser(user: any): number {
  const plan = (user?.plan || "free") as PlanName
  return PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth
}

export async function getEmailQuotaAddonBalance(userId: string | mongoose.Types.ObjectId): Promise<number> {
  const id = typeof userId === "string" ? new mongoose.Types.ObjectId(userId) : userId
  const [summary] = await EmailQuotaAddon.aggregate([
    { $match: { userId: id } },
    { $group: { _id: null, remaining: { $sum: "$emailsRemaining" } } },
  ])
  return Math.max(0, Number(summary?.remaining || 0))
}

/** Total external sends currently available: unused plan allowance first,
 * then the persistent add-on balance. The published monthly plan limit stays
 * unchanged and add-on lots are never reset at renewal. */
export async function getAvailableEmailSends(
  userId: string | mongoose.Types.ObjectId,
  user: any,
): Promise<number> {
  if (await hasActiveTalentUserEmailAccess(userId)) return UNLIMITED_EMAIL_SENDS
  const [used, addonBalance] = await Promise.all([
    getBillableEmailUsage(userId, user),
    getEmailQuotaAddonBalance(userId),
  ])
  return Math.max(0, getEmailLimitForUser(user) - used) + addonBalance
}

/**
 * Admin and billing views use this for a compact audit trail. Lots are never
 * reset with the monthly plan cycle; only their remaining balance changes.
 */
export async function getEmailQuotaAddonSummary(userId: string | mongoose.Types.ObjectId) {
  const id = typeof userId === "string" ? new mongoose.Types.ObjectId(userId) : userId
  const [summary, lots] = await Promise.all([
    EmailQuotaAddon.aggregate([
      { $match: { userId: id } },
      { $group: {
        _id: null,
        remaining: { $sum: "$emailsRemaining" },
        granted: { $sum: "$emailsGranted" },
      } },
    ]),
    EmailQuotaAddon.find({ userId: id }).sort({ createdAt: -1 }).limit(10).lean(),
  ])
  return {
    remaining: Math.max(0, Number(summary[0]?.remaining || 0)),
    granted: Math.max(0, Number(summary[0]?.granted || 0)),
    recentGrants: lots.map((lot: any) => ({
      id: String(lot._id),
      emailsGranted: Number(lot.emailsGranted || 0),
      emailsRemaining: Number(lot.emailsRemaining || 0),
      source: lot.source,
      packKey: lot.packKey,
      note: lot.note || "",
      createdAt: lot.createdAt,
    })),
  }
}

/**
 * Count emails that consume a creator's plan allowance in the active plan
 * period. Manual replies are excluded; initial pitches, forwards and automated
 * follow-ups are included. Counting the message records also reconciles legacy
 * counters written with a calendar-month key before cycle-based accounting.
 */
export async function getBillableEmailUsage(userId: string | mongoose.Types.ObjectId, user: any): Promise<number> {
  const id = typeof userId === "string" ? new mongoose.Types.ObjectId(userId) : userId
  const legacyQuotaMessages = {
    countsTowardEmailQuota: { $exists: false },
    $or: [
      { isFollowup: true },
      { inReplyTo: null },
      { inReplyTo: { $exists: false } },
      { inReplyTo: "" },
    ],
  }

  return Message.countDocuments({
    userId: id,
    direction: "outbound",
    createdAt: { $gte: getQuotaPeriodStart(user) },
    // Platform-to-platform conversations are product messages, not email sends.
    // Exclude them even when older records still have the legacy quota flag set.
    provider: { $ne: "internal" },
    // queued messages reserve a slot while a send is in progress; failures do not.
    status: { $in: ["queued", "sent", "delivered", "bounced", "uncertain"] },
    $or: [
      { countsTowardEmailQuota: true },
      legacyQuotaMessages,
    ],
  })
}

/**
 * Carry metered usage forward when an admin grant or a first paid subscription
 * changes the active quota key. A true billing renewal starts a new period and
 * must not call this helper. Email history uses Message rows; AI/follow-up
 * usage uses the persisted counters for the previous key.
 */
export async function buildQuotaUsageCarryoverSet(
  userId: string | mongoose.Types.ObjectId,
  previousUser: any,
  nextUser: any,
): Promise<Record<string, unknown>> {
  const previousKey = getQuotaPeriodKey(previousUser)
  const nextKey = getQuotaPeriodKey(nextUser)
  const periodChanged = previousKey !== nextKey
  const emailCounterNeedsSync = previousUser?.emailUsage?.monthKey !== nextKey
  if (!periodChanged && !emailCounterNeedsSync) return {}

  const emailUsed = await getBillableEmailUsage(userId, previousUser)
  const isLegacyMonthKeyForPeriod = (monthKey: unknown) =>
    typeof monthKey === "string" && /^\d{4}-\d{2}$/.test(monthKey) && nextKey.startsWith(`${monthKey}-`)
  const aiMonthKey = previousUser?.aiCreditsUsage?.monthKey
  const aiLegacyKeyMatches = isLegacyMonthKeyForPeriod(aiMonthKey)
  // Only carry forward balances created by the cost-based v2 system. Legacy
  // token counters remain historical and never become a v2 credit debit.
  const aiUsageIsV2 = Number(previousUser?.aiCreditsUsage?.schemeVersion || 1) === 2
  const aiUsageMatches = aiUsageIsV2 && (aiMonthKey === previousKey || aiLegacyKeyMatches)
  const aiUsed = aiUsageMatches ? Math.max(0, Number(previousUser.aiCreditsUsage.used) || 0) : 0
  const aiReservedMicroUsd = aiUsageMatches ? Math.max(0, Number(previousUser.aiCreditsUsage.reservedMicroUsd) || 0) : 0
  const aiReservationIds = aiUsageMatches && Array.isArray(previousUser.aiCreditsUsage.reservationIds) ? previousUser.aiCreditsUsage.reservationIds : []
  const aiSettledReservationIds = aiUsageMatches && Array.isArray(previousUser.aiCreditsUsage.settledReservationIds) ? previousUser.aiCreditsUsage.settledReservationIds : []
  const aiBonusCredits = aiUsageMatches ? Math.max(0, Number(previousUser.aiCreditsUsage.bonusCredits) || 0) : 0
  const aiBonusExpiresAt = aiUsageMatches ? previousUser.aiCreditsUsage.bonusExpiresAt || null : null
  const followupMonthKey = previousUser?.followupUsage?.monthKey
  const followupLegacyKeyMatches = isLegacyMonthKeyForPeriod(followupMonthKey)
  const followupUsed = followupMonthKey === previousKey || followupLegacyKeyMatches
    ? Math.max(0, Number(previousUser.followupUsage.sent) || 0)
    : 0

  const set: Record<string, unknown> = {
    "emailUsage.monthKey": nextKey,
    "emailUsage.sent": emailUsed,
  }
  if (periodChanged) {
    set["emailUsage.carryoverPeriodKey"] = nextKey
    set["emailUsage.carryoverStartAt"] = getQuotaPeriodStart(previousUser)
    set["aiCreditsUsage.monthKey"] = nextKey
    set["aiCreditsUsage.schemeVersion"] = 2
    set["aiCreditsUsage.used"] = aiUsed
    set["aiCreditsUsage.charged"] = aiUsed
    set["aiCreditsUsage.reservedMicroUsd"] = aiReservedMicroUsd
    set["aiCreditsUsage.reservationIds"] = aiReservationIds
    set["aiCreditsUsage.settledReservationIds"] = aiSettledReservationIds
    set["aiCreditsUsage.bonusCredits"] = aiBonusCredits
    set["aiCreditsUsage.bonusExpiresAt"] = aiBonusExpiresAt
    set["followupUsage.monthKey"] = nextKey
    set["followupUsage.sent"] = followupUsed
  } else {
    if (aiMonthKey !== nextKey && aiLegacyKeyMatches) {
      set["aiCreditsUsage.monthKey"] = nextKey
      set["aiCreditsUsage.schemeVersion"] = 2
      set["aiCreditsUsage.used"] = aiUsed
      set["aiCreditsUsage.charged"] = aiUsed
      set["aiCreditsUsage.reservedMicroUsd"] = aiReservedMicroUsd
      set["aiCreditsUsage.reservationIds"] = aiReservationIds
      set["aiCreditsUsage.settledReservationIds"] = aiSettledReservationIds
      set["aiCreditsUsage.bonusCredits"] = aiBonusCredits
      set["aiCreditsUsage.bonusExpiresAt"] = aiBonusExpiresAt
    }
    if (followupMonthKey !== nextKey && followupLegacyKeyMatches) {
      set["followupUsage.monthKey"] = nextKey
      set["followupUsage.sent"] = followupUsed
    }
  }
  return set
}

/**
 * Fast rejection before creating a thread. This is only an optimization; the
 * authoritative check happens after a queued Message is persisted, where that
 * queued record reserves its quota slot across concurrent API/worker sends.
 */
export async function assertEmailQuotaAvailable(
  userId: string | mongoose.Types.ObjectId,
  user: any,
): Promise<void> {
  if (await hasActiveTalentUserEmailAccess(userId)) return
  const limit = getEmailLimitForUser(user)
  const used = await getBillableEmailUsage(userId, user)
  if (used >= limit && await getEmailQuotaAddonBalance(userId) < 1) {
    throw new EmailMonthQuotaExceededError(limit, used)
  }
}

/**
 * Enforce the limit after creating a queued, billable Message and before
 * contacting the mail provider. Since queued messages are included in usage,
 * this safely reserves a slot for all sending paths, including concurrent
 * requests and legacy endpoints that do not have their own preflight check.
 */
export async function assertQueuedEmailWithinQuota(
  messageId: string | mongoose.Types.ObjectId,
  userId: string | mongoose.Types.ObjectId,
  user: any,
): Promise<void> {
  if (await hasActiveTalentUserEmailAccess(userId)) return
  const limit = getEmailLimitForUser(user)
  const used = await getBillableEmailUsage(userId, user)
  if (used <= limit) return

  const id = typeof userId === "string" ? new mongoose.Types.ObjectId(userId) : userId
  const messageObjectId = typeof messageId === "string" ? new mongoose.Types.ObjectId(messageId) : messageId
  const existing = await Message.findOne({ _id: messageObjectId, userId: id })
    .select({ emailQuotaAddonLotId: 1, emailQuotaAddonReleasedAt: 1, status: 1 }).lean() as any
  if (existing?.emailQuotaAddonLotId && !existing.emailQuotaAddonReleasedAt) return
  if (existing?.emailQuotaAddonLotId && existing.emailQuotaAddonReleasedAt) {
    await Message.updateOne(
      { _id: messageObjectId, userId: id, status: "queued", emailQuotaAddonReleasedAt: { $ne: null } },
      { $set: { emailQuotaAddonLotId: null, emailQuotaAddonReleasedAt: null } },
    )
  }

  // Decrement one oldest available lot atomically. Concurrent sends therefore
  // cannot spend the same add-on email twice.
  const lot = await EmailQuotaAddon.findOneAndUpdate(
    { userId: id, emailsRemaining: { $gt: 0 } },
    { $inc: { emailsRemaining: -1 } },
    { sort: { createdAt: 1 }, new: true },
  ).select({ _id: 1 }).lean() as any

  if (lot) {
    const claimed = await Message.updateOne(
      { _id: messageObjectId, userId: id, status: "queued", countsTowardEmailQuota: true, emailQuotaAddonLotId: null },
      { $set: { emailQuotaAddonLotId: lot._id } },
    )
    if (claimed.modifiedCount > 0) return
    // The same queued message may have been claimed concurrently, or its send
    // may already have moved on. Return the unused reservation immediately.
    await EmailQuotaAddon.updateOne({ _id: lot._id }, { $inc: { emailsRemaining: 1 } })
    const latest = await Message.findOne({ _id: messageObjectId, userId: id })
      .select({ emailQuotaAddonLotId: 1 }).lean() as any
    if (latest?.emailQuotaAddonLotId) return
  }

  await Message.updateOne(
    { _id: messageObjectId, userId: id, status: "queued", countsTowardEmailQuota: true },
    { $set: { status: "failed", error: EMAIL_MONTH_QUOTA_EXCEEDED } },
  )
  throw new EmailMonthQuotaExceededError(limit, used)
}

/** Restore an add-on credit exactly once when the queued message failed. */
export async function releaseEmailQuotaAddonReservation(messageId: string | mongoose.Types.ObjectId): Promise<void> {
  const id = typeof messageId === "string" ? new mongoose.Types.ObjectId(messageId) : messageId
  const message = await Message.findOneAndUpdate(
    { _id: id, emailQuotaAddonLotId: { $ne: null }, emailQuotaAddonReleasedAt: null },
    { $set: { emailQuotaAddonReleasedAt: new Date() } },
    { new: true },
  ).select({ emailQuotaAddonLotId: 1 }).lean() as any
  if (!message?.emailQuotaAddonLotId) return
  await EmailQuotaAddon.updateOne({ _id: message.emailQuotaAddonLotId }, { $inc: { emailsRemaining: 1 } })
}
