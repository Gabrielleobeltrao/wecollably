import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import {
  createCampaign, listCampaigns, getCampaignContactUsage, getCampaign, updateCampaign, deleteCampaign,
  launchCampaign, pauseCampaign, resumeCampaign, pauseCampaignContacts, resumeCampaignContacts,
  pauseAllCampaignContacts, resumeAllCampaignContacts,
} from "../controllers/campaign.controller.js"

const router = Router()

router.post  ("/campaigns",           requireAuth, createCampaign)
router.get   ("/campaigns",           requireAuth, listCampaigns)
router.get   ("/campaigns/contact-usage", requireAuth, getCampaignContactUsage)
router.get   ("/campaigns/:id",       requireAuth, getCampaign)
router.patch ("/campaigns/:id",       requireAuth, updateCampaign)
router.delete("/campaigns/:id",       requireAuth, deleteCampaign)
router.post  ("/campaigns/:id/launch",  requireAuth, launchCampaign)
router.post  ("/campaigns/:id/pause",   requireAuth, pauseCampaign)
router.post  ("/campaigns/:id/resume",  requireAuth, resumeCampaign)
router.post  ("/campaigns/:id/contacts/pause", requireAuth, pauseCampaignContacts)
router.post  ("/campaigns/:id/contacts/resume", requireAuth, resumeCampaignContacts)
router.post  ("/campaigns/:id/contacts/pause-all", requireAuth, pauseAllCampaignContacts)
router.post  ("/campaigns/:id/contacts/resume-all", requireAuth, resumeAllCampaignContacts)

export default router
