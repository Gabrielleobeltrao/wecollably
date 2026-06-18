import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"

/**
 * Limpa state Stripe fake do demo@wecollably.com — algum script antigo seta
 * stripe.status="active" + firstActiveAt sem deixar customerId/sub/price.
 * Isso fazia o dashboard contar 1 "paying" fantasma.
 *
 * Idempotente. Roda em qualquer DB. Não toca em users com sub real
 * (subscriptionId != null).
 */
async function main() {
  await connectDB()
  const orphans = await User.find({
    "stripe.status": { $ne: null },
    $or: [
      { "stripe.subscriptionId": null },
      { "stripe.subscriptionId": { $exists: false } },
    ],
  }).select("email plan stripe.status").lean()

  if (orphans.length === 0) {
    console.log("✓ No orphan Stripe states found.")
    await mongoose.disconnect()
    return
  }

  console.log(`Found ${orphans.length} orphan(s):`)
  for (const u of orphans) {
    console.log(`  • ${u.email}  (plan=${u.plan}, status=${(u as any).stripe?.status})`)
  }

  const ids = orphans.map(u => u._id)
  await User.updateMany(
    { _id: { $in: ids } },
    {
      $set: {
        "stripe.status":            null,
        "stripe.subscriptionId":    null,
        "stripe.priceId":           null,
        "stripe.customerId":        null,
        "stripe.currentPeriodStart": null,
        "stripe.currentPeriodEnd":  null,
        "stripe.cancelAtPeriodEnd": false,
        "stripe.trialEnd":          null,
        "stripe.firstActiveAt":     null,
      },
    },
  )
  console.log(`✓ Cleared Stripe state for ${ids.length} user(s).`)
  await mongoose.disconnect()
}

main().catch(e => { console.error(e); process.exit(1) })
