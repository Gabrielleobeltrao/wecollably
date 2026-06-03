import { Router } from "express"
import { requireAuth } from "../middleware/requireAuth.js"
import {
  createCampaign, listCampaigns, getCampaign, updateCampaign, deleteCampaign,
  launchCampaign, pauseCampaign, resumeCampaign, swapContact,
} from "../controllers/campaign.controller.js"

const router = Router()

router.post  ("/campaigns",           requireAuth, createCampaign)
router.get   ("/campaigns",           requireAuth, listCampaigns)
router.get   ("/campaigns/:id",       requireAuth, getCampaign)
router.patch ("/campaigns/:id",       requireAuth, updateCampaign)
router.delete("/campaigns/:id",       requireAuth, deleteCampaign)
router.post  ("/campaigns/:id/launch",  requireAuth, launchCampaign)
router.post  ("/campaigns/:id/pause",   requireAuth, pauseCampaign)
router.post  ("/campaigns/:id/resume",  requireAuth, resumeCampaign)
router.post  ("/campaigns/:id/swap",     requireAuth, swapContact)

export default router
