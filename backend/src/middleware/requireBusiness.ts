import type { NextFunction, Request, Response } from "express"
import { BusinessMembership, resolveBusinessAccessPermissions, type BusinessAccessPermissions, type BusinessMailboxPermission } from "../models/businessMembership.js"
import { BusinessWorkspace } from "../models/businessWorkspace.js"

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

    const membership = await BusinessMembership.findOne({ userId, status: "active" }).sort({ createdAt: 1 })
    if (!membership) return res.status(404).json({ error: "business_workspace_not_found" })

    const workspace = await BusinessWorkspace.findOne({ _id: membership.workspaceId, status: "active" })
    if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })

    // The workspace creator is the authority for ownership. Membership role
    // data can be stale in older/manual records, so never let that inconsistency
    // lock the actual owner out of workspace management.
    if (String(workspace.ownerUserId) === userId && membership.role !== "owner") {
      membership.role = "owner"
      membership.permissions = undefined
      await BusinessMembership.updateOne(
        { _id: membership._id, workspaceId: workspace._id, userId },
        { $set: { role: "owner" }, $unset: { permissions: 1 } },
      ).catch((error) => {
        // Keep the verified owner authorized for this request, then retry the
        // persisted repair on the next request if the database is unavailable.
        console.error("[requireBusinessMember] could not repair workspace owner role:", error)
      })
    }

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

export function businessHasPermission(req: Request, permission: BusinessPermissionKey) {
  if (["owner", "admin"].includes(String(req.businessMembership?.role))) return true
  const permissions = resolveBusinessAccessPermissions(req.businessMembership)
  if (permission !== "canSearchCreators" && permissions.mailboxPermissions) {
    return permissions.mailboxPermissions.some((mailbox) => mailbox.canReadInbox && mailbox[permission])
  }
  if ((permission === "canManageInbox" || permission === "canSendEmail") && !permissions.canReadInbox) return false
  return permissions[permission] === true
}

export function businessMailboxPermission(req: Request, mailboxId: string): BusinessMailboxPermission {
  if (["owner", "admin"].includes(String(req.businessMembership?.role))) {
    return { mailboxId: String(mailboxId), canReadInbox: true, canManageInbox: true, canSendEmail: true }
  }
  const permissions = resolveBusinessAccessPermissions(req.businessMembership)
  if (permissions.mailboxPermissions) {
    return permissions.mailboxPermissions.find((mailbox) => mailbox.mailboxId === String(mailboxId))
      || { mailboxId: String(mailboxId), canReadInbox: false, canManageInbox: false, canSendEmail: false }
  }
  const inScope = permissions.mailboxIds === null || permissions.mailboxIds.includes(String(mailboxId))
  const canReadInbox = permissions.canReadInbox && inScope
  return {
    mailboxId: String(mailboxId),
    canReadInbox,
    canManageInbox: canReadInbox && permissions.canManageInbox,
    canSendEmail: canReadInbox && permissions.canSendEmail,
  }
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
            : "business_creator_search_permission_required"
      return res.status(403).json({ error })
    }
    return next()
  }
}

export function requireBusinessSender(req: Request, res: Response, next: NextFunction) {
  return requireBusinessPermission("canSendEmail")(req, res, next)
}

export function requireBusinessInboxManager(req: Request, res: Response, next: NextFunction) {
  return requireBusinessPermission("canManageInbox")(req, res, next)
}
