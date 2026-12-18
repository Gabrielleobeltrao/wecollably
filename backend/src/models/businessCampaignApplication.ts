import { model, Schema, Types } from "mongoose"

const BusinessCampaignApplicationSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true, index: true },
  campaignId: { type: Schema.Types.ObjectId, ref: "BusinessCampaign", required: true, index: true },
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", required: true, index: true },
  creatorUserId: { type: String, required: true, index: true },
  message: { type: String, default: "", trim: true, maxlength: 2000 },
  proposedRateUsd: { type: Number, min: 0, max: 1_000_000, default: null },
  applicationFormId: { type: Schema.Types.ObjectId, ref: "EmailForm", default: null },
  formName: { type: String, default: "" },
  fieldsSnapshot: { type: [new Schema({ id: String, label: String, type: String, required: Boolean, options: [String] }, { _id: false })], default: [] },
  answers: { type: Schema.Types.Mixed, default: null },
  status: { type: String, enum: ["pending", "accepted", "declined", "withdrawn"], default: "pending", index: true },
  businessConversationId: { type: Schema.Types.ObjectId, ref: "BusinessConversation", default: null },
  businessContactConversationId: { type: Schema.Types.ObjectId, ref: "BusinessConversation", default: null },
  decidedAt: { type: Date, default: null },
  decidedByUserId: { type: String, default: null },
  decisionNote: { type: String, default: "", trim: true, maxlength: 1200 },
  notificationDeliveryId: { type: String, default: null },
  businessNotifiedAt: { type: Date, default: null },
  creatorNotifiedAt: { type: Date, default: null },
  decisionNotificationDeliveryId: { type: String, default: null },
}, { timestamps: true })

BusinessCampaignApplicationSchema.index({ campaignId: 1, creatorUserId: 1 }, { unique: true })
BusinessCampaignApplicationSchema.index({ workspaceId: 1, campaignId: 1, createdAt: -1 })
BusinessCampaignApplicationSchema.index({ creatorUserId: 1, createdAt: -1 })

export type BusinessCampaignApplicationStatus = "pending" | "accepted" | "declined" | "withdrawn"
export type BusinessCampaignApplicationDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  campaignId: Types.ObjectId
  brandId: Types.ObjectId
  creatorUserId: string
  message: string
  proposedRateUsd: number | null
  status: BusinessCampaignApplicationStatus
  businessConversationId: Types.ObjectId | null
  businessContactConversationId: Types.ObjectId | null
  decidedAt: Date | null
  decidedByUserId: string | null
  decisionNote: string
  notificationDeliveryId: string | null
  businessNotifiedAt: Date | null
  creatorNotifiedAt: Date | null
  decisionNotificationDeliveryId: string | null
  createdAt: Date
  updatedAt: Date
}

export const BusinessCampaignApplication = model<BusinessCampaignApplicationDoc>("BusinessCampaignApplication", BusinessCampaignApplicationSchema)
