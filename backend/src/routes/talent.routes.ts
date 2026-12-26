import { Router } from "express"
import rateLimit from "express-rate-limit"
import { requireAuth } from "../middleware/requireAuth.js"
import { createTalentInboxCategory, deleteTalentInboxCategory, setTalentInboxCategory, updateTalentInboxCategory, createTalentOffer, decideTalentOffer, markTalentOfferDecisionSeen, markTalentOfferPaid, getMyTalentWorkspace, getTalentManagerOverviewMetrics, getMyTalentBrandContactLog, listMyTalentBrandActivity, getTalentBrandContactHistory, getTalentBrandOutreachCooldown, getTalentCreatorConversation, downloadTalentCreatorAttachment, getTalentPeerConversation, getTalentManagedCreatorProfile, listTalentBrandContactHistory, listTalentBrandContactHistoryContacts, listTalentOffers, updateTalentOfferDetails, updateTalentManagedCreatorProfile, uploadTalentManagedCreatorProfilePhoto, deleteTalentManagedCreatorProfilePhoto, listTalentPeerConversations, listTalentCreatorConversations, listTalentManagerInbox, replyToTalentCreatorConversation, sendTalentCreatorBrandOutreach, sendTalentCreatorEmail, sendTalentPeerMessage } from "../controllers/talentWorkspace.controller.js"
import { uploadCreatorProfilePhotoMiddleware } from "../controllers/creatorProfile.controller.js"
import { deleteTalentTemplate, getTalentTemplateVariables, listTalentTemplates, saveTalentTemplate, setTalentTemplateDefault } from "../controllers/talentTemplates.controller.js"

const router = Router()
const talentEmailRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false })
router.get("/talent/me", requireAuth, getMyTalentWorkspace)
router.get("/talent/manager/overview", requireAuth, getTalentManagerOverviewMetrics)
router.get("/talent/my/brand-activity", requireAuth, listMyTalentBrandActivity)
router.get("/talent/my/brand-activity/:brandId", requireAuth, getMyTalentBrandContactLog)
router.get("/talent/templates", requireAuth, listTalentTemplates)
router.get("/talent/template-variables", requireAuth, getTalentTemplateVariables)
router.post("/talent/templates", requireAuth, saveTalentTemplate)
router.patch("/talent/templates/:templateId/default", requireAuth, setTalentTemplateDefault)
router.delete("/talent/templates/:templateId", requireAuth, deleteTalentTemplate)
router.get("/talent/brand-contact-history", requireAuth, listTalentBrandContactHistory)
router.get("/talent/brand-contact-history/contacts", requireAuth, listTalentBrandContactHistoryContacts)
router.get("/talent/brand-contact-history/:brandId", requireAuth, getTalentBrandContactHistory)
router.get("/talent/offers", requireAuth, listTalentOffers)
router.post("/talent/creators/:creatorId/offers", requireAuth, talentEmailRateLimit, createTalentOffer)
router.post("/talent/offers/:offerId/decision", requireAuth, talentEmailRateLimit, decideTalentOffer)
router.post("/talent/offers/:offerId/decision-seen", requireAuth, markTalentOfferDecisionSeen)
router.patch("/talent/offers/:offerId", requireAuth, talentEmailRateLimit, updateTalentOfferDetails)
router.post("/talent/offers/:offerId/mark-paid", requireAuth, talentEmailRateLimit, markTalentOfferPaid)
router.get("/talent/creators/:creatorId/profile", requireAuth, getTalentManagedCreatorProfile)
router.patch("/talent/creators/:creatorId/profile", requireAuth, updateTalentManagedCreatorProfile)
router.put("/talent/creators/:creatorId/profile-photo", requireAuth, uploadCreatorProfilePhotoMiddleware, uploadTalentManagedCreatorProfilePhoto)
router.delete("/talent/creators/:creatorId/profile-photo", requireAuth, deleteTalentManagedCreatorProfilePhoto)
router.get("/talent/peer-chats", requireAuth, listTalentPeerConversations)
router.get("/talent/peer-chat", requireAuth, getTalentPeerConversation)
router.post("/talent/peer-chat/:conversationId/messages", requireAuth, talentEmailRateLimit, sendTalentPeerMessage)
router.get("/talent/inbox", requireAuth, listTalentManagerInbox)
router.post("/talent/inbox/categories", requireAuth, createTalentInboxCategory)
router.patch("/talent/inbox/categories/:categoryId", requireAuth, updateTalentInboxCategory)
router.delete("/talent/inbox/categories/:categoryId", requireAuth, deleteTalentInboxCategory)
router.put("/talent/inbox/conversations/:conversationId/category", requireAuth, setTalentInboxCategory)
router.get("/talent/creators/:creatorId/conversations", requireAuth, listTalentCreatorConversations)
router.get("/talent/brand-outreach/cooldown", requireAuth, getTalentBrandOutreachCooldown)
router.get("/talent/creators/:creatorId/conversations/:conversationId", requireAuth, getTalentCreatorConversation)
router.get("/talent/creators/:creatorId/conversations/messages/:messageId/attachments/:index", requireAuth, downloadTalentCreatorAttachment)
router.post("/talent/creators/:creatorId/conversations/:conversationId/reply", requireAuth, talentEmailRateLimit, replyToTalentCreatorConversation)
router.post("/talent/creators/:creatorId/email", requireAuth, talentEmailRateLimit, sendTalentCreatorEmail)
router.post("/talent/creators/:creatorId/brand-outreach", requireAuth, talentEmailRateLimit, sendTalentCreatorBrandOutreach)

export default router
