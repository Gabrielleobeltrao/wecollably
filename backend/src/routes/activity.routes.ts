import { Router } from "express"
import { listRecentActivity } from "../controllers/activity.controller"
import { requireAuth } from "../middleware/requireAuth"

const router = Router()

router.get("/activity/recent", requireAuth, listRecentActivity)

export default router