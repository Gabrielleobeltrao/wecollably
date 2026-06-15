import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User, PLAN_LIMITS } from "../src/models/user.js"

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") throw new Error("not _dev")
  const u: any = await User.findOne({ email: "demo@wecollably.com" }).lean()
  const plan = u?.plan || "free"
  const limit = PLAN_LIMITS[plan as keyof typeof PLAN_LIMITS]?.templates
  console.log("plan:", plan)
  console.log("templates:", u?.templates?.length || 0, "/ limit:", limit)
  console.log("followupTemplates:", u?.followupTemplates?.length || 0)
  await mongoose.disconnect()
}
main().catch(e => { console.error(e); process.exit(1) })
