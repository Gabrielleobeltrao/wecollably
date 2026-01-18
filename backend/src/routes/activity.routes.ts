import { Router } from "express"
import { listRecentActivity, markReplied } from "../controllers/activity.controller.js"
import { requireAuth } from "../middleware/requireAuth.js"

const router = Router()

router.get("/activity/recent", requireAuth, listRecentActivity)
router.post("/activity/mark-replied", requireAuth, markReplied)

export default router
