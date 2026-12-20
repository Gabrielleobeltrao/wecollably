import { model, Schema, Types } from "mongoose"

const TalentAdminEventSchema = new Schema({
  actorAdminUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  managerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  creatorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
  action: {
    type: String,
    enum: ["manager_enabled", "manager_paused", "manager_reactivated", "creator_linked", "creator_paused", "creator_reactivated", "creator_unlinked", "creator_reassigned"],
    required: true,
  },
  note: { type: String, default: "", maxlength: 240 },
}, { timestamps: { createdAt: true, updatedAt: false } })

TalentAdminEventSchema.index({ createdAt: -1 })

export type TalentAdminEventDoc = {
  _id: Types.ObjectId
  actorAdminUserId: Types.ObjectId
  managerUserId: Types.ObjectId
  creatorUserId: Types.ObjectId | null
  action: string
  note: string
  createdAt: Date
}

export const TalentAdminEvent = model<TalentAdminEventDoc>("TalentAdminEvent", TalentAdminEventSchema)
