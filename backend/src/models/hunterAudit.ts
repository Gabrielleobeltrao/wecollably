import { Schema, model } from "mongoose"

const hunterAuditSchema = new Schema({
  action: { type: String, enum: ["discover", "domain_search", "domain_refresh", "contact_approved", "contact_rejected", "brand_created"], required: true, index: true },
  trigger: { type: String, enum: ["manual", "automatic", "system"], default: "manual", index: true },
  query: { type: String, default: "", maxlength: 300 },
  domain: { type: String, default: "", lowercase: true, maxlength: 253, index: true },
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", default: null, index: true },
  brandName: { type: String, default: "", maxlength: 160 },
  resultCount: { type: Number, default: 0 },
  newContacts: { type: Number, default: 0 },
  updatedContacts: { type: Number, default: 0 },
  removedContacts: { type: Number, default: 0 },
  successCount: { type: Number, default: 0 },
  lossCount: { type: Number, default: 0 },
  failureCount: { type: Number, default: 0 },
  outcome: { type: String, enum: ["success", "partial", "failed"], default: "success" },
  creditsUsed: { type: Number, default: 0 },
  cached: { type: Boolean, default: false },
  creditUnit: { type: String, default: "", maxlength: 40 },
  details: { type: [Schema.Types.Mixed], default: [] },
  actorUserId: { type: String, default: "", index: true },
}, { timestamps: true, collection: "hunterAudit" })

hunterAuditSchema.index({ createdAt: -1 })

export const HunterAudit = model("HunterAudit", hunterAuditSchema)
