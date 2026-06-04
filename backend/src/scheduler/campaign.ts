import cron from "node-cron"
import { runCampaignDispatcher } from "../services/campaignDispatcher.js"

let isRunning = false

export function scheduleCampaigns() {
  const expr = process.env.CAMPAIGN_CRON || "*/2 * * * *"
  const tz   = process.env.CRON_TZ || "America/New_York"
  if (!cron.validate(expr)) {
    console.error(`[scheduleCampaigns] cron inválida: "${expr}" — usando fallback "*/2 * * * *"`)
  }
  cron.schedule(expr, async () => {
    if (isRunning) return
    isRunning = true
    const t0 = Date.now()
    try {
      await runCampaignDispatcher()
      const ms = Date.now() - t0
      if (ms > 1500) console.log(`[scheduleCampaigns] tick concluído em ${ms}ms`)
    } catch (err) {
      console.error("[scheduleCampaigns] erro:", err)
    } finally {
      isRunning = false
    }
  }, { timezone: tz })
  console.log(`[scheduleCampaigns] agendado com cron "${expr}" (TZ=${tz})`)
}

export async function runCampaignsOnBoot() {
  try {
    await runCampaignDispatcher()
    console.log("[scheduleCampaigns] primeira execução concluída (on boot)")
  } catch (err) {
    console.error("[scheduleCampaigns] erro on boot:", err)
  }
}
