import { Router } from "express"
import { listRecentActivity } from "../controllers/activity.controller.js"
import { requireAuth } from "../middleware/requireAuth.js"

const router = Router()

router.get("/activity/recent", requireAuth, listRecentActivity)

export default router