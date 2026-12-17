import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiCreatorMemorySchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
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

AiCreatorMemorySchema.index({ userId: 1, key: 1 }, { unique: true })
AiCreatorMemorySchema.index({ userId: 1, status: 1, updatedAt: -1 })

export type AiCreatorMemoryDoc = InferSchemaType<typeof AiCreatorMemorySchema> & { _id: Types.ObjectId }
export const AiCreatorMemory = model<AiCreatorMemoryDoc>("AiCreatorMemory", AiCreatorMemorySchema)

const AiCreatorMemoryEventSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  action: { type: String, enum: ["upsert", "forget", "restore"], required: true },
  key: { type: String, default: "", maxlength: 80 },
  status: { type: String, enum: ["succeeded", "failed", "skipped"], required: true },
  detail: { type: String, default: "", maxlength: 300 },
  conversationId: { type: Schema.Types.ObjectId, ref: "AiTeamConversation", default: null },
  memoryId: { type: Schema.Types.ObjectId, ref: "AiCreatorMemory", default: null },
}, { timestamps: true })

AiCreatorMemoryEventSchema.index({ userId: 1, createdAt: -1 })
export const AiCreatorMemoryEvent = model("AiCreatorMemoryEvent", AiCreatorMemoryEventSchema)
