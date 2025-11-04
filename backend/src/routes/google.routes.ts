import { Router } from "express"
import {
  startGoogleOAuth,
  googleUnifiedCallback,
  // searchEmailsHandler, // desativado: usava leitura de caixa de entrada
  sendBrandEmailsHandler,
  getGoogleReconnectLink,
  startGoogleReconnect,
} from "../controllers/google.controller.js"
import { requireAdm, requireAuth } from "../middleware/requireAuth.js"

// pixel (público)
import { trackOpen } from "../controllers/tracking.controller.js"

// activity
import { listRecentActivity } from "../controllers/activity.controller.js"

// se o seu poller exporta de outro arquivo, ajuste esta importação:
// import { runReplyPoller } from "../scheduler/replyPoller.js" // desativado: fazia leitura de threads

const router = Router()

// Tracking: ABERTURA (SEM AUTH)
router.get("/t/open.gif", trackOpen)

// Integração Google (OAuth)
router.get("/integrations/google/start", startGoogleOAuth)
router.get("/integrations/google/callback", googleUnifiedCallback)

// Reconnect
router.get("/integrations/google/reconnect/link", requireAuth, getGoogleReconnectLink)
router.get("/integrations/google/reconnect/start", requireAuth, startGoogleReconnect)

// Gmail: busca e envio
// 🔒 rota de busca via Gmail (leitura) desativada
// router.get("/gmail/search", requireAuth, requireAdm, searchEmailsHandler)
router.post("/gmail/send-brand-emails", requireAuth, sendBrandEmailsHandler)

// Activity (duplicado com activity.routes; ok manter aqui se quiser)
router.get("/activity/recent", requireAuth, listRecentActivity)

// Cron opcional p/ marcar respondidos
// 🔒 desativado: dependia de leitura de threads no Gmail
// router.post("/internal/cron/check-replies", requireAuth, async (_req, res) => {
//   try {
//     await runReplyPoller()
//     res.json({ ok: true })
//   } catch (e: any) {
//     res.status(500).json({ ok: false, error: e?.message || "cron error" })
//   }
// })

export default router