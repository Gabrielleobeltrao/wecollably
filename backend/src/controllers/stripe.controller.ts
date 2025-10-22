// src/controllers/stripe.controller.ts
import { Request, Response } from "express"
import Stripe from "stripe"
import { stripe } from "../lib/stripe"
import { User } from "../models/user"

/** URLs de retorno */
function successUrl() {
  return `${process.env.FRONT_BASE_URL}/HomeCreator`
}
function cancelUrl() {
  return `${process.env.FRONT_BASE_URL}/HomeCreator`
}

/** Compat com versões diferentes do objeto Subscription (TS) */
type SubscriptionCompat = Stripe.Subscription & {
  current_period_end?: number
  current_period?: { end?: number }
}

/** Pega o fim do período (Date) cobrindo formatos antigo/novo */
function getCurrentPeriodEnd(sub: SubscriptionCompat): Date | null {
  const ts = sub.current_period_end ?? sub.current_period?.end ?? null
  return ts ? new Date(ts * 1000) : null
}

/** Tenta localizar o usuário: metadata.userId → stripe.customerId → email do customer */
async function findUserForSubscription(sub: SubscriptionCompat) {
  const metaUserId =
    (sub.metadata?.userId as string | undefined) ||
    (sub.items?.data?.[0]?.price?.metadata?.userId as string | undefined)

  if (metaUserId) {
    const u = await User.findById(metaUserId)
    if (u) return u
  }

  // 1) tenta por customerId salvo
  const byCustomer = await User.findOne({ "stripe.customerId": sub.customer })
  if (byCustomer) return byCustomer

  // 2) fallback por e-mail do customer (útil em testes da CLI)
  try {
    const customerId =
      typeof sub.customer === "string" ? sub.customer : sub.customer?.id
    if (customerId) {
      const cust = await stripe.customers.retrieve(customerId)
      const email =
        (cust as any)?.email ||
        (typeof (cust as any)?.invoice_settings?.default_payment_method === "object"
          ? (cust as any).invoice_settings.default_payment_method?.billing_details?.email
          : null)
      if (email) {
        const byEmail = await User.findOne({ email: new RegExp(`^${email}$`, "i") })
        if (byEmail) return byEmail
      }
    }
  } catch (e) {
    console.warn("[webhook] falha ao recuperar customer:", e)
  }

  return null
}

/** Atualiza o usuário a partir do estado da assinatura */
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

  // mapeia priceId -> plan usando só STRIPE_PRICE_PRO
  const planFromPrice: "pro" | "free" =
    priceId &&
    process.env.STRIPE_PRICE_PRO &&
    priceId === process.env.STRIPE_PRICE_PRO
      ? "pro"
      : "free"

  // ✅ AQUI o corte é imediato: apenas "active" e "trialing" mantêm PRO
  const isProStatus = ["active", "trialing"].includes(status)
  const effectivePlan: "pro" | "free" = isProStatus ? planFromPrice : "free"

  const cancelAtPeriodEnd = sub.cancel_at_period_end ?? false
  const trialEnd = sub.trial_end ? new Date(sub.trial_end * 1000) : null
  const customerId =
    typeof sub.customer === "string" ? sub.customer : sub.customer?.id

  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        plan: effectivePlan,
        "stripe.subscriptionId": sub.id,
        "stripe.priceId": priceId,
        "stripe.status": status,
        "stripe.currentPeriodEnd": currentPeriodEnd,
        "stripe.cancelAtPeriodEnd": cancelAtPeriodEnd,
        "stripe.trialEnd": trialEnd,
        "stripe.customerId": customerId,
      },
    }
  )
}

/** Abre o Checkout para assinar (usa o priceId do .env) */
const PRICE_MAP: Record<"pro", string> = {
  pro: process.env.STRIPE_PRICE_PRO!, // mantenha só no servidor
}

