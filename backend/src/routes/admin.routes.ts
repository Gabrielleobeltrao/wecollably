import { Router } from "express"
import { requireAuth, requireAdm } from "../middleware/requireAuth.js"
import { getOverview, listAllUsers, getUserDetail, updateUserByAdmin, adminGetConversation, listAllEmails, getEmailDetail, listAiUsageLogs, getAiUsageLogDetail, adminGetCampaignSchedule, adminCampaignAction, adminUpdateCampaignSettings, adminClearBrandEmailBounce, adminUpdateAffiliateReferral, adminUpdateAffiliateAccess, adminCreateAffiliateSupportCode, adminUpdateAffiliateSupportCode } from "../controllers/admin.controller.js"

const router = Router()

router.get("/admin/overview",   requireAuth, requireAdm, getOverview)
router.get("/admin/users",      requireAuth, requireAdm, listAllUsers)
router.get("/admin/users/:id",  requireAuth, requireAdm, getUserDetail)
router.patch("/admin/users/:id", requireAuth, requireAdm, updateUserByAdmin)
router.patch("/admin/affiliate/referrals/:referredUserId", requireAuth, requireAdm, adminUpdateAffiliateReferral)
router.patch("/admin/users/:id/affiliate", requireAuth, requireAdm, adminUpdateAffiliateAccess)
router.post("/admin/users/:id/affiliate/codes", requireAuth, requireAdm, adminCreateAffiliateSupportCode)
router.patch("/admin/users/:id/affiliate/codes/:codeId", requireAuth, requireAdm, adminUpdateAffiliateSupportCode)
router.get("/admin/conversations/:id", requireAuth, requireAdm, adminGetConversation)
router.get("/admin/emails",     requireAuth, requireAdm, listAllEmails)
router.get("/admin/emails/:id", requireAuth, requireAdm, getEmailDetail)
router.get("/admin/ai-logs",    requireAuth, requireAdm, listAiUsageLogs)
router.get("/admin/ai-logs/:id", requireAuth, requireAdm, getAiUsageLogDetail)
router.get("/admin/campaigns/:id", requireAuth, requireAdm, adminGetCampaignSchedule)
router.post("/admin/campaigns/:id/action", requireAuth, requireAdm, adminCampaignAction)
router.patch("/admin/campaigns/:id",       requireAuth, requireAdm, adminUpdateCampaignSettings)
router.post("/admin/brands/:id/emails/unbounce", requireAuth, requireAdm, adminClearBrandEmailBounce)

export default router
