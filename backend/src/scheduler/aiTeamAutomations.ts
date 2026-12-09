import cron from "node-cron"
import { runAiTeamAutomationsTick } from "../controllers/aiTeam.controller.js"

let running = false

export async function runAiTeamAutomations() {
  if (running) return
  running = true
  try { await runAiTeamAutomationsTick() }
  finally { running = false }
}

export function scheduleAiTeamAutomations() {
  cron.schedule("*/5 * * * *", async () => {
    try { await runAiTeamAutomations() }
    catch (error) { console.error("[ai-team] automation scheduler tick failed:", error) }
  }, { timezone: "UTC" })
  console.log("[ai-team] scheduled automation worker set to run every five minutes (UTC)")
}

export async function runAiTeamAutomationsOnBoot() {
  // Max inbox backfills can span many provider calls. Do not hold the HTTP
  // server's startup open while the first scheduled batches are processed.
  setTimeout(() => {
    void runAiTeamAutomations().catch((error) => console.error("[ai-team] automation boot run failed:", error))
  }, 0)
}
