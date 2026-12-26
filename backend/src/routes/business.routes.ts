import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import { requireBusinessInboxManager, requireBusinessManager, requireBusinessMember, requireBusinessPermission, requireBusinessRoleManager, requireBusinessSender, requireBusinessTeamManager } from "../middleware/requireBusiness.js"
import { requireBusinessFeature, requireBusinessSignup } from "../middleware/requireBusinessFeature.js"
import { createEmailForm, createEmailFormLink, deleteEmailForm, listEmailFormResponses, listEmailForms, updateEmailForm } from "../controllers/emailForms.controller.js"
import { imageUploadMiddleware } from "../services/imageUpload.js"
import {
  createBusinessCampaign,
  decideBusinessCampaignApplication,
  getBusinessCampaign,
  listBusinessCampaigns,
  updateBusinessCampaign,
  updateBusinessCampaignStatus,
} from "../controllers/campaign.controller.js"
import {
  acceptBusinessInvitation,
  createBusinessMailbox,
  createBusinessTeamMember,
  createBusinessCustomRole,
  updateBusinessCustomRole,
  deleteBusinessCustomRole,
  listBusinessTeamLoginOptions,
  createBusinessWorkspace,
  deleteBusinessMailbox,
  updateBusinessMailboxVisibility,
  getBusinessInvitation,
  getBusinessFirstAccessStatus,
  completeBusinessFirstAccess,
  getMyBusinessWorkspace,
  listBusinessTeamMembers,
  listBusinessTeamContacts,
  getBusinessDashboardStats,
  getBusinessTeamActivityStats,
  getBusinessCreatorSpotlight,
  listBusinessInAppInboxNotifications,
  getBusinessWorkspaceLogo,
  getBusinessWorkspaceBanner,
  getPublicBusinessWorkspaceLogo,
  getPublicBusinessWorkspaceBanner,
  getPublicBusinessWorkspaceCardBanner,
  removeBusinessMember,
  listBusinessCreators,
  listBusinessConversations,
  getBusinessInboxUnreadSummary,
  getBusinessConversation,
  downloadBusinessAttachment,
  sendBusinessEmail,
  replyBusinessConversation,
  updateBusinessConversation,
  listBusinessInboxCategories,
  createBusinessInboxCategory,
  updateBusinessInboxCategory,
  deleteBusinessInboxCategory,
  bulkUpdateBusinessConversations,
  emptyBusinessInboxTrash,
  revokeBusinessInvitation,
  updateBusinessMemberRole,
  updateBusinessMemberPermissions,
  updateBusinessMemberCreatorVisibility,
  resendBusinessTeamSetupEmail,
  updateBusinessWorkspace,
  uploadBusinessWorkspaceLogo,
  uploadBusinessWorkspaceBanner,
  uploadBusinessWorkspaceCardBanner,
} from "../controllers/business.controller.js"

const router = Router()

// Keep workspace routes available locally for the demo, but closed in production
// unless the Business feature is explicitly enabled.
// This router is mounted at the app root alongside Creator, Admin, and AI Team
// routes. Scope its middleware explicitly so a Business gate cannot intercept
// unrelated paths such as /ai-team/*.
router.use("/business", requireBusinessFeature)

// Workspace owners are provisioned only after a Better Auth session exists.
router.post("/business/workspaces", requireBusinessSignup, requireAuth, createBusinessWorkspace)
router.get("/business/invitations/:token", getBusinessInvitation)
// A workspace owner may invite a teammate even while open Business signup is
// disabled. Acceptance still requires a signed-in account and a valid,
// single-use token tied to that account's email.
router.post("/business/invitations/:token/accept", requireAuth, acceptBusinessInvitation)
router.get("/business/first-access", requireAuth, getBusinessFirstAccessStatus)
router.post("/business/first-access/complete", requireAuth, completeBusinessFirstAccess)
// Business profile imagery is public by design and may be used as inbox avatars
// or on future brand directory cards. Only active workspaces are served.
router.get("/business/public/workspaces/:workspaceId/logo", getPublicBusinessWorkspaceLogo)
router.get("/business/public/workspaces/:workspaceId/banner", getPublicBusinessWorkspaceBanner)
router.get("/business/public/workspaces/:workspaceId/card-banner", getPublicBusinessWorkspaceCardBanner)

