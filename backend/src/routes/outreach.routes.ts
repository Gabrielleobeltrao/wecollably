import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import { sendOutreachHandler, sendOutreachBatchHandler, getCooldownHandler, sendCustomEmailHandler } from "../controllers/outreach.controller.js"

const router = Router()

router.get ("/outreach/cooldown",    requireAuth, getCooldownHandler)
router.post("/outreach/send",        requireAuth, sendOutreachHandler)
router.post("/outreach/send-batch",  requireAuth, sendOutreachBatchHandler)
// Compose manual no Inbox — destinatário arbitrário, sem cooldown, sem brand
router.post("/outreach/send-custom", requireAuth, sendCustomEmailHandler)

export default router
