import { model, Schema, Types } from "mongoose"

const TalentRelationshipSchema = new Schema({
  managerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  creatorUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  status: { type: String, enum: ["active", "paused", "ended"], default: "active", index: true },
  assignedByAdminUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedByAdminUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  endedAt: { type: Date, default: null },
}, { timestamps: true })

TalentRelationshipSchema.index({ managerUserId: 1, creatorUserId: 1 }, { unique: true })
TalentRelationshipSchema.index({ managerUserId: 1, status: 1, updatedAt: -1 })
TalentRelationshipSchema.index(
  { creatorUserId: 1 },
  { unique: true, partialFilterExpression: { status: "active" }, name: "one_active_talent_manager_per_creator" },
)

export type TalentRelationshipDoc = {
  _id: Types.ObjectId
  managerUserId: Types.ObjectId
  creatorUserId: Types.ObjectId
  status: "active" | "paused" | "ended"
  assignedByAdminUserId: Types.ObjectId
  updatedByAdminUserId: Types.ObjectId
  endedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export const TalentRelationship = model<TalentRelationshipDoc>("TalentRelationship", TalentRelationshipSchema)
