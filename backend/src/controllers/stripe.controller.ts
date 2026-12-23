import { Request, Response } from "express"
import mongoose from "mongoose"
import Stripe from "stripe"
import { stripe } from "../lib/stripe.js"
import { invalidateStripeRevenueCache } from "../services/stripeRevenue.js"
import { invalidateStripeLifetimeRevenueCache } from "../services/stripeLifetimeRevenue.js"
import { User, isPlanUpgrade } from "../models/user.js"
import { AffiliateAttribution } from "../models/affiliateAttribution.js"
import { AffiliatePayment } from "../models/affiliatePayment.js"
import { calculateAffiliateCommissionCents, getAffiliateCommissionRateBps } from "../services/affiliateCommission.js"
import { isAffiliateAccessEnabled } from "../services/affiliateAccess.js"
import { sendPushOnce } from "../services/webPush.js"
import { buildQuotaUsageCarryoverSet } from "../services/emailQuotaUsage.js"
import { EmailQuotaAddon } from "../models/emailQuotaAddon.js"
import { EMAIL_QUOTA_ADDON_PACKS, getEmailQuotaAddonPack } from "../config/emailQuotaAddons.js"

function successUrl() {
  return `${process.env.FRONT_BASE_URL}/HomeCreator?fromCheckout=1`
}
function cancelUrl() {
  return `${process.env.FRONT_BASE_URL}/HomeCreator`
}

type SubscriptionCompat = Stripe.Subscription & {
  current_period_end?: number
  current_period_start?: number
  current_period?: { start?: number; end?: number }
}

const PAID_PLAN_NAMES = new Set(["pro", "plus", "max"])

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** An explicit admin grant is the source of access for this plan. Keep gifted
 * plans out of self-service billing even if Stripe metadata from an older
 * subscription is still attached to the account. */
function isAdminGiftedPlan(user: any): boolean {
  if (!Boolean(user?.planGrantedAt) || !PAID_PLAN_NAMES.has(String(user?.plan || ""))) {
    return false
  }

  // A grant with an end date is only a gift while that date is still valid.
  // Permanent grants have no planExpiresAt.
  const expiresAt = user?.planExpiresAt ? new Date(user.planExpiresAt).getTime() : null
  return expiresAt == null || (Number.isFinite(expiresAt) && expiresAt > Date.now())
}

function getCurrentPeriodEnd(sub: SubscriptionCompat): Date | null {
  // Stripe API 2025-03-31.basil moved billing periods from Subscription to
  // SubscriptionItem. Prefer the item-level field for current Basil payloads,
  // while retaining the legacy fallbacks for older event/API versions.
  const ts = sub.items?.data?.[0]?.current_period_end
    ?? sub.current_period_end
    ?? sub.current_period?.end
    ?? null
  return ts ? new Date(ts * 1000) : null
}

function getCurrentPeriodStart(sub: SubscriptionCompat): Date | null {
  const ts = sub.items?.data?.[0]?.current_period_start
    ?? sub.current_period_start
    ?? sub.current_period?.start
    ?? null
  return ts ? new Date(ts * 1000) : null
}

function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const raw = (invoice as any).subscription ?? (invoice as any).parent?.subscription_details?.subscription
  if (typeof raw === "string") return raw
  if (raw && typeof raw.id === "string") return raw.id
  return null
}

