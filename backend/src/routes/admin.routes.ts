import { Router } from "express"
import rateLimit from "express-rate-limit"
import { requireAuth, requireAdm } from "../middleware/requireAuth.js"
import { getOverview, getAdminEmailAddonOverview, listAllUsers, listAdminTopCreators, getUserDetail, getAdminUserProfilePhoto, getAdminUserActivity, updateUserByAdmin, adminGetConversation, listAllEmails, getEmailDetail, adminClearBrandEmailBounce, getAdminBrandEmailActivitySummary, getAdminBrandEmailActivity, adminUpdateAffiliateReferral, adminUpdateAffiliateAccess, adminUpdateAffiliateCommissionRate, adminCreateAffiliateSupportCode, adminUpdateAffiliateSupportCode, adminUpdateTalentOffer, getAdminUserAiCredits, adminUpdateUserAiCredits, updateAdminUserAiStudioAccess } from "../controllers/admin.controller.js"
import { adminUpdateUserPushPreferences, getAdminNotificationAudit, getAdminPushOverview, getAdminUserNotificationAudit, sendAdminPush } from "../controllers/webPush.controller.js"
import { getAdminSystemPopups, setAdminSystemPopup } from "../controllers/systemPopup.controller.js"
import { cancelScheduledPushAlert, createScheduledPushAlert, listScheduledPushAlerts, previewScheduledPushAudience } from "../controllers/scheduledPush.controller.js"
import { adminAffiliateWithdrawalDecision, adminRetryAffiliateWithdrawalNotificationById, adminSetAffiliateWithdrawalAccess, adminUpdateAffiliatePayoutSettings, getAdminAffiliateWithdrawals } from "../controllers/affiliateWithdrawal.controller.js"
import { listAdminInAppInboxNotifications } from "../controllers/adminEmail.controller.js"
import { grantAdminEmailQuotaAddon } from "../controllers/emailQuotaAddon.controller.js"
import { adminUpdateUserCreatorMemory, getAdminUserAiContext } from "../controllers/adminCreatorMemory.controller.js"
import { enableAdminTalentManager, getAdminTalentFinancialSummary, getAdminTalentOverview, linkAdminTalentCreator, searchAdminTalentCreators, updateAdminTalentManager, updateAdminTalentRelationship } from "../controllers/adminTalent.controller.js"
import { createAdminBusinessCampaign, createAdminBusinessCustomRole, createAdminBusinessMember, decideAdminBusinessCampaignApplication, deleteAdminBusinessCustomRole, getAdminBusinessConversation, getAdminBusinessWorkspace, listAdminBusinessMailboxConversations, listAdminBusinessWorkspaces, transferAdminBusinessOwnership, updateAdminBusinessCampaign, updateAdminBusinessCustomRole, updateAdminBusinessMailbox, updateAdminBusinessMembership, updateAdminBusinessWorkspace } from "../controllers/adminBusiness.controller.js"
import { createAdminBusinessEmailForm, listAdminBusinessEmailForms, updateAdminBusinessEmailForm } from "../controllers/emailForms.controller.js"

const router = Router()
const pushSendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false })

