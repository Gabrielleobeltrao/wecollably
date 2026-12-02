import type { NextFunction, Request, Response } from "express"
import { BusinessMembership } from "../models/businessMembership.js"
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
  if (!["owner", "admin"].includes(String(req.businessMembership.role))) {
    return res.status(403).json({ error: "business_admin_required" })
  }
  return next()
}

export function requireBusinessSender(req: Request, res: Response, next: NextFunction) {
  if (!req.businessMembership) return res.status(403).json({ error: "business_membership_required" })
  if (!["owner", "admin", "sender"].includes(String(req.businessMembership.role))) {
    return res.status(403).json({ error: "business_sender_permission_required" })
  }
  return next()
}
