import { model, Schema, Types } from "mongoose"
import { BUSINESS_ACCESS_PERMISSIONS_SCHEMA, BUSINESS_MEMBER_ROLES, type BusinessAccessPermissions } from "./businessMembership.js"

const INVITABLE_ROLES = BUSINESS_MEMBER_ROLES.filter((role) => role !== "owner")

const BusinessInvitationSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true },
  firstName: { type: String, default: "", trim: true, maxlength: 80 },
  lastName: { type: String, default: "", trim: true, maxlength: 80 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  recoveryEmail: { type: String, default: null, lowercase: true, trim: true, maxlength: 254 },
  role: { type: String, enum: INVITABLE_ROLES, required: true },
  customRoleId: { type: Schema.Types.ObjectId, default: null },
  permissions: { type: BUSINESS_ACCESS_PERMISSIONS_SCHEMA, default: undefined },
  roleBasePermissions: { type: BUSINESS_ACCESS_PERMISSIONS_SCHEMA, default: undefined },
  permissionOverrides: { type: Schema.Types.Mixed, default: undefined },
  showEmailToCreators: { type: Boolean, default: false },
  tokenHash: { type: String, required: true, unique: true, select: false },
  status: { type: String, enum: ["pending", "accepted", "revoked"], default: "pending", index: true },
  invitedByUserId: { type: String, required: true },
  acceptedByUserId: { type: String, default: null },
  acceptedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true, index: true },
}, { timestamps: true })

BusinessInvitationSchema.index({ workspaceId: 1, email: 1, status: 1 })

export type BusinessInvitationDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  firstName: string
  lastName: string
  email: string
  recoveryEmail: string | null
  role: "admin" | "sender" | "viewer" | "custom"
  customRoleId?: Types.ObjectId | null
  permissions?: BusinessAccessPermissions
  roleBasePermissions?: BusinessAccessPermissions
  permissionOverrides?: Record<string, unknown>
  showEmailToCreators?: boolean
  tokenHash: string
  status: "pending" | "accepted" | "revoked"
  invitedByUserId: string
  acceptedByUserId: string | null
  acceptedAt: Date | null
  expiresAt: Date
}

export const BusinessInvitation = model<BusinessInvitationDoc>("BusinessInvitation", BusinessInvitationSchema)
