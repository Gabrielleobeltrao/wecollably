import type { NextFunction, Request, Response } from "express"
import { BusinessMembership, resolveBusinessAccessPermissions, type BusinessAccessPermissions, type BusinessMailboxPermission } from "../models/businessMembership.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { BusinessCustomRole } from "../models/businessCustomRole.js"
import { User } from "../models/user.js"
import { getMailDomain } from "../services/adminEmail.js"

declare global {
  namespace Express {
    interface Request {
      businessMembership?: any
      businessWorkspace?: any
    }
  }
}

export async function requireBusinessMember(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = String(req.user?._id || "")
    if (!userId) return res.status(401).json({ error: "unauthorized" })

    const membership: any = await BusinessMembership.findOne({ userId, status: "active" }).sort({ createdAt: 1 })
    if (!membership) return res.status(404).json({ error: "business_workspace_not_found" })

    const workspace = await BusinessWorkspace.findOne({ _id: membership.workspaceId, status: "active" })
    if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })

    const account: any = await User.findById(userId).select("role mustChangePassword username email").lean()
    if (account?.role === "Business" && account.mustChangePassword === true) {
      return res.status(428).json({ error: "business_first_access_required" })
    }

    // The workspace creator is the authority for ownership. Membership role
    // data can be stale in older/manual records, so never let that inconsistency
    // lock the actual owner out of workspace management.
    if (String(workspace.ownerUserId) === userId && membership.role !== "owner") {
      membership.role = "owner"
      membership.permissions = undefined
      await BusinessMembership.updateOne(
        { _id: membership._id, workspaceId: workspace._id, userId },
        { $set: { role: "owner" }, $unset: { permissions: 1, roleBasePermissions: 1, customRoleId: 1, permissionOverrides: 1 } },
      ).catch((error) => {
        // Keep the verified owner authorized for this request, then retry the
        // persisted repair on the next request if the database is unavailable.
        console.error("[requireBusinessMember] could not repair workspace owner role:", error)
      })
    }

    if (membership.role === "custom" && membership.customRoleId) {
      const customRole: any = await BusinessCustomRole.findOne({ _id: membership.customRoleId, workspaceId: workspace._id }).lean()
      // A missing/deleted role must fail closed; never apply stale individual overrides.
      if (!customRole) return res.status(403).json({ error: "business_custom_role_unavailable" })
      membership.rolePermissions = customRole.permissions
      membership.customRoleName = customRole.name || ""
    }

    // Every active Business member can read their own platform inbox. Any
    // additional mailbox access still comes from the assigned role or override.
    const domain = getMailDomain() || "wecollably.com"
    const accountEmail = String(account?.email || "").trim().toLowerCase()
    const platformEmail = accountEmail.endsWith(`@${domain.toLowerCase()}`)
      ? accountEmail
      : account?.username ? `${String(account.username).trim().toLowerCase()}@${domain.toLowerCase()}` : ""
    const persistedOwnMailbox = membership.ownMailboxId
      ? await BusinessMailbox.findOne({ _id: membership.ownMailboxId, workspaceId: workspace._id }).select("_id").lean()
      : null
    const ownMailbox = persistedOwnMailbox || (platformEmail
      ? await BusinessMailbox.findOne({ workspaceId: workspace._id, address: platformEmail }).select("_id").lean()
      : null)
    // Older memberships do not yet have an explicit own mailbox. Keep the
    // legacy account-address fallback for this request; businessOverview
    // provisions and persists the dedicated member address on first load.
    membership.ownMailboxId = ownMailbox?._id ? String(ownMailbox._id) : null

    req.businessMembership = membership
    req.businessWorkspace = workspace
    return next()
  } catch (error) {
    console.error("[requireBusinessMember] error:", error)
    return res.status(500).json({ error: "could_not_load_business_workspace" })
  }
}

export function requireBusinessManager(req: Request, res: Response, next: NextFunction) {
  if (!req.businessMembership) return res.status(403).json({ error: "business_membership_required" })
  const isWorkspaceOwner = String(req.businessWorkspace?.ownerUserId || "") === String(req.user?._id || "")
  if (!isWorkspaceOwner && !["owner", "admin"].includes(String(req.businessMembership.role))) {
    return res.status(403).json({ error: "business_admin_required" })
  }
  return next()
}

export type BusinessPermissionKey = Exclude<keyof BusinessAccessPermissions, "mailboxIds" | "mailboxPermissions">
const MAILBOX_PERMISSION_KEYS = new Set<BusinessPermissionKey>(["canReadInbox", "canManageInbox", "canSendEmail"])

