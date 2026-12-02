import cron from "node-cron"
import { ScheduledPushAlert } from "../models/scheduledPushAlert.js"
import { deliverPushToSubscriptions, getWebPushConfig } from "../services/webPush.js"
import { parseScheduledPushAudience, resolveScheduledPushAudience } from "../services/scheduledPushAudience.js"

const MAX_ALERTS_PER_TICK = 20
const STALE_SEND_MS = 15 * 60 * 1000

let running = false

async function sendScheduledAlert(alert: any) {
  if (!getWebPushConfig().configured) throw new Error("Web push is not configured on the backend")

  const audience = parseScheduledPushAudience(alert.audience || {})
  if (!audience) throw new Error("The saved audience filter is invalid")
  const { subscriptions } = await resolveScheduledPushAudience(audience)
  if (!subscriptions.length) throw new Error("No active devices opted into WeCollably updates at send time")

  const delivery = await deliverPushToSubscriptions(
    subscriptions,
    { title: alert.title, body: alert.body, url: "/" },
    { eventKey: `scheduled:${String(alert._id)}`, source: "scheduled", category: "productUpdates" },
  )
  const status = delivery.accepted === 0 ? "failed" : delivery.failed === 0 ? "sent" : "partial"
  await ScheduledPushAlert.updateOne(
    { _id: alert._id, status: "sending" },
    { $set: {
        status,
        subscriptions: delivery.subscriptions,
        accepted: delivery.accepted,
        failed: delivery.failed,
        sentAt: new Date(),
        error: delivery.accepted === 0 ? "The push provider did not accept delivery to any subscribed device." : "",
      },
    },
  )
}

export async function runScheduledPushAlerts() {
  if (running) return 0
  running = true
  const now = new Date()
  try {
    // Avoid a blind retry after a process crash midway through fan-out; some
    // devices may already have received the message before the interruption.
    await ScheduledPushAlert.updateMany(
      { status: "sending", sendingAt: { $lte: new Date(now.getTime() - STALE_SEND_MS) } },
      { $set: { status: "failed", error: "Worker stopped during delivery; this alert was not retried to avoid duplicate notifications." } },
    )

    const due = await ScheduledPushAlert.find({ status: "scheduled", scheduledAt: { $lte: now } })
      .sort({ scheduledAt: 1 })
      .limit(MAX_ALERTS_PER_TICK)
      .select({ _id: 1 })
      .lean()

    let claimedCount = 0
    for (const candidate of due) {
      const claimed = await ScheduledPushAlert.findOneAndUpdate(
        { _id: candidate._id, status: "scheduled", scheduledAt: { $lte: now } },
        { $set: { status: "sending", sendingAt: now, error: "" } },
        { new: true },
      ).lean()
      if (!claimed) continue
      claimedCount += 1
      try {
        await sendScheduledAlert(claimed)
      } catch (error: any) {
        const message = String(error?.message || "Scheduled push delivery failed").slice(0, 300)
        await ScheduledPushAlert.updateOne(
          { _id: claimed._id, status: "sending" },
          { $set: { status: "failed", sentAt: new Date(), error: message } },
        )
        console.error(`[scheduledPushAlerts] ${String(claimed._id)} failed:`, message)
      }
    }
    return claimedCount
  } finally {
    running = false
  }
}

export function scheduleScheduledPushAlerts() {
  const expression = "* * * * *"
  cron.schedule(expression, async () => {
    try { await runScheduledPushAlerts() }
    catch (error) { console.error("[scheduledPushAlerts] tick failed:", error) }
  }, { timezone: "UTC" })
  console.log(`[scheduleScheduledPushAlerts] agendado com cron "${expression}" (UTC)`)
}

export async function runScheduledPushAlertsOnBoot() {
  try {
    const count = await runScheduledPushAlerts()
    if (count) console.log(`[scheduleScheduledPushAlerts] ${count} alertas pendentes processados on boot`)
  } catch (error) {
    console.error("[scheduleScheduledPushAlerts] boot run failed:", error)
  }
}
