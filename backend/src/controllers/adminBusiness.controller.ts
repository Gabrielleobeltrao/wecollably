import type { Request, Response } from "express"
import mongoose from "mongoose"
import { BusinessWorkspace } from "../models/businessWorkspace.js"
import { BusinessMembership, resolveBusinessAccessPermissions, type BusinessAccessPermissions } from "../models/businessMembership.js"
import { BusinessCustomRole } from "../models/businessCustomRole.js"
import { BusinessInvitation } from "../models/businessInvitation.js"
import { BusinessMailbox } from "../models/businessMailbox.js"
import { BusinessCampaign } from "../models/businessCampaign.js"
import { BusinessCampaignApplication } from "../models/businessCampaignApplication.js"
import { BusinessConversation } from "../models/businessConversation.js"
import { BusinessMessage } from "../models/businessMessage.js"
import { BusinessAdminAudit } from "../models/businessAdminAudit.js"
import { EmailForm } from "../models/emailForm.js"
import { User } from "../models/user.js"
import { Brand } from "../models/brand.js"
import { syncWorkspaceBrand } from "../services/businessBrandSync.js"

const validId = (value: unknown) => mongoose.isValidObjectId(String(value || ""))
const adminId = (req: Request) => String((req as any).user?.id || (req as any).user?.userId || "admin")
const clean = (value: unknown, max = 300) => String(value ?? "").trim().slice(0, max)
const ADMIN_BUSINESS_PERMISSION_KEYS = ["canReadInbox", "canManageInbox", "canSendEmail", "canSearchCreators", "canEditBusinessProfile", "canManageCreatorVisibility", "canManageTeam", "canManageRoles", "canViewCampaigns", "canCreateCampaigns", "canManageCampaignApplications"] as const

function normalizeAdminMemberPermissions(input: any): BusinessAccessPermissions | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null
  if (ADMIN_BUSINESS_PERMISSION_KEYS.some((key) => typeof input[key] !== "boolean")) return null
  if (input.mailboxIds !== null && (!Array.isArray(input.mailboxIds) || input.mailboxIds.length > 100 || input.mailboxIds.some((id: unknown) => !validId(id)))) return null
  if (input.mailboxPermissions !== undefined && (!Array.isArray(input.mailboxPermissions) || input.mailboxPermissions.length > 100)) return null
  const mailboxPermissions: NonNullable<BusinessAccessPermissions["mailboxPermissions"]> = []
  for (const item of input.mailboxPermissions || []) {
    if (!validId(item?.mailboxId) || ["canReadInbox", "canManageInbox", "canSendEmail"].some((key) => typeof item?.[key] !== "boolean")) return null
    const canReadInbox = item.canReadInbox === true
    mailboxPermissions.push({ mailboxId: String(item.mailboxId), canReadInbox, canManageInbox: canReadInbox && item.canManageInbox === true, canSendEmail: canReadInbox && item.canSendEmail === true })
  }
  const canReadInbox = input.canReadInbox === true
  const canManageInbox = canReadInbox && input.canManageInbox === true
  const canSendEmail = canReadInbox && input.canSendEmail === true
  const canViewCampaigns = input.canViewCampaigns === true
  const canCreateCampaigns = input.canCreateCampaigns === true
  const canManageCampaignApplications = input.canManageCampaignApplications === true
  return {
    canReadInbox, canManageInbox, canSendEmail,
    canSearchCreators: input.canSearchCreators === true,
    canEditBusinessProfile: input.canEditBusinessProfile === true,
    canManageCreatorVisibility: input.canManageCreatorVisibility === true,
    canManageTeam: input.canManageTeam === true,
    canManageRoles: input.canManageRoles === true,
    canViewCampaigns, canCreateCampaigns, canManageCampaignApplications,
    canManageCampaigns: canViewCampaigns || canCreateCampaigns || canManageCampaignApplications,
    mailboxIds: input.mailboxIds === null ? null : [...new Set((input.mailboxIds as unknown[]).map(String))],
    ...(input.mailboxPermissions !== undefined ? { mailboxPermissions } : {}),
  }
}

function memberPermissionOverrides(base: BusinessAccessPermissions, effective: BusinessAccessPermissions) {
  const overrides: Record<string, unknown> = {}
  for (const key of [...ADMIN_BUSINESS_PERMISSION_KEYS, "canManageCampaigns"] as const) {
    if (base[key] !== effective[key]) overrides[key] = effective[key]
  }
  const mailboxIds = new Set([
    ...(base.mailboxIds || []), ...(effective.mailboxIds || []),
    ...(base.mailboxPermissions || []).map((item) => item.mailboxId),
    ...(effective.mailboxPermissions || []).map((item) => item.mailboxId),
  ])
  const accessFor = (permissions: BusinessAccessPermissions, mailboxId: string) => {
    const configured = permissions.mailboxPermissions?.find((item) => item.mailboxId === mailboxId)
    const inScope = configured ? true : permissions.mailboxIds === null || Boolean(permissions.mailboxIds?.includes(mailboxId))
    const canReadInbox = configured ? configured.canReadInbox : inScope && permissions.canReadInbox
    return { canReadInbox, canManageInbox: canReadInbox && (configured?.canManageInbox ?? permissions.canManageInbox), canSendEmail: canReadInbox && (configured?.canSendEmail ?? permissions.canSendEmail) }
  }
  const mailboxOverrides = [...mailboxIds].flatMap((mailboxId) => {
    const before = accessFor(base, mailboxId), after = accessFor(effective, mailboxId)
    const item: Record<string, unknown> = { mailboxId }
    for (const key of ["canReadInbox", "canManageInbox", "canSendEmail"] as const) if (before[key] !== after[key]) item[key] = after[key]
    return Object.keys(item).length > 1 ? [item] : []
  })
  if (mailboxOverrides.length) overrides.mailboxPermissions = mailboxOverrides
  return overrides
}

