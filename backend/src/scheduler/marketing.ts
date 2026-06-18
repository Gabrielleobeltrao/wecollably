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

  // 2) Active triggers — cada um avalia condição + dedupe internos
  const triggers = await EmailTrigger.find({ isActive: true }).select("_id name").lean() as any[]
  for (const t of triggers) {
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