async function recordAffiliateInvoicePayment(invoice: Stripe.Invoice) {
  const subscriptionId = invoiceSubscriptionId(invoice)
  if (!subscriptionId || (invoice as any).paid !== true || invoice.amount_paid <= 0) return

  let user = await User.findOne({ "stripe.subscriptionId": subscriptionId })
    .select({ _id: 1 }).lean() as any

  // Handle webhook ordering without overwriting the user's current subscription
  // state: resolve the owner from subscription metadata/customer if needed.
  if (!user) {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId)
    user = await findUserForSubscription(subscription)
  }
  if (!user) {
    console.warn("[affiliate] paid invoice has no matching user:", invoice.id)
    return
  }

  const paidAtSeconds = (invoice as any).status_transitions?.paid_at
  const paidAt = paidAtSeconds ? new Date(paidAtSeconds * 1000) : new Date(invoice.created * 1000)
  const attribution = await AffiliateAttribution.findOne({ referredUserId: String(user._id) })
    .select({ _id: 1, referrerUserId: 1, referralCode: 1, status: 1, claimedAt: 1, history: 1 }).lean() as any
  if (!attribution) return

  // Resolve attribution as it existed at Stripe's paid timestamp. This keeps
  // a later code change from taking credit for an invoice paid beforehand.
  const timeline = Array.isArray(attribution.history)
    ? [...attribution.history].filter((event: any) => new Date(event.at).getTime() <= paidAt.getTime())
      .sort((a: any, b: any) => new Date(a.at).getTime() - new Date(b.at).getTime())
    : []
  let paymentAttribution: { referrerUserId: string; referralCode: string } | null = null
  for (const event of timeline) {
    if (event.action === "cancelled") {
      paymentAttribution = null
    } else if (event.toReferrerUserId && event.toReferralCode) {
      paymentAttribution = {
        referrerUserId: String(event.toReferrerUserId),
        referralCode: String(event.toReferralCode),
      }
    }
  }
  // Compatibility for records created before attribution history was recorded.
  if (!timeline.length && attribution.status === "active" && attribution.claimedAt && new Date(attribution.claimedAt) <= paidAt) {
    paymentAttribution = { referrerUserId: String(attribution.referrerUserId), referralCode: String(attribution.referralCode) }
  }
  if (!paymentAttribution) return

  const approvedReferrer = await User.findById(paymentAttribution.referrerUserId)
    .select({ affiliateEnabled: 1, affiliateAccessSetByAdmin: 1, affiliateCommissionRateBps: 1 }).lean() as any
  if (!isAffiliateAccessEnabled(approvedReferrer)) return
  const commissionRateBps = getAffiliateCommissionRateBps(approvedReferrer)

  const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id || null

  try {
    await AffiliatePayment.create({
      referrerUserId: paymentAttribution.referrerUserId,
      referredUserId: String(user._id),
      attributionId: attribution._id,
      referralCode: paymentAttribution.referralCode,
      stripeInvoiceId: invoice.id,
      stripeSubscriptionId: subscriptionId,
      stripeCustomerId: customerId,
      amountPaidCents: invoice.amount_paid,
      currency: invoice.currency,
      paidAt,
      billingReason: invoice.billing_reason || null,
      commissionRateBps,
      commissionAmountCents: calculateAffiliateCommissionCents(invoice.amount_paid, commissionRateBps),
    })
  } catch (error: any) {
    // Stripe retries webhook delivery; the unique invoice id makes it safe.
    if (error?.code === 11000) return
    throw error
  }
}

async function notifyPaidSubscriptionInvoice(invoice: Stripe.Invoice) {
  try {
    const subscriptionId = invoiceSubscriptionId(invoice)
    if (!subscriptionId || (invoice as any).paid !== true) return
    let user = await User.findOne({ "stripe.subscriptionId": subscriptionId })
      .select({ _id: 1, plan: 1 }).lean() as any
    if (!user) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId)
      user = await findUserForSubscription(subscription) as any
    }
    if (!user) return
    await sendPushOnce(String(user._id), `billing:invoice-paid:${invoice.id}`, "billing", {
      title: "Plan payment confirmed",
      body: `Your ${user.plan || "WeCollably"} plan payment was received successfully.`,
      url: "/profile-influencer?section=settings",
    })
  } catch (error: any) {
    console.warn("[stripe] plan payment push failed:", error?.message || error)
  }
}

async function notifyFailedSubscriptionInvoice(invoice: Stripe.Invoice) {
  try {
    const subscriptionId = invoiceSubscriptionId(invoice)
    if (!subscriptionId) return
    let user = await User.findOne({ "stripe.subscriptionId": subscriptionId })
      .select({ _id: 1 }).lean() as any
    if (!user) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId)
      user = await findUserForSubscription(subscription) as any
    }
    if (!user) return
    await sendPushOnce(String(user._id), `billing:invoice-failed:${invoice.id}`, "billing", {
      title: "Payment needs attention",
      body: "We couldn't confirm your plan payment. Review your billing details to keep your plan active.",
      url: "/profile-influencer?section=settings",
    })
  } catch (error: any) {
    console.warn("[stripe] failed payment push failed:", error?.message || error)
  }
}