async function audit(req: Request, workspaceId: unknown, action: string, entityType: "workspace" | "membership" | "mailbox" | "campaign" | "application", entityId: unknown, summary: string, changes?: unknown) {
  await BusinessAdminAudit.create({ workspaceId, adminUserId: adminId(req), action, entityType, entityId: String(entityId), summary, changes: changes ?? null })
}

export async function listAdminBusinessWorkspaces(req: Request, res: Response) {
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30))
  const search = clean(req.query.search, 120)
  const status = clean(req.query.status, 20)
  const filter: Record<string, unknown> = {}
  if (status === "active" || status === "suspended") filter.status = status
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    const users = await User.find({ $or: [{ name: regex }, { email: regex }] }).select("_id").limit(100).lean() as any[]
    filter.$or = [{ name: regex }, { slug: regex }, { contactEmail: regex }, { ownerUserId: { $in: users.map((user) => String(user._id)) } }]
  }
  const [workspaces, total] = await Promise.all([
    BusinessWorkspace.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    BusinessWorkspace.countDocuments(filter),
  ])
  const ids = workspaces.map((workspace: any) => workspace._id)
  const [memberRows, mailboxRows, campaignRows, conversationRows, ownerRows] = await Promise.all([
    BusinessMembership.aggregate([{ $match: { workspaceId: { $in: ids }, status: "active" } }, { $group: { _id: "$workspaceId", count: { $sum: 1 } } }]),
    BusinessMailbox.aggregate([{ $match: { workspaceId: { $in: ids } } }, { $group: { _id: "$workspaceId", total: { $sum: 1 }, active: { $sum: { $cond: ["$isActive", 1, 0] } } } }]),
    BusinessCampaign.aggregate([{ $match: { workspaceId: { $in: ids } } }, { $group: { _id: "$workspaceId", total: { $sum: 1 }, open: { $sum: { $cond: [{ $eq: ["$status", "open"] }, 1, 0] } } } }]),
    BusinessConversation.aggregate([{ $match: { workspaceId: { $in: ids }, status: "open" } }, { $group: { _id: "$workspaceId", total: { $sum: 1 }, unread: { $sum: "$unreadCount" } } }]),
    User.find({ _id: { $in: workspaces.map((workspace: any) => workspace.ownerUserId) } }).select("name email").lean() as any,
  ])
  const byWorkspace = (rows: any[]) => new Map(rows.map((row) => [String(row._id), row]))
  const members = byWorkspace(memberRows), mailboxes = byWorkspace(mailboxRows), campaigns = byWorkspace(campaignRows), conversations = byWorkspace(conversationRows)
  const owners = new Map(ownerRows.map((owner: any) => [String(owner._id), owner]))
  res.json({ workspaces: workspaces.map((workspace: any) => ({
    ...workspace,
    owner: owners.get(String(workspace.ownerUserId)) || null,
    stats: { members: members.get(String(workspace._id))?.count || 0, mailboxes: mailboxes.get(String(workspace._id))?.total || 0, activeMailboxes: mailboxes.get(String(workspace._id))?.active || 0, campaigns: campaigns.get(String(workspace._id))?.total || 0, openCampaigns: campaigns.get(String(workspace._id))?.open || 0, openConversations: conversations.get(String(workspace._id))?.total || 0, unread: conversations.get(String(workspace._id))?.unread || 0 },
  })), total, page, limit })
}

