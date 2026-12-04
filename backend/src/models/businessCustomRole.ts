import { model, Schema, Types } from "mongoose"
import { BUSINESS_ACCESS_PERMISSIONS_SCHEMA, type BusinessAccessPermissions } from "./businessMembership.js"

const BusinessCustomRoleSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  normalizedName: { type: String, required: true, lowercase: true, trim: true, maxlength: 60 },
  description: { type: String, default: "", trim: true, maxlength: 240 },
  permissions: { type: BUSINESS_ACCESS_PERMISSIONS_SCHEMA, required: true },
  createdByUserId: { type: String, required: true },
  updatedByUserId: { type: String, required: true },
}, { timestamps: true })

BusinessCustomRoleSchema.index({ workspaceId: 1, normalizedName: 1 }, { unique: true })

export type BusinessCustomRoleDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  name: string
  normalizedName: string
  description: string
  permissions: BusinessAccessPermissions
  createdByUserId: string
  updatedByUserId: string
  createdAt: Date
  updatedAt: Date
}

export const BusinessCustomRole = model<BusinessCustomRoleDoc>("BusinessCustomRole", BusinessCustomRoleSchema)
