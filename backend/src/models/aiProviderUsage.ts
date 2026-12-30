import { Schema, model, Types, InferSchemaType } from "mongoose"

const AiProviderUsageSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
  traceId: { type: String, default: null, maxlength: 80, index: true },
  provider: { type: String, enum: ["voyage", "openai"], required: true, index: true },
  operation: { type: String, required: true, maxlength: 100, index: true },
  model: { type: String, required: true, maxlength: 100 },
  unit: { type: String, enum: ["token", "minute"], required: true },
  quantity: { type: Number, min: 0, required: true },
  unitRateUsd: { type: Number, min: 0, default: null },
  estimatedCostUsd: { type: Number, min: 0, default: null },
  durationMs: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: ["succeeded", "failed"], default: "succeeded" },
  providerRequestId: { type: String, default: null, maxlength: 120 },
  errorCode: { type: String, default: null, maxlength: 100 },
  createdAt: { type: Date, default: Date.now, index: true },
}, { timestamps: false })

AiProviderUsageSchema.index({ provider: 1, createdAt: -1 })
AiProviderUsageSchema.index({ userId: 1, createdAt: -1 })

export type AiProviderUsageDoc = InferSchemaType<typeof AiProviderUsageSchema> & { _id: Types.ObjectId }
export const AiProviderUsage = model<AiProviderUsageDoc>("AiProviderUsage", AiProviderUsageSchema)
