import { Router } from "express"
import { inboundReplyWebhook } from "../controllers/replyWebhook.controller.js"
import { resendEventsWebhook } from "../controllers/resendEvents.controller.js"

const router = Router()

// Inbound de provider (Postmark / SES / etc.). Auth via Bearer token ou ?token=...
// Postmark Inbound: configurar webhook em https://account.postmarkapp.com → Servers → Inbound stream
// e apontar para POST {API}/webhooks/inbound-reply
router.post("/webhooks/inbound-reply", inboundReplyWebhook)

// Resend delivery events (bounce, complaint, delivered, etc).
// Configurar em Resend Dashboard → Webhooks → Add endpoint pointing to
// POST {API}/webhooks/resend-events com Bearer = RESEND_WEBHOOK_SECRET.
router.post("/webhooks/resend-events", resendEventsWebhook)

export default router
