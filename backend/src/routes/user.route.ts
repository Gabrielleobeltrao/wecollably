import { Router } from "express"
import { requireAdm, requireAuth } from "../middleware/requireAuth.js"
import { getMe, listUsers, updateMe, checkUsernameAvailability } from "../controllers/user.controller.js"

const router = Router()

router.get("/me", requireAuth, getMe)
router.get("/users-list", requireAuth, requireAdm, listUsers)
router.get("/username-available", requireAuth, checkUsernameAvailability)
router.put("/me", requireAuth, updateMe)

export default router