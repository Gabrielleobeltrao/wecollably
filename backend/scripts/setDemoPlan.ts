import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"

const PLAN = (process.argv[2] || "starter") as "free" | "starter" | "pro" | "pro_plus"

async function main() {
  await connectDB()
  const r = await User.updateOne({ email: "demo@wecollably.com" }, { $set: { plan: PLAN } })
  const u = await User.findOne({ email: "demo@wecollably.com" }).select("email plan").lean()
  console.log(`matched=${r.matchedCount} modified=${r.modifiedCount}`)
  console.log(`current:`, u)
  await mongoose.disconnect()
}
main().catch((e) => { console.error(e); process.exit(1) })