async function findUserForSubscription(sub: SubscriptionCompat) {
  const metaUserId =
    (sub.metadata?.userId as string | undefined) ||
    (sub.items?.data?.[0]?.price?.metadata?.userId as string | undefined)

  if (metaUserId) {
    const u = await User.findById(metaUserId)
    if (u) return u
  }

  const byCustomer = await User.findOne({ "stripe.customerId": sub.customer })
  if (byCustomer) return byCustomer

  try {
    const customerId =
      typeof sub.customer === "string" ? sub.customer : sub.customer?.id
    if (customerId) {
      const cust = await stripe.customers.retrieve(customerId)
      const email =
        (cust as any)?.email ||
        (typeof (cust as any)?.invoice_settings?.default_payment_method === "object"
          ? (cust as any).invoice_settings.default_payment_method?.billing_details
              ?.email
          : null)
      if (email) {
        const byEmail = await User.findOne({ email: new RegExp(`^${escapeRegex(String(email).trim())}$`, "i") })
        if (byEmail) return byEmail
      }
    }
  } catch (e) {
    console.warn("[webhook] falha ao recuperar customer:", e)
  }

  return null
}

export async function upsertUserFromSubscription(subRaw: Stripe.Subscription) {
  const sub = subRaw as SubscriptionCompat
  const user = await findUserForSubscription(sub)
  if (!user) {
    console.warn("[webhook] user não encontrado; ignorando sub:", sub.id)
    return
  }

  const priceId: string | null = sub.items?.data?.[0]?.price?.id || null
  const status = sub.status
  const currentPeriodEnd = getCurrentPeriodEnd(sub)
  const currentPeriodStart = getCurrentPeriodStart(sub)

  // Mapa priceId → plan. Backward-compat: aceita env vars novas (PRO/PLUS/MAX)
  // E as legadas (STARTER/PRO/PRO_PLUS) pra rolling deploy não derrubar nada.
  type PlanKey = "free" | "pro" | "plus" | "max"
  const PRICE_TO_PLAN: Record<string, PlanKey> = {}
  const proPrice  = process.env.STRIPE_PRICE_PRO  ?? process.env.STRIPE_PRICE_STARTER
  const plusPrice = process.env.STRIPE_PRICE_PLUS ?? process.env.STRIPE_PRICE_PRO   // legado: o "pro" antigo virou "plus"
  const maxPrice  = process.env.STRIPE_PRICE_MAX  ?? process.env.STRIPE_PRICE_PRO_PLUS
  if (proPrice)  PRICE_TO_PLAN[proPrice]  = "pro"
  if (plusPrice) PRICE_TO_PLAN[plusPrice] = "plus"
  if (maxPrice)  PRICE_TO_PLAN[maxPrice]  = "max"

  const planFromPrice: PlanKey = priceId && PRICE_TO_PLAN[priceId] ? PRICE_TO_PLAN[priceId] : "free"
  const isProStatus = ["active", "trialing"].includes(status)
  const effectivePlan: PlanKey = isProStatus ? planFromPrice : "free"

  const cancelAtPeriodEnd = sub.cancel_at_period_end ?? false
  const trialEnd = sub.trial_end ? new Date(sub.trial_end * 1000) : null
  const customerId =
    typeof sub.customer === "string" ? sub.customer : sub.customer?.id

  console.log("[upsertUserFromSubscription]", {
    subId: sub.id,
    priceId,
    envPrice: process.env.STRIPE_PRICE_PRO,
    status,
    planFromPrice,
    effectivePlan,
    userId: user._id.toString(),
  })

  // Marca firstActiveAt na primeira vez que a sub vira active/trialing
  const becameActive = status === "active" || status === "trialing"
  const setOnce: Record<string, unknown> = {}
  if (becameActive && !(user as any)?.stripe?.firstActiveAt) {
    setOnce["stripe.firstActiveAt"] = new Date()
  }

  // Upgrade pra mostrar welcome popup. Compara plano ANTES do update com o
  // effectivePlan que vai persistir. Só dispara em upgrade (free→pro/plus/max
  // ou pro→plus, etc) — não em downgrade ou ativações pra mesmo tier.
  const prevPlan = (user as any).plan as string
  const previousUser: any = typeof (user as any).toObject === "function"
    ? (user as any).toObject()
    : user
  const nextUserForQuota: any = {
    ...previousUser,
    plan: effectivePlan,
    stripe: {
      ...(previousUser.stripe || {}),
      subscriptionId: sub.id,
      status,
      currentPeriodStart,
      currentPeriodEnd,
    },
  }
  const sameSubscription = previousUser.stripe?.subscriptionId === sub.id
  const oldPeriodStart = previousUser.stripe?.currentPeriodStart
    ? new Date(previousUser.stripe.currentPeriodStart).getTime()
    : null
  const newPeriodStart = currentPeriodStart?.getTime() ?? null
  const isPaidRenewal = Boolean(
    sameSubscription && oldPeriodStart && newPeriodStart && newPeriodStart > oldPeriodStart,
  )
  // A first Stripe payment (including conversion from a gift) raises the plan
  // limit without erasing what the creator has already used this cycle. A real
  // renewal starts a fresh allowance and intentionally does not carry usage.
  const quotaUsageCarryover = isPaidRenewal
    ? {}
    : await buildQuotaUsageCarryoverSet(user._id, previousUser, nextUserForQuota)

  const previouslySetToCancel = Boolean((user as any)?.stripe?.cancelAtPeriodEnd)
  const planWelcomeSet: Record<string, unknown> = {}
  if (isPlanUpgrade(prevPlan, effectivePlan)) {
    planWelcomeSet["pendingPlanWelcome.fromPlan"]    = prevPlan
    planWelcomeSet["pendingPlanWelcome.toPlan"]      = effectivePlan
    planWelcomeSet["pendingPlanWelcome.triggeredAt"] = new Date()
    planWelcomeSet["pendingPlanWelcome.source"]      = "stripe"
  }

  // A confirmed paid Stripe subscription takes over a temporary admin grant.
  // Clear the grant dates so the expiry scheduler cannot later downgrade an
  // actively paying customer to Free.
  const grantUnset = effectivePlan !== "free"
    ? { planExpiresAt: "", planGrantedAt: "" }
    : undefined

  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        plan: effectivePlan,
        "stripe.subscriptionId": sub.id,
        "stripe.priceId": priceId,
        "stripe.status": status,
        "stripe.currentPeriodStart": currentPeriodStart,
        "stripe.currentPeriodEnd": currentPeriodEnd,
        "stripe.cancelAtPeriodEnd": cancelAtPeriodEnd,
        "stripe.trialEnd": trialEnd,
        "stripe.customerId": customerId,
        ...quotaUsageCarryover,
        ...setOnce,
        ...planWelcomeSet,
      },
      ...(grantUnset ? { $unset: grantUnset } : {}),
    }
  )
  if (cancelAtPeriodEnd && !previouslySetToCancel && currentPeriodEnd) {
    void sendPushOnce(String(user._id), `billing:cancel-scheduled:${sub.id}:${currentPeriodEnd.toISOString()}`, "billing", {
      title: "Plan cancellation scheduled",
      body: `Your ${effectivePlan} plan stays active until ${currentPeriodEnd.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}.`,
      url: "/profile-influencer?section=settings",
    }).catch(error => console.warn("[stripe] cancellation push failed:", error?.message || error))
  }
  if (prevPlan && prevPlan !== "free" && effectivePlan === "free" && ["canceled", "unpaid", "incomplete_expired"].includes(status)) {
    void sendPushOnce(String(user._id), `billing:plan-ended:${sub.id}:${currentPeriodEnd?.toISOString() || status}`, "billing", {
      title: "Your paid plan has ended",
      body: "Review your plan options to restore paid features and higher limits.",
      url: "/profile-influencer?section=settings",
    }).catch(error => console.warn("[stripe] plan-ended push failed:", error?.message || error))
  }
  // Invalida o cache de revenue pra próximo /admin/overview puxar fresco
  invalidateStripeRevenueCache()
}