export async function getAdminBusinessWorkspace(req: Request, res: Response) {
  const { workspaceId } = req.params
  if (!validId(workspaceId)) return res.status(400).json({ error: "invalid_workspace_id" })
  const workspace: any = await BusinessWorkspace.findById(workspaceId).lean()
  if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })
  const sharedMailbox: any = await BusinessMailbox.findOne({ workspaceId, mailboxType: "workspace" })
  if (sharedMailbox && sharedMailbox.isVisible === false) {
    sharedMailbox.isVisible = true
    await sharedMailbox.save()
    await syncWorkspaceBrand(workspace)
  }
  const [rawMembers, mailboxes, campaigns, applicationRows, conversationCounts, emailCounts, owner, logs, applicationForms, roles] = await Promise.all([
    BusinessMembership.find({ workspaceId }).sort({ role: 1, createdAt: 1 }).lean(),
    BusinessMailbox.find({ workspaceId }).sort({ isPrimary: -1, createdAt: 1 }).lean(),
    BusinessCampaign.find({ workspaceId }).sort({ updatedAt: -1 }).lean(),
    BusinessCampaignApplication.find({ workspaceId }).sort({ createdAt: -1 }).limit(500).lean(),
    BusinessConversation.aggregate([{ $match: { workspaceId: new mongoose.Types.ObjectId(workspaceId), status: "open" } }, { $group: { _id: "$mailboxId", conversations: { $sum: 1 }, unread: { $sum: "$unreadCount" } } }]),
    BusinessMessage.aggregate([{ $match: { workspaceId: new mongoose.Types.ObjectId(workspaceId) } }, { $group: { _id: "$direction", total: { $sum: 1 } } }]),
    User.findById(workspace.ownerUserId).select("name email role").lean() as any,
    BusinessAdminAudit.find({ workspaceId }).sort({ createdAt: -1 }).limit(100).lean(),
    EmailForm.find({ scope: "business", workspaceId, isDeleted: false }).select("name description fields isActive updatedAt").sort({ updatedAt: -1 }).lean(),
    BusinessCustomRole.find({ workspaceId }).sort({ name: 1 }).lean(),
  ])
  const userIds = [...new Set([...rawMembers.map((member: any) => member.userId), ...(applicationRows as any[]).map((app: any) => app.creatorUserId)])]
  const brandIds = [...new Set((campaigns as any[]).map((campaign: any) => String(campaign.brandId)))]
  const [users, brands] = await Promise.all([
    User.find({ _id: { $in: userIds } }).select("name email role plan").lean() as any,
    Brand.find({ _id: { $in: brandIds } }).select("name imageUrl website").lean() as any,
  ])
  const userMap = new Map((users as any[]).map((user: any) => [String(user._id), user]))
  const brandMap = new Map(brands.map((brand: any) => [String(brand._id), brand]))
  const countMap = new Map(conversationCounts.map((row: any) => [String(row._id), row]))
  const messageMap = new Map(emailCounts.map((row: any) => [String(row._id), row.total]))
  const applicationMap = new Map<string, any[]>()
  for (const app of applicationRows as any[]) {
    const key = String(app.campaignId)
    applicationMap.set(key, [...(applicationMap.get(key) || []), { ...app, creator: userMap.get(String(app.creatorUserId)) || null }])
  }
  const perMailboxMessages = await BusinessMessage.aggregate([{ $match: { workspaceId: new mongoose.Types.ObjectId(workspaceId) } }, { $group: { _id: { mailboxId: "$mailboxId", direction: "$direction" }, total: { $sum: 1 } } }])
  const mailboxMessageMap = new Map(perMailboxMessages.map((row: any) => [`${row._id.mailboxId}:${row._id.direction}`, row.total]))
  const mailboxStats = mailboxes.map((mailbox: any) => ({ ...mailbox, openConversations: countMap.get(String(mailbox._id))?.conversations || 0, unread: countMap.get(String(mailbox._id))?.unread || 0, sent: mailboxMessageMap.get(`${mailbox._id}:outbound`) || 0, received: mailboxMessageMap.get(`${mailbox._id}:inbound`) || 0 }))
  const enrichedCampaigns = campaigns.map((campaign: any) => ({ ...campaign, brand: brandMap.get(String(campaign.brandId)) || null, applications: applicationMap.get(String(campaign._id)) || [] }))
  const roleMap = new Map((roles as any[]).map((role: any) => [String(role._id), role]))
  res.json({ workspace, owner, members: rawMembers.map((member: any) => {
    const customRole = member.customRoleId ? roleMap.get(String(member.customRoleId)) : null
    return { ...member, user: userMap.get(String(member.userId)) || null, customRoleName: customRole?.name || null, effectivePermissions: resolveBusinessAccessPermissions({ ...member, rolePermissions: customRole?.permissions }) }
  }), roles, mailboxes: mailboxStats, campaigns: enrichedCampaigns, applicationForms, stats: { memberCount: rawMembers.filter((member: any) => member.status === "active").length, mailboxCount: mailboxes.length, sent: messageMap.get("outbound") || 0, received: messageMap.get("inbound") || 0, openConversations: conversationCounts.reduce((sum: number, row: any) => sum + row.conversations, 0), unread: conversationCounts.reduce((sum: number, row: any) => sum + row.unread, 0), campaigns: campaigns.length, applications: applicationRows.length }, audit: logs })
}

export async function getAdminBusinessConversation(req: Request, res: Response) {
  const { workspaceId, mailboxId, conversationId } = req.params
  if (![workspaceId, mailboxId, conversationId].every(validId)) return res.status(400).json({ error: "invalid_id" })
  const conversation = await BusinessConversation.findOne({ _id: conversationId, workspaceId, mailboxId }).lean()
  if (!conversation) return res.status(404).json({ error: "business_conversation_not_found" })
  const messages = await BusinessMessage.find({ workspaceId, mailboxId, conversationId }).sort({ createdAt: 1 }).select("direction fromAddress fromName toAddress subject html text status error attachments createdAt sentByUserId").lean()
  res.json({ conversation, messages })
}

export async function listAdminBusinessMailboxConversations(req: Request, res: Response) {
  const { workspaceId, mailboxId } = req.params
  if (!validId(workspaceId) || !validId(mailboxId)) return res.status(400).json({ error: "invalid_id" })
  const mailbox = await BusinessMailbox.findOne({ _id: mailboxId, workspaceId }).lean()
  if (!mailbox) return res.status(404).json({ error: "business_mailbox_not_found" })
  const conversations = await BusinessConversation.find({ workspaceId, mailboxId }).sort({ lastMessageAt: -1 }).limit(100).lean()
  const ids = conversations.map((conversation: any) => conversation._id)
  const messages = await BusinessMessage.aggregate([{ $match: { workspaceId: new mongoose.Types.ObjectId(workspaceId), mailboxId: new mongoose.Types.ObjectId(mailboxId), conversationId: { $in: ids } } }, { $sort: { createdAt: -1 } }, { $group: { _id: "$conversationId", count: { $sum: 1 }, lastMessage: { $first: { direction: "$direction", subject: "$subject", preview: { $ifNull: ["$text", ""] }, date: "$createdAt" } } } }])
  const byId = new Map(messages.map((message: any) => [String(message._id), message]))
  res.json({ mailbox, conversations: conversations.map((conversation: any) => ({ ...conversation, activity: byId.get(String(conversation._id)) || { count: 0, lastMessage: null } })) })
}

