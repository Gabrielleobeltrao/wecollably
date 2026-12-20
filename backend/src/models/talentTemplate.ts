import { model, Schema, Types } from "mongoose"

const TalentTemplateAttachmentSchema = new Schema({
  filename: { type: String, required: true, trim: true, maxlength: 200 },
  contentType: { type: String, default: "application/octet-stream", maxlength: 120 },
  content: { type: String, required: true },
  size: { type: Number, min: 0, default: 0 },
}, { _id: false })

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
  attachments: { type: [TalentTemplateAttachmentSchema], default: [] },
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
  attachments: Array<{ filename: string; contentType: string; content: string; size: number }>
  createdAt: Date
  updatedAt: Date
}

export const TalentTemplate = model<TalentTemplateDoc>("TalentTemplate", TalentTemplateSchema)