type CheckoutPlan = "pro" | "plus" | "max"
// Backward-compat: novas envs (PRO/PLUS/MAX) com fallback pras legadas.
const PRICE_MAP: Record<CheckoutPlan, string | undefined> = {
  pro:  process.env.STRIPE_PRICE_PRO  ?? process.env.STRIPE_PRICE_STARTER,
  plus: process.env.STRIPE_PRICE_PLUS ?? process.env.STRIPE_PRICE_PRO,
  max:  process.env.STRIPE_PRICE_MAX  ?? process.env.STRIPE_PRICE_PRO_PLUS,
}

const EMAIL_ADDON_PRICE_MAP: Record<string, string | undefined> = {
  "20": process.env.STRIPE_EMAIL_ADDON_20_PRICE_ID,
  "50": process.env.STRIPE_EMAIL_ADDON_50_PRICE_ID,
  "100": process.env.STRIPE_EMAIL_ADDON_100_PRICE_ID,
  "200": process.env.STRIPE_EMAIL_ADDON_200_PRICE_ID,
}

export async function getEmailAddonOptions(_req: Request, res: Response) {
  const packs = await Promise.all(EMAIL_QUOTA_ADDON_PACKS.map(async (pack) => {
    const displayPrice = { amount: pack.priceCents / 100, currency: "USD" }
    const priceId = EMAIL_ADDON_PRICE_MAP[pack.key]
    if (!priceId) return { ...pack, available: false, price: displayPrice }
    try {
      const price = await stripe.prices.retrieve(priceId)
      const available = price.active
        && !price.recurring
        && Number(price.unit_amount || 0) === pack.priceCents
        && String(price.currency || "").toLowerCase() === "usd"
      return {
        ...pack,
        available,
        price: displayPrice,
      }
    } catch (error: any) {
      console.warn("[email-addons] could not load Stripe price:", pack.key, error?.message || error)
      return { ...pack, available: false, price: displayPrice }
    }
  }))
  return res.json({ packs })
}

