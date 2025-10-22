import dotenv from "dotenv"
dotenv.config()

import app from "./app"
import connectBD from "./bd"

// schedulers existentes
import { scheduleAllMonthlyResets, ensureAllMonthlyUsageOnBoot } from "./scheduler/monthly-usage"

// follow-ups (já existente)
import { scheduleFollowups, runFollowupsOnBoot } from "./scheduler/followup"

// >>> NOVO: reply poller
import { scheduleReplyPoller, runReplyPollerOnBoot } from "./scheduler/replyPoller.schedule"

;(async () => {
  try {
    await connectBD()

    // ====== Reset mensal ======
    await ensureAllMonthlyUsageOnBoot()
    scheduleAllMonthlyResets()

    // ====== Follow-ups ======
    await runFollowupsOnBoot()   // roda uma passada logo ao subir
    scheduleFollowups()          // agenda recorrente

    // ====== Replies ======
    await runReplyPollerOnBoot() // roda uma passada logo ao subir
    scheduleReplyPoller()        // agenda recorrente

    // ====== Start Server ======
    const PORT = process.env.PORT || 8080
    app.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`))
  } catch (err) {
    console.error("Falha ao iniciar servidor:", err)
    process.exit(1)
  }
})()