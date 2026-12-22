import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../bd.js"
import { Conversation } from "../models/conversation.js"
import { Message } from "../models/message.js"

// Safe-by-default backfill for the additive email ownership/actor fields.
// Run without --apply first, inspect the reported database and counts, and
// only then use --apply=true --expected-db=<exact reviewed database name>.
const args = Object.fromEntries(process.argv.slice(2).filter((arg) => arg.startsWith("--")).map((arg) => {
  const [key, ...rest] = arg.slice(2).split("=")
  return [key, rest.join("=") || "true"]
}))

async function main() {
  await connectDB()
  const dbName = mongoose.connection.name
  const [conversationsNeedingWorkspace, talentConversations, outboundMessagesMissingActor, managerAttributedMessages] = await Promise.all([
    Conversation.countDocuments({ $or: [{ workspaceType: { $exists: false } }, { workspaceType: null }, { talentManagerPrivate: true, workspaceType: { $ne: "talent" } }] }),
    Conversation.countDocuments({ talentManagerPrivate: true, talentManagerUserId: { $ne: null } }),
    Message.countDocuments({ direction: "outbound", $or: [{ actorUserId: { $exists: false } }, { actorUserId: null }] }),
    Message.countDocuments({ direction: "outbound", sentByTalentManagerUserId: { $ne: null } }),
  ])
  console.log(JSON.stringify({
    database: dbName,
    previewOnly: args.apply !== "true",
    conversationsNeedingWorkspace,
    talentConversations,
    outboundMessagesMissingActor,
    managerAttributedMessages,
  }, null, 2))

  if (args.apply !== "true") {
    console.log("Preview only. No database records were changed.")
    return
  }
  const expectedDb = String(args["expected-db"] || "").trim()
  if (!expectedDb) throw new Error("Apply requires --expected-db=<exact database name from preview>")
  if (dbName !== expectedDb) throw new Error(`Connected database mismatch: expected '${expectedDb}', got '${dbName}'. Nothing was changed.`)

  const talentConversationResult = await Conversation.collection.updateMany(
    { talentManagerPrivate: true, talentManagerUserId: { $ne: null }, workspaceType: { $ne: "talent" } },
    { $set: { workspaceType: "talent" } },
  )
  const creatorConversationResult = await Conversation.collection.updateMany(
    { $or: [{ workspaceType: { $exists: false } }, { workspaceType: null }], talentManagerPrivate: { $ne: true } },
    { $set: { workspaceType: "creator" } },
  )
  const managerActorResult = await Message.collection.updateMany(
    { direction: "outbound", sentByTalentManagerUserId: { $ne: null }, $or: [{ actorUserId: { $exists: false } }, { actorUserId: null }] },
    [{ $set: { actorUserId: "$sentByTalentManagerUserId" } }],
  )
  // Some legacy Talent messages were stored in a private manager-owned thread
  // before the actor field existed. Recover the actor from that stable thread
  // owner before treating remaining outbound messages as Creator-authored.
  const privateThreads: any[] = await Conversation.find({ talentManagerPrivate: true, talentManagerUserId: { $ne: null } })
    .select({ _id: 1, talentManagerUserId: 1 }).lean()
  const threadIdsByManager = new Map<string, mongoose.Types.ObjectId[]>()
  for (const thread of privateThreads) {
    const managerId = String(thread.talentManagerUserId)
    const ids = threadIdsByManager.get(managerId) || []
    ids.push(thread._id)
    threadIdsByManager.set(managerId, ids)
  }
  let privateThreadActorCount = 0
  for (const [managerId, threadIds] of threadIdsByManager) {
    for (let offset = 0; offset < threadIds.length; offset += 500) {
      const result = await Message.collection.updateMany(
        { conversationId: { $in: threadIds.slice(offset, offset + 500) }, direction: "outbound", $or: [{ actorUserId: { $exists: false } }, { actorUserId: null }] },
        { $set: { actorUserId: new mongoose.Types.ObjectId(managerId) } },
      )
      privateThreadActorCount += result.modifiedCount
    }
  }
  const creatorActorResult = await Message.collection.updateMany(
    { direction: "outbound", $or: [{ actorUserId: { $exists: false } }, { actorUserId: null }] },
    [{ $set: { actorUserId: "$userId" } }],
  )
  console.log(JSON.stringify({
    applied: true,
    conversationsUpdated: talentConversationResult.modifiedCount + creatorConversationResult.modifiedCount,
    outboundMessagesUpdated: managerActorResult.modifiedCount + privateThreadActorCount + creatorActorResult.modifiedCount,
    managerAttributedMessagesUpdated: managerActorResult.modifiedCount + privateThreadActorCount,
    creatorAttributedMessagesUpdated: creatorActorResult.modifiedCount,
  }, null, 2))
}

main().catch((error: any) => {
  console.error(`[email context migration] ${error?.message || error}`)
  process.exitCode = 1
}).finally(async () => {
  await mongoose.disconnect()
})
