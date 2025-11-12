import { Router } from "express"
import { requireAdm, requireAuth } from "../middleware/requireAuth.js"
import { getMe, listUsers, updateMe } from "../controllers/user.controller.js"

const router = Router()

router.get("/me", requireAuth, getMe)
router.get("/users-list", requireAuth, requireAdm, listUsers)
router.put("/me", requireAuth, updateMe)

export default router