export async function updateAdminBusinessWorkspace(req: Request, res: Response) {
  const { workspaceId } = req.params
  if (!validId(workspaceId)) return res.status(400).json({ error: "invalid_workspace_id" })
  const allowed = ["name", "description", "category", "categories", "tags", "website", "directoryVisible", "contactEmail", "contactEmailVisible", "contactPhone", "city", "country", "status"]
  const changes: Record<string, unknown> = {}
  for (const key of allowed) if (req.body?.[key] !== undefined) changes[key] = req.body[key]
  if (typeof changes.name === "string") changes.name = clean(changes.name, 120)
  if (typeof changes.status === "string" && !["active", "suspended"].includes(changes.status)) return res.status(400).json({ error: "invalid_status" })
  if (changes.directoryVisible !== undefined && typeof changes.directoryVisible !== "boolean") return res.status(400).json({ error: "business_directory_visibility_invalid" })
  if (changes.contactEmailVisible !== undefined && typeof changes.contactEmailVisible !== "boolean") return res.status(400).json({ error: "business_contact_visibility_invalid" })
  if (changes.contactEmail !== undefined) {
    const contactEmail = clean(changes.contactEmail, 254).toLowerCase()
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) return res.status(400).json({ error: "valid_business_contact_email_required" })
    changes.contactEmail = contactEmail
  }
  if (req.body?.contacts !== undefined) {
    if (!Array.isArray(req.body.contacts) || req.body.contacts.length > 30) return res.status(400).json({ error: "contacts_invalid" })
    const primaryEmail = String(changes.contactEmail ?? (await BusinessWorkspace.findById(workspaceId).select("contactEmail").lean() as any)?.contactEmail ?? "").trim().toLowerCase()
    const seen = new Set(primaryEmail ? [primaryEmail] : [])
    const contacts: Array<{ name: string; title: string; email: string; phone: string; visible: boolean }> = []
    for (const item of req.body.contacts) {
      const name = clean(item?.name, 120)
      const email = clean(item?.email, 254).toLowerCase()
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "contact_invalid" })
      if (seen.has(email)) return res.status(400).json({ error: "contact_email_duplicate" })
      seen.add(email)
      contacts.push({ name, email, title: clean(item?.title, 120), phone: clean(item?.phone, 40), visible: item?.visible !== false })
    }
    changes.contacts = contacts
  }
  const workspace = await BusinessWorkspace.findByIdAndUpdate(workspaceId, { $set: changes }, { new: true, runValidators: true }).lean()
  if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })
  if (["directoryVisible", "contactEmail", "contactEmailVisible", "contacts"].some((key) => changes[key] !== undefined)) await syncWorkspaceBrand(workspace)
  await audit(req, workspaceId, "workspace.updated", "workspace", workspaceId, "Admin updated Business profile and Brand directory contacts", changes)
  res.json({ workspace })
}

export async function updateAdminBusinessMembership(req: Request, res: Response) {
  const { workspaceId, membershipId } = req.params
  if (!validId(workspaceId) || !validId(membershipId)) return res.status(400).json({ error: "invalid_id" })
  const member: any = await BusinessMembership.findOne({ _id: membershipId, workspaceId })
  if (!member) return res.status(404).json({ error: "business_member_not_found" })
  if (member.role === "owner") return res.status(400).json({ error: "owner_membership_cannot_be_changed_here" })
  const changes: Record<string, unknown> = {}
  if (req.body?.role !== undefined) {
    if (!["admin", "sender", "viewer", "custom"].includes(req.body.role)) return res.status(400).json({ error: "invalid_role" })
    changes.role = req.body.role
    if (req.body.role === "custom") {
      const customRoleId = String(req.body?.customRoleId || "")
      if (!validId(customRoleId)) return res.status(400).json({ error: "custom_role_required" })
      const customRole = await BusinessCustomRole.findOne({ _id: customRoleId, workspaceId }).lean()
      if (!customRole) return res.status(404).json({ error: "business_custom_role_not_found" })
      changes.customRoleId = customRole._id
      changes.roleBasePermissions = customRole.permissions
      changes.permissionOverrides = {}
      changes.permissions = undefined
    } else {
      changes.customRoleId = null
      changes.roleBasePermissions = undefined
      changes.permissionOverrides = undefined
      changes.permissions = undefined
    }
  }
  if (req.body?.status !== undefined) {
    if (!["active", "suspended", "removed"].includes(req.body.status)) return res.status(400).json({ error: "invalid_status" })
    changes.status = req.body.status
  }
  if (req.body?.permissions !== undefined) {
    const targetRole = String(changes.role || member.role)
    if (targetRole === "owner" || targetRole === "admin") return res.status(400).json({ error: "business_full_access_role_has_no_permission_overrides" })
    const permissions = normalizeAdminMemberPermissions(req.body.permissions)
    if (!permissions) return res.status(400).json({ error: "business_permissions_invalid" })
    const requestedMailboxIds = new Set([...(permissions.mailboxIds || []), ...(permissions.mailboxPermissions || []).map((item) => item.mailboxId)])
    if (requestedMailboxIds.size) {
      const count = await BusinessMailbox.countDocuments({ workspaceId, _id: { $in: [...requestedMailboxIds] } })
      if (count !== requestedMailboxIds.size) return res.status(400).json({ error: "business_mailbox_access_invalid" })
    }
    const targetCustomRoleId = changes.role === "custom" ? String(changes.customRoleId || "") : changes.role === undefined ? String(member.customRoleId || "") : ""
    if (targetRole === "custom" && !validId(targetCustomRoleId)) return res.status(400).json({ error: "custom_role_required" })
    if (targetCustomRoleId) {
      const customRole: any = await BusinessCustomRole.findOne({ _id: targetCustomRoleId, workspaceId }).lean()
      if (!customRole) return res.status(404).json({ error: "business_custom_role_not_found" })
      changes.customRoleId = customRole._id
      changes.roleBasePermissions = customRole.permissions
      changes.permissions = undefined
      changes.permissionOverrides = memberPermissionOverrides(customRole.permissions, permissions)
    } else {
      changes.permissions = permissions
      changes.permissionOverrides = undefined
      changes.roleBasePermissions = undefined
    }
  }
  if (!Object.keys(changes).length) return res.status(400).json({ error: "no_changes" })
  Object.assign(member, changes)
  await member.save()
  await audit(req, workspaceId, "membership.updated", "membership", membershipId, `Admin updated member ${member.userId}`, changes)
  res.json({ membership: member.toObject() })
}

