import { model, Schema, Types } from "mongoose"

export const BUSINESS_MEMBER_ROLES = ["owner", "admin", "sender", "viewer"] as const
export type BusinessMemberRole = typeof BUSINESS_MEMBER_ROLES[number]

export type BusinessMailboxPermission = {
  mailboxId: string
  canReadInbox: boolean
  canManageInbox: boolean
  canSendEmail: boolean
}

export type BusinessAccessPermissions = {
  canReadInbox: boolean
  canManageInbox: boolean
  canSendEmail: boolean
  canSearchCreators: boolean
  /** null means every present and future mailbox; [] means no mailbox. */
  mailboxIds: string[] | null
  /** Undefined keeps legacy global permissions; an array is an explicit per-mailbox policy. */
  mailboxPermissions?: BusinessMailboxPermission[]
}

const BUSINESS_MAILBOX_PERMISSION_SCHEMA = new Schema({
  mailboxId: { type: String, required: true },
  canReadInbox: { type: Boolean, default: false },
  canManageInbox: { type: Boolean, default: false },
  canSendEmail: { type: Boolean, default: false },
}, { _id: false })

export const BUSINESS_ACCESS_PERMISSIONS_SCHEMA = new Schema({
  canReadInbox: { type: Boolean, default: true },
  canManageInbox: { type: Boolean, default: false },
  canSendEmail: { type: Boolean, default: false },
  canSearchCreators: { type: Boolean, default: true },
  mailboxIds: { type: [String], default: null },
  mailboxPermissions: { type: [BUSINESS_MAILBOX_PERMISSION_SCHEMA], default: undefined },
}, { _id: false })

export function resolveBusinessAccessPermissions(member: any): BusinessAccessPermissions {
  const role = String(member?.role || "viewer")
  const stored = member?.permissions
  if (role === "owner" || role === "admin") {
    return { canReadInbox: true, canManageInbox: true, canSendEmail: true, canSearchCreators: true, mailboxIds: null }
  }
  const defaults = {
    canReadInbox: true,
    canManageInbox: role === "sender",
    canSendEmail: role === "sender",
    canSearchCreators: true,
  }
  const mailboxPermissions = Array.isArray(stored?.mailboxPermissions)
    ? stored.mailboxPermissions.map((permission: any) => ({
      mailboxId: String(permission.mailboxId),
      canReadInbox: permission.canReadInbox === true,
      canManageInbox: permission.canReadInbox === true && permission.canManageInbox === true,
      canSendEmail: permission.canReadInbox === true && permission.canSendEmail === true,
    }))
    : undefined
  if (mailboxPermissions) {
    const canReadInbox = mailboxPermissions.some((permission: BusinessMailboxPermission) => permission.canReadInbox)
    const canManageInbox = mailboxPermissions.some((permission: BusinessMailboxPermission) => permission.canManageInbox)
    const canSendEmail = mailboxPermissions.some((permission: BusinessMailboxPermission) => permission.canSendEmail)
    const mailboxIds = mailboxPermissions.filter((permission: BusinessMailboxPermission) => permission.canReadInbox).map((permission: BusinessMailboxPermission) => permission.mailboxId)
    return {
      canReadInbox,
      canManageInbox,
      canSendEmail,
      canSearchCreators: stored?.canSearchCreators ?? defaults.canSearchCreators,
      mailboxIds,
      mailboxPermissions,
    }
  }
  const canReadInbox = stored?.canReadInbox ?? defaults.canReadInbox
  const mailboxIds = Array.isArray(stored?.mailboxIds) ? stored.mailboxIds.map(String) : null
  return {
    canReadInbox,
    canManageInbox: canReadInbox && (stored?.canManageInbox ?? defaults.canManageInbox),
    canSendEmail: canReadInbox && (stored?.canSendEmail ?? defaults.canSendEmail),
    canSearchCreators: stored?.canSearchCreators ?? defaults.canSearchCreators,
    mailboxIds: canReadInbox ? mailboxIds : [],
  }
}

const BusinessMembershipSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true },
  userId: { type: String, required: true },
  role: { type: String, enum: BUSINESS_MEMBER_ROLES, required: true },
  permissions: { type: BUSINESS_ACCESS_PERMISSIONS_SCHEMA, default: undefined },
  // Public opt-in: expose this teammate's platform mailbox in the Creator brand directory.
  showEmailToCreators: { type: Boolean, default: false },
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
  permissions?: BusinessAccessPermissions
  showEmailToCreators?: boolean
  status: "active" | "suspended" | "removed"
  invitedByUserId: string | null
  joinedAt: Date
}

export const BusinessMembership = model<BusinessMembershipDoc>("BusinessMembership", BusinessMembershipSchema)
