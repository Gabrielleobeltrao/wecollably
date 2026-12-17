import dayjs from "dayjs"
import mongoose from "mongoose"
import { Message } from "../models/message.js"
import { User } from "../models/user.js"
import { getQuotaPeriodKey } from "../lib/quotaPeriod.js"
import { notifyUsageThresholdAlerts } from "./webPush.js"

/**
 * Increment legacy usage counters once after a scheduled follow-up is
 * confirmed accepted by Resend. The message marker and user counters share a
 * Mongo transaction so a crash cannot leave a counted marker without its
 * corresponding counters (or increment the counters twice on webhook retry).
 */
export async function recordAcceptedFollowupUsage(
  messageId: string | mongoose.Types.ObjectId,
  afterCount: (userId: string) => void | Promise<void> = (userId) => notifyUsageThresholdAlerts(userId),
): Promise<boolean> {
  const id = typeof messageId === "string" ? new mongoose.Types.ObjectId(messageId) : messageId
  const session = await mongoose.startSession()
  let counted = false
  let userId = ""

  try {
    await session.withTransaction(async () => {
      // MongoDB may rerun the transaction callback after a transient conflict.
      // Only state from the final committed attempt may trigger notifications.
      counted = false
      userId = ""
      const message = await Message.findOne({
        _id: id,
        provider: "resend",
        providerIdempotencyKey: { $type: "string" },
        isFollowup: true,
        status: { $in: ["sent", "delivered", "bounced"] },
        providerUsageCountedAt: null,
      }).session(session).lean() as any
      if (!message) return

      const user = await User.findById(message.userId).session(session).lean() as any
      if (!user) throw new Error(`Follow-up usage owner not found for message ${String(id)}`)

      const marker = await Message.updateOne(
        { _id: id, providerUsageCountedAt: null },
        { $set: { providerUsageCountedAt: new Date() } },
        { session },
      )
      if (marker.modifiedCount !== 1) return

      const inc: Record<string, number> = { totalEmailsSent: 1, "emailUsage.sent": 1 }
      const set: Record<string, string> = { "emailUsage.monthKey": getQuotaPeriodKey(user) }
      if (message.followupIndex != null && Number.isFinite(Number(message.followupIndex))) {
        inc.totalFollowupEmailsSent = 1
        inc["followupUsage.sent"] = 1
        set["followupUsage.monthKey"] = dayjs().format("YYYY-MM")
      }

      await User.updateOne({ _id: message.userId }, { $inc: inc, $set: set }, { session })
      counted = true
      userId = String(message.userId)
    })
  } finally {
    await session.endSession()
  }

  if (counted) void Promise.resolve(afterCount(userId)).catch(() => undefined)
  return counted
}