export async function createAdminBusinessMember(req: Request, res: Response) {
  const { workspaceId } = req.params
  if (!validId(workspaceId)) return res.status(400).json({ error: "invalid_workspace_id" })
  const workspace = await BusinessWorkspace.findById(workspaceId).select("_id name ownerUserId").lean() as any
  if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })
  const email = clean(req.body?.email, 254).toLowerCase()
  const role = clean(req.body?.role || "viewer", 20)
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "valid_member_email_required" })
  if (!["admin", "sender", "viewer", "custom"].includes(role)) return res.status(400).json({ error: "invalid_member_role" })
  const customRoleId = role === "custom" ? String(req.body?.customRoleId || "") : ""
  const customRole: any = customRoleId && validId(customRoleId) ? await BusinessCustomRole.findOne({ _id: customRoleId, workspaceId }).lean() : null
  if (role === "custom" && !customRole) return res.status(400).json({ error: "valid_custom_role_required" })
  const user = await User.findOne({ email }).select("_id name email").lean() as any
  if (!user) return res.status(404).json({ error: "business_member_user_not_found" })
  if (String(user._id) === String(workspace.ownerUserId)) return res.status(409).json({ error: "business_owner_already_member" })
  const existing = await BusinessMembership.findOne({ workspaceId, userId: String(user._id) })
  if (existing?.status === "active") return res.status(409).json({ error: "business_member_already_active" })
  const activeElsewhere = await BusinessMembership.findOne({ userId: String(user._id), status: "active", workspaceId: { $ne: workspaceId } }).lean()
  if (activeElsewhere) return res.status(409).json({ error: "business_member_active_in_another_workspace" })
  const member = existing
    ? await BusinessMembership.findByIdAndUpdate(existing._id, { $set: { role, customRoleId: customRole?._id || null, ...(customRole ? { roleBasePermissions: customRole.permissions, permissionOverrides: {} } : {}), status: "active", joinedAt: new Date(), invitedByUserId: adminId(req) }, $unset: customRole ? { permissions: 1 } : { permissions: 1, roleBasePermissions: 1, permissionOverrides: 1 } }, { new: true, runValidators: true })
    : await BusinessMembership.create({ workspaceId, userId: String(user._id), role, customRoleId: customRole?._id || null, ...(customRole ? { roleBasePermissions: customRole.permissions, permissionOverrides: {} } : {}), status: "active", invitedByUserId: adminId(req) })
  await audit(req, workspaceId, existing ? "member.restored" : "member.added", "membership", member!._id, `Admin ${existing ? "restored" : "added"} ${user.email} as ${role}`, { email: user.email, role })
  return res.status(existing ? 200 : 201).json({ member: { ...member!.toObject(), user } })
}

export async function createAdminBusinessCustomRole(req: Request, res: Response) {
  const { workspaceId } = req.params
  if (!validId(workspaceId)) return res.status(400).json({ error: "invalid_workspace_id" })
  if (!await BusinessWorkspace.exists({ _id: workspaceId })) return res.status(404).json({ error: "business_workspace_not_found" })
  const name = clean(req.body?.name, 60)
  const description = clean(req.body?.description, 240)
  if (!name) return res.status(400).json({ error: "role_name_required" })
  const input = req.body?.permissions
  const permissionKeys = ["canReadInbox", "canManageInbox", "canSendEmail", "canSearchCreators", "canEditBusinessProfile", "canManageCreatorVisibility", "canManageTeam", "canManageRoles", "canViewCampaigns", "canCreateCampaigns", "canManageCampaignApplications"] as const
  if (!input || typeof input !== "object") return res.status(400).json({ error: "role_permissions_required" })
  const permissions = Object.fromEntries(permissionKeys.map((key) => [key, input[key] === true])) as Partial<BusinessAccessPermissions>
  permissions.canManageCampaigns = permissions.canViewCampaigns === true || permissions.canCreateCampaigns === true || permissions.canManageCampaignApplications === true
  permissions.mailboxIds = null
  const normalizedName = name.toLowerCase()
  try {
    const role = await BusinessCustomRole.create({ workspaceId, name, normalizedName, description, permissions, createdByUserId: adminId(req), updatedByUserId: adminId(req) })
    await audit(req, workspaceId, "role.created", "membership", role._id, `Admin created custom role ${name}`, { name, description, permissions })
    return res.status(201).json({ role })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "business_custom_role_name_exists" })
    throw error
  }
}

