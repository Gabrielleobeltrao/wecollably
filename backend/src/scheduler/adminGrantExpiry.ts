/**
 * Reverte plans que o admin concedeu temporariamente quando o prazo expira.
 *
 *   admin troca plan pra "plus" com planExpiresAt = +30d
 *   30 dias depois esse job zera planExpiresAt e seta plan = "free"
 *
 * Roda 1x por hora — granularidade boa o bastante (1h de overstay no plano não
 * dá custo real). Configurável via env ADMIN_GRANT_EXPIRY_CRON.
 */
import cron from "node-cron"
import { User } from "../models/user.js"

export async function runAdminGrantExpiry() {
  const now = new Date()
  const expired = await User.find({
    planExpiresAt: { $ne: null, $lt: now },
    plan: { $ne: "free" },
  })
    .select({ _id: 1, email: 1, plan: 1, planExpiresAt: 1 })
    .limit(500)
    .lean() as any[]

  if (expired.length === 0) return

  const ids = expired.map((u) => u._id)
  await User.updateMany(
    { _id: { $in: ids } },
    {
      $set:   { plan: "free" },
      $unset: { planExpiresAt: "", planGrantedAt: "" },
    },
  )
  console.log(
    `[adminGrantExpiry] reverted ${expired.length} user(s) to free: ${expired.map((u) => `${u.email}(${u.plan})`).join(", ")}`,
  )
}

let running = false
export function scheduleAdminGrantExpiry() {
  // Default: a cada hora no minuto 5
  const expr = (process.env.ADMIN_GRANT_EXPIRY_CRON || "5 * * * *").trim()
  if (!cron.validate(expr)) {
    console.error(`[scheduleAdminGrantExpiry] cron inválida: "${expr}" — usando fallback "5 * * * *"`)
  }
  cron.schedule(cron.validate(expr) ? expr : "5 * * * *", async () => {
    if (running) {
      console.warn("[adminGrantExpiry] previous run still going, skipping")
      return
    }
    running = true
    try { await runAdminGrantExpiry() }
    catch (err) { console.error("[adminGrantExpiry] failed:", err) }
    finally { running = false }
  }, { timezone: process.env.SCHEDULER_TZ || "America/Sao_Paulo" })
  console.log(`[scheduleAdminGrantExpiry] agendado com cron "${expr}"`)
}

/** Roda 1x no boot pra capturar qualquer expirado durante downtime. */
export async function runAdminGrantExpiryOnBoot() {
  try { await runAdminGrantExpiry() }
  catch (err) { console.error("[adminGrantExpiry] boot run failed:", err) }
}
