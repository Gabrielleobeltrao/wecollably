import { Schema, model, InferSchemaType, Types } from "mongoose"

const InboxSummarySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    scope: { type: String, enum: ["active", "archived", "trash"], required: true },
    total: { type: Number, default: 0 },
    received: { type: Number, default: 0 },
    sent: { type: Number, default: 0 },
    followups: { type: Number, default: 0 },
    campaign: { type: Number, default: 0 },
    unread: { type: Number, default: 0 },
    thisWeek: { type: Number, default: 0 },
    computedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

InboxSummarySchema.index({ userId: 1, scope: 1 }, { unique: true })

export type InboxSummaryDoc = InferSchemaType<typeof InboxSummarySchema> & { _id: Types.ObjectId }
export const InboxSummaryCache = model<InboxSummaryDoc>("InboxSummaryCache", InboxSummarySchema)
