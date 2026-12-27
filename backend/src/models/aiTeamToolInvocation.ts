import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiTeamToolInvocationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  conversationId: { type: Schema.Types.ObjectId, ref: "AiTeamConversation", required: true },
  taskId: { type: String, required: true, maxlength: 48 },
  toolName: { type: String, required: true, maxlength: 100 },
  idempotencyKey: { type: String, required: true, maxlength: 180 },
  status: { type: String, enum: ["processing", "completed", "failed"], default: "processing", required: true },
  // Only compact result envelopes are stored; never persist recipient addresses here.
  result: { type: Schema.Types.Mixed, default: null },
  createdAt: { type: Date, default: Date.now, required: true },
  completedAt: { type: Date, default: null },
}, { timestamps: false })

AiTeamToolInvocationSchema.index(
  { userId: 1, conversationId: 1, taskId: 1, toolName: 1, idempotencyKey: 1 },
  { unique: true },
)
AiTeamToolInvocationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 })

export type AiTeamToolInvocationDoc = InferSchemaType<typeof AiTeamToolInvocationSchema> & { _id: Types.ObjectId }
export const AiTeamToolInvocation = model<AiTeamToolInvocationDoc>("AiTeamToolInvocation", AiTeamToolInvocationSchema)
