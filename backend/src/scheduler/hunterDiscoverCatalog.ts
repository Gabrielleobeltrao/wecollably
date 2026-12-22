import cron from "node-cron"
import { randomUUID } from "node:crypto"
import { refreshHunterDiscoverCatalog } from "../controllers/hunter.controller.js"
import { HunterRefreshLock } from "../models/hunterReview.js"

let scheduled = false
const lockId = "discover-catalog-daily"
const leaseMs = 10 * 60_000

export async function runHunterDiscoverCatalogRefresh() {
  const token = randomUUID()
  try {
    await HunterRefreshLock.updateOne({ _id: lockId }, { $setOnInsert: { token: "", leaseUntil: new Date(0) } }, { upsert: true })
  } catch (error: any) { if (error?.code !== 11000) throw error }
  const lock: any = await HunterRefreshLock.findOneAndUpdate({ _id: lockId, leaseUntil: { $lte: new Date() } }, { $set: { token, leaseUntil: new Date(Date.now() + leaseMs) } }, { new: true }).lean()
  if (!lock) return
  try {
    const result = await refreshHunterDiscoverCatalog()
    if (result.refreshed || result.failed) console.log(`[hunter] daily Discover catalog: ${result.refreshed} categories refreshed, ${result.failed} failed`)
  } catch (error) { console.error("[hunter] daily Discover catalog refresh failed:", error) }
  finally {
    await HunterRefreshLock.updateOne({ _id: lockId, token }, { $set: { token: "", leaseUntil: new Date(0) } }).catch((error: any) => console.error("[hunter] could not release catalog refresh lock:", error?.message || error))
  }
}

export function scheduleHunterDiscoverCatalog() {
  if (scheduled) return
  scheduled = true
  cron.schedule("15 4 * * *", () => { void runHunterDiscoverCatalogRefresh() }, { timezone: "America/New_York" })
  // Seed the catalog after deploy or first API-key setup; subsequent boot runs
  // skip categories refreshed within the previous 24 hours.
  void runHunterDiscoverCatalogRefresh()
}
