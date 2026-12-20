import { model, Schema, Types } from "mongoose"

const TalentTemplateSchema = new Schema({
  managerUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  creatorUserIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [] },
  defaultCreatorUserIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [] },
  availableToAll: { type: Boolean, default: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  type: { type: String, enum: ["initial", "followup", "opened_noreply", "signature"], default: "initial", index: true },
  signatureKey: { type: String, trim: true, maxlength: 60, default: "" },
  subject: { type: String, default: "", trim: true, maxlength: 500 },
  body: { type: String, required: true, trim: true, maxlength: 50000 },
}, { timestamps: true })

TalentTemplateSchema.index({ managerUserId: 1, updatedAt: -1 })

export type TalentTemplateDoc = {
  _id: Types.ObjectId
  managerUserId: Types.ObjectId
  creatorUserIds: Types.ObjectId[]
  defaultCreatorUserIds: Types.ObjectId[]
  availableToAll: boolean
  name: string
  type: "initial" | "followup" | "opened_noreply" | "signature"
  signatureKey?: string
  subject: string
  body: string
  createdAt: Date
  updatedAt: Date
}

export const TalentTemplate = model<TalentTemplateDoc>("TalentTemplate", TalentTemplateSchema)
