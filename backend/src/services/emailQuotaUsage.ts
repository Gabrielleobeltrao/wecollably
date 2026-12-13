import mongoose from "mongoose"
import { Message } from "../models/message.js"
import { PLAN_LIMITS, type PlanName } from "../models/user.js"
import { getQuotaPeriodKey, getQuotaPeriodStart } from "../lib/quotaPeriod.js"

export const EMAIL_MONTH_QUOTA_EXCEEDED = "email_month_quota_exceeded"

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
    status: { $in: ["queued", "sent", "delivered", "bounced"] },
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
  const aiUsed = aiMonthKey === previousKey || aiLegacyKeyMatches
    ? Math.max(0, Number(previousUser.aiCreditsUsage.used) || 0)
    : 0
  const aiCharged = aiMonthKey === previousKey || aiLegacyKeyMatches
    ? Math.max(0, Number(previousUser.aiCreditsUsage.charged ?? previousUser.aiCreditsUsage.used) || 0)
    : 0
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
    set["aiCreditsUsage.used"] = aiUsed
    set["aiCreditsUsage.charged"] = aiCharged
    set["followupUsage.monthKey"] = nextKey
    set["followupUsage.sent"] = followupUsed
  } else {
    if (aiMonthKey !== nextKey && aiLegacyKeyMatches) {
      set["aiCreditsUsage.monthKey"] = nextKey
      set["aiCreditsUsage.used"] = aiUsed
      set["aiCreditsUsage.charged"] = aiCharged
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
  const limit = getEmailLimitForUser(user)
  const used = await getBillableEmailUsage(userId, user)
  if (used >= limit) throw new EmailMonthQuotaExceededError(limit, used)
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
  const limit = getEmailLimitForUser(user)
  const used = await getBillableEmailUsage(userId, user)
  if (used <= limit) return

  await Message.updateOne(
    { _id: messageId, userId, status: "queued", countsTowardEmailQuota: true },
    { $set: { status: "failed", error: EMAIL_MONTH_QUOTA_EXCEEDED } },
  )
  throw new EmailMonthQuotaExceededError(limit, used)
}
