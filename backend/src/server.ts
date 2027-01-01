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
  scheduleAdminGrantExpiry,
  runAdminGrantExpiryOnBoot
} from "./scheduler/adminGrantExpiry.js"
import { scheduleMarketing } from "./scheduler/marketing.js"
import { runBillingPushAlertsOnBoot, scheduleBillingPushAlerts } from "./scheduler/billingPushAlerts.js"
import { runScheduledPushAlertsOnBoot, scheduleScheduledPushAlerts } from "./scheduler/scheduledPushAlerts.js"
import { ensureSystemTriggers } from "./services/systemEmailTriggers.js"
import { ensureMarketingSendIndexes } from "./models/marketing.js"
import { retireLegacyOutreachAutomation } from "./services/retireLegacyOutreachAutomation.js"
import { scheduleAiTeamAutomations, runAiTeamAutomationsOnBoot } from "./scheduler/aiTeamAutomations.js"
import { ensureAiTeamConversationIndexes } from "./models/aiTeamConversation.js"
import { AiTeamExecution } from "./models/aiTeamExecution.js"
import { AiTeamSettings } from "./models/aiTeamSettings.js"
import { AiTeamAssignment } from "./models/aiTeamAssignment.js"
import { AiTeamActivityEvent } from "./models/aiTeamActivityEvent.js"
import { AiEmailAnalysis } from "./models/aiEmailAnalysis.js"
import { AiInboxCategorizationJob } from "./models/aiInboxCategorizationJob.js"
import { AiInboxWorkflowEvent } from "./models/aiInboxWorkflowEvent.js"
import { AiCreditEvent } from "./models/aiCreditEvent.js"
import { AiLearningExample, AiLearningFeedback, AiLearningSettings } from "./models/aiLearning.js"
import { ensureAiCreatorMemoryIndexes } from "./models/aiCreatorMemory.js"
import { runHunterRetention, scheduleHunterRetention } from "./scheduler/hunterRetention.js"
import { scheduleHunterDiscoverCatalog } from "./scheduler/hunterDiscoverCatalog.js"
// import {
//   scheduleReplyPoller,
//   runReplyPollerOnBoot
// } from "./scheduler/replyPoller.schedule.js"

;(async () => {
  try {
    await connectBD()
    await runHunterRetention()
    scheduleHunterRetention()
    scheduleHunterDiscoverCatalog()

    // Migrate the old one-chat-per-Collab uniqueness rule before serving
    // requests, then ensure all AI Team idempotency indexes are ready.
    await Promise.all([
      ensureAiTeamConversationIndexes(),
      AiTeamExecution.createIndexes(),
      AiTeamSettings.createIndexes(),
      AiTeamAssignment.createIndexes(),
      AiTeamActivityEvent.createIndexes(),
      AiEmailAnalysis.createIndexes(),
      AiInboxCategorizationJob.createIndexes(),
      AiInboxWorkflowEvent.createIndexes(),
      AiCreditEvent.createIndexes(),
      ensureAiCreatorMemoryIndexes(),
      AiLearningSettings.createIndexes(),
      AiLearningFeedback.createIndexes(),
      AiLearningExample.createIndexes(),
    ])

    // Corrige os índices antigos de deduplicação antes dos schedulers ou de
    // qualquer envio: um sparse compound antigo bloqueava broadcasts distintos.
    await ensureMarketingSendIndexes()

    // Impede que sequências antigas de outreach continuem enviando após a
    // remoção do recurso. O histórico fica guardado no banco, mas não volta a
    // disparar automaticamente.
    await retireLegacyOutreachAutomation()

    // ===== Reset mensal =====
    await ensureAllMonthlyUsageOnBoot()
    scheduleAllMonthlyResets()

    // ===== Follow-ups =====
    await runFollowupsOnBoot()
    scheduleFollowups()

    // ===== Trash purger (auto-delete > 15d) =====
    await runTrashPurgerOnBoot()
    scheduleTrashPurger()

    // ===== Admin grant expiry (reverte planos temporários) =====
    await runAdminGrantExpiryOnBoot()
    scheduleAdminGrantExpiry()

    // ===== Push reminders for paid plans/grants nearing their end =====
    await runBillingPushAlertsOnBoot()
    scheduleBillingPushAlerts()

    // ===== Admin-created date/time app notifications =====
    await runScheduledPushAlertsOnBoot()
    scheduleScheduledPushAlerts()

    // ===== System email triggers (verify, reset) — cria docs idempotente =====
    await ensureSystemTriggers()

    // ===== Email marketing (broadcasts agendadas + triggers automáticos) =====
    scheduleMarketing()

    // ===== Creator Manager AI workflows (Max inbox preparation + opted-in automations) =====
    await runAiTeamAutomationsOnBoot()
    scheduleAiTeamAutomations()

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
