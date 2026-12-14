import { Router } from "express"
import bodyParser from "body-parser"
import {
  createCheckoutSession,
  getEmailAddonOptions,
  createEmailAddonCheckoutSession,
  createPortalSession,
  stripeWebhook,
  getBillingInfo,
  cancelAtPeriodEnd,
} from "../controllers/stripe.controller.js"
import { requireAuth } from "../middleware/requireAuth.js"
import { stripeGlobalPayoutsWebhook } from "../controllers/affiliateWithdrawal.controller.js"

const router = Router()

// 1) Webhook (RAW body) — monte este router antes do express.json()
router.post(
  "/webhooks/stripe",
  bodyParser.raw({ type: "application/json" }),
  (req, _res, next) => {
    ;(req as any).rawBody = req.body
    next()
  },
  stripeWebhook
)

// Stripe Global Payouts uses V2 thin events. Keep a dedicated raw-body
// endpoint and signing secret so subscription billing/webhooks stay isolated.
router.post(
  "/webhooks/stripe-global-payouts",
  bodyParser.raw({ type: "application/json" }),
  (req, _res, next) => {
    ;(req as any).rawBody = req.body
    next()
  },
  stripeGlobalPayoutsWebhook,
)

// 2) Checkout assinatura
router.post("/billing/checkout", bodyParser.json({ type: "application/json" }), requireAuth, createCheckoutSession)
router.get("/billing/email-addons", requireAuth, getEmailAddonOptions)
router.post("/billing/email-addons/checkout", bodyParser.json({ type: "application/json" }), requireAuth, createEmailAddonCheckoutSession)

// 3) Portal do cliente
router.post("/billing/portal", bodyParser.json({ type: "application/json" }), requireAuth, createPortalSession)

// 4) Billing info
router.get("/billing/me", requireAuth, getBillingInfo)

// 5) (Opcional) Cancelar ao final do período
router.post(
  "/billing/cancel-at-period-end",
  bodyParser.json({ type: "application/json" }),
  requireAuth,
  cancelAtPeriodEnd
)

export default router
