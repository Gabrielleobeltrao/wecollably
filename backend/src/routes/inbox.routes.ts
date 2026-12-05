import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import {
  listConversationsHandler,
  listInboxCategoriesHandler,
  createInboxCategoryHandler,
  updateInboxCategoryHandler,
  deleteInboxCategoryHandler,
  setConversationCategoryHandler,
  getInboxSummaryHandler,
  listInAppInboxNotificationsHandler,
  getConversationHandler,
  markReadHandler,
  archiveConversationHandler,
  bulkConversationsHandler,
  replyToConversationHandler,
  forwardConversationMessageHandler,
  pauseFollowupHandler,
  pauseAllFollowupsHandler,
  resumeFollowupHandler,
  trashConversationHandler,
  restoreConversationHandler,
  deleteConversationHandler,
  downloadAttachmentHandler,
} from "../controllers/inbox.controller.js"

const router = Router()

router.get   ("/inbox/conversations",                      requireAuth, listConversationsHandler)
router.get   ("/inbox/categories",                         requireAuth, listInboxCategoriesHandler)
router.post  ("/inbox/categories",                         requireAuth, createInboxCategoryHandler)
router.patch ("/inbox/categories/:id",                     requireAuth, updateInboxCategoryHandler)
router.delete("/inbox/categories/:id",                     requireAuth, deleteInboxCategoryHandler)
router.put   ("/inbox/conversations/:id/category",          requireAuth, setConversationCategoryHandler)
router.get   ("/inbox/summary",                            requireAuth, getInboxSummaryHandler)
router.get   ("/inbox/notifications",                      requireAuth, listInAppInboxNotificationsHandler)
router.post  ("/inbox/conversations/bulk",                 requireAuth, bulkConversationsHandler)
router.get   ("/inbox/conversations/:id",                  requireAuth, getConversationHandler)
router.post  ("/inbox/conversations/:id/read",             requireAuth, markReadHandler)
router.post  ("/inbox/conversations/:id/archive",          requireAuth, archiveConversationHandler)
router.post  ("/inbox/conversations/:id/reply",            requireAuth, replyToConversationHandler)
router.post  ("/inbox/conversations/:id/forward",          requireAuth, forwardConversationMessageHandler)
router.post  ("/inbox/followup-pause-all",                 requireAuth, pauseAllFollowupsHandler)
router.post  ("/inbox/conversations/:id/followup-pause",   requireAuth, pauseFollowupHandler)
router.post  ("/inbox/conversations/:id/followup-resume",  requireAuth, resumeFollowupHandler)
router.post  ("/inbox/conversations/:id/trash",            requireAuth, trashConversationHandler)
router.post  ("/inbox/conversations/:id/restore",          requireAuth, restoreConversationHandler)
router.delete("/inbox/conversations/:id",                  requireAuth, deleteConversationHandler)
router.get   ("/inbox/messages/:id/attachments/:idx/download", requireAuth, downloadAttachmentHandler)

export default router
