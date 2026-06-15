import { Router } from "express"
import { requireAdm, requireAuth } from "../middleware/requireAuth.js"
import { getMe, listUsers, updateMe, checkUsernameAvailability, markTourComplete, resetTour } from "../controllers/user.controller.js"

const router = Router()

router.get("/me", requireAuth, getMe)
router.get("/users-list", requireAuth, requireAdm, listUsers)
router.get("/username-available", requireAuth, checkUsernameAvailability)
router.put("/me", requireAuth, updateMe)
// Product tour — POST marca como feito (idempotente), DELETE permite replay (botão "Take the tour" no profile)
router.post("/tour-complete", requireAuth, markTourComplete)
router.delete("/tour-complete", requireAuth, resetTour)

export default router