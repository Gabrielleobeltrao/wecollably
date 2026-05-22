import { Router } from "express"
import { inboundReplyWebhook } from "../controllers/replyWebhook.controller.js"

const router = Router()

// Inbound de provider (Postmark / SES / etc.). Auth via Bearer token ou ?token=...
// Postmark Inbound: configurar webhook em https://account.postmarkapp.com → Servers → Inbound stream
// e apontar para POST {API}/webhooks/inbound-reply
router.post("/webhooks/inbound-reply", inboundReplyWebhook)

export default router
