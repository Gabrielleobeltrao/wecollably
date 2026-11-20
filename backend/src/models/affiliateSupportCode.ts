import { Schema, model } from "mongoose"

const AffiliateSupportCodeSchema = new Schema(
  {
    ownerUserId: { type: String, required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    label: { type: String, default: "", trim: true, maxlength: 50 },
    active: { type: Boolean, default: true },
    createdByUserId: { type: String, required: true },
    deactivatedAt: { type: Date, default: null },
    deactivatedByUserId: { type: String, default: null },
  },
  { timestamps: true, collection: "affiliate_support_codes" },
)

AffiliateSupportCodeSchema.index({ code: 1 }, { unique: true })
AffiliateSupportCodeSchema.index({ ownerUserId: 1, active: 1, createdAt: -1 })

export const AffiliateSupportCode = model("AffiliateSupportCode", AffiliateSupportCodeSchema)
