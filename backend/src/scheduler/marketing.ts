/**
 * Marketing scheduler — roda a cada 15 minutos:
 *   1. Pega campaigns com status=scheduled E scheduledAt <= now → dispara
 *   2. Pega triggers com isActive=true → roda dispatchTrigger pra cada um
 *      (dedup via MarketingSend, garante idempotência)
 *
 * Configurável via env MARKETING_CRON (default: every 15 min).
 */
import cron from "node-cron"
import { MarketingCampaign, EmailTrigger } from "../models/marketing.js"
import { dispatchCampaign, dispatchTrigger } from "../services/marketingMailer.js"

export async function runMarketingScheduler() {
  // 1) Campaigns scheduled cuja hora chegou
  const now = new Date()
  const due = await MarketingCampaign.find({
    status: "scheduled",
    scheduledAt: { $lte: now },
  }).select("_id name").lean() as any[]
  for (const c of due) {
    try {
      console.log(`[marketing] dispatching campaign ${c._id} (${c.name})`)
      await dispatchCampaign(c._id)
    } catch (err) {
      console.error(`[marketing] campaign ${c._id} dispatch failed:`, err)
    }
  }

  // 2) Active triggers — cada um avalia condição + dedupe internos.
  // sendAtMode=scheduler → só roda quando hora bate (scheduler TZ) + 1x/dia
  // sendAtMode=user_local → roda TODO tick, dispatcher filtra users por TZ deles
  // System triggers (verify/reset) são event-driven — disparados direto pelos
  // fluxos do app (auth.ts). Scheduler ignora pra não dispatchar em massa.
  const triggers = await EmailTrigger.find({
    isActive: true,
    "condition.type": { $nin: ["system_email_verify", "system_password_reset"] },
  })
    .select("_id name sendAtHour sendAtMode stats")
    .lean() as any[]

  const tz = process.env.SCHEDULER_TZ || "America/Sao_Paulo"
  const nowLocal = new Date(now.toLocaleString("en-US", { timeZone: tz }))
  const currentHour = nowLocal.getHours()
  const todayKey = `${nowLocal.getFullYear()}-${nowLocal.getMonth()}-${nowLocal.getDate()}`

  for (const t of triggers) {
    const mode = t.sendAtMode || "scheduler"
    // Skip de hora só vale pra scheduler-mode. user_local roda todo tick
    // e o dispatcher filtra cada user pela hora LOCAL dele.
    if (mode === "scheduler" && t.sendAtHour !== null && t.sendAtHour !== undefined) {
      if (t.sendAtHour !== currentHour) continue
      if (t.stats?.lastRunAt) {
        const lastLocal = new Date(new Date(t.stats.lastRunAt).toLocaleString("en-US", { timeZone: tz }))
        const lastKey = `${lastLocal.getFullYear()}-${lastLocal.getMonth()}-${lastLocal.getDate()}`
        if (lastKey === todayKey) continue
      }
    }
    try {
      const r = await dispatchTrigger(t._id)
      if (r.sent > 0) console.log(`[marketing] trigger ${t.name}: sent ${r.sent} (skipped ${r.skipped}, failed ${r.failed})`)
    } catch (err) {
      console.error(`[marketing] trigger ${t._id} run failed:`, err)
    }
  }
}

let running = false
export function scheduleMarketing() {
  // Default: a cada 15 minutos (no minuto 7, pra não colidir com outros crons)
  const expr = (process.env.MARKETING_CRON || "7,22,37,52 * * * *").trim()
  if (!cron.validate(expr)) {
    console.error(`[scheduleMarketing] cron inválida: "${expr}" — usando fallback`)
  }
  cron.schedule(cron.validate(expr) ? expr : "7,22,37,52 * * * *", async () => {
    if (running) {
      console.warn("[marketing] previous run still going, skipping")
      return
    }
    running = true
    try { await runMarketingScheduler() }
    catch (err) { console.error("[marketing] scheduler failed:", err) }
    finally { running = false }
  }, { timezone: process.env.SCHEDULER_TZ || "America/Sao_Paulo" })
  console.log(`[scheduleMarketing] agendado com cron "${expr}"`)
}