export async function updateAdminBusinessCustomRole(req: Request, res: Response) {
  const { workspaceId, roleId } = req.params
  if (!validId(workspaceId) || !validId(roleId)) return res.status(400).json({ error: "invalid_id" })
  const role: any = await BusinessCustomRole.findOne({ _id: roleId, workspaceId })
  if (!role) return res.status(404).json({ error: "business_custom_role_not_found" })
  const name = req.body?.name === undefined ? role.name : clean(req.body.name, 60)
  const description = req.body?.description === undefined ? role.description : clean(req.body.description, 240)
  if (!name) return res.status(400).json({ error: "role_name_required" })
  const input = req.body?.permissions
  let permissions = role.permissions
  if (input !== undefined) {
    if (!input || typeof input !== "object") return res.status(400).json({ error: "role_permissions_required" })
    const permissionKeys = ["canReadInbox", "canManageInbox", "canSendEmail", "canSearchCreators", "canEditBusinessProfile", "canManageCreatorVisibility", "canManageTeam", "canManageRoles", "canViewCampaigns", "canCreateCampaigns", "canManageCampaignApplications"] as const
    permissions = Object.fromEntries(permissionKeys.map((key) => [key, input[key] === true])) as any
    permissions.canManageCampaigns = permissions.canViewCampaigns === true || permissions.canCreateCampaigns === true || permissions.canManageCampaignApplications === true
    permissions.mailboxIds = null
  }
  const previous = { name: role.name, description: role.description, permissions: role.permissions }
  role.name = name
  role.normalizedName = name.toLowerCase()
  role.description = description
  role.permissions = permissions
  role.updatedByUserId = adminId(req)
  try {
    await role.save()
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "business_custom_role_name_exists" })
    throw error
  }
  await Promise.all([
    BusinessMembership.updateMany({ workspaceId, customRoleId: role._id }, { $set: { roleBasePermissions: permissions } }),
    BusinessInvitation.updateMany({ workspaceId, customRoleId: role._id, status: "pending" }, { $set: { roleBasePermissions: permissions } }),
  ])
  await audit(req, workspaceId, "role.updated", "membership", role._id, `Admin updated custom role ${name}`, { previous, next: { name, description, permissions } })
  return res.json({ role })
}

export async function deleteAdminBusinessCustomRole(req: Request, res: Response) {
  const { workspaceId, roleId } = req.params
  if (!validId(workspaceId) || !validId(roleId)) return res.status(400).json({ error: "invalid_id" })
  const role: any = await BusinessCustomRole.findOne({ _id: roleId, workspaceId }).lean()
  if (!role) return res.status(404).json({ error: "business_custom_role_not_found" })
  const [members, invitations] = await Promise.all([
    BusinessMembership.countDocuments({ workspaceId, customRoleId: role._id }),
    BusinessInvitation.countDocuments({ workspaceId, customRoleId: role._id, status: "pending", expiresAt: { $gt: new Date() } }),
  ])
  if (members || invitations) return res.status(409).json({ error: "business_custom_role_in_use", members, invitations })
  await BusinessCustomRole.deleteOne({ _id: role._id, workspaceId })
  await audit(req, workspaceId, "role.deleted", "membership", role._id, `Admin deleted custom role ${role.name}`, { name: role.name, description: role.description })
  return res.json({ ok: true })
}

