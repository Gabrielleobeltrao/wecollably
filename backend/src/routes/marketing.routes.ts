import { Router } from "express"
import { requireAuth, requireAdm } from "../middleware/requireAuth.js"
import {
  listCampaigns, createCampaign, updateCampaign, sendCampaign, deleteCampaign, previewRecipients,
  listTriggers, createTrigger, updateTrigger, deleteTrigger, runTrigger,
  unsubscribe,
} from "../controllers/marketing.controller.js"

const router = Router()

// Public — sem auth (URL com token identifica o user)
router.get("/unsub", unsubscribe)

// Admin only — broadcasts
router.get   ("/admin/marketing/campaigns",         requireAuth, requireAdm, listCampaigns)
router.post  ("/admin/marketing/campaigns",         requireAuth, requireAdm, createCampaign)
router.post  ("/admin/marketing/campaigns/preview", requireAuth, requireAdm, previewRecipients)
router.patch ("/admin/marketing/campaigns/:id",     requireAuth, requireAdm, updateCampaign)
router.post  ("/admin/marketing/campaigns/:id/send", requireAuth, requireAdm, sendCampaign)
router.delete("/admin/marketing/campaigns/:id",     requireAuth, requireAdm, deleteCampaign)

// Admin only — triggers
router.get   ("/admin/marketing/triggers",         requireAuth, requireAdm, listTriggers)
router.post  ("/admin/marketing/triggers",         requireAuth, requireAdm, createTrigger)
router.patch ("/admin/marketing/triggers/:id",     requireAuth, requireAdm, updateTrigger)
router.delete("/admin/marketing/triggers/:id",     requireAuth, requireAdm, deleteTrigger)
router.post  ("/admin/marketing/triggers/:id/run", requireAuth, requireAdm, runTrigger)

export default router
