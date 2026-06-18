import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { EmailTrigger } from "../src/models/marketing.js"

async function main() {
  await connectDB()
  const docs = await EmailTrigger.find({ isSystem: true }).select("name condition.type isSystem isActive subject").lean()
  console.log("System triggers found:", docs.length)
  for (const d of docs) console.log(" •", JSON.stringify(d, null, 2))
  await mongoose.disconnect()
}
main()