export async function createCheckoutSession(req: Request, res: Response) {
  try {
    const plan = (req.body?.plan || "pro") as "pro"
    const priceId = PRICE_MAP[plan]
    if (!priceId) return res.status(400).json({ error: "Unknown plan" })

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: successUrl(),
      cancel_url: cancelUrl(),
      allow_promotion_codes: true,
      billing_address_collection: "auto",
      client_reference_id: (req as any).user?._id?.toString(),
      customer_email: (req as any).user?.email,
      metadata: (req as any).user?._id
        ? { userId: String((req as any).user._id) }
        : undefined,
    })

    return res.json({ url: session.url })
  } catch (err: any) {
    console.error("[createCheckoutSession] error:", err)
    return res.status(500).json({ error: err.message || "Stripe error" })
  }
}

/** Cria sessão do Portal do cliente para gerenciar assinatura */
export async function createPortalSession(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const user = await User.findById(authUser._id).lean()
  const customerId = user?.stripe?.customerId
  if (!customerId) return res.status(400).send("no customer")

  const session = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${process.env.FRONT_BASE_URL || process.env.APP_BASE_URL}/billing`,
  })

  return res.json({ url: session.url })
}

/** (Opcional) Cancelar ao final do período atual */
export async function cancelAtPeriodEnd(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const user = await User.findById(authUser._id).lean()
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

  return res.json({ ok: true })
}

/** Endpoint de leitura para o front: plano, pago até, próxima cobrança */
export async function getBillingInfo(req: Request, res: Response) {
  const authUser = (req as any).user
  if (!authUser?._id) return res.status(401).send("unauthorized")

  const user = await User.findById(authUser._id).lean()
  if (!user) return res.status(404).send("user not found")

  const customerId = user?.stripe?.customerId
  const subscriptionId = user?.stripe?.subscriptionId

  // Próxima fatura (pode não existir)
  let upcoming: Stripe.UpcomingInvoice | null = null
  if (customerId) {
    try {
      upcoming = await stripe.invoices.createPreview({ customer: customerId })
    } catch {
      upcoming = null
    }
  }

  const status = user?.stripe?.status as Stripe.Subscription.Status | undefined
  const currentPeriodEnd =
    user?.stripe?.currentPeriodEnd instanceof Date
      ? user?.stripe?.currentPeriodEnd
      : user?.stripe?.currentPeriodEnd
      ? new Date(user.stripe.currentPeriodEnd)
      : null

  const cancelAtPeriodEnd = Boolean((user as any)?.stripe?.cancelAtPeriodEnd)

  const nextPaymentAttempt = upcoming?.next_payment_attempt
    ? new Date(upcoming.next_payment_attempt * 1000)
    : null

  return res.json({
    plan: user.plan as "pro" | "free",
    status, // "active" | "trialing" | "past_due" | ...
    paidThrough: currentPeriodEnd,
    nextChargeAt: nextPaymentAttempt,
    cancelAtPeriodEnd,
    subscriptionId: subscriptionId || null,
  })
}

/** Webhook do Stripe (usa RAW body) */
export async function stripeWebhook(req: Request, res: Response) {
  const sig = req.headers["stripe-signature"] as string
  let event: Stripe.Event

  try {
    event = stripe.webhooks.constructEvent(
      (req as any).rawBody, // raw body injetado na rota
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!
    )
  } catch (err: any) {
    console.error("[webhook] signature error:", err?.message)
    return res.status(400).send(`Webhook Error: ${err?.message}`)
  }

  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription
        await upsertUserFromSubscription(sub)
        break
      }

      // ❗ Corte imediato no primeiro erro de cobrança
      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice
        // cast para enxergar 'subscription' (string ou objeto expandido)
        const subId = (inv as Stripe.Invoice & {
          subscription?: string | Stripe.Subscription
        }).subscription
      
        if (typeof subId === "string") {
          try {
            const sub = await stripe.subscriptions.retrieve(subId)
            await upsertUserFromSubscription(sub)
          } catch (e) {
            console.warn("[webhook] falha ao buscar sub em payment_failed:", e)
          }
        }
        break
      }

      case "invoice.paid":
      case "checkout.session.completed":
      default:
        break
    }
    return res.json({ received: true })
  } catch (e) {
    console.error("[webhook] handler error:", e)
    return res.status(500).send("webhook error")
  }
}