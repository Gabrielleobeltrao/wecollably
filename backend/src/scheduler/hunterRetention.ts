import cron from "node-cron"
import { randomUUID } from "node:crypto"
import { purgeExpiredHunterContacts, refreshDueHunterBrands } from "../controllers/hunter.controller.js"
import { HunterRefreshLock } from "../models/hunterReview.js"

let scheduled = false
const lockId = "automatic-refresh"
const lockLeaseMs = 20 * 60_000

export async function runHunterRetention() {
  const token = randomUUID()
  try {
    await HunterRefreshLock.updateOne({ _id: lockId }, { $setOnInsert: { token: "", leaseUntil: new Date(0) } }, { upsert: true })
  } catch (error: any) {
    if (error?.code !== 11000) throw error
  }
  const lock: any = await HunterRefreshLock.findOneAndUpdate(
    { _id: lockId, leaseUntil: { $lte: new Date() } },
    { $set: { token, leaseUntil: new Date(Date.now() + lockLeaseMs) } },
    { new: true },
  ).lean()
  if (!lock) return
  try {
    // Small batches let the minute-level worker pick up due brands promptly
    // without holding a long-running 500-domain refresh in one invocation.
    const result = await refreshDueHunterBrands(25)
    if (result.due) console.log(`[hunter] automatic refresh: ${result.refreshed}/${result.due} brands refreshed, ${result.failed} failed, ${result.creditsUsed} credits used, ${result.pendingCreated} new contacts awaiting review, ${result.removedContacts} stale contacts removed`)
  } catch (error) { console.error("[hunter] automatic refresh failed:", error) }
  try { await purgeExpiredHunterContacts() }
  catch (error) { console.error("[hunter] retention purge failed:", error) }
  finally {
    await HunterRefreshLock.updateOne({ _id: lockId, token }, { $set: { token: "", leaseUntil: new Date(0) } }).catch((error: any) => console.error("[hunter] could not release refresh lock:", error?.message || error))
  }
}

export function scheduleHunterRetention() {
  if (scheduled) return
  scheduled = true
  cron.schedule("* * * * *", () => { void runHunterRetention() }, { timezone: "America/New_York" })
  console.log("[hunter] due contacts checked every minute; expired Hunter contacts removed immediately")
}
