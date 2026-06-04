// Marca alguns emails como bounced em wecollably_dev pra UI Admin mostrar
// os ícones de validação. Idempotente — re-rodar não duplica nada.
//
//   npx tsx scripts/seedBounceData.ts          → dry run
//   npx tsx scripts/seedBounceData.ts --apply  → aplica
//
// Distribui: pega as primeiras N brands com >= 2 emails, marca o ÚLTIMO email
// de cada como bounced com uma reason rotativa.

import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { Brand } from "../src/models/brand.js"

const APPLY = process.argv.includes("--apply")
const BRANDS_TO_TOUCH = 10
const REASONS = [
  "Mailbox does not exist",
  "Mailbox full",
  "Address suppressed by recipient server",
  "Hard bounce — invalid address",
  "Soft bounce — temporary failure",
]

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") {
    throw new Error(`SAFETY ABORT: connected to "${mongoose.connection.name}", expected "wecollably_dev"`)
  }
  console.log(`✓ connected to ${mongoose.connection.name}`)

  // Acha brands com 2+ emails que ainda não tenham nenhum bounce
  const candidates = await Brand.find({
    "emailList.1": { $exists: true },                  // tem pelo menos 2 emails
    "emailList.bouncedAt": { $not: { $type: "date" } }, // nenhum email já marcado
  }).limit(BRANDS_TO_TOUCH).lean() as any[]

  if (candidates.length === 0) {
    console.log("ℹ no brands without bounces and with 2+ emails — nothing to seed.")
    await mongoose.disconnect()
    return
  }

  console.log(`Found ${candidates.length} candidate brand(s). Plan:`)
  for (let i = 0; i < candidates.length; i++) {
    const b = candidates[i]
    const targetIdx = b.emailList.length - 1   // último email da brand
    const targetEmail = b.emailList[targetIdx].email
    const reason = REASONS[i % REASONS.length]
    console.log(`  - ${b.name}  →  bounce "${targetEmail}"  reason="${reason}"`)
  }

  if (!APPLY) {
    console.log("\nDRY RUN — nothing changed. Re-run with --apply to mark these emails as bounced.")
    await mongoose.disconnect()
    return
  }

  // Aplica
  let marked = 0
  for (let i = 0; i < candidates.length; i++) {
    const b = candidates[i]
    const targetIdx = b.emailList.length - 1
    const targetEmail = b.emailList[targetIdx].email
    const reason = REASONS[i % REASONS.length]
    const r = await Brand.updateOne(
      { _id: b._id, "emailList.email": targetEmail },
      {
        $set: {
          "emailList.$.bouncedAt":    new Date(),
          "emailList.$.bounceReason": reason,
        },
        $inc: { "emailList.$.bounceCount": 1 },
      },
    )
    if (r.modifiedCount > 0) marked++
  }

  // Pra dar variedade na UI: marca o PRIMEIRO email de cada brand como
  // verified (lastDeliveredAt). Assim cada brand tem: 1 verified + 1 bounced
  // + (resto sem nada = cinza).
  let verified = 0
  for (const b of candidates) {
    const firstEmail = b.emailList[0].email
    // Spread random nos últimos 14 dias pra simular cadência real
    const daysAgo = Math.floor(Math.random() * 14)
    const at = new Date(Date.now() - daysAgo * 86_400_000)
    const r = await Brand.updateOne(
      { _id: b._id, "emailList.email": firstEmail },
      { $set: { "emailList.$.lastDeliveredAt": at } },
    )
    if (r.modifiedCount > 0) verified++
  }

  console.log(`\n✓ marked ${marked} email(s) as bounced + ${verified} as verified.`)
  console.log("Open /adm/brands no app pra ver os ícones verde/vermelho/cinza.")
  await mongoose.disconnect()
}

main().catch((err) => { console.error(err); process.exit(1) })