export async function createEmailAddonCheckoutSession(req: Request, res: Response) {
  const user = (req as any).user
  if (!["Creator", "Adm"].includes(String(user?.role))) {
    return res.status(403).json({ error: "email_addons_are_creator_only" })
  }
  const pack = getEmailQuotaAddonPack(req.body?.packKey)
  if (!pack) return res.status(400).json({ error: "invalid_email_addon_pack" })
  const priceId = EMAIL_ADDON_PRICE_MAP[pack.key]
  if (!priceId) return res.status(503).json({ error: "email_addon_checkout_not_configured" })

  try {
    const price = await stripe.prices.retrieve(priceId)
    if (
      !price.active
      || price.recurring
      || Number(price.unit_amount || 0) !== pack.priceCents
      || String(price.currency || "").toLowerCase() !== "usd"
    ) {
      return res.status(503).json({ error: "email_addon_checkout_not_configured" })
    }
    const base = String(process.env.FRONT_BASE_URL || "").replace(/\/$/, "")
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${base}/HomeCreator?emailAddon=1`,
      cancel_url: `${base}/HomeCreator`,
      billing_address_collection: "auto",
      client_reference_id: String(user?._id || ""),
      customer: user?.stripe?.customerId || undefined,
      customer_email: user?.stripe?.customerId ? undefined : user?.email,
      metadata: {
        purchaseType: "email_quota_addon",
        userId: String(user?._id || ""),
        packKey: pack.key,
        emails: String(pack.emails),
      },
    })
    return res.json({ url: session.url })
  } catch (error: any) {
    console.error("[email-addons] checkout creation failed:", error)
    return res.status(500).json({ error: "email_addon_checkout_failed" })
  }
}

async function grantPaidEmailAddon(session: Stripe.Checkout.Session) {
  if (session.mode !== "payment" || session.metadata?.purchaseType !== "email_quota_addon") return
  if (session.payment_status !== "paid") return
  const userId = String(session.client_reference_id || session.metadata?.userId || "")
  const pack = getEmailQuotaAddonPack(session.metadata?.packKey)
  if (!mongoose.isValidObjectId(userId) || !pack) throw new Error("invalid_email_addon_checkout_metadata")

  const result = await EmailQuotaAddon.updateOne(
    { stripeCheckoutSessionId: session.id },
    { $setOnInsert: {
      userId: new mongoose.Types.ObjectId(userId),
      emailsGranted: pack.emails,
      emailsRemaining: pack.emails,
      source: "stripe_purchase",
      packKey: pack.key,
      stripeCheckoutSessionId: session.id,
      stripePaymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null,
    } },
    { upsert: true },
  )
  if (result.upsertedCount > 0) {
    await User.updateOne(
      { _id: userId },
      { $set: {
        "pendingEmailAddonNotice.emailsAdded": pack.emails,
        "pendingEmailAddonNotice.triggeredAt": new Date(),
        "pendingEmailAddonNotice.source": "stripe_purchase",
      } },
    )
  }
}

export async function createCheckoutSession(req: Request, res: Response) {
  try {
    const rawPlan = req.body?.plan ?? "pro"
    if (typeof rawPlan !== "string" || !Object.prototype.hasOwnProperty.call(PRICE_MAP, rawPlan)) {
      return res.status(400).json({ error: "unknown_plan_or_unconfigured" })
    }
    const plan = rawPlan as CheckoutPlan
    const priceId = PRICE_MAP[plan]
    if (!priceId) return res.status(400).json({ error: "unknown_plan_or_unconfigured", plan })

    const user = (req as any).user

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: successUrl(),
      cancel_url: cancelUrl(),
      allow_promotion_codes: true,
      billing_address_collection: "auto",
      client_reference_id: user?._id?.toString(),
      customer_email: user?.email,
      // 🚨 IMPORTANTE: metadata dentro da SUBSCRIPTION
      subscription_data: user?._id
        ? {
            metadata: {
              userId: String(user._id),
            },
          }
        : undefined,
      // metadata aqui é só da sessão, não da subscription — pode deixar ou tirar
      metadata: user?._id ? { userId: String(user._id) } : undefined,
    })

    return res.json({ url: session.url })
  } catch (err: any) {
    console.error("[createCheckoutSession] error:", err)
    return res.status(500).json({ error: err.message || "Stripe error" })
  }
}

export async function createPortalSession(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const user = await User.findById(authUser._id).lean()
  if (isAdminGiftedPlan(user)) {
    return res.status(409).json({ error: "gifted_plan_has_no_billing_portal" })
  }
  const customerId = user?.stripe?.customerId
  if (!customerId) return res.status(400).send("no customer")

  const session = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${process.env.FRONT_BASE_URL || process.env.APP_BASE_URL}/billing`,
  })

  return res.json({ url: session.url })
}

