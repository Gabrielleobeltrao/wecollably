import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { Brand } from "../src/models/brand.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"

/**
 * Busca brands com nome contendo "test" (case-insensitive) e mostra
 * detalhes pra decidir o que apagar. Só leitura.
 */
async function main() {
  await connectDB()
  console.log(`DB: ${mongoose.connection.name}`)

  const brands = await Brand.find({ name: /test/i })
    .select("_id name nameLower createdAt stats emailList tags")
    .lean()

  if (brands.length === 0) {
    console.log("No brands matching /test/i found.")
    await mongoose.disconnect()
    return
  }

  for (const b of brands) {
    const convCount = await Conversation.countDocuments({ brandId: b._id })
    const msgCount  = await Message.aggregate([
      { $lookup: { from: "conversations", localField: "conversationId", foreignField: "_id", as: "c" } },
      { $unwind: "$c" },
      { $match: { "c.brandId": b._id } },
      { $count: "n" },
    ]).then(r => r[0]?.n || 0)

    console.log("---")
    console.log("id:        ", b._id)
    console.log("name:      ", b.name)
    console.log("createdAt: ", b.createdAt)
    console.log("tags:      ", b.tags)
    console.log("emailList: ", b.emailList?.length || 0, "emails")
    console.log("stats:     ", b.stats)
    console.log("conversations:", convCount)
    console.log("messages:     ", msgCount)
  }

  await mongoose.disconnect()
}
main().catch(e => { console.error(e); process.exit(1) })
