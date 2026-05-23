import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import { sendOutreachHandler, sendOutreachBatchHandler } from "../controllers/outreach.controller.js"

const router = Router()

router.post("/outreach/send",       requireAuth, sendOutreachHandler)
router.post("/outreach/send-batch", requireAuth, sendOutreachBatchHandler)

export default router