export async function cancelAtPeriodEnd(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const user = await User.findById(authUser._id).lean()
  if (isAdminGiftedPlan(user)) {
    return res.status(409).json({ error: "gifted_plan_has_no_subscription" })
  }
  const subscriptionId = user?.stripe?.subscriptionId
  if (!subscriptionId) return res.status(400).send("no subscription")

  const sub = await stripe.subscriptions.update(subscriptionId, {
    cancel_at_period_end: true,
  })

  await User.updateOne(
    { _id: authUser._id },
    {
      $set: {
        "stripe.cancelAtPeriodEnd": sub.cancel_at_period_end ?? true,
        "stripe.status": sub.status,
      },
    }
  )

  const periodEnd = getCurrentPeriodEnd(sub)
  if (periodEnd) {
    void sendPushOnce(String(authUser._id), `billing:cancel-scheduled:${subscriptionId}:${periodEnd.toISOString()}`, "billing", {
      title: "Plan cancellation scheduled",
      body: `Your ${user?.plan || "paid"} plan stays active until ${periodEnd.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}.`,
      url: "/profile-influencer?section=settings",
    }).catch(error => console.warn("[billing] cancellation push failed:", error?.message || error))
  }

  return res.json({ ok: true })
}

export async function getBillingInfo(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const user = await User.findById(authUser._id).lean()
  if (!user) return res.status(404).send("user not found")

  const customerId = user?.stripe?.customerId
  const subscriptionId = user?.stripe?.subscriptionId
  const isGifted = isAdminGiftedPlan(user)

  let upcoming: Stripe.UpcomingInvoice | null = null
  if (customerId && !isGifted) {
    try {
      // se essa chamada der erro, só não mostra upcoming invoice
      // @ts-ignore - dependendo da versão do Stripe pode ser retrieveUpcoming
      upcoming = await stripe.invoices.createPreview({ customer: customerId })
    } catch {
      upcoming = null
    }
  }

  const status = isGifted ? "gifted" : user?.stripe?.status as Stripe.Subscription.Status | undefined
  const currentPeriodEnd =
    isGifted
      ? ((user as any)?.planExpiresAt instanceof Date
          ? (user as any).planExpiresAt
          : (user as any)?.planExpiresAt ? new Date((user as any).planExpiresAt) : null)
      : (user as any)?.stripe?.currentPeriodEnd instanceof Date
      ? (user as any).stripe.currentPeriodEnd
      : (user as any)?.stripe?.currentPeriodEnd
      ? new Date((user as any).stripe.currentPeriodEnd)
      : null

  const cancelAtPeriodEnd = isGifted ? false : Boolean((user as any)?.stripe?.cancelAtPeriodEnd)

  const nextPaymentAttempt = upcoming?.next_payment_attempt
    ? new Date(upcoming.next_payment_attempt * 1000)
    : null

  return res.json({
    plan: (user as any).plan as "pro" | "free",
    status,
    paidThrough: currentPeriodEnd,
    // Upcoming invoice previews commonly leave next_payment_attempt null;
    // the subscription item period end is the next automatic billing date.
    nextChargeAt: isGifted ? null : nextPaymentAttempt || currentPeriodEnd,
    cancelAtPeriodEnd,
    subscriptionId: isGifted ? null : subscriptionId || null,
    isGifted,
    grantExpiresAt: isGifted ? currentPeriodEnd : null,
  })
}

