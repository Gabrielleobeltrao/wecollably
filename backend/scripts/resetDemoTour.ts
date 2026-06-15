import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") {
    throw new Error(`Refusing — connected to ${mongoose.connection.name}, expected wecollably_dev`)
  }
  const r = await User.updateOne(
    { email: "demo@wecollably.com" },
    { $set: { toursCompleted: {} }, $unset: { tourCompletedAt: "" } },
  )
  const u = await User.findOne({ email: "demo@wecollably.com" }).select("email toursCompleted").lean()
  console.log(`matched=${r.matchedCount} modified=${r.modifiedCount}`)
  console.log("current:", u)
  await mongoose.disconnect()
}
main().catch((e) => { console.error(e); process.exit(1) })
