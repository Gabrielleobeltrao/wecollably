import dotenv from "dotenv"
dotenv.config()

import app from "./app.js"
import connectBD from "./bd.js"

import { scheduleAllMonthlyResets, ensureAllMonthlyUsageOnBoot } from "./scheduler/monthly-usage.js"
import { scheduleFollowups, runFollowupsOnBoot } from "./scheduler/followup.js"
import { scheduleReplyPoller, runReplyPollerOnBoot } from "./scheduler/replyPoller.schedule.js"

;(async () => {
  try {
    await connectBD()

    // ===== Reset mensal =====
    await ensureAllMonthlyUsageOnBoot()
    scheduleAllMonthlyResets()

    // ===== Follow-ups =====
    await runFollowupsOnBoot()
    scheduleFollowups()

    // ===== Replies =====
    await runReplyPollerOnBoot()
    scheduleReplyPoller()

    // ===== Start Server =====
    const PORT = parseInt(process.env.PORT || "8080", 10)

    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Servidor rodando na porta ${PORT}`)
    })
  } catch (err) {
    console.error("Falha ao iniciar servidor:", err)
    process.exit(1)
  }
})()