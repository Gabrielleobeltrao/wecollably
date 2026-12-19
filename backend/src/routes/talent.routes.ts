import { Router } from "express"
import rateLimit from "express-rate-limit"
import { requireAuth } from "../middleware/requireAuth.js"
import { getMyTalentWorkspace, getTalentCreatorConversation, getTalentPeerConversation, getTalentManagedCreatorProfile, updateTalentManagedCreatorProfile, uploadTalentManagedCreatorProfilePhoto, deleteTalentManagedCreatorProfilePhoto, listTalentPeerConversations, listTalentCreatorConversations, listTalentManagerInbox, replyToTalentCreatorConversation, sendTalentCreatorBrandOutreach, sendTalentCreatorEmail, sendTalentPeerMessage } from "../controllers/talentWorkspace.controller.js"
import { uploadCreatorProfilePhotoMiddleware } from "../controllers/creatorProfile.controller.js"

const router = Router()
const talentEmailRateLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false })
router.get("/talent/me", requireAuth, getMyTalentWorkspace)
router.get("/talent/creators/:creatorId/profile", requireAuth, getTalentManagedCreatorProfile)
router.patch("/talent/creators/:creatorId/profile", requireAuth, updateTalentManagedCreatorProfile)
router.put("/talent/creators/:creatorId/profile-photo", requireAuth, uploadCreatorProfilePhotoMiddleware, uploadTalentManagedCreatorProfilePhoto)
router.delete("/talent/creators/:creatorId/profile-photo", requireAuth, deleteTalentManagedCreatorProfilePhoto)
router.get("/talent/peer-chats", requireAuth, listTalentPeerConversations)
router.get("/talent/peer-chat", requireAuth, getTalentPeerConversation)
router.post("/talent/peer-chat/:conversationId/messages", requireAuth, talentEmailRateLimit, sendTalentPeerMessage)
router.get("/talent/inbox", requireAuth, listTalentManagerInbox)
router.get("/talent/creators/:creatorId/conversations", requireAuth, listTalentCreatorConversations)
router.get("/talent/creators/:creatorId/conversations/:conversationId", requireAuth, getTalentCreatorConversation)
router.post("/talent/creators/:creatorId/conversations/:conversationId/reply", requireAuth, talentEmailRateLimit, replyToTalentCreatorConversation)
router.post("/talent/creators/:creatorId/email", requireAuth, talentEmailRateLimit, sendTalentCreatorEmail)
router.post("/talent/creators/:creatorId/brand-outreach", requireAuth, talentEmailRateLimit, sendTalentCreatorBrandOutreach)

export default router
