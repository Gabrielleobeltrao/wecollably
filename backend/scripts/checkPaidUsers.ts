import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"

async function main() {
  await connectDB()
  // 1) Users with stripe.status active/trialing (classificados como "paid")
  const paid: any[] = await User.find({ "stripe.status": { $in: ["active", "trialing"] } })
    .select("email plan stripe.status stripe.customerId stripe.subscriptionId stripe.priceId stripe.firstActiveAt planGrantedAt planExpiresAt")
    .lean()
  console.log(`\n💳 ${paid.length} user(s) classified as PAID:`)
  for (const u of paid) {
    console.log(JSON.stringify({
      email:          u.email,
      plan:           u.plan,
      stripeStatus:   u.stripe?.status,
      hasCustomerId:  !!u.stripe?.customerId,
      hasSubId:       !!u.stripe?.subscriptionId,
      hasPriceId:     !!u.stripe?.priceId,
      firstActiveAt:  u.stripe?.firstActiveAt || null,
      planGrantedAt:  u.planGrantedAt || null,
      planExpiresAt:  u.planExpiresAt || null,
    }, null, 2))
  }

  // 2) Users classificados como GIFTED
  const gifted: any[] = await User.find({
    planGrantedAt: { $ne: null },
    plan: { $in: ["pro", "plus", "max"] },
    $or: [
      { "stripe.status": { $nin: ["active", "trialing"] } },
      { "stripe.status": null },
      { "stripe.status": { $exists: false } },
    ],
  }).select("email plan planGrantedAt planExpiresAt stripe.status").lean()
  console.log(`\n🎁 ${gifted.length} user(s) classified as GIFTED:`)
  for (const u of gifted) {
    console.log(JSON.stringify({
      email:          u.email,
      plan:           u.plan,
      planGrantedAt:  u.planGrantedAt,
      planExpiresAt:  u.planExpiresAt,
      stripeStatus:   u.stripe?.status || null,
    }, null, 2))
  }

  await mongoose.disconnect()
}

main().catch(e => { console.error(e); process.exit(1) })
