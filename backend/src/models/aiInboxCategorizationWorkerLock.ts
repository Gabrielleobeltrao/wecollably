import { Schema, model, Types, InferSchemaType } from "mongoose"

/** Cross-instance lease that keeps the platform categorization FIFO serial. */
const AiInboxCategorizationWorkerLockSchema = new Schema({
  key: { type: String, required: true, unique: true, default: "global", maxlength: 40 },
  leaseId: { type: String, default: null, maxlength: 80 },
  leaseUntil: { type: Date, default: null, index: true },
}, { timestamps: true, collection: "aiInboxCategorizationWorkerLocks" })

export type AiInboxCategorizationWorkerLockDoc = InferSchemaType<typeof AiInboxCategorizationWorkerLockSchema> & { _id: Types.ObjectId }
export const AiInboxCategorizationWorkerLock = model<AiInboxCategorizationWorkerLockDoc>("AiInboxCategorizationWorkerLock", AiInboxCategorizationWorkerLockSchema)
