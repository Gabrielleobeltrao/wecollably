import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { Brand, computeBrandScore } from "../src/models/brand.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"

/**
 * Backfill de Brand.stats — calcula os 3 counts a partir do estado atual
 * das collections conversation/message e setta stats.{conversationCount,
 * replyCount, openCount, score} em cada brand.
 *
 * Idempotente — pode rodar de novo sem dobrar.
 *
 * Uso: npx tsx scripts/backfillBrandStats.ts [--dry-run]
 */
async function main() {
  const dryRun = process.argv.includes("--dry-run")
  await connectDB()
  console.log(`Connected to DB: ${mongoose.connection.name}`)
  if (dryRun) console.log("DRY RUN — no writes")

  // 1. Counts só incluem conversas com pelo menos um envio outbound.
  // Conversas criadas por um e-mail recebido espontaneamente não são
  // outreach e não devem inflar o reply rate da brand.
  console.log("Aggregating conversation/reply counts...")
  const convAgg = await Conversation.aggregate([
    { $match: { brandId: { $ne: null } } },
    {
      $lookup: {
        from: "messages",
        let: { conversationId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$conversationId", "$$conversationId"] },
                  { $eq: ["$direction", "outbound"] },
                ],
              },
            },
          },
          { $limit: 1 },
          { $project: { _id: 1 } },
        ],
        as: "outboundMessages",
      },
    },
    { $match: { "outboundMessages.0": { $exists: true } } },
    {
      $group: {
        _id: "$brandId",
        conversationCount: { $sum: 1 },
        replyCount: { $sum: { $cond: [{ $eq: ["$status", "replied"] }, 1, 0] } },
      },
    },
  ])

  // 2. openCount: conta mensagens com firstOpenAt, joinando pra brandId via conversation
  console.log("Aggregating open counts...")
  const openAgg = await Message.aggregate([
    { $match: { direction: "outbound", firstOpenAt: { $ne: null } } },
    { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "c" } },
    { $unwind: "$c" },
    { $group: { _id: "$c.brandId", openCount: { $sum: 1 } } },
  ])

  // Junta os 2 agregados num map { brandId → stats }
  const statsMap = new Map<string, { conversationCount: number; replyCount: number; openCount: number }>()
  for (const r of convAgg) {
    if (!r._id) continue
    statsMap.set(String(r._id), {
      conversationCount: r.conversationCount || 0,
      replyCount: r.replyCount || 0,
      openCount: 0,
    })
  }
  for (const r of openAgg) {
    if (!r._id) continue
    const k = String(r._id)
    const cur = statsMap.get(k) || { conversationCount: 0, replyCount: 0, openCount: 0 }
    cur.openCount = r.openCount || 0
    statsMap.set(k, cur)
  }

  console.log(`Computed stats for ${statsMap.size} brands with activity.`)

  // Para brands sem atividade, zeramos stats também (idempotência).
  const allBrandIds = await Brand.find().select("_id").lean()
  let updated = 0
  let skipped = 0
  const now = new Date()

  for (const b of allBrandIds) {
    const k = String(b._id)
    const s = statsMap.get(k) || { conversationCount: 0, replyCount: 0, openCount: 0 }
    const score = computeBrandScore(s)
    if (dryRun) {
      if (s.conversationCount || s.replyCount || s.openCount) {
        console.log(`  ${k}: ${s.conversationCount}c / ${s.replyCount}r / ${s.openCount}o → score ${score}`)
      }
      continue
    }
    try {
      await Brand.updateOne(
        { _id: b._id },
        {
          $set: {
            "stats.conversationCount": s.conversationCount,
            "stats.replyCount":        s.replyCount,
            "stats.openCount":         s.openCount,
            "stats.score":             score,
            "stats.updatedAt":         now,
          },
        },
      )
      updated++
    } catch (e: any) {
      console.error(`Failed to update ${k}:`, e.message)
      skipped++
    }
  }

  console.log(`Done. updated=${updated} skipped=${skipped}`)
  await mongoose.disconnect()
}

main().catch((e) => { console.error(e); process.exit(1) })