export async function transferAdminBusinessOwnership(req: Request, res: Response) {
  const { workspaceId } = req.params
  const newOwnerMembershipId = String(req.body?.membershipId || "")
  const formerOwnerAccess = clean(req.body?.formerOwnerAccess || "viewer", 20)
  if (!validId(workspaceId) || !validId(newOwnerMembershipId)) return res.status(400).json({ error: "invalid_id" })
  if (!["admin", "sender", "viewer", "suspended", "removed"].includes(formerOwnerAccess)) return res.status(400).json({ error: "invalid_former_owner_access" })
  const workspace: any = await BusinessWorkspace.findById(workspaceId).lean()
  if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })
  const [newOwner, formerOwner] = await Promise.all([
    BusinessMembership.findOne({ _id: newOwnerMembershipId, workspaceId, status: "active" }).lean() as any,
    BusinessMembership.findOne({ workspaceId, userId: String(workspace.ownerUserId), role: "owner", status: "active" }).lean() as any,
  ])
  if (!newOwner) return res.status(404).json({ error: "new_owner_must_be_an_active_business_member" })
  if (!formerOwner) return res.status(409).json({ error: "current_owner_membership_not_found" })
  if (String(newOwner._id) === String(formerOwner._id)) return res.status(400).json({ error: "owner_is_already_selected" })
  const users = await User.find({ _id: { $in: [newOwner.userId, formerOwner.userId] } }).select("name email").lean() as any[]
  const userMap = new Map(users.map((user: any) => [String(user._id), user]))
  const nextUser: any = userMap.get(String(newOwner.userId))
  const previousUser: any = userMap.get(String(formerOwner.userId))
  const previousRole = formerOwnerAccess === "suspended" || formerOwnerAccess === "removed" ? "viewer" : formerOwnerAccess
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      const ownerUpdate = await BusinessWorkspace.updateOne({ _id: workspaceId, ownerUserId: String(workspace.ownerUserId) }, { $set: { ownerUserId: String(newOwner.userId) } }, { session })
      if (!ownerUpdate.modifiedCount) throw new Error("business_owner_changed_concurrently")
      const newMemberUpdate = await BusinessMembership.updateOne({ _id: newOwner._id, workspaceId, status: "active" }, { $set: { role: "owner", status: "active" }, $unset: { permissions: 1, roleBasePermissions: 1, permissionOverrides: 1, customRoleId: 1 } }, { session })
      if (!newMemberUpdate.modifiedCount) throw new Error("new_owner_membership_changed_concurrently")
      const formerStatus = formerOwnerAccess === "suspended" ? "suspended" : formerOwnerAccess === "removed" ? "removed" : "active"
      await BusinessMembership.updateOne({ _id: formerOwner._id, workspaceId, role: "owner" }, { $set: { role: previousRole, status: formerStatus }, $unset: { permissions: 1, roleBasePermissions: 1, permissionOverrides: 1, customRoleId: 1 } }, { session })
    })
  } catch (error: any) {
    if (error?.message === "business_owner_changed_concurrently") return res.status(409).json({ error: "business_owner_changed_concurrently" })
    if (error?.message === "new_owner_membership_changed_concurrently") return res.status(409).json({ error: "new_owner_membership_changed_concurrently" })
    throw error
  } finally { await session.endSession() }
  await audit(req, workspaceId, "workspace.owner_transferred", "workspace", workspaceId, `Admin transferred ownership from ${previousUser?.email || formerOwner.userId} to ${nextUser?.email || newOwner.userId}`, { previousOwnerUserId: String(formerOwner.userId), newOwnerUserId: String(newOwner.userId), previousOwnerAccess: formerOwnerAccess })
  return res.json({ ok: true, ownerUserId: String(newOwner.userId), formerOwnerUserId: String(formerOwner.userId), formerOwnerAccess })
}

export async function createAdminBusinessCampaign(req: Request, res: Response) {
  const { workspaceId } = req.params
  if (!validId(workspaceId)) return res.status(400).json({ error: "invalid_workspace_id" })
  const workspace: any = await BusinessWorkspace.findById(workspaceId).lean()
  if (!workspace) return res.status(404).json({ error: "business_workspace_not_found" })
  const title = clean(req.body?.title, 120)
  const description = clean(req.body?.description, 2000)
  const type = clean(req.body?.compensation?.type || "unpaid", 20)
  const minUsd = req.body?.compensation?.minUsd === "" || req.body?.compensation?.minUsd == null ? null : Number(req.body.compensation.minUsd)
  const maxUsd = req.body?.compensation?.maxUsd === "" || req.body?.compensation?.maxUsd == null ? null : Number(req.body.compensation.maxUsd)
  const details = clean(req.body?.compensation?.details, 1200)
  const allowedDeliverables = new Set(["video", "stories", "reels", "post", "in_person", "event", "other"])
  const deliverables = [...new Set((Array.isArray(req.body?.deliverables) ? req.body.deliverables : []).map(String).filter((item: string) => allowedDeliverables.has(item)))].slice(0, 7)
  const status = clean(req.body?.status || "draft", 20)
  if (title.length < 3 || description.length < 20) return res.status(400).json({ error: "campaign_title_and_description_required" })
  if (!["paid", "gift", "unpaid"].includes(type) || (type === "paid" && (minUsd == null || maxUsd == null || !Number.isFinite(minUsd) || !Number.isFinite(maxUsd) || minUsd < 0 || maxUsd < minUsd)) || (type !== "paid" && details.length < 3)) return res.status(400).json({ error: "campaign_compensation_invalid" })
  if (!deliverables.length || !["draft", "open"].includes(status)) return res.status(400).json({ error: "campaign_deliverables_or_status_invalid" })
  let applicationDeadline: Date | null = null
  if (req.body?.applicationDeadline) {
    applicationDeadline = new Date(String(req.body.applicationDeadline))
    if (!Number.isFinite(applicationDeadline.getTime()) || (status === "open" && applicationDeadline.getTime() <= Date.now())) return res.status(400).json({ error: "campaign_deadline_invalid" })
  }
  const creatorSlots = req.body?.creatorSlots === "" || req.body?.creatorSlots == null ? null : Number(req.body.creatorSlots)
  if (creatorSlots !== null && (!Number.isInteger(creatorSlots) || creatorSlots < 1 || creatorSlots > 1000)) return res.status(400).json({ error: "campaign_creator_slots_invalid" })
  await syncWorkspaceBrand(workspace)
  const brand = await Brand.findOne({ sourceWorkspaceId: workspace._id }).select("_id").lean() as any
  if (!brand) return res.status(409).json({ error: "business_brand_not_ready" })
  const campaign = await BusinessCampaign.create({ workspaceId: workspace._id, brandId: brand._id, createdByUserId: adminId(req), title, description, compensation: { type, minUsd: type === "paid" ? minUsd : null, maxUsd: type === "paid" ? maxUsd : null, details }, deliverables, deliverableNotes: clean(req.body?.deliverableNotes, 1200), creatorSlots, applicationDeadline, status })
  await audit(req, workspaceId, "campaign.created", "campaign", campaign._id, `Admin created campaign “${title}”`, { status, compensationType: type })
  return res.status(201).json({ campaign })
}

