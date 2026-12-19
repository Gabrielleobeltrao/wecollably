import { model, Schema, Types } from "mongoose"

const TalentManagerSchema = new Schema({
  managerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
  status: { type: String, enum: ["active", "paused"], default: "active", index: true },
  createdByAdminUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedByAdminUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true })

export type TalentManagerDoc = {
  _id: Types.ObjectId
  managerUserId: Types.ObjectId
  status: "active" | "paused"
  createdByAdminUserId: Types.ObjectId
  updatedByAdminUserId: Types.ObjectId
  createdAt: Date
  updatedAt: Date
}

export const TalentManager = model<TalentManagerDoc>("TalentManager", TalentManagerSchema)
