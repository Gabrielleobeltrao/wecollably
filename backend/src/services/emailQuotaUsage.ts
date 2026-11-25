import mongoose from "mongoose"
import { Message } from "../models/message.js"
import { getQuotaPeriodStart } from "../lib/quotaPeriod.js"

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
    // queued messages reserve a slot while a send is in progress; failures do not.
    status: { $in: ["queued", "sent", "delivered", "bounced"] },
    $or: [
      { countsTowardEmailQuota: true },
      legacyQuotaMessages,
    ],
  })
}
