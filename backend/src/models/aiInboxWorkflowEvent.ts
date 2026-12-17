import { Schema, model, Types, InferSchemaType } from "mongoose"

/** Durable handoff from shared inbox classification to one downstream workflow. */
const AiInboxWorkflowEventSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
  messageId: { type: Schema.Types.ObjectId, ref: "Message", required: true },
  contentHash: { type: String, required: true, maxlength: 64 },
  route: { type: String, enum: ["inbox-reply", "brand-opportunity", "outreach-followup"], required: true },
  status: { type: String, enum: ["queued", "processing", "scheduled", "completed", "skipped", "failed"], default: "queued", index: true },
  attemptCount: { type: Number, min: 0, default: 0 },
  nextAttemptAt: { type: Date, default: null, index: true },
  processingAt: { type: Date, default: null },
  lastErrorCode: { type: String, default: null, maxlength: 100 },
  executionId: { type: Schema.Types.ObjectId, ref: "AiTeamExecution", default: null },
  caseConversationId: { type: Schema.Types.ObjectId, ref: "AiTeamConversation", default: null },
  reminderDeliveredAt: { type: Date, default: null },
  queuedAt: { type: Date, default: Date.now, index: true },
  completedAt: { type: Date, default: null },
}, { timestamps: true, collection: "aiInboxWorkflowEvents" })

AiInboxWorkflowEventSchema.index({ userId: 1, messageId: 1, route: 1 }, { unique: true })
AiInboxWorkflowEventSchema.index({ status: 1, nextAttemptAt: 1, queuedAt: 1 })

export type AiInboxWorkflowEventDoc = InferSchemaType<typeof AiInboxWorkflowEventSchema> & { _id: Types.ObjectId }
export const AiInboxWorkflowEvent = model<AiInboxWorkflowEventDoc>("AiInboxWorkflowEvent", AiInboxWorkflowEventSchema)
