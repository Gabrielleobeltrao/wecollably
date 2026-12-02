import { model, Schema, Types } from "mongoose"

export const BUSINESS_MEMBER_ROLES = ["owner", "admin", "sender", "viewer"] as const
export type BusinessMemberRole = typeof BUSINESS_MEMBER_ROLES[number]

const BusinessMembershipSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true },
  userId: { type: String, required: true },
  role: { type: String, enum: BUSINESS_MEMBER_ROLES, required: true },
  status: { type: String, enum: ["active", "suspended", "removed"], default: "active", index: true },
  invitedByUserId: { type: String, default: null },
  joinedAt: { type: Date, default: Date.now },
}, { timestamps: true })

BusinessMembershipSchema.index({ workspaceId: 1, userId: 1 }, { unique: true })
BusinessMembershipSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { status: "active" } })

export type BusinessMembershipDoc = {
  _id: Types.ObjectId
  workspaceId: Types.ObjectId
  userId: string
  role: BusinessMemberRole
  status: "active" | "suspended" | "removed"
  invitedByUserId: string | null
  joinedAt: Date
}

export const BusinessMembership = model<BusinessMembershipDoc>("BusinessMembership", BusinessMembershipSchema)
