import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiCreditEventSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  eventKey: { type: String, required: true, maxlength: 180 },
  kind: { type: String, enum: ["usage", "reservation", "reservation_reconcile", "reservation_release", "admin_adjustment", "cycle_grant"], required: true },
  status: { type: String, enum: ["pending", "reserved", "reconciled", "released", "recorded", "failed"], default: "pending", index: true },
  periodKey: { type: String, required: true, maxlength: 20, index: true },
  plan: { type: String, default: null, maxlength: 20 },
  allowanceCredits: { type: Number, min: 0, default: null },
  category: { type: String, required: true, maxlength: 64, index: true },
  provider: { type: String, default: null, maxlength: 40 },
  model: { type: String, default: null, maxlength: 100 },
  agentId: { type: String, default: null, maxlength: 80, index: true },
  tariffVersion: { type: String, required: true, maxlength: 40 },
  estimatedCostMicroUsd: { type: Number, min: 0, default: 0 },
  actualCostMicroUsd: { type: Number, min: 0, default: 0 },
  userAttributed: { type: Boolean, default: true, index: true },
  reservedMicroUsd: { type: Number, min: 0, default: 0 },
  inputTokens: { type: Number, min: 0, default: 0 },
  cachedInputTokens: { type: Number, min: 0, default: 0 },
  outputTokens: { type: Number, min: 0, default: 0 },
  failureCode: { type: String, default: null, maxlength: 100 },
  relatedEventKey: { type: String, default: null, maxlength: 180 },
  adminId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  reason: { type: String, default: null, maxlength: 500 },
  adminSnapshot: { type: Schema.Types.Mixed, default: null },
}, { timestamps: true })

AiCreditEventSchema.index({ userId: 1, eventKey: 1 }, { unique: true })
AiCreditEventSchema.index({ userId: 1, createdAt: -1 })
AiCreditEventSchema.index({ status: 1, updatedAt: 1 })

export type AiCreditEventDoc = InferSchemaType<typeof AiCreditEventSchema> & { _id: Types.ObjectId }
export const AiCreditEvent = model<AiCreditEventDoc>("AiCreditEvent", AiCreditEventSchema)
