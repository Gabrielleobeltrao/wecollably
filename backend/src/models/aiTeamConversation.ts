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
  type: { type: String, enum: ["username_change", "affiliate_support_change", "template_change", "brand_email_send"], required: true },
  status: { type: String, enum: ["pending", "processing", "confirmed", "cancelled", "expired", "conflict", "failed"], default: "pending" },
  currentUsername: { type: String, default: null, maxlength: 30 },
  requestedUsername: { type: String, default: null, maxlength: 30 },
  currentCode: { type: String, default: null, maxlength: 20 },
  requestedCode: { type: String, default: null, maxlength: 20 },
  requestedOwnerName: { type: String, default: null, maxlength: 120 },
  templateOperation: { type: String, enum: ["create", "update", "delete", null], default: null },
  templateId: { type: Schema.Types.ObjectId, default: null },
  templateUpdatedAt: { type: Date, default: null },
  templateType: { type: String, enum: ["initial", "followup", "opened_noreply", null], default: null },
  templateName: { type: String, default: null, maxlength: 120 },
  templateTitle: { type: String, default: null, maxlength: 180 },
  templateBody: { type: String, default: null, maxlength: 12000 },
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", default: null },
  brandSendGoal: { type: String, default: null, maxlength: 800 },
  brandSendLanguage: { type: String, enum: ["pt", "en", null], default: null },
  brandSendSubject: { type: String, default: null, maxlength: 180 },
  brandSendText: { type: String, default: null, maxlength: 6000 },
  brandSendContactEmails: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  completedAt: { type: Date, default: null },
}, { _id: false })

const AiTeamConversationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 80, default: "New conversation" },
  messages: { type: [AiTeamMessageSchema], default: [] },
  // Pending chat workflows. Account mutations use explicit confirmation;
  // brand sends wait for an explicit set of eligible contact selections when needed.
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
