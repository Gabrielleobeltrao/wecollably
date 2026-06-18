import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { ensureSystemTriggers } from "../src/services/systemEmailTriggers.js"

async function main() {
  await connectDB()
  await ensureSystemTriggers()
  await mongoose.disconnect()
  console.log("\nDone.")
}

main().catch(e => { console.error(e); process.exit(1) })
