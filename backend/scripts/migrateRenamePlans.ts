// One-off: renomeia os valores antigos do campo User.plan pros novos.
// Mapeamento:
//   starter  → pro
//   pro      → plus
//   pro_plus → max
// (free permanece free)
//
// Roda contra o DB conectado via MONGO_URI. Por padrão dry-run; passa
// --apply pra escrever.
//
//   npx tsx scripts/migrateRenamePlans.ts          # dry run
//   npx tsx scripts/migrateRenamePlans.ts --apply  # aplica

import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"

const APPLY = process.argv.includes("--apply")

// IMPORTANTE: aplica na ORDEM REVERSA do "shift up" pra não pisar nos próprios
// updates (se atualizasse starter→pro PRIMEIRO, depois pro→plus pegaria os
// que acabaram de virar pro). Por isso: max primeiro, depois plus, depois pro.
const RENAMES: Array<{ from: string; to: string }> = [
  { from: "pro_plus", to: "max"  },
  { from: "pro",      to: "plus" },
  { from: "starter",  to: "pro"  },
]

async function main() {
  await connectDB()
  console.log(`✓ connected to ${mongoose.connection.name}`)

  // Conta antes
  for (const r of RENAMES) {
    // @ts-expect-error - cluster ainda tem valor antigo aqui mesmo após mudar enum
    const count = await User.countDocuments({ plan: r.from })
    console.log(`  plan="${r.from}" → "${r.to}": ${count} user(s)`)
  }

  if (!APPLY) {
    console.log("\nDRY RUN — nothing changed. Re-run with --apply to migrate.")
    await mongoose.disconnect()
    return
  }

  // Aplica via $set direto (bypass do enum check do mongoose pra valores legados)
  for (const r of RENAMES) {
    const result = await User.collection.updateMany(
      { plan: r.from },
      { $set: { plan: r.to } },
    )
    console.log(`  ✓ ${r.from} → ${r.to}: matched=${result.matchedCount} modified=${result.modifiedCount}`)
  }

  await mongoose.disconnect()
}

main().catch((err) => { console.error(err); process.exit(1) })
