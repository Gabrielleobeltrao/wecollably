import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiTeamMessageSchema = new Schema({
  role: { type: String, enum: ["user", "assistant"], required: true },
  content: { type: String, required: true, maxlength: 6000 },
  executionId: { type: Schema.Types.ObjectId, ref: "AiTeamExecution", default: null },
  // Small structured UI result payloads (brand recommendations, saved draft
  // links, profile update summary). Never used as trusted execution input.
  metadata: { type: Schema.Types.Mixed, default: null },
  model: { type: String, default: null, maxlength: 80 },
  inputTokens: { type: Number, min: 0, default: 0 },
  outputTokens: { type: Number, min: 0, default: 0 },
  creditsCharged: { type: Number, min: 0, default: 0 },
  estimatedCostUsd: { type: Number, min: 0, default: null },
  createdAt: { type: Date, default: Date.now },
}, { timestamps: false })

const AiTeamPendingActionSchema = new Schema({
  actionId: { type: String, required: true, maxlength: 48 },
  type: { type: String, enum: ["username_change", "affiliate_support_change"], required: true },
  status: { type: String, enum: ["pending", "confirmed", "cancelled", "expired", "conflict"], default: "pending" },
  currentUsername: { type: String, default: null, maxlength: 30 },
  requestedUsername: { type: String, default: null, maxlength: 30 },
  currentCode: { type: String, default: null, maxlength: 20 },
  requestedCode: { type: String, default: null, maxlength: 20 },
  requestedOwnerName: { type: String, default: null, maxlength: 120 },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  completedAt: { type: Date, default: null },
}, { _id: false })

const AiTeamConversationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 80, default: "New conversation" },
  messages: { type: [AiTeamMessageSchema], default: [] },
  // Sensitive changes are proposed by the assistant, but the server only
  // applies them after a separate, explicit user confirmation.
  pendingActions: { type: [AiTeamPendingActionSchema], default: [] },
  unreadCount: { type: Number, min: 0, default: 0 },
  // Automation-created threads have stable keys so a scheduler never creates
  // one new chat per run. Normal user conversations keep this null.
  systemKey: { type: String, default: null },
}, { timestamps: true })

AiTeamConversationSchema.index({ userId: 1, updatedAt: -1 })
AiTeamConversationSchema.index(
  { userId: 1, systemKey: 1 },
  { unique: true, partialFilterExpression: { systemKey: { $type: "string" } } },
)

export type AiTeamConversationDoc = InferSchemaType<typeof AiTeamConversationSchema> & { _id: Types.ObjectId }
export const AiTeamConversation = model<AiTeamConversationDoc>("AiTeamConversation", AiTeamConversationSchema)
