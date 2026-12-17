import { Schema, model, Types, InferSchemaType } from "mongoose"

/** Durable FIFO work item for one account-owned inbox conversation. */
const AiInboxCategorizationJobSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
  // If a thread receives another reply while queued or processing, this points
  // at the newest inbound message whose context must be reflected in the label.
  messageId: { type: Schema.Types.ObjectId, ref: "Message", required: true },
  source: { type: String, enum: ["inbound_webhook", "categorization_backfill"], default: "inbound_webhook" },
  status: { type: String, enum: ["queued", "processing", "completed", "skipped", "failed"], default: "queued", index: true },
  queuedAt: { type: Date, default: Date.now, index: true },
  pendingQueuedAt: { type: Date, default: null },
  nextAttemptAt: { type: Date, default: null, index: true },
  claimedAt: { type: Date, default: null },
  claimId: { type: String, default: null, maxlength: 80 },
  attempts: { type: Number, default: 0, min: 0 },
  lastErrorCode: { type: String, default: null, maxlength: 100 },
  lastExecutionId: { type: Schema.Types.ObjectId, ref: "AiTeamExecution", default: null },
}, { timestamps: true, collection: "aiInboxCategorizationJobs" })

AiInboxCategorizationJobSchema.index({ userId: 1, conversationId: 1 }, { unique: true })
AiInboxCategorizationJobSchema.index({ status: 1, nextAttemptAt: 1, queuedAt: 1, _id: 1 })
AiInboxCategorizationJobSchema.index({ status: 1, claimedAt: 1 })

export type AiInboxCategorizationJobDoc = InferSchemaType<typeof AiInboxCategorizationJobSchema> & { _id: Types.ObjectId }
export const AiInboxCategorizationJob = model<AiInboxCategorizationJobDoc>("AiInboxCategorizationJob", AiInboxCategorizationJobSchema)
