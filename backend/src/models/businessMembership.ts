import { model, Schema, Types } from "mongoose"

export const BUSINESS_MEMBER_ROLES = ["owner", "admin", "sender", "viewer", "custom"] as const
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
  canEditBusinessProfile: boolean
  canManageCreatorVisibility: boolean
  canManageTeam: boolean
  canManageRoles: boolean
  canViewCampaigns: boolean
  canCreateCampaigns: boolean
  canManageCampaignApplications: boolean
  /** @deprecated Legacy aggregate retained for stored-role compatibility. */
  canManageCampaigns: boolean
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
  canEditBusinessProfile: { type: Boolean, default: false },
  canManageCreatorVisibility: { type: Boolean, default: false },
  canManageTeam: { type: Boolean, default: false },
  canManageRoles: { type: Boolean, default: false },
  // Undefined defaults let the resolver distinguish legacy records that only
  // stored canManageCampaigns from roles with explicit granular campaign access.
  canViewCampaigns: { type: Boolean, default: undefined },
  canCreateCampaigns: { type: Boolean, default: undefined },
  canManageCampaignApplications: { type: Boolean, default: undefined },
  canManageCampaigns: { type: Boolean, default: false },
  mailboxIds: { type: [String], default: null },
  mailboxPermissions: { type: [BUSINESS_MAILBOX_PERMISSION_SCHEMA], default: undefined },
}, { _id: false })

export const EMPTY_BUSINESS_PERMISSIONS: BusinessAccessPermissions = {
  canReadInbox: false,
  canManageInbox: false,
  canSendEmail: false,
  canSearchCreators: false,
  canEditBusinessProfile: false,
  canManageCreatorVisibility: false,
  canManageTeam: false,
  canManageRoles: false,
  canViewCampaigns: false,
  canCreateCampaigns: false,
  canManageCampaignApplications: false,
  canManageCampaigns: false,
  mailboxIds: [],
  mailboxPermissions: [],
}

function fullBusinessPermissions(): BusinessAccessPermissions {
  return {
    canReadInbox: true,
    canManageInbox: true,
    canSendEmail: true,
    canSearchCreators: true,
    canEditBusinessProfile: true,
    canManageCreatorVisibility: true,
    canManageTeam: true,
    canManageRoles: true,
    canViewCampaigns: true,
    canCreateCampaigns: true,
    canManageCampaignApplications: true,
    canManageCampaigns: true,
    mailboxIds: null,
  }
}

