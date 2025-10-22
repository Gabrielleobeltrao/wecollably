// src/routes/stripe.routes.ts
import { Router } from "express"
import bodyParser from "body-parser"
import {
  createCheckoutSession,
  createPortalSession,
  stripeWebhook,
  getBillingInfo,
  cancelAtPeriodEnd, // opcional
} from "../controllers/stripe.controller"
// import { ensurePro } from "../middleware/ensurePro"
import { requireAuth } from "../middleware/requireAuth" // troque pelo seu middleware de auth

const router = Router()

/**
 * ============ 1) Webhook (usa RAW body) ============
 * IMPORTANTE: esta rota precisa ser montada ANTES de qualquer express.json() global.
 * No seu app.ts/index.ts, monte ESTE router antes de app.use(express.json()).
 */
router.post(
  "/webhooks/stripe",
  bodyParser.raw({ type: "application/json" }),
  (req, _res, next) => {
    ;(req as any).rawBody = req.body // guarda raw body p/ validação da assinatura
    next()
  },
  stripeWebhook
)

/**
 * ============ 2) Checkout de assinatura ============
 * Abre Stripe Checkout para assinar/reativar
 */
router.post(
  "/billing/checkout",
  bodyParser.json({ type: "application/json" }),
  requireAuth,
  createCheckoutSession
)

/**
 * ============ 3) Portal do cliente ============
 * Use ensureAuth (NÃO ensurePro), pois free/past_due precisam acessar para atualizar cartão/cancelar/reativar.
 */
router.post(
  "/billing/portal",
  bodyParser.json({ type: "application/json" }),
  requireAuth,
  createPortalSession
)

/**
 * ============ 4) Billing info (front consome) ============
 * Retorna: plano, status, paidThrough, nextChargeAt, cancelAtPeriodEnd, subscriptionId
 */
router.get("/billing/me", requireAuth, getBillingInfo)

/**
 * ============ 5) (Opcional) Cancelar ao final do período ============
 * Se quiser oferecer um botão próprio além do Portal
 */
router.post(
  "/billing/cancel-at-period-end",
  bodyParser.json({ type: "application/json" }),
  requireAuth,
  cancelAtPeriodEnd
)

export default router