export async function updateAdminBusinessMailbox(req: Request, res: Response) {
  const { workspaceId, mailboxId } = req.params
  if (!validId(workspaceId) || !validId(mailboxId)) return res.status(400).json({ error: "invalid_id" })
  const changes: Record<string, unknown> = {}
  if (typeof req.body?.isActive === "boolean") changes.isActive = req.body.isActive
  if (typeof req.body?.isVisible === "boolean") changes.isVisible = req.body.isVisible
  if (req.body?.displayName !== undefined) changes.displayName = clean(req.body.displayName, 120)
  const currentMailbox: any = await BusinessMailbox.findOne({ _id: mailboxId, workspaceId }).select("mailboxType").lean()
  if (!currentMailbox) return res.status(404).json({ error: "business_mailbox_not_found" })
  if (currentMailbox.mailboxType === "workspace" && (typeof changes.isVisible === "boolean" || changes.isActive === false)) {
    return res.status(400).json({ error: "business_workspace_contact_is_protected" })
  }
  if (!Object.keys(changes).length) return res.status(400).json({ error: "no_changes" })
  const mailbox = await BusinessMailbox.findOneAndUpdate({ _id: mailboxId, workspaceId }, { $set: changes }, { new: true, runValidators: true }).lean()
  if (!mailbox) return res.status(404).json({ error: "business_mailbox_not_found" })
  await audit(req, workspaceId, "mailbox.updated", "mailbox", mailboxId, `Admin updated mailbox ${mailbox.address}`, changes)
  if (typeof changes.isVisible === "boolean" || typeof changes.isActive === "boolean") {
    const workspace: any = await BusinessWorkspace.findById(workspaceId).lean()
    if (workspace) await syncWorkspaceBrand(workspace)
  }
  res.json({ mailbox })
}

export async function updateAdminBusinessCampaign(req: Request, res: Response) {
  const { workspaceId, campaignId } = req.params
  if (!validId(workspaceId) || !validId(campaignId)) return res.status(400).json({ error: "invalid_id" })
  const keys = ["title", "description", "compensation", "deliverables", "deliverableNotes", "creatorSlots", "applicationDeadline", "status"]
  const changes: Record<string, unknown> = {}
  for (const key of keys) if (req.body?.[key] !== undefined) changes[key] = req.body[key]
  if (req.body?.applicationFormId !== undefined) {
    const formId = String(req.body.applicationFormId || "").trim()
    if (!formId) {
      changes.applicationFormId = null
      changes.applicationFormSnapshot = null
    } else {
      if (!validId(formId)) return res.status(400).json({ error: "campaign_application_form_invalid" })
      const form: any = await EmailForm.findOne({ _id: formId, scope: "business", workspaceId, isActive: true, isDeleted: false }).lean()
      if (!form) return res.status(404).json({ error: "campaign_application_form_not_found" })
      const fields = Array.isArray(form.fields) ? form.fields.map((field: any) => ({ id: String(field.id), label: String(field.label || "").slice(0, 120), type: field.type, required: field.required === true, options: Array.isArray(field.options) ? field.options.map(String).slice(0, 50) : [] })) : []
      if (!fields.length) return res.status(400).json({ error: "campaign_application_form_empty" })
      changes.applicationFormId = form._id
      changes.applicationFormSnapshot = { id: form._id, name: String(form.name || "Application form"), description: String(form.description || "").slice(0, 500), fields }
    }
  }
  if (typeof changes.status === "string" && !["draft", "open", "closed", "archived"].includes(changes.status)) return res.status(400).json({ error: "invalid_campaign_status" })
  const campaign = await BusinessCampaign.findOneAndUpdate({ _id: campaignId, workspaceId }, { $set: changes }, { new: true, runValidators: true }).lean()
  if (!campaign) return res.status(404).json({ error: "business_campaign_not_found" })
  await audit(req, workspaceId, "campaign.updated", "campaign", campaignId, `Admin updated campaign ${campaign.title}`, changes)
  res.json({ campaign })
}

export async function decideAdminBusinessCampaignApplication(req: Request, res: Response) {
  const { workspaceId, applicationId } = req.params
  if (!validId(workspaceId) || !validId(applicationId)) return res.status(400).json({ error: "invalid_id" })
  const decision = clean(req.body?.status, 20)
  if (!["accepted", "declined", "pending", "withdrawn"].includes(decision)) return res.status(400).json({ error: "invalid_application_status" })
  const application: any = await BusinessCampaignApplication.findOne({ _id: applicationId, workspaceId })
  if (!application) return res.status(404).json({ error: "business_application_not_found" })
  application.status = decision
  application.decidedAt = decision === "accepted" || decision === "declined" ? new Date() : null
  application.decidedByUserId = decision === "accepted" || decision === "declined" ? adminId(req) : null
  application.decisionNote = clean(req.body?.note, 1200)
  await application.save()
  const acceptedCount = await BusinessCampaignApplication.countDocuments({ campaignId: application.campaignId, workspaceId, status: "accepted" })
  await BusinessCampaign.updateOne({ _id: application.campaignId, workspaceId }, { $set: { acceptedCount } })
  await audit(req, workspaceId, "application.decided", "application", applicationId, `Admin set application status to ${decision}`, { status: decision, note: application.decisionNote })
  res.json({ application })
}
