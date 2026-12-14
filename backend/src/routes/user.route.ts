import { Router } from "express"
import rateLimit from "express-rate-limit"
import { requireAdm, requireAuth } from "../middleware/requireAuth.js"
import { getMe, listUsers, updateMe, checkUsernameAvailability, markTourComplete, resetTour, updateTimezone, dismissPlanWelcome, dismissEmailAddonNotice, updateFirstPitchTutorial } from "../controllers/user.controller.js"
import { acknowledgeUserPush, getUserPushSettings, removeUserPushSubscription, saveUserPushSubscription, trackPwaInstallation, updateUserPushPreferences } from "../controllers/webPush.controller.js"
import { getUserPopupStatus, recordUserPopupEvent } from "../controllers/systemPopup.controller.js"
import { getPublicPlanCatalog } from "../controllers/plan.controller.js"
import {
  deleteOwnCreatorProfilePhoto,
  getOwnCreatorProfilePhoto,
  getOwnCreatorProfilePreview,
  getPublicCreatorProfile,
  getPublicCreatorProfilePhoto,
  uploadCreatorProfilePhotoMiddleware,
  uploadOwnCreatorProfilePhoto,
} from "../controllers/creatorProfile.controller.js"

const router = Router()
const popupEventLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false })
const publicProfileLimiter = rateLimit({ windowMs: 60 * 1000, limit: 90, standardHeaders: "draft-8", legacyHeaders: false })

router.get("/plans", getPublicPlanCatalog)
router.get("/public-profile/:slug/photo", publicProfileLimiter, getPublicCreatorProfilePhoto)
router.get("/public-profile/:slug", publicProfileLimiter, getPublicCreatorProfile)
router.get("/me/profile-photo", requireAuth, getOwnCreatorProfilePhoto)
router.get("/me/creator-preview", requireAuth, getOwnCreatorProfilePreview)
router.put("/me/profile-photo", requireAuth, uploadCreatorProfilePhotoMiddleware, uploadOwnCreatorProfilePhoto)
router.delete("/me/profile-photo", requireAuth, deleteOwnCreatorProfilePhoto)
router.get("/me", requireAuth, getMe)
router.get("/push/settings", requireAuth, getUserPushSettings)
router.patch("/push/preferences", requireAuth, updateUserPushPreferences)
router.post("/push/receipt", requireAuth, acknowledgeUserPush)
router.post("/pwa/installations", requireAuth, trackPwaInstallation)
router.get("/notification-popups/status", requireAuth, getUserPopupStatus)
router.post("/notification-popups/events", requireAuth, popupEventLimiter, recordUserPopupEvent)
router.post("/push/subscriptions", requireAuth, saveUserPushSubscription)
router.delete("/push/subscriptions", requireAuth, removeUserPushSubscription)
router.patch("/first-pitch-tutorial", requireAuth, updateFirstPitchTutorial)
router.get("/users-list", requireAuth, requireAdm, listUsers)
router.get("/username-available", requireAuth, checkUsernameAvailability)
router.put("/me", requireAuth, updateMe)
// Product tour — POST marca como feito (idempotente), DELETE permite replay (botão "Take the tour" no profile)
router.post("/tour-complete", requireAuth, markTourComplete)
router.delete("/tour-complete", requireAuth, resetTour)
// Timezone — endpoint dedicado pro auto-detect na boot. Frontend dispara
// 1x quando detecta diferença vs valor salvo.
router.patch("/timezone", requireAuth, updateTimezone)
// Plan welcome popup — fecha o popup mostrado quando user sobe de tier
// (admin ou Stripe). Frontend chama uma vez quando user dismissa.
router.post("/plan-welcome/dismiss", requireAuth, dismissPlanWelcome)
router.post("/email-addon-notice/dismiss", requireAuth, dismissEmailAddonNotice)

export default router
