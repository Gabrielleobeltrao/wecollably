import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import {
  listConversationsHandler,
  getConversationHandler,
  markReadHandler,
  archiveConversationHandler,
  replyToConversationHandler,
  pauseFollowupHandler,
  resumeFollowupHandler,
} from "../controllers/inbox.controller.js"

const router = Router()

router.get   ("/inbox/conversations",                      requireAuth, listConversationsHandler)
router.get   ("/inbox/conversations/:id",                  requireAuth, getConversationHandler)
router.post  ("/inbox/conversations/:id/read",             requireAuth, markReadHandler)
router.post  ("/inbox/conversations/:id/archive",          requireAuth, archiveConversationHandler)
router.post  ("/inbox/conversations/:id/reply",            requireAuth, replyToConversationHandler)
router.post  ("/inbox/conversations/:id/followup-pause",   requireAuth, pauseFollowupHandler)
router.post  ("/inbox/conversations/:id/followup-resume",  requireAuth, resumeFollowupHandler)

export default router
