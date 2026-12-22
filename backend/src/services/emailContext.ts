import mongoose from "mongoose"

/**
 * Canonical email ownership metadata shared by Creator and Talent send paths.
 * `userId` remains the account whose mailbox owns the thread. A delegated
 * manager is recorded as the actor, never inferred from a username/address.
 */
export function conversationWorkspaceFields(talentManagerUserId?: unknown) {
  const rawManagerId = String(talentManagerUserId || "")
  if (mongoose.isValidObjectId(rawManagerId)) {
    return {
      workspaceType: "talent" as const,
      talentManagerPrivate: true,
      talentManagerUserId: new mongoose.Types.ObjectId(rawManagerId),
    }
  }
  return { workspaceType: "creator" as const }
}

export function outboundMessageActorFields(ownerUserId: unknown, talentManagerUserId?: unknown) {
  const rawOwnerId = String(ownerUserId || "")
  const rawManagerId = String(talentManagerUserId || "")
  const actorId = mongoose.isValidObjectId(rawManagerId) ? rawManagerId : rawOwnerId
  return {
    ...(mongoose.isValidObjectId(actorId) ? { actorUserId: new mongoose.Types.ObjectId(actorId) } : {}),
    ...(mongoose.isValidObjectId(rawManagerId) ? { sentByTalentManagerUserId: new mongoose.Types.ObjectId(rawManagerId) } : {}),
  }
}