// webhook usa RAW body (a rota deve injetar req.rawBody)
export async function stripeWebhook(req: Request, res: Response) {
  const sig = req.headers["stripe-signature"] as string
  let event: Stripe.Event

  try {
    event = stripe.webhooks.constructEvent(
      (req as any).rawBody,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!
    )
  } catch (err: any) {
    console.error("[webhook] signature error:", err?.message)
    return res.status(400).send(`Webhook Error: ${err?.message}`)
  }

  console.log("[webhook] event type:", event.type)

  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription
        await upsertUserFromSubscription(sub)
        break
      }

      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice
        await notifyFailedSubscriptionInvoice(inv)
        const subId = invoiceSubscriptionId(inv)
        if (subId) {
          try {
            const sub = await stripe.subscriptions.retrieve(subId)
            await upsertUserFromSubscription(sub)
          } catch (e) {
            console.warn("[webhook] falha ao buscar sub em payment_failed:", e)
          }
        }
        break
      }

      // ✅ AGORA TRATANDO checkout.session.completed
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session

        if (session.mode === "payment") {
          await grantPaidEmailAddon(session)
          break
        }

        if (session.mode === "subscription" && session.subscription) {
          const subId =
            typeof session.subscription === "string"
              ? session.subscription
              : session.subscription.id

          try {
            const sub = await stripe.subscriptions.retrieve(subId)
            await upsertUserFromSubscription(sub)
          } catch (e) {
            console.error(
              "[webhook] erro ao buscar sub via checkout.session.completed:",
              e
            )
            // Do not acknowledge a subscription checkout if its authoritative
            // subscription state could not be synchronized. Stripe can retry
            // this event, and invoice.paid provides a second recovery path.
            throw e
          }
        }

        break
      }

      case "checkout.session.async_payment_succeeded": {
        await grantPaidEmailAddon(event.data.object as Stripe.Checkout.Session)
        break
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice
        const subscriptionId = invoiceSubscriptionId(invoice)
        if (subscriptionId) {
          // Subscription lifecycle events can be missed or delivered out of
          // order. A paid invoice is an authoritative recovery signal for the
          // user's plan and current billing period.
          const sub = await stripe.subscriptions.retrieve(subscriptionId)
          await upsertUserFromSubscription(sub)
        }
        await notifyPaidSubscriptionInvoice(invoice)
        await recordAffiliateInvoicePayment(invoice)
        invalidateStripeLifetimeRevenueCache()
        break
      }

      default:
        break
    }

    return res.json({ received: true })
  } catch (e) {
    console.error("[webhook] handler error:", e)
    return res.status(500).send("webhook error")
  }
}