export function resolveBusinessAccessPermissions(member: any): BusinessAccessPermissions {
  const role = String(member?.role || "viewer")
  const stored = member?.permissions
  if (role === "owner" || role === "admin") {
    return fullBusinessPermissions()
  }
  const defaults: BusinessAccessPermissions = role === "custom" && member?.customRoleId
    ? (member?.rolePermissions || EMPTY_BUSINESS_PERMISSIONS)
    : role === "custom"
      ? (stored || EMPTY_BUSINESS_PERMISSIONS)
      : {
    canReadInbox: true,
    canManageInbox: role === "sender",
    canSendEmail: role === "sender",
    canSearchCreators: true,
    canEditBusinessProfile: false,
    canManageCreatorVisibility: false,
    canManageTeam: false,
    canManageRoles: false,
    canViewCampaigns: false,
    canCreateCampaigns: false,
    canManageCampaignApplications: false,
    canManageCampaigns: false,
    mailboxIds: null,
  }
  const overrides = member?.permissionOverrides || {}
  const directPermissions = member?.customRoleId ? undefined : stored
  const inheritedMailboxPermissions = Array.isArray(defaults?.mailboxPermissions) ? defaults.mailboxPermissions : []
  const overrideMailboxPermissions = Array.isArray(overrides?.mailboxPermissions) ? overrides.mailboxPermissions : []
  const mailboxById = new Map<string, BusinessMailboxPermission>(inheritedMailboxPermissions.map((permission: any) => [String(permission.mailboxId), {
    mailboxId: String(permission.mailboxId),
    canReadInbox: permission.canReadInbox === true,
    canManageInbox: permission.canReadInbox === true && permission.canManageInbox === true,
    canSendEmail: permission.canReadInbox === true && permission.canSendEmail === true,
  }]))
  for (const override of overrideMailboxPermissions) {
    const mailboxId = String(override?.mailboxId || "")
    if (!mailboxId) continue
    const current = mailboxById.get(mailboxId) || { mailboxId, canReadInbox: false, canManageInbox: false, canSendEmail: false }
    const next = {
      ...current,
      ...(typeof override.canReadInbox === "boolean" ? { canReadInbox: override.canReadInbox } : {}),
      ...(typeof override.canManageInbox === "boolean" ? { canManageInbox: override.canManageInbox } : {}),
      ...(typeof override.canSendEmail === "boolean" ? { canSendEmail: override.canSendEmail } : {}),
    }
    if (!next.canReadInbox) { next.canManageInbox = false; next.canSendEmail = false }
    mailboxById.set(mailboxId, next)
  }
  const mailboxPermissions = mailboxById.size > 0
    ? [...mailboxById.values()]
    : !member?.customRoleId && Array.isArray(stored?.mailboxPermissions)
      ? stored.mailboxPermissions.map((permission: any) => ({
      mailboxId: String(permission.mailboxId),
      canReadInbox: permission.canReadInbox === true,
      canManageInbox: permission.canReadInbox === true && permission.canManageInbox === true,
      canSendEmail: permission.canReadInbox === true && permission.canSendEmail === true,
      }))
      : undefined
  const scalarKeys = [
    "canReadInbox", "canManageInbox", "canSendEmail", "canSearchCreators",
    "canEditBusinessProfile", "canManageCreatorVisibility", "canManageTeam", "canManageRoles",
  ] as const
  const mergedScalars: Record<string, boolean> = {}
  for (const key of scalarKeys) {
    const baseValue = defaults?.[key] ?? false
    const directValue = directPermissions?.[key]
    const overrideValue = overrides?.[key]
    mergedScalars[key] = typeof overrideValue === "boolean" ? overrideValue
      : typeof directValue === "boolean" ? directValue
        : baseValue === true
  }
  const legacyCampaignDefault = typeof defaults?.canManageCampaigns === "boolean" ? defaults.canManageCampaigns : false
  const legacyCampaignDirect = typeof directPermissions?.canManageCampaigns === "boolean" ? directPermissions.canManageCampaigns : undefined
  const legacyCampaignOverride = typeof overrides?.canManageCampaigns === "boolean" ? overrides.canManageCampaigns : undefined
  const campaignKeys = ["canViewCampaigns", "canCreateCampaigns", "canManageCampaignApplications"] as const
  for (const key of campaignKeys) {
    const baseValue = typeof defaults?.[key] === "boolean" ? defaults[key] : legacyCampaignDefault
    const directValue = typeof directPermissions?.[key] === "boolean"
      ? directPermissions[key]
      : legacyCampaignDirect
    const overrideValue = typeof overrides?.[key] === "boolean"
      ? overrides[key]
      : legacyCampaignOverride
    mergedScalars[key] = typeof overrideValue === "boolean" ? overrideValue
      : typeof directValue === "boolean" ? directValue
        : baseValue === true
  }
  mergedScalars.canManageCampaigns = campaignKeys.some((key) => mergedScalars[key] === true)
  if (mailboxPermissions) {
    const canReadInbox = mailboxPermissions.some((permission: BusinessMailboxPermission) => permission.canReadInbox)
    const canManageInbox = mailboxPermissions.some((permission: BusinessMailboxPermission) => permission.canManageInbox)
    const canSendEmail = mailboxPermissions.some((permission: BusinessMailboxPermission) => permission.canSendEmail)
    const mailboxIds = mailboxPermissions.filter((permission: BusinessMailboxPermission) => permission.canReadInbox).map((permission: BusinessMailboxPermission) => permission.mailboxId)
    return {
      ...mergedScalars,
      canReadInbox,
      canManageInbox,
      canSendEmail,
      canSearchCreators: mergedScalars.canSearchCreators,
      canEditBusinessProfile: mergedScalars.canEditBusinessProfile,
      canManageCreatorVisibility: mergedScalars.canManageCreatorVisibility,
      canManageTeam: mergedScalars.canManageTeam,
      canManageRoles: mergedScalars.canManageRoles,
      canViewCampaigns: mergedScalars.canViewCampaigns,
      canCreateCampaigns: mergedScalars.canCreateCampaigns,
      canManageCampaignApplications: mergedScalars.canManageCampaignApplications,
      canManageCampaigns: mergedScalars.canManageCampaigns,
      mailboxIds,
      mailboxPermissions,
    } as BusinessAccessPermissions
  }
  const canReadInbox = mergedScalars.canReadInbox
  const mailboxIds = Array.isArray(defaults?.mailboxIds) ? defaults.mailboxIds.map(String)
    : Array.isArray(stored?.mailboxIds) ? stored.mailboxIds.map(String) : defaults?.mailboxIds === null ? null : []
  return {
    ...mergedScalars,
    canReadInbox: mergedScalars.canReadInbox,
    canManageInbox: mergedScalars.canReadInbox && mergedScalars.canManageInbox,
    canSendEmail: mergedScalars.canReadInbox && mergedScalars.canSendEmail,
    canSearchCreators: mergedScalars.canSearchCreators,
    canEditBusinessProfile: mergedScalars.canEditBusinessProfile,
    canManageCreatorVisibility: mergedScalars.canManageCreatorVisibility,
    canManageTeam: mergedScalars.canManageTeam,
    canManageRoles: mergedScalars.canManageRoles,
    canViewCampaigns: mergedScalars.canViewCampaigns,
    canCreateCampaigns: mergedScalars.canCreateCampaigns,
    canManageCampaignApplications: mergedScalars.canManageCampaignApplications,
    canManageCampaigns: mergedScalars.canManageCampaigns,
    mailboxIds: mergedScalars.canReadInbox ? mailboxIds : [],
  }
}

const BusinessMembershipSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "BusinessWorkspace", required: true },
  userId: { type: String, required: true },
  role: { type: String, enum: BUSINESS_MEMBER_ROLES, required: true },
  customRoleId: { type: Schema.Types.ObjectId, default: null },
  permissions: { type: BUSINESS_ACCESS_PERMISSIONS_SCHEMA, default: undefined },
  // Snapshot for non-custom roles. Reusable custom roles use the live role
  // document as their base so changes propagate to members without overrides.
  roleBasePermissions: { type: BUSINESS_ACCESS_PERMISSIONS_SCHEMA, default: undefined },
  // Only differences from the assigned custom role are stored here. Members without
  // overrides automatically receive later updates to their role definition.
  permissionOverrides: { type: Schema.Types.Mixed, default: undefined },
  // Public opt-in: expose this teammate's platform mailbox in the Creator brand directory.
  showEmailToCreators: { type: Boolean, default: false },
  // The member's own inbox can differ from the shared workspace address.
  ownMailboxId: { type: Schema.Types.ObjectId, ref: "BusinessMailbox", default: null },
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
  customRoleId?: Types.ObjectId | null
  permissions?: BusinessAccessPermissions
  roleBasePermissions?: BusinessAccessPermissions
  permissionOverrides?: Record<string, unknown>
  showEmailToCreators?: boolean
  ownMailboxId?: Types.ObjectId | null
  status: "active" | "suspended" | "removed"
  invitedByUserId: string | null
  joinedAt: Date
}

export const BusinessMembership = model<BusinessMembershipDoc>("BusinessMembership", BusinessMembershipSchema)
