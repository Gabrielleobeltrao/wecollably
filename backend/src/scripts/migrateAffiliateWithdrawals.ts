import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../bd.js"
import { User } from "../models/user.js"
import { AffiliatePayoutSettings, AffiliateWithdrawal, StripePayoutEvent } from "../models/affiliateWithdrawal.js"

async function main() {
  await connectDB()

  // Run once before enabling withdrawals. This deliberately locks every
  // existing account; admins can opt creators in after reviewing eligibility.
  const users = await User.updateMany({}, { $set: { affiliateWithdrawalsEnabled: false } })
  await AffiliatePayoutSettings.findOneAndUpdate(
    { key: "primary" },
    { $set: { withdrawalsEnabled: false }, $setOnInsert: { key: "primary" } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  )

  // Build only the indexes needed by this feature. createIndexes does not drop
  // unrelated indexes or alter existing subscription collections.
  await Promise.all([
    User.collection.createIndex({ affiliateWithdrawalsEnabled: 1 }, { background: true }),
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
