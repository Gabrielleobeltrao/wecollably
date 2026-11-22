import cron from "node-cron"
import { User } from "../models/user.js"
import { sendPushOnce } from "../services/webPush.js"

const DAY_MS = 24 * 60 * 60 * 1000

/** Warns once when a paid subscription or admin grant is due to end in 7 days. */
export async function runBillingPushAlerts() {
  const now = new Date()
  const inSevenDays = new Date(now.getTime() + 7 * DAY_MS)
  const ending = await User.find({
    plan: { $in: ["pro", "plus", "max"] },
    $or: [
      {
        "stripe.cancelAtPeriodEnd": true,
        "stripe.status": { $in: ["active", "trialing"] },
        "stripe.currentPeriodEnd": { $gte: now, $lte: inSevenDays },
      },
      {
        planExpiresAt: { $gte: now, $lte: inSevenDays },
        $nor: [{ "stripe.status": { $in: ["active", "trialing"] }, "stripe.subscriptionId": { $exists: true, $ne: null } }],
      },
    ],
  }).select({ _id: 1, plan: 1, planExpiresAt: 1, stripe: 1 }).lean() as any[]

  for (const user of ending) {
    const subscriptionEnds = Boolean(user.stripe?.cancelAtPeriodEnd && user.stripe?.currentPeriodEnd)
    const endDate = subscriptionEnds ? new Date(user.stripe.currentPeriodEnd) : new Date(user.planExpiresAt)
    const dayLabel = endDate.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
    await sendPushOnce(
      String(user._id),
      `billing:ending-soon:${endDate.toISOString()}`,
      "billing",
      {
        title: "Your plan is ending soon",
        body: subscriptionEnds
          ? `Your ${user.plan} plan is set to end on ${dayLabel}. Review your subscription if you want to keep it.`
          : `Your gifted ${user.plan} plan ends on ${dayLabel}. Review your plan options before then.`,
        url: "/profile-influencer?section=settings",
      },
    )
  }
  return ending.length
}

let running = false
export function scheduleBillingPushAlerts() {
  const expression = (process.env.BILLING_PUSH_ALERTS_CRON || "0 10 * * *").trim()
  const valid = cron.validate(expression)
  if (!valid) console.error(`[scheduleBillingPushAlerts] cron inválida: "${expression}" — usando fallback "0 10 * * *"`)
  const schedule = valid ? expression : "0 10 * * *"
  cron.schedule(schedule, async () => {
    if (running) return
    running = true
    try { await runBillingPushAlerts() }
    catch (error) { console.error("[billingPushAlerts] failed:", error) }
    finally { running = false }
  }, { timezone: process.env.SCHEDULER_TZ || "America/New_York" })
  console.log(`[scheduleBillingPushAlerts] agendado com cron "${schedule}"`)
}

export async function runBillingPushAlertsOnBoot() {
  try { await runBillingPushAlerts() }
  catch (error) { console.error("[billingPushAlerts] boot run failed:", error) }
}
