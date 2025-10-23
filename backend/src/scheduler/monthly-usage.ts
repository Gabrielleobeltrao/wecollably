// jobs/monthlyUsage.ts
import cron from "node-cron"
import dayjs from "dayjs"
import { User } from "../models/user.js"

/**
 * Reseta um campo de usage (ex.: "emailUsage" ou "followupUsage") de forma idempotente.
 */
export async function resetMonthlyUsage(field: "emailUsage" | "followupUsage") {
  const monthKey = dayjs().format("YYYY-MM")
  await User.updateMany(
    {
      $or: [
        { [`${field}.monthKey`]: { $ne: monthKey } },
        { [field]: { $exists: false } },
      ],
    } as any,
    {
      $set: {
        [`${field}.monthKey`]: monthKey,
        [`${field}.sent`]: 0,
      },
    } as any
  )
}

/**
 * Agenda resets para ambos os usages (horários levemente diferentes).
 */
export function scheduleAllMonthlyResets() {
  cron.schedule(
    "5 0 1 * *",
    async () => {
      try {
        await resetMonthlyUsage("emailUsage")
        console.log("[monthly-usage] emailUsage reset OK")
      } catch (err) {
        console.error("[monthly-usage] emailUsage reset error:", err)
      }
    },
    { timezone: "America/New_York" }
  )

  cron.schedule(
    "10 0 1 * *",
    async () => {
      try {
        await resetMonthlyUsage("followupUsage")
        console.log("[monthly-usage] followupUsage reset OK")
      } catch (err) {
        console.error("[monthly-usage] followupUsage reset error:", err)
      }
    },
    { timezone: "America/New_York" }
  )
}

/** Opcional: garantir na subida do servidor */
export async function ensureAllMonthlyUsageOnBoot() {
  await resetMonthlyUsage("emailUsage")
  await resetMonthlyUsage("followupUsage")
}