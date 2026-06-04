// Marca AMOSTRA grande pra UI ter os 3 estados em todo lugar:
// ~70% dos emails ficam VERIFIED (lastDeliveredAt random 0-60 dias atrás)
// ~10% ficam BOUNCED (mistura de razões)
// ~20% ficam UNKNOWN (sem nada — UI mostra ?)
//
//   npx tsx scripts/seedEmailVarietyData.ts          → dry run
//   npx tsx scripts/seedEmailVarietyData.ts --apply  → aplica

import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { Brand } from "../src/models/brand.js"

const APPLY = process.argv.includes("--apply")
const VERIFY_RATE = 0.70   // 70% verified
const BOUNCE_RATE = 0.10   // 10% bounced

const REASONS = [
  "Mailbox does not exist",
  "Mailbox full",
  "Address suppressed by recipient server",
  "Hard bounce — invalid address",
  "Soft bounce — temporary failure",
  "Recipient domain not reachable",
  "Account inactive — no activity in 90 days",
]

// PRNG determinístico pra re-rodar dar o mesmo resultado
let rng = 0x12345678
function rand() {
  rng = (rng * 1664525 + 1013904223) >>> 0
  return rng / 4294967296
}

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") {
    throw new Error(`SAFETY ABORT: connected to "${mongoose.connection.name}"`)
  }
  console.log(`✓ connected to ${mongoose.connection.name}`)

  const allBrands = await Brand.find({}).lean() as any[]
  console.log(`Found ${allBrands.length} brand(s). Sampling decisions...`)

  type Decision = { brandId: any; emailIdx: number; email: string; kind: "verified" | "bounced" }
  const decisions: Decision[] = []
  let unknownCount = 0
  let alreadyHas = 0

  for (const b of allBrands) {
    const emails = Array.isArray(b.emailList) ? b.emailList : []
    for (let i = 0; i < emails.length; i++) {
      const e = emails[i]
      if (!e?.email) continue
      // Skip se já tem algum tracking (preserva o seed anterior)
      if (e.bouncedAt || e.lastDeliveredAt) { alreadyHas++; continue }
      const r = rand()
      if (r < BOUNCE_RATE) {
        decisions.push({ brandId: b._id, emailIdx: i, email: e.email, kind: "bounced" })
      } else if (r < BOUNCE_RATE + VERIFY_RATE) {
        decisions.push({ brandId: b._id, emailIdx: i, email: e.email, kind: "verified" })
      } else {
        unknownCount++
      }
    }
  }

  const verifiedPlan = decisions.filter((d) => d.kind === "verified")
  const bouncedPlan  = decisions.filter((d) => d.kind === "bounced")
  console.log(`\nPlan:`)
  console.log(`  ${verifiedPlan.length} emails → VERIFIED (random 0-60d ago)`)
  console.log(`  ${bouncedPlan.length} emails → BOUNCED`)
  console.log(`  ${unknownCount} emails → left UNKNOWN`)
  console.log(`  ${alreadyHas} emails skipped (already have tracking)`)

  if (!APPLY) {
    console.log(`\nDRY RUN — nothing changed. Re-run with --apply to write.`)
    await mongoose.disconnect()
    return
  }

  // Bulk write
  const ops: any[] = []
  for (const d of decisions) {
    if (d.kind === "verified") {
      const daysAgo = Math.floor(rand() * 60)
      const at = new Date(Date.now() - daysAgo * 86_400_000)
      ops.push({
        updateOne: {
          filter: { _id: d.brandId, "emailList.email": d.email },
          update: { $set: { "emailList.$.lastDeliveredAt": at } },
        },
      })
    } else {
      const reason = REASONS[Math.floor(rand() * REASONS.length)]
      const daysAgo = Math.floor(rand() * 30)
      const at = new Date(Date.now() - daysAgo * 86_400_000)
      ops.push({
        updateOne: {
          filter: { _id: d.brandId, "emailList.email": d.email },
          update: {
            $set: {
              "emailList.$.bouncedAt":    at,
              "emailList.$.bounceReason": reason,
            },
            $inc: { "emailList.$.bounceCount": 1 },
          },
        },
      })
    }
  }

  if (ops.length === 0) {
    console.log("\nNothing to write.")
    await mongoose.disconnect()
    return
  }
  // Chunks de 500 pro Mongo não engasgar
  const CHUNK = 500
  let written = 0
  for (let i = 0; i < ops.length; i += CHUNK) {
    const slice = ops.slice(i, i + CHUNK)
    const r = await Brand.bulkWrite(slice, { ordered: false })
    written += r.modifiedCount || 0
  }
  console.log(`\n✓ wrote ${written} updates (${verifiedPlan.length} verified + ${bouncedPlan.length} bounced).`)
  await mongoose.disconnect()
}

main().catch((err) => { console.error(err); process.exit(1) })