export function businessHasPermission(req: Request, permission: BusinessPermissionKey) {
  if (["owner", "admin"].includes(String(req.businessMembership?.role))) return true
  const permissions = resolveBusinessAccessPermissions(req.businessMembership)
  if (permission === "canReadInbox" && req.businessMembership?.ownMailboxId) return true
  if (MAILBOX_PERMISSION_KEYS.has(permission) && permissions.mailboxPermissions) {
    return permissions.mailboxPermissions.some((mailbox) => mailbox.canReadInbox && mailbox[permission as keyof BusinessMailboxPermission] === true)
  }
  if ((permission === "canManageInbox" || permission === "canSendEmail") && !permissions.canReadInbox) return false
  return permissions[permission] === true
}

export function businessMailboxPermission(req: Request, mailboxId: string): BusinessMailboxPermission {
  if (["owner", "admin"].includes(String(req.businessMembership?.role))) {
    return { mailboxId: String(mailboxId), canReadInbox: true, canManageInbox: true, canSendEmail: true }
  }
  const permissions = resolveBusinessAccessPermissions(req.businessMembership)
  const ownMailboxId = String(req.businessMembership?.ownMailboxId || "")
  let rolePermission: BusinessMailboxPermission
  if (permissions.mailboxPermissions) {
    rolePermission = permissions.mailboxPermissions.find((mailbox) => mailbox.mailboxId === String(mailboxId))
      || { mailboxId: String(mailboxId), canReadInbox: false, canManageInbox: false, canSendEmail: false }
  } else {
    const inScope = permissions.mailboxIds === null || permissions.mailboxIds.includes(String(mailboxId))
    const canReadInbox = permissions.canReadInbox && inScope
    rolePermission = {
      mailboxId: String(mailboxId),
      canReadInbox,
      canManageInbox: canReadInbox && permissions.canManageInbox,
      canSendEmail: canReadInbox && permissions.canSendEmail,
    }
  }
  return ownMailboxId === String(mailboxId) ? { ...rolePermission, canReadInbox: true } : rolePermission
}

export function businessCanAccessMailbox(req: Request, mailboxId: string) {
  return businessMailboxPermission(req, mailboxId).canReadInbox
}

export function businessCanSendFromMailbox(req: Request, mailboxId: string) {
  return businessMailboxPermission(req, mailboxId).canSendEmail
}

export function businessCanManageMailbox(req: Request, mailboxId: string) {
  return businessMailboxPermission(req, mailboxId).canManageInbox
}

export function requireBusinessPermission(permission: BusinessPermissionKey) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.businessMembership) return res.status(403).json({ error: "business_membership_required" })
    if (!businessHasPermission(req, permission)) {
      const error = permission === "canReadInbox" ? "business_inbox_permission_required"
        : permission === "canManageInbox" ? "business_inbox_manage_permission_required"
          : permission === "canSendEmail" ? "business_send_permission_required"
            : permission === "canSearchCreators" ? "business_creator_search_permission_required"
              : permission === "canEditBusinessProfile" ? "business_profile_edit_permission_required"
                : permission === "canManageCreatorVisibility" ? "business_creator_visibility_permission_required"
                  : permission === "canManageRoles" ? "business_roles_manage_permission_required"
                  : permission === "canViewCampaigns" ? "business_campaigns_view_permission_required"
                    : permission === "canCreateCampaigns" ? "business_campaigns_create_permission_required"
                      : permission === "canManageCampaignApplications" ? "business_campaign_applications_manage_permission_required"
                        : permission === "canManageCampaigns" ? "business_campaigns_manage_permission_required"
                    : "business_team_manage_permission_required"
      return res.status(403).json({ error })
    }
    return next()
  }
}

export function requireBusinessTeamManager(req: Request, res: Response, next: NextFunction) {
  if (!req.businessMembership) return res.status(403).json({ error: "business_membership_required" })
  if (["owner", "admin"].includes(String(req.businessMembership.role)) || businessHasPermission(req, "canManageTeam")) return next()
  return res.status(403).json({ error: "business_team_manage_permission_required" })
}

export function requireBusinessRoleManager(req: Request, res: Response, next: NextFunction) {
  if (!req.businessMembership) return res.status(403).json({ error: "business_membership_required" })
  if (["owner", "admin"].includes(String(req.businessMembership.role)) || businessHasPermission(req, "canManageRoles")) return next()
  return res.status(403).json({ error: "business_roles_manage_permission_required" })
}

export function requireBusinessSender(req: Request, res: Response, next: NextFunction) {
  return requireBusinessPermission("canSendEmail")(req, res, next)
}

export function requireBusinessInboxManager(req: Request, res: Response, next: NextFunction) {
  return requireBusinessPermission("canManageInbox")(req, res, next)
}