router.get("/admin/push", requireAuth, requireAdm, getAdminPushOverview)
router.post("/admin/push/send", requireAuth, requireAdm, pushSendLimiter, sendAdminPush)
router.get("/admin/notifications/activity", requireAuth, requireAdm, getAdminNotificationAudit)
router.get("/admin/notifications/popups", requireAuth, requireAdm, getAdminSystemPopups)
router.patch("/admin/notifications/popups/:popupKey", requireAuth, requireAdm, setAdminSystemPopup)
router.get("/admin/notifications/scheduled", requireAuth, requireAdm, listScheduledPushAlerts)
router.post("/admin/notifications/scheduled/preview", requireAuth, requireAdm, previewScheduledPushAudience)
router.post("/admin/notifications/scheduled", requireAuth, requireAdm, createScheduledPushAlert)
router.post("/admin/notifications/scheduled/:id/cancel", requireAuth, requireAdm, cancelScheduledPushAlert)
router.get("/admin/overview",   requireAuth, requireAdm, getOverview)
router.get("/admin/email-addons/overview", requireAuth, requireAdm, getAdminEmailAddonOverview)
router.get("/admin/overview/top-creators", requireAuth, requireAdm, listAdminTopCreators)
router.get("/admin/talents", requireAuth, requireAdm, getAdminTalentOverview)
router.get("/admin/talents/financial-summary", requireAuth, requireAdm, getAdminTalentFinancialSummary)
router.get("/admin/talents/creators", requireAuth, requireAdm, searchAdminTalentCreators)
router.get("/admin/businesses", requireAuth, requireAdm, listAdminBusinessWorkspaces)
router.get("/admin/businesses/:workspaceId", requireAuth, requireAdm, getAdminBusinessWorkspace)
router.get("/admin/businesses/:workspaceId/forms", requireAuth, requireAdm, listAdminBusinessEmailForms)
router.post("/admin/businesses/:workspaceId/forms", requireAuth, requireAdm, createAdminBusinessEmailForm)
router.patch("/admin/businesses/:workspaceId/forms/:formId", requireAuth, requireAdm, updateAdminBusinessEmailForm)
router.get("/admin/businesses/:workspaceId/mailboxes/:mailboxId/conversations", requireAuth, requireAdm, listAdminBusinessMailboxConversations)
router.get("/admin/businesses/:workspaceId/mailboxes/:mailboxId/conversations/:conversationId", requireAuth, requireAdm, getAdminBusinessConversation)
router.patch("/admin/businesses/:workspaceId", requireAuth, requireAdm, updateAdminBusinessWorkspace)
router.post("/admin/businesses/:workspaceId/members", requireAuth, requireAdm, createAdminBusinessMember)
router.post("/admin/businesses/:workspaceId/roles", requireAuth, requireAdm, createAdminBusinessCustomRole)
router.patch("/admin/businesses/:workspaceId/roles/:roleId", requireAuth, requireAdm, updateAdminBusinessCustomRole)
router.delete("/admin/businesses/:workspaceId/roles/:roleId", requireAuth, requireAdm, deleteAdminBusinessCustomRole)
router.patch("/admin/businesses/:workspaceId/owner", requireAuth, requireAdm, transferAdminBusinessOwnership)
router.patch("/admin/businesses/:workspaceId/members/:membershipId", requireAuth, requireAdm, updateAdminBusinessMembership)
router.patch("/admin/businesses/:workspaceId/mailboxes/:mailboxId", requireAuth, requireAdm, updateAdminBusinessMailbox)
router.patch("/admin/businesses/:workspaceId/campaigns/:campaignId", requireAuth, requireAdm, updateAdminBusinessCampaign)
router.post("/admin/businesses/:workspaceId/campaigns", requireAuth, requireAdm, createAdminBusinessCampaign)
router.patch("/admin/businesses/:workspaceId/applications/:applicationId", requireAuth, requireAdm, decideAdminBusinessCampaignApplication)
router.post("/admin/talents/managers", requireAuth, requireAdm, enableAdminTalentManager)
router.patch("/admin/talents/managers/:managerId", requireAuth, requireAdm, updateAdminTalentManager)
router.post("/admin/talents/managers/:managerId/creators", requireAuth, requireAdm, linkAdminTalentCreator)
router.patch("/admin/talents/relationships/:relationshipId", requireAuth, requireAdm, updateAdminTalentRelationship)
router.get("/admin/affiliate/withdrawals", requireAuth, requireAdm, getAdminAffiliateWithdrawals)
router.patch("/admin/affiliate/withdrawals/settings", requireAuth, requireAdm, adminUpdateAffiliatePayoutSettings)
router.patch("/admin/affiliate/withdrawals/:id", requireAuth, requireAdm, adminAffiliateWithdrawalDecision)
router.post("/admin/affiliate/withdrawals/:id/retry-notification", requireAuth, requireAdm, adminRetryAffiliateWithdrawalNotificationById)
router.get("/admin/users",      requireAuth, requireAdm, listAllUsers)
router.get("/admin/users/:id/profile-photo", requireAuth, requireAdm, getAdminUserProfilePhoto)
router.get("/admin/users/:id/activity", requireAuth, requireAdm, getAdminUserActivity)
router.get("/admin/users/:id/ai-credits", requireAuth, requireAdm, getAdminUserAiCredits)
router.post("/admin/users/:id/ai-credits", requireAuth, requireAdm, adminUpdateUserAiCredits)
router.patch("/admin/users/:id/ai-studio-access", requireAuth, requireAdm, updateAdminUserAiStudioAccess)
router.get("/admin/users/:id/ai-context", requireAuth, requireAdm, getAdminUserAiContext)
router.patch("/admin/users/:id/ai-memory/:memoryId", requireAuth, requireAdm, adminUpdateUserCreatorMemory)
router.get("/admin/users/:id/notification-history", requireAuth, requireAdm, getAdminUserNotificationAudit)
router.get("/admin/users/:id",  requireAuth, requireAdm, getUserDetail)
router.patch("/admin/users/:id", requireAuth, requireAdm, updateUserByAdmin)
router.patch("/admin/talent/offers/:offerId", requireAuth, requireAdm, adminUpdateTalentOffer)
router.post("/admin/users/:id/email-addons/grant", requireAuth, requireAdm, grantAdminEmailQuotaAddon)
router.patch("/admin/users/:id/notification-preferences", requireAuth, requireAdm, adminUpdateUserPushPreferences)
router.patch("/admin/affiliate/referrals/:referredUserId", requireAuth, requireAdm, adminUpdateAffiliateReferral)
router.patch("/admin/users/:id/affiliate", requireAuth, requireAdm, adminUpdateAffiliateAccess)
router.patch("/admin/users/:id/affiliate/withdrawals", requireAuth, requireAdm, adminSetAffiliateWithdrawalAccess)
router.patch("/admin/users/:id/affiliate/commission-rate", requireAuth, requireAdm, adminUpdateAffiliateCommissionRate)
router.post("/admin/users/:id/affiliate/codes", requireAuth, requireAdm, adminCreateAffiliateSupportCode)
router.patch("/admin/users/:id/affiliate/codes/:codeId", requireAuth, requireAdm, adminUpdateAffiliateSupportCode)
router.get("/admin/conversations/:id", requireAuth, requireAdm, adminGetConversation)
router.get("/admin/emails",     requireAuth, requireAdm, listAllEmails)
router.get("/admin/emails/inbox-notifications", requireAuth, requireAdm, listAdminInAppInboxNotifications)
router.get("/admin/emails/:id", requireAuth, requireAdm, getEmailDetail)
router.get("/admin/brands/email-activity-summary", requireAuth, requireAdm, getAdminBrandEmailActivitySummary)
router.get("/admin/brands/:id/email-activity", requireAuth, requireAdm, getAdminBrandEmailActivity)
router.post("/admin/brands/:id/emails/unbounce", requireAuth, requireAdm, adminClearBrandEmailBounce)

export default router
