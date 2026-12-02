import { model, Schema, Types } from "mongoose"
import { BUSINESS_MEMBER_ROLES } from "./businessMembership.js"

const INVITABLE_ROLES = BUSINESS_MEMBER_ROLES.filter((role) => role !== "owner")

const BusinessInvitationSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  role: { type: String, enum: INVITABLE_ROLES, required: true },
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
  email: string
  role: "admin" | "sender" | "viewer"
  tokenHash: string
  status: "pending" | "accepted" | "revoked"
  invitedByUserId: string
  acceptedByUserId: string | null
  acceptedAt: Date | null
  expiresAt: Date
}

export const BusinessInvitation = model<BusinessInvitationDoc>("BusinessInvitation", BusinessInvitationSchema)
