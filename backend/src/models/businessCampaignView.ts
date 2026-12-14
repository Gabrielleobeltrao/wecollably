import { model, Schema, Types } from "mongoose"

const BusinessCampaignViewSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true, index: true },
  brandId: { type: Schema.Types.ObjectId, ref: "Brand", required: true, index: true },
  campaignId: { type: Schema.Types.ObjectId, ref: "BusinessCampaign", required: true, index: true },
  creatorUserId: { type: String, required: true, index: true },
}, { timestamps: true })

BusinessCampaignViewSchema.index({ campaignId: 1, creatorUserId: 1 }, { unique: true })
BusinessCampaignViewSchema.index({ workspaceId: 1, campaignId: 1 })

export type BusinessCampaignViewDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  brandId: Types.ObjectId
  campaignId: Types.ObjectId
  creatorUserId: string
  createdAt: Date
  updatedAt: Date
}

export const BusinessCampaignView = model<BusinessCampaignViewDoc>("BusinessCampaignView", BusinessCampaignViewSchema)
