import { Router } from "express"
import { requireAdm, requireAuth } from "../middleware/requireAuth.js"
import { getMe, listUsers, updateMe, checkUsernameAvailability, markTourComplete, resetTour, updateTimezone, dismissPlanWelcome, updateFirstPitchTutorial } from "../controllers/user.controller.js"

const router = Router()

router.get("/me", requireAuth, getMe)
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

export default router
