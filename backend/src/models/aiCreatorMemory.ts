import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiCreatorMemorySchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  demoSeedId: { type: String, default: null, maxlength: 80 },
  demoSeedKey: { type: String, default: null, maxlength: 120 },
  agentId: { type: String, default: "general-manager", index: true },
  sourceType: { type: String, enum: ["legacy", "explicit", "inferred", "observed"], default: "legacy" },
  evidenceCount: { type: Number, min: 0, default: 0 },
  evidence: { type: [{ kind: { type: String, maxlength: 40 }, sourceId: { type: String, maxlength: 120 }, note: { type: String, maxlength: 240 }, observedAt: { type: Date, default: Date.now } }], default: [] },
  disabledAt: { type: Date, default: null },
  enabled: { type: Boolean, default: true },
  key: { type: String, required: true, trim: true, maxlength: 80 },
  category: { type: String, enum: ["creator_preference", "representation", "communication", "business_rule", "goal", "other"], required: true },
  value: { type: String, required: true, trim: true, maxlength: 500 },
  status: { type: String, enum: ["active", "forgotten"], default: "active", index: true },
  confidence: { type: Number, min: 0, max: 1, default: 0.8 },
  sourceConversationId: { type: Schema.Types.ObjectId, ref: "AiTeamConversation", default: null },
  sourceMessageId: { type: Schema.Types.ObjectId, default: null },
  lastMentionedAt: { type: Date, default: Date.now },
  forgottenAt: { type: Date, default: null },
  revisions: { type: [{ value: { type: String, maxlength: 500 }, changedAt: { type: Date, default: Date.now }, sourceConversationId: { type: Schema.Types.ObjectId, default: null } }], default: [] },
}, { timestamps: true })

AiCreatorMemorySchema.index({ userId: 1, agentId: 1, key: 1 }, { unique: true })
AiCreatorMemorySchema.index({ userId: 1, agentId: 1, status: 1, updatedAt: -1 })

export type AiCreatorMemoryDoc = InferSchemaType<typeof AiCreatorMemorySchema> & { _id: Types.ObjectId }
export const AiCreatorMemory = model<AiCreatorMemoryDoc>("AiCreatorMemory", AiCreatorMemorySchema)

/**
 * Normalize memories written before agent-scoped learning and replace their
 * legacy creator/key uniqueness rule. MongoDB does not remove obsolete
 * indexes when a Mongoose schema changes, so this must run before serving.
 */
export async function ensureAiCreatorMemoryIndexes(): Promise<void> {
  const collection = AiCreatorMemory.collection
  await collection.updateMany(
    { $or: [{ agentId: { $exists: false } }, { agentId: null }, { agentId: "" }] },
    { $set: { agentId: "general-manager" } },
  )

  // Install the agent-scoped constraint before removing the older constraint.
  await AiCreatorMemory.createIndexes()

  const indexes = await collection.indexes()
  const legacy = indexes.find((index) => index.name === "userId_1_key_1")
  if (!legacy) return

  const keys = Object.entries(legacy.key ?? {})
  const isLegacyUnique = legacy.unique === true
    && keys.length === 2
    && keys[0]?.[0] === "userId" && keys[0]?.[1] === 1
    && keys[1]?.[0] === "key" && keys[1]?.[1] === 1
  if (!isLegacyUnique) throw new Error("unexpected_ai_creator_memory_legacy_index_definition")

  await collection.dropIndex("userId_1_key_1")
}

const AiCreatorMemoryEventSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  action: { type: String, enum: ["upsert", "forget", "restore", "disable", "enable", "correct", "update"], required: true },
  key: { type: String, default: "", maxlength: 80 },
  status: { type: String, enum: ["succeeded", "failed", "skipped"], required: true },
  detail: { type: String, default: "", maxlength: 300 },
  conversationId: { type: Schema.Types.ObjectId, ref: "AiTeamConversation", default: null },
  memoryId: { type: Schema.Types.ObjectId, ref: "AiCreatorMemory", default: null },
}, { timestamps: true })

AiCreatorMemoryEventSchema.index({ userId: 1, createdAt: -1 })
export const AiCreatorMemoryEvent = model("AiCreatorMemoryEvent", AiCreatorMemoryEventSchema)
