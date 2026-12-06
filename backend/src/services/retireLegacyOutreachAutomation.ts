import mongoose from "mongoose"

const MIGRATION_ID = "retire_creator_outreach_campaigns_v1"

/**
 * Stops queued Creator outreach sequences before any follow-up scheduler starts.
 * Historical campaign and conversation documents are retained for audit; only
 * active sequence state is archived/cleared. Admin Email Center broadcasts use
 * separate collections and are intentionally untouched.
 */
export async function retireLegacyOutreachAutomation() {
  const migrations = mongoose.connection.collection("systemMigrations")
  const alreadyApplied = await migrations.findOne({ _id: MIGRATION_ID } as any)
  if (alreadyApplied) return

  const now = new Date()
  const campaigns = mongoose.connection.collection("campaigns")
  const conversations = mongoose.connection.collection("conversations")

  const archived = await campaigns.updateMany(
    { status: { $in: ["draft", "active", "paused"] } },
    {
      $set: {
        status: "archived",
        retiredAt: now,
        retiredReason: "creator_outreach_feature_removed",
      },
    },
  )

  const stopped = await conversations.updateMany(
    {
      $or: [
        { campaignId: { $exists: true, $ne: null } },
        { campaignIds: { $exists: true, $ne: [] } },
      ],
    },
    {
      $set: {
        nextFollowupAt: null,
        nextOnrFollowupAt: null,
        stopReason: "creator_outreach_feature_removed",
      },
    },
  )

  await migrations.updateOne(
    { _id: MIGRATION_ID } as any,
    {
      $set: {
        appliedAt: now,
        archivedCampaigns: archived.modifiedCount,
        stoppedConversations: stopped.modifiedCount,
      },
    },
    { upsert: true },
  )

  console.info(
    `[migration] retired Creator outreach automation: ${archived.modifiedCount} campaigns archived, ${stopped.modifiedCount} conversations stopped`,
  )
}
