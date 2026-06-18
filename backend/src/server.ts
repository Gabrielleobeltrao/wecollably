// Side-effect import: carrega .env DURANTE a fase de import (antes de app.js
// importar auth.ts que lê process.env.MONGO_URI). ESM hoista imports, então
// `dotenv.config()` em body code não funciona aqui.
import "dotenv/config"

import app from "./app.js"
import connectBD from "./bd.js"

import {
  scheduleAllMonthlyResets,
  ensureAllMonthlyUsageOnBoot
} from "./scheduler/monthly-usage.js"
import {
  scheduleFollowups,
  runFollowupsOnBoot
} from "./scheduler/followup.js"
import {
  scheduleTrashPurger,
  runTrashPurgerOnBoot
} from "./scheduler/trashPurger.js"
import {
  scheduleCampaigns,
  runCampaignsOnBoot
} from "./scheduler/campaign.js"
import {
  scheduleAdminGrantExpiry,
  runAdminGrantExpiryOnBoot
} from "./scheduler/adminGrantExpiry.js"
import { scheduleMarketing } from "./scheduler/marketing.js"
import { ensureSystemTriggers } from "./services/systemEmailTriggers.js"
// import {
//   scheduleReplyPoller,
//   runReplyPollerOnBoot
// } from "./scheduler/replyPoller.schedule.js"

;(async () => {
  try {
    await connectBD()

    // ===== Reset mensal =====
    await ensureAllMonthlyUsageOnBoot()
    scheduleAllMonthlyResets()

    // ===== Follow-ups =====
    await runFollowupsOnBoot()
    scheduleFollowups()

    // ===== Trash purger (auto-delete > 15d) =====
    await runTrashPurgerOnBoot()
    scheduleTrashPurger()

    // ===== Campaign dispatcher =====
    await runCampaignsOnBoot()
    scheduleCampaigns()

    // ===== Admin grant expiry (reverte planos temporários) =====
    await runAdminGrantExpiryOnBoot()
    scheduleAdminGrantExpiry()

    // ===== System email triggers (verify, reset) — cria docs idempotente =====
    await ensureSystemTriggers()

    // ===== Email marketing (broadcasts agendadas + triggers automáticos) =====
    scheduleMarketing()

    // ===== Replies ===== (desativado)
    // await runReplyPollerOnBoot()
    // scheduleReplyPoller()

    // ===== Start Server =====
    const PORT = Number(process.env.PORT) || 8080
    const HOST = process.env.HOST || "0.0.0.0"

    app.listen(PORT, HOST, () => {
      console.log(`🚀 Servidor rodando em http://${HOST}:${PORT}`)
    })
  } catch (err) {
    console.error("Falha ao iniciar servidor:", err)
    process.exit(1)
  }
})()