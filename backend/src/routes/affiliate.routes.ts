import { Router } from "express"
import rateLimit from "express-rate-limit"
import { getAffiliateLink, getAffiliateCodes, getAffiliateTierStats, listAffiliateReferrals, getAffiliateSupport, applyAffiliateSupportCode, listAffiliatePayments, trackAffiliateClick, trackAffiliateSupportCode } from "../controllers/affiliate.controller.js"
import { createAffiliatePayoutOnboardingLink, getMyAffiliateWithdrawals, requestAffiliateWithdrawal } from "../controllers/affiliateWithdrawal.controller.js"
import { requireAuth } from "../middleware/requireAuth.js"

const router = Router()

const affiliateClickLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
})

router.get("/affiliate/link", requireAuth, getAffiliateLink)
router.get("/affiliate/codes", requireAuth, getAffiliateCodes)
router.get("/affiliate/tiers", requireAuth, getAffiliateTierStats)
router.get("/affiliate/referrals", requireAuth, listAffiliateReferrals)
router.get("/affiliate/support", requireAuth, getAffiliateSupport)
router.post("/affiliate/support", requireAuth, applyAffiliateSupportCode)
router.get("/affiliate/payments", requireAuth, listAffiliatePayments)
router.get("/affiliate/withdrawals", requireAuth, getMyAffiliateWithdrawals)
router.post("/affiliate/withdrawals/onboarding", requireAuth, affiliateClickLimiter, createAffiliatePayoutOnboardingLink)
router.post("/affiliate/withdrawals/request", requireAuth, affiliateClickLimiter, requestAffiliateWithdrawal)
router.post("/affiliate/track", affiliateClickLimiter, trackAffiliateClick)
router.post("/affiliate/track-code", affiliateClickLimiter, trackAffiliateSupportCode)

export default router
