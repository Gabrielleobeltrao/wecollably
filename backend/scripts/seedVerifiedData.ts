// Adiciona lastDeliveredAt no PRIMEIRO email de cada brand que já tem bounce
// no último email — pra UI ter casos verde + cinza + vermelho variados.
//
//   npx tsx scripts/seedVerifiedData.ts
//
// Idempotente: skipa brands cujo firstEmail já tem lastDeliveredAt.

import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { Brand } from "../src/models/brand.js"

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") {
    throw new Error(`SAFETY ABORT: connected to "${mongoose.connection.name}"`)
  }
  // Pega brands que têm pelo menos 1 email com bouncedAt (= já foi tocado pelo
  // seed de bounce) e cujo PRIMEIRO email ainda não tem lastDeliveredAt.
  const candidates = await Brand.find({
    "emailList.bouncedAt": { $type: "date" },
  }).lean() as any[]

  console.log(`Found ${candidates.length} brands with bounces.`)
  let updated = 0
  for (const b of candidates) {
    const first = b.emailList[0]
    if (!first || first.lastDeliveredAt) continue
    const daysAgo = Math.floor(Math.random() * 14)
    const at = new Date(Date.now() - daysAgo * 86_400_000)
    const r = await Brand.updateOne(
      { _id: b._id, "emailList.email": first.email },
      { $set: { "emailList.$.lastDeliveredAt": at } },
    )
    if (r.modifiedCount > 0) updated++
  }
  console.log(`✓ marked ${updated} email(s) as verified (lastDeliveredAt set).`)
  await mongoose.disconnect()
}

main().catch((err) => { console.error(err); process.exit(1) })
