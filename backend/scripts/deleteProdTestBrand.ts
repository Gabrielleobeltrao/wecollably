// 2-step prod cleanup:
//   1. npx tsx scripts/deleteProdTestBrand.ts          → dry run (apenas lista)
//   2. npx tsx scripts/deleteProdTestBrand.ts --confirm → deleta de verdade
//
// Conecta DIRETO em prod via override da URI (não toca .env).
// Safety: aborta se a connection final não for "wecollably_prod".

import "dotenv/config"
import mongoose from "mongoose"
import { Brand } from "../src/models/brand.js"

const TARGET_NAME = "TestBrand (E2E)"
const CONFIRM = process.argv.includes("--confirm")

async function main() {
  const baseUri = process.env.MONGO_URI
  if (!baseUri) throw new Error("MONGO_URI not set in .env")
  const prodUri = baseUri.replace(/\/wecollably_dev(\?|$)/, "/wecollably_prod$1")
  if (prodUri === baseUri) {
    throw new Error("Failed to swap db name to wecollably_prod — check MONGO_URI format")
  }

  await mongoose.connect(prodUri, { serverSelectionTimeoutMS: 8000 })
  console.log(`✓ connected to ${mongoose.connection.name}`)
  if (mongoose.connection.name !== "wecollably_prod") {
    throw new Error(`SAFETY ABORT: connected to "${mongoose.connection.name}", expected "wecollably_prod"`)
  }

  const matches = await Brand.find({ name: TARGET_NAME }).select("_id name emailList createdAt").lean()
  if (matches.length === 0) {
    console.log(`ℹ no brand found with name "${TARGET_NAME}". nothing to do.`)
    await mongoose.disconnect()
    return
  }

  console.log(`Found ${matches.length} match${matches.length === 1 ? "" : "es"}:`)
  for (const b of matches) {
    console.log(`  - _id=${b._id}  name="${b.name}"  emails=${(b as any).emailList?.length || 0}  createdAt=${b.createdAt}`)
  }

  if (!CONFIRM) {
    console.log(`\nDRY RUN — nothing deleted. Re-run with --confirm to delete.`)
    await mongoose.disconnect()
    return
  }

  const ids = matches.map((m) => m._id)
  const r = await Brand.deleteMany({ _id: { $in: ids } })
  console.log(`✓ deleted ${r.deletedCount} brand(s)`)
  await mongoose.disconnect()
}

main().catch((err) => { console.error(err); process.exit(1) })
