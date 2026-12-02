import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import { requireBusinessManager, requireBusinessMember, requireBusinessSender } from "../middleware/requireBusiness.js"
import { requireBusinessFeature, requireBusinessSignup } from "../middleware/requireBusinessFeature.js"
import { imageUploadMiddleware } from "../services/imageUpload.js"
import {
  acceptBusinessInvitation,
  createBusinessMailbox,
  createBusinessWorkspace,
  deleteBusinessMailbox,
  getMyBusinessWorkspace,
  getBusinessWorkspaceLogo,
  getBusinessWorkspaceBanner,
  getPublicBusinessWorkspaceLogo,
  getPublicBusinessWorkspaceBanner,
  inviteBusinessMember,
  removeBusinessMember,
  listBusinessCreators,
  listBusinessConversations,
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
  updateBusinessWorkspace,
  uploadBusinessWorkspaceLogo,
  uploadBusinessWorkspaceBanner,
} from "../controllers/business.controller.js"

const router = Router()

// Keep workspace routes available locally for the demo, but closed in production
// unless the Business feature is explicitly enabled.
router.use(requireBusinessFeature)

// Workspace owners are provisioned only after a Better Auth session exists.
router.post("/business/workspaces", requireBusinessSignup, requireAuth, createBusinessWorkspace)
router.post("/business/invitations/:token/accept", requireBusinessSignup, requireAuth, acceptBusinessInvitation)
// Business profile imagery is public by design and may be used as inbox avatars
// or on future brand directory cards. Only active workspaces are served.
router.get("/business/public/workspaces/:workspaceId/logo", getPublicBusinessWorkspaceLogo)
router.get("/business/public/workspaces/:workspaceId/banner", getPublicBusinessWorkspaceBanner)

router.use(requireAuth, requireBusinessMember)
router.get("/business/me", getMyBusinessWorkspace)
router.get("/business/me/creators", listBusinessCreators)
router.get("/business/me/logo", getBusinessWorkspaceLogo)
router.get("/business/me/banner", getBusinessWorkspaceBanner)
router.put("/business/me", requireBusinessManager, updateBusinessWorkspace)
router.post("/business/me/logo", requireBusinessManager, imageUploadMiddleware, uploadBusinessWorkspaceLogo)
router.post("/business/me/banner", requireBusinessManager, imageUploadMiddleware, uploadBusinessWorkspaceBanner)
router.post("/business/me/mailboxes", requireBusinessManager, createBusinessMailbox)
router.delete("/business/me/mailboxes/:mailboxId", requireBusinessManager, deleteBusinessMailbox)
router.post("/business/me/invitations", requireBusinessManager, inviteBusinessMember)
router.delete("/business/me/invitations/:invitationId", requireBusinessManager, revokeBusinessInvitation)
router.patch("/business/me/team/:userId", requireBusinessManager, updateBusinessMemberRole)
router.delete("/business/me/team/:userId", requireBusinessManager, removeBusinessMember)

// Business Inbox uses its own workspace-scoped message store. Creator inbox
// endpoints are deliberately not reused here, so team members never see a
// colleague's personal creator conversations.
router.get("/business/me/inbox/categories", listBusinessInboxCategories)
router.post("/business/me/inbox/categories", requireBusinessManager, createBusinessInboxCategory)
router.patch("/business/me/inbox/categories/:categoryId", requireBusinessManager, updateBusinessInboxCategory)
router.delete("/business/me/inbox/categories/:categoryId", requireBusinessManager, deleteBusinessInboxCategory)
router.post("/business/me/inbox/conversations/bulk", requireBusinessSender, bulkUpdateBusinessConversations)
router.delete("/business/me/inbox/trash", requireBusinessSender, emptyBusinessInboxTrash)
router.get("/business/me/inbox/conversations", listBusinessConversations)
router.get("/business/me/inbox/conversations/:conversationId", getBusinessConversation)
router.get("/business/me/inbox/messages/:messageId/attachments/:index", downloadBusinessAttachment)
router.patch("/business/me/inbox/conversations/:conversationId", updateBusinessConversation)
router.post("/business/me/inbox/conversations", requireBusinessSender, sendBusinessEmail)
router.post("/business/me/inbox/conversations/:conversationId/reply", requireBusinessSender, replyBusinessConversation)

export default router
