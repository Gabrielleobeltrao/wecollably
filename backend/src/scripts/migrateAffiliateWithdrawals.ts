import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../bd.js"
import { User } from "../models/user.js"
import { AdminEmailMailbox } from "../models/adminEmail.js"
import { AffiliatePayoutSettings, AffiliateWithdrawal, StripePayoutEvent } from "../models/affiliateWithdrawal.js"
import {
  AFFILIATE_WITHDRAWAL_NOTIFICATION_DISPLAY_NAME,
  AFFILIATE_WITHDRAWAL_NOTIFICATION_LOCAL_PART,
} from "../services/affiliateWithdrawalEmail.js"

async function main() {
  await connectDB()

  // Run once before enabling withdrawals. This deliberately locks every
  // existing account; admins can opt creators in after reviewing eligibility.
  // Initialize legacy users once without overriding an admin's later decision
  // if this migration is run again.
  const users = await User.updateMany(
    { affiliateWithdrawalsEnabled: { $exists: false } },
    { $set: { affiliateWithdrawalsEnabled: false } },
  )
  await AffiliatePayoutSettings.findOneAndUpdate(
    { key: "primary" },
    { $setOnInsert: { key: "primary", withdrawalsEnabled: false } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  )

  const payoutMailboxExists = await AdminEmailMailbox.exists({ localPart: AFFILIATE_WITHDRAWAL_NOTIFICATION_LOCAL_PART })
  if (!payoutMailboxExists) {
    const [admin, usernameConflict] = await Promise.all([
      User.findOne({ role: "Adm" }).select({ _id: 1 }).lean() as any,
      User.exists({ $or: [
        { username: AFFILIATE_WITHDRAWAL_NOTIFICATION_LOCAL_PART },
        { reservedPlatformEmailHandles: AFFILIATE_WITHDRAWAL_NOTIFICATION_LOCAL_PART },
      ] }),
    ])
    if (!admin) throw new Error("Cannot create the affiliate payout inbox without an admin user")
    if (usernameConflict) throw new Error("Affiliate payout inbox alias conflicts with a creator email")
    await AdminEmailMailbox.create({
      localPart: AFFILIATE_WITHDRAWAL_NOTIFICATION_LOCAL_PART,
      displayName: AFFILIATE_WITHDRAWAL_NOTIFICATION_DISPLAY_NAME,
      createdBy: admin._id,
    })
  }

  // Build only the indexes needed by this feature. createIndexes does not drop
  // unrelated indexes or alter existing subscription collections.
  await Promise.all([
    User.collection.createIndex({ affiliateWithdrawalsEnabled: 1 }, { background: true }),
    AdminEmailMailbox.createIndexes(),
    AffiliateWithdrawal.createIndexes(),
    AffiliatePayoutSettings.createIndexes(),
    StripePayoutEvent.createIndexes(),
  ])

  console.log(`[affiliate withdrawals] migration complete; locked ${users.modifiedCount} existing user accounts; global withdrawals remain disabled`)
}

main()
  .catch((error) => {
    console.error("[affiliate withdrawals] migration failed:", error)
    process.exitCode = 1
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => undefined)
  })
