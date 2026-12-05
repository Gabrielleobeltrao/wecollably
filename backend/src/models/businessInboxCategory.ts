import { model, Schema, Types } from "mongoose"

const BusinessInboxCategorySchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 40 },
  normalizedName: { type: String, required: true, trim: true, lowercase: true },
  color: { type: String, required: true, default: "#5e51a8" },
  icon: { type: String, enum: ["tag", "calendar", "gift", "briefcase", "users"], default: "tag" },
  systemKey: { type: String, enum: ["team"], default: null },
}, { timestamps: true })

BusinessInboxCategorySchema.index({ workspaceId: 1, normalizedName: 1 }, { unique: true })
BusinessInboxCategorySchema.index(
  { workspaceId: 1, systemKey: 1 },
  { unique: true, partialFilterExpression: { systemKey: "team" } },
)

export type BusinessInboxCategoryDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  name: string
  normalizedName: string
  color: string
  icon: "tag" | "calendar" | "gift" | "briefcase" | "users"
  systemKey: "team" | null
  createdAt: Date
  updatedAt: Date
}

export const BusinessInboxCategory = model<BusinessInboxCategoryDoc>("BusinessInboxCategory", BusinessInboxCategorySchema)