router.use("/business", requireAuth, requireBusinessMember)
router.get("/business/me", getMyBusinessWorkspace)
router.get("/business/me/email-forms", requireBusinessPermission("canReadInbox"), (req, res) => listEmailForms(req, res, "business"))
router.post("/business/me/email-forms", requireBusinessInboxManager, (req, res) => createEmailForm(req, res, "business"))
router.patch("/business/me/email-forms/:formId", requireBusinessInboxManager, (req, res) => updateEmailForm(req, res, "business"))
router.delete("/business/me/email-forms/:formId", requireBusinessInboxManager, (req, res) => deleteEmailForm(req, res, "business"))
router.post("/business/me/email-forms/:formId/links", requireBusinessSender, (req, res) => createEmailFormLink(req, res, "business"))
router.get("/business/me/email-form-responses", requireBusinessPermission("canReadInbox"), (req, res) => listEmailFormResponses(req, res, "business"))
router.get("/business/me/team", requireBusinessTeamManager, listBusinessTeamMembers)
router.get("/business/me/team-contacts", requireBusinessTeamManager, listBusinessTeamContacts)
router.get("/business/me/dashboard-stats", requireBusinessPermission("canReadInbox"), getBusinessDashboardStats)
router.get("/business/me/team-activity-stats", requireBusinessPermission("canReadInbox"), getBusinessTeamActivityStats)
router.get("/business/me/creator-spotlight", requireBusinessPermission("canSearchCreators"), getBusinessCreatorSpotlight)
router.get("/business/me/creators", requireBusinessPermission("canSearchCreators"), listBusinessCreators)
router.get("/business/me/campaigns", requireBusinessPermission("canViewCampaigns"), listBusinessCampaigns)
router.post("/business/me/campaigns", requireBusinessPermission("canCreateCampaigns"), createBusinessCampaign)
router.get("/business/me/campaigns/:campaignId", requireBusinessPermission("canViewCampaigns"), getBusinessCampaign)
router.patch("/business/me/campaigns/:campaignId", requireBusinessPermission("canCreateCampaigns"), updateBusinessCampaign)
router.patch("/business/me/campaigns/:campaignId/status", requireBusinessPermission("canCreateCampaigns"), updateBusinessCampaignStatus)
router.patch("/business/me/campaign-applications/:applicationId", requireBusinessPermission("canManageCampaignApplications"), decideBusinessCampaignApplication)
router.get("/business/me/logo", getBusinessWorkspaceLogo)
router.get("/business/me/banner", getBusinessWorkspaceBanner)
router.put("/business/me", requireBusinessPermission("canEditBusinessProfile"), updateBusinessWorkspace)
router.post("/business/me/logo", requireBusinessPermission("canEditBusinessProfile"), imageUploadMiddleware, uploadBusinessWorkspaceLogo)
router.post("/business/me/banner", requireBusinessPermission("canEditBusinessProfile"), imageUploadMiddleware, uploadBusinessWorkspaceBanner)
router.post("/business/me/card-banner", requireBusinessPermission("canEditBusinessProfile"), imageUploadMiddleware, uploadBusinessWorkspaceCardBanner)
router.post("/business/me/mailboxes", requireBusinessManager, createBusinessMailbox)
router.patch("/business/me/mailboxes/:mailboxId/visibility", requireBusinessManager, updateBusinessMailboxVisibility)
router.delete("/business/me/mailboxes/:mailboxId", requireBusinessManager, deleteBusinessMailbox)
router.post("/business/me/team", requireBusinessTeamManager, createBusinessTeamMember)
router.post("/business/me/team/login-options", requireBusinessTeamManager, listBusinessTeamLoginOptions)
router.post("/business/me/team/:userId/setup-email", requireBusinessTeamManager, resendBusinessTeamSetupEmail)
router.delete("/business/me/invitations/:invitationId", requireBusinessManager, revokeBusinessInvitation)
router.patch("/business/me/team/:userId", requireBusinessTeamManager, updateBusinessMemberRole)
router.patch("/business/me/team/:userId/permissions", requireBusinessTeamManager, updateBusinessMemberPermissions)
router.patch("/business/me/team/:userId/creator-visibility", updateBusinessMemberCreatorVisibility)
router.delete("/business/me/team/:userId", requireBusinessTeamManager, removeBusinessMember)
router.post("/business/me/roles", requireBusinessRoleManager, createBusinessCustomRole)
router.patch("/business/me/roles/:roleId", requireBusinessRoleManager, updateBusinessCustomRole)
router.delete("/business/me/roles/:roleId", requireBusinessRoleManager, deleteBusinessCustomRole)

// Business Inbox uses its own workspace-scoped message store. Creator inbox
// endpoints are deliberately not reused here, so team members never see a
// colleague's personal creator conversations.
router.get("/business/me/inbox/categories", requireBusinessPermission("canReadInbox"), listBusinessInboxCategories)
router.get("/business/me/inbox/notifications", requireBusinessPermission("canReadInbox"), listBusinessInAppInboxNotifications)
router.get("/business/me/inbox/unread-summary", requireBusinessPermission("canReadInbox"), getBusinessInboxUnreadSummary)
router.post("/business/me/inbox/categories", requireBusinessPermission("canManageInbox"), createBusinessInboxCategory)
router.patch("/business/me/inbox/categories/:categoryId", requireBusinessPermission("canManageInbox"), updateBusinessInboxCategory)
router.delete("/business/me/inbox/categories/:categoryId", requireBusinessPermission("canManageInbox"), deleteBusinessInboxCategory)
router.post("/business/me/inbox/conversations/bulk", requireBusinessInboxManager, bulkUpdateBusinessConversations)
router.delete("/business/me/inbox/trash", requireBusinessInboxManager, emptyBusinessInboxTrash)
router.get("/business/me/inbox/conversations", requireBusinessPermission("canReadInbox"), listBusinessConversations)
router.get("/business/me/inbox/conversations/:conversationId", requireBusinessPermission("canReadInbox"), getBusinessConversation)
router.get("/business/me/inbox/messages/:messageId/attachments/:index", requireBusinessPermission("canReadInbox"), downloadBusinessAttachment)
router.patch("/business/me/inbox/conversations/:conversationId", requireBusinessInboxManager, updateBusinessConversation)
router.post("/business/me/inbox/conversations", requireBusinessSender, sendBusinessEmail)
router.post("/business/me/inbox/conversations/:conversationId/reply", requireBusinessSender, replyBusinessConversation)

export default router
