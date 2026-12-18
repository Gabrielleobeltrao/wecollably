import { model, Schema, Types } from "mongoose"

const ApplicationFormFieldSchema = new Schema({
  id: { type: String, required: true }, label: { type: String, required: true },
  type: { type: String, enum: ["text", "email", "number", "textarea", "select", "checkbox"], required: true },
  required: { type: Boolean, default: false }, options: { type: [String], default: [] },
}, { _id: false })
const ApplicationFormSnapshotSchema = new Schema({
  id: { type: Schema.Types.ObjectId, default: null }, name: { type: String, default: "" },
  description: { type: String, default: "" }, fields: { type: [ApplicationFormFieldSchema], default: [] },
}, { _id: false })

const CampaignCompensationSchema = new Schema({
  type: { type: String, enum: ["paid", "gift", "unpaid"], required: true },
  minUsd: { type: Number, min: 0, max: 1_000_000, default: null },
  maxUsd: { type: Number, min: 0, max: 1_000_000, default: null },
  details: { type: String, default: "", trim: true, maxlength: 1200 },
}, { _id: false })

const BusinessCampaignSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true, index: true },
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", required: true, index: true },
  createdByUserId: { type: String, required: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, trim: true, maxlength: 2000 },
  compensation: { type: CampaignCompensationSchema, required: true },
  deliverables: {
    type: [{ type: String, enum: ["video", "stories", "reels", "post", "in_person", "event", "other"] }],
    default: [],
  },
  deliverableNotes: { type: String, default: "", trim: true, maxlength: 1200 },
  applicationFormId: { type: Schema.Types.ObjectId, ref: "EmailForm", default: null },
  applicationFormSnapshot: { type: ApplicationFormSnapshotSchema, default: null },
  creatorSlots: { type: Number, min: 1, max: 1000, default: null },
  acceptedCount: { type: Number, min: 0, default: 0 },
  applicationDeadline: { type: Date, default: null, index: true },
  status: { type: String, enum: ["draft", "open", "closed", "archived"], default: "draft", index: true },
}, { timestamps: true })

BusinessCampaignSchema.index({ workspaceId: 1, status: 1, updatedAt: -1 })
BusinessCampaignSchema.index({ brandId: 1, status: 1, applicationDeadline: 1 })

export type CampaignDeliverable = "video" | "stories" | "reels" | "post" | "in_person" | "event" | "other"
export type BusinessCampaignStatus = "draft" | "open" | "closed" | "archived"
export type BusinessCampaignCompensationType = "paid" | "gift" | "unpaid"
export type BusinessCampaignDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  brandId: Types.ObjectId
  createdByUserId: string
  title: string
  description: string
  compensation: { type: BusinessCampaignCompensationType; minUsd: number | null; maxUsd: number | null; details: string }
  deliverables: CampaignDeliverable[]
  deliverableNotes: string
  applicationFormId: Types.ObjectId | null
  applicationFormSnapshot: { id: Types.ObjectId | null; name: string; description: string; fields: Array<{ id: string; label: string; type: "text" | "email" | "number" | "textarea" | "select" | "checkbox"; required: boolean; options: string[] }> } | null
  creatorSlots: number | null
  acceptedCount: number
  applicationDeadline: Date | null
  status: BusinessCampaignStatus
  createdAt: Date
  updatedAt: Date
}

export const BusinessCampaign = model<BusinessCampaignDoc>("BusinessCampaign", BusinessCampaignSchema)
