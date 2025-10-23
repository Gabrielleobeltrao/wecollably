import cron from "node-cron"
import { runFollowupSender } from "../scheduler/followupSender.js"

let isRunning = false

export function scheduleFollowups() {
  // A cada 20 minutos por padrão (pode sobrescrever com env)
  const expr = process.env.FOLLOWUP_CRON || "*/20 * * * *"
  const tz = process.env.CRON_TZ || "America/New_York"

  if (!cron.validate(expr)) {
    console.error(`[scheduleFollowups] CRON inválida: "${expr}" – usando fallback "*/20 * * * *"`)
  }

  cron.schedule(expr, async () => {
    if (isRunning) return
    isRunning = true
    const started = Date.now()
    console.log(`[scheduleFollowups] tick → iniciando runFollowupSender()`)

    try {
      await runFollowupSender()
      const ms = Date.now() - started
      console.log(`[scheduleFollowups] runFollowupSender() concluído em ${ms}ms`)
    } catch (err) {
      console.error("[scheduleFollowups] erro:", err)
    } finally {
      isRunning = false
    }
  }, { timezone: tz })

  console.log(`[scheduleFollowups] agendado com cron "${expr}" (TZ=${tz})`)
}

/** Opcional: rodar uma passada na subida do servidor */
export async function runFollowupsOnBoot() {
  try {
    await runFollowupSender()
    console.log("[scheduleFollowups] primeira execução concluída (on boot)")
  } catch (err) {
    console.error("[scheduleFollowups] erro on boot:", err)
  }
}