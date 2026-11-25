import { Request, Response } from "express"
import mongoose from "mongoose"
import Stripe from "stripe"
import { User } from "../models/user.js"
import { AffiliatePayment } from "../models/affiliatePayment.js"
import { AffiliateWithdrawal, AffiliatePayoutSettings, StripePayoutEvent, WITHDRAWAL_OPEN_STATUSES } from "../models/affiliateWithdrawal.js"
import { isAffiliateAccessEnabled } from "../services/affiliateAccess.js"
import { backfillAffiliatePaymentCommissions } from "../services/affiliateCommission.js"
import { sendSystemEmail } from "../services/mailer/system.js"
import { getAffiliateWithdrawalNotificationAddress } from "../services/affiliateWithdrawalEmail.js"
import {
  createGlobalPayoutAccountLink,
  createGlobalPayoutRecipient,
  isStripeGlobalPayoutsConfigured,
  isStripeGlobalPayoutsWebhookConfigured,
  recipientOnboardingState,
  retrieveGlobalOutboundPayment,
  retrieveGlobalPayoutIntent,
  retrieveGlobalPayoutRecipient,
} from "../services/stripeGlobalPayouts.js"

const ACTIVE_WITHDRAWAL_STATUSES = [...WITHDRAWAL_OPEN_STATUSES]
const DEFAULT_MINIMUM_CENTS = 2_500
const ADMIN_LIMIT_MAX = 100

function asObjectId(value: unknown): mongoose.Types.ObjectId | null {
  const text = String(value || "")
  return mongoose.isValidObjectId(text) ? new mongoose.Types.ObjectId(text) : null
}

export async function getAffiliatePayoutSettings() {
  return AffiliatePayoutSettings.findOneAndUpdate(
    { key: "primary" },
    { $setOnInsert: { key: "primary" } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean() as Promise<any>
}

function settingsForClient(settings: any) {
  return {
    withdrawalsEnabled: settings.withdrawalsEnabled === true,
    minimumWithdrawalCents: settings.minimumWithdrawalCents ?? DEFAULT_MINIMUM_CENTS,
    affiliateFeeRateBps: settings.affiliateFeeRateBps ?? 25,
    affiliateFeeFixedCents: settings.affiliateFeeFixedCents ?? 25,
    estimatedMonthlyActiveAccountCostCents: settings.estimatedMonthlyActiveAccountCostCents ?? 200,
    estimatedPayoutFeeRateBps: settings.estimatedPayoutFeeRateBps ?? 25,
    estimatedPayoutFeeFixedCents: settings.estimatedPayoutFeeFixedCents ?? 25,
  }
}

function feeForAmount(amountCents: number, rateBps: number, fixedCents: number) {
  return Math.round((amountCents * rateBps) / 10_000) + fixedCents
}

async function getUserCommissionBalance(userId: string) {
  await backfillAffiliatePaymentCommissions(userId)
  const [group] = await AffiliatePayment.aggregate([
    { $match: { referrerUserId: userId, currency: "usd" } },
    { $group: { _id: null, amountCents: { $sum: { $ifNull: ["$commissionAmountCents", 0] } } } },
  ])
  return Number(group?.amountCents || 0)
}

async function getCreatorLedger(userId: string) {
  const [earnedCents, reservedGroup, paidGroup, requests] = await Promise.all([
    getUserCommissionBalance(userId),
    AffiliateWithdrawal.aggregate([
      { $match: { userId, currency: "usd", status: { $in: ACTIVE_WITHDRAWAL_STATUSES } } },
      { $group: { _id: null, amountCents: { $sum: "$amountCents" } } },
    ]),
    AffiliateWithdrawal.aggregate([
      { $match: { userId, currency: "usd", status: "paid" } },
      { $group: { _id: null, amountCents: { $sum: "$amountCents" }, count: { $sum: 1 } } },
    ]),
    AffiliateWithdrawal.find({ userId }).sort({ requestedAt: -1 }).limit(20).lean() as any,
  ])
  const reservedCents = Number(reservedGroup[0]?.amountCents || 0)
  const paidOutCents = Number(paidGroup[0]?.amountCents || 0)
  return {
    earnedCents,
    reservedCents,
    paidOutCents,
    availableCents: Math.max(0, earnedCents - reservedCents - paidOutCents),
    paidCount: Number(paidGroup[0]?.count || 0),
    requests: requests.map((record: any) => publicWithdrawal(record)),
  }
}

function publicWithdrawal(record: any) {
  return {
    id: String(record._id),
    referenceCode: record.referenceCode,
    amountCents: record.amountCents,
    feeCents: record.feeCents,
    netCents: record.netCents,
    currency: String(record.currency || "usd").toUpperCase(),
    status: record.status,
    stripeFeeCents: record.stripeFeeCents ?? null,
    stripeFeeCurrency: record.stripeFeeCurrency ? String(record.stripeFeeCurrency).toUpperCase() : null,
    stripePayoutIntentId: record.stripePayoutIntentId || null,
    requestedAt: record.requestedAt,
    approvedAt: record.approvedAt || null,
    paidAt: record.paidAt || null,
    failureReason: record.failureReason || null,
    history: (record.history || []).map((entry: any) => ({
      status: entry.status,
      action: entry.action,
      note: entry.note || null,
      at: entry.at,
    })),
  }
}

async function refreshRecipientStatus(user: any) {
  const accountId = user?.stripeGlobalPayoutsAccountId
  if (!accountId || !isStripeGlobalPayoutsConfigured()) return user?.stripeGlobalPayoutsOnboardingStatus || "not_started"
  const account = await retrieveGlobalPayoutRecipient(accountId)
  const status = recipientOnboardingState(account)
  await User.updateOne(
    { _id: user._id, stripeGlobalPayoutsAccountId: accountId },
    { $set: { stripeGlobalPayoutsOnboardingStatus: status, stripeGlobalPayoutsUpdatedAt: new Date() } },
  )
  user.stripeGlobalPayoutsOnboardingStatus = status
  return status
}

function withdrawalsBlocked(settings: any, user: any) {
  return settings?.withdrawalsEnabled !== true || user?.affiliateWithdrawalsEnabled !== true
}

export async function getMyAffiliateWithdrawals(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  try {
    const [user, settings, ledger] = await Promise.all([
      User.findById(userId).select("+stripeGlobalPayoutsAccountId affiliateEnabled affiliateAccessSetByAdmin affiliateWithdrawalsEnabled stripeGlobalPayoutsCountry stripeGlobalPayoutsEntityType stripeGlobalPayoutsOnboardingStatus").lean() as any,
      getAffiliatePayoutSettings(),
      getCreatorLedger(userId),
    ])
    if (!user) return res.status(404).json({ error: "user_not_found" })
    if (!isAffiliateAccessEnabled(user)) return res.status(403).json({ error: "affiliate_program_disabled" })
    let onboardingStatus = user.stripeGlobalPayoutsOnboardingStatus || "not_started"
    if (user.stripeGlobalPayoutsAccountId && isStripeGlobalPayoutsConfigured()) {
      try { onboardingStatus = await refreshRecipientStatus(user) }
      catch (error) { console.warn("[affiliate payouts] recipient status refresh failed:", error) }
    }
    return res.json({
      enabled: settings.withdrawalsEnabled === true && user.affiliateWithdrawalsEnabled === true,
      globalEnabled: settings.withdrawalsEnabled === true,
      userEnabled: user.affiliateWithdrawalsEnabled === true,
      locked: withdrawalsBlocked(settings, user),
      supportEmail: process.env.SUPPORT_EMAIL || "wecollably@gmail.com",
      settings: settingsForClient(settings),
      provider: "stripe_global_payouts",
      configured: isStripeGlobalPayoutsConfigured() && isStripeGlobalPayoutsWebhookConfigured(),
      onboarding: {
        status: onboardingStatus,
        country: user.stripeGlobalPayoutsCountry || null,
        entityType: user.stripeGlobalPayoutsEntityType || null,
        configuredAt: user.stripeGlobalPayoutsUpdatedAt || null,
      },
      ...ledger,
    })
  } catch (error) {
    console.error("[affiliate payouts] failed to load creator payout data:", error)
    return res.status(500).json({ error: "failed_to_load_withdrawals" })
  }
}

export async function createAffiliatePayoutOnboardingLink(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const country = String(req.body?.country || "").trim().toUpperCase()
  const entityType = req.body?.entityType === "company" ? "company" : req.body?.entityType === "individual" ? "individual" : null
  if (!/^[A-Z]{2}$/.test(country) || !entityType) return res.status(400).json({ error: "valid_country_and_entity_type_required" })
  if (!isStripeGlobalPayoutsConfigured() || !isStripeGlobalPayoutsWebhookConfigured()) return res.status(503).json({ error: "stripe_payouts_not_configured" })

  try {
    const [user, settings] = await Promise.all([
      User.findById(userId).select("+stripeGlobalPayoutsAccountId name firstName lastName email affiliateEnabled affiliateAccessSetByAdmin affiliateWithdrawalsEnabled stripeGlobalPayoutsCountry stripeGlobalPayoutsEntityType stripeGlobalPayoutsOnboardingStatus").lean() as any,
      getAffiliatePayoutSettings(),
    ])
    if (!user) return res.status(404).json({ error: "user_not_found" })
    if (!isAffiliateAccessEnabled(user)) return res.status(403).json({ error: "affiliate_program_disabled" })
    if (withdrawalsBlocked(settings, user)) return res.status(403).json({ error: "withdrawals_locked" })

    let accountId = user.stripeGlobalPayoutsAccountId
    let updateExisting = false
    if (accountId) {
      const currentStatus = await refreshRecipientStatus(user)
      updateExisting = currentStatus === "complete" || currentStatus === "restricted"
      if (user.stripeGlobalPayoutsCountry !== country || user.stripeGlobalPayoutsEntityType !== entityType) {
        return res.status(409).json({ error: "payout_country_cannot_be_changed_after_setup" })
      }
    } else {
      const displayName = user.name || [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || user.email
      const account = await createGlobalPayoutRecipient({ userId, email: user.email, displayName, country, entityType })
      accountId = String(account.id || "")
      if (!accountId) throw new Error("stripe_recipient_creation_missing_id")
      await User.updateOne(
        { _id: user._id, stripeGlobalPayoutsAccountId: null },
        { $set: {
          stripeGlobalPayoutsAccountId: accountId,
          stripeGlobalPayoutsCountry: country,
          stripeGlobalPayoutsEntityType: entityType,
          stripeGlobalPayoutsOnboardingStatus: "pending",
          stripeGlobalPayoutsUpdatedAt: new Date(),
        } },
      )
    }

    const base = String(process.env.FRONT_BASE_URL || "http://localhost:5180").replace(/\/+$/, "")
    const returnUrl = `${base}/profile-influencer?section=affiliate&payoutSetup=return`
    const refreshUrl = `${base}/profile-influencer?section=affiliate&payoutSetup=refresh`
    const link = await createGlobalPayoutAccountLink({ accountId, returnUrl, refreshUrl, update: updateExisting })
    if (!link.url) throw new Error("stripe_account_link_missing_url")
    await User.updateOne({ _id: user._id }, { $set: { stripeGlobalPayoutsOnboardingStatus: "pending", stripeGlobalPayoutsUpdatedAt: new Date() } })
    return res.json({ url: link.url, expiresAt: link.expires_at || null })
  } catch (error: any) {
    if (error?.message === "stripe_global_payouts_not_configured") return res.status(503).json({ error: "stripe_payouts_not_configured" })
    console.error("[affiliate payouts] onboarding link failed:", error)
    return res.status(error?.status && error.status < 500 ? 400 : 502).json({ error: "could_not_start_stripe_onboarding" })
  }
}

async function sendWithdrawalNotification(withdrawal: any, user: any) {
  const recipient = getAffiliateWithdrawalNotificationAddress()
  const safe = (value: unknown) => String(value || "").replace(/[&<>\"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]!))
  const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100)
  const subject = `Affiliate withdrawal request · ${withdrawal.referenceCode}`
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#272343"><h2>Affiliate withdrawal pending approval</h2><p>A creator requested a withdrawal.</p><table cellpadding="8" style="border-collapse:collapse"><tr><td><b>Creator</b></td><td>${safe(user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email)}</td></tr><tr><td><b>Email</b></td><td>${safe(user.email)}</td></tr><tr><td><b>Reference</b></td><td>${safe(withdrawal.referenceCode)}</td></tr><tr><td><b>Requested</b></td><td>${money(withdrawal.amountCents)}</td></tr><tr><td><b>Fee</b></td><td>${money(withdrawal.feeCents)}</td></tr><tr><td><b>Net payout</b></td><td>${money(withdrawal.netCents)}</td></tr></table><p>Review and approve or reject this request in the WeCollably Admin Overview. No money was moved when this request was created.</p></div>`
  return sendSystemEmail(recipient, subject, html)
}

export async function requestAffiliateWithdrawal(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const requestKey = String(req.get("Idempotency-Key") || "").trim().slice(0, 128)
  const amountCents = Number(req.body?.amountCents)
  if (!requestKey || !/^[\w:.-]{8,128}$/.test(requestKey)) return res.status(400).json({ error: "idempotency_key_required" })
  if (!Number.isSafeInteger(amountCents) || amountCents < 1) return res.status(400).json({ error: "valid_amount_required" })
  if (!isStripeGlobalPayoutsConfigured() || !isStripeGlobalPayoutsWebhookConfigured()) return res.status(503).json({ error: "stripe_payouts_not_configured" })

  try {
    const existing = await AffiliateWithdrawal.findOne({ userId, requestKey }).lean() as any
    if (existing) return res.json({ request: publicWithdrawal(existing), idempotent: true })
    const [user, settings] = await Promise.all([
      User.findById(userId).select("+stripeGlobalPayoutsAccountId affiliateEnabled affiliateAccessSetByAdmin affiliateWithdrawalsEnabled stripeGlobalPayoutsOnboardingStatus").lean() as any,
      getAffiliatePayoutSettings(),
    ])
    if (!user) return res.status(404).json({ error: "user_not_found" })
    if (!isAffiliateAccessEnabled(user)) return res.status(403).json({ error: "affiliate_program_disabled" })
    if (withdrawalsBlocked(settings, user)) return res.status(403).json({ error: "withdrawals_locked" })
    if (!user.stripeGlobalPayoutsAccountId) return res.status(409).json({ error: "payout_setup_incomplete" })
    const onboardingStatus = await refreshRecipientStatus(user)
    if (onboardingStatus !== "complete") return res.status(409).json({ error: "payout_setup_incomplete" })

    const minimumCents = Number(settings.minimumWithdrawalCents || DEFAULT_MINIMUM_CENTS)
    if (amountCents < minimumCents) return res.status(400).json({ error: "below_minimum_withdrawal", minimumWithdrawalCents: minimumCents })
    const feeCents = feeForAmount(amountCents, Number(settings.affiliateFeeRateBps ?? 25), Number(settings.affiliateFeeFixedCents ?? 25))
    const netCents = amountCents - feeCents
    if (netCents <= 0) return res.status(400).json({ error: "withdrawal_fee_exceeds_amount" })

    const [ledger, openRequest] = await Promise.all([
      getCreatorLedger(userId),
      AffiliateWithdrawal.findOne({ userId, openLock: true }).select({ _id: 1 }).lean(),
    ])
    if (openRequest) return res.status(409).json({ error: "withdrawal_already_in_progress" })
    if (amountCents > ledger.availableCents) return res.status(400).json({ error: "insufficient_available_balance", availableCents: ledger.availableCents })

    const referenceCode = `WCP-${new mongoose.Types.ObjectId().toString().slice(-8).toUpperCase()}`
    let created: any
    try {
      created = await AffiliateWithdrawal.create({
        userId,
        requestKey,
        referenceCode,
        amountCents,
        feeCents,
        netCents,
        currency: "usd",
        feeRateBps: Number(settings.affiliateFeeRateBps ?? 25),
        feeFixedCents: Number(settings.affiliateFeeFixedCents ?? 25),
        status: "pending_approval",
        openLock: true,
        payoutAccountId: user.stripeGlobalPayoutsAccountId,
        notificationStatus: "pending",
        history: [{ status: "pending_approval", action: "requested", actorUserId: userId, at: new Date() }],
      })
    } catch (error: any) {
      if (error?.code === 11000) {
        const duplicate = await AffiliateWithdrawal.findOne({ userId, requestKey }).lean() as any
        if (duplicate) return res.json({ request: publicWithdrawal(duplicate), idempotent: true })
        return res.status(409).json({ error: "withdrawal_already_in_progress" })
      }
      throw error
    }

    let notificationSent = false
    try {
      await sendWithdrawalNotification(created, user)
      notificationSent = true
      await AffiliateWithdrawal.updateOne({ _id: created._id }, { $set: { notificationStatus: "sent", notificationError: null } })
    } catch (error: any) {
      console.error("[affiliate payouts] team notification failed:", error)
      await AffiliateWithdrawal.updateOne({ _id: created._id }, { $set: { notificationStatus: "failed", notificationError: String(error?.message || "email_send_failed").slice(0, 500) } })
    }
    const fresh = await AffiliateWithdrawal.findById(created._id).lean() as any
    return res.status(201).json({ request: publicWithdrawal(fresh), notificationSent })
  } catch (error) {
    console.error("[affiliate payouts] request failed:", error)
    return res.status(500).json({ error: "could_not_request_withdrawal" })
  }
}

export async function retryAffiliateWithdrawalNotification(req: Request, res: Response) {
  const withdrawalId = asObjectId(req.params.id)
  if (!withdrawalId) return res.status(400).json({ error: "invalid_withdrawal_id" })
  try {
    const withdrawal = await AffiliateWithdrawal.findById(withdrawalId).lean() as any
    if (!withdrawal) return res.status(404).json({ error: "withdrawal_not_found" })
    const creator = await User.findById(withdrawal.userId).select("name firstName lastName email").lean() as any
    if (!creator) return res.status(404).json({ error: "user_not_found" })
    await sendWithdrawalNotification(withdrawal, creator)
    await AffiliateWithdrawal.updateOne({ _id: withdrawalId }, { $set: { notificationStatus: "sent", notificationError: null } })
    return res.json({ ok: true })
  } catch (error) {
    console.error("[affiliate payouts] retry notification failed:", error)
    return res.status(502).json({ error: "could_not_send_withdrawal_notification" })
  }
}

export async function getAdminAffiliateWithdrawals(req: Request, res: Response) {
  const status = String(req.query.status || "all")
  const filter: Record<string, any> = {}
  if (status !== "all") {
    const allowed = ["pending_approval", "approved_pending_payment", "processing", "paid", "rejected", "failed", "canceled", "returned"]
    if (!allowed.includes(status)) return res.status(400).json({ error: "invalid_status" })
    filter.status = status
  }
  const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1)
  const limit = Math.min(ADMIN_LIMIT_MAX, Math.max(1, Number.parseInt(String(req.query.limit || "25"), 10) || 25))
  try {
    const [records, total, settings] = await Promise.all([
      AffiliateWithdrawal.find(filter).sort({ requestedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean() as any,
      AffiliateWithdrawal.countDocuments(filter),
      getAffiliatePayoutSettings(),
    ])
    const userIds = [...new Set<string>(records.map((item: any) => String(item.userId)))]
    const users = userIds.length ? await User.find({ _id: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) } }).select("name firstName lastName email affiliateWithdrawalsEnabled +stripeGlobalPayoutsAccountId").lean() as any[] : []
    const usersById = new Map(users.map((user: any) => [String(user._id), user]))
    return res.json({
      data: records.map((record: any) => {
        const creator: any = usersById.get(record.userId)
        return {
          ...publicWithdrawal(record),
          userId: record.userId,
          userName: creator?.name || [creator?.firstName, creator?.lastName].filter(Boolean).join(" ").trim() || creator?.email || "Account unavailable",
          userEmail: creator?.email || "",
          userEnabled: creator?.affiliateWithdrawalsEnabled === true,
          payoutAccountId: record.payoutAccountId,
          notificationStatus: record.notificationStatus,
          notificationError: record.notificationError || null,
        }
      }),
      settings: settingsForClient(settings),
      configured: isStripeGlobalPayoutsConfigured() && isStripeGlobalPayoutsWebhookConfigured(),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    })
  } catch (error) {
    console.error("[admin affiliate payouts] list failed:", error)
    return res.status(500).json({ error: "failed_to_load_withdrawal_requests" })
  }
}

export async function adminAffiliateWithdrawalDecision(req: Request, res: Response) {
  const withdrawalId = asObjectId(req.params.id)
  if (!withdrawalId) return res.status(400).json({ error: "invalid_withdrawal_id" })
  const action = req.body?.action
  if (action !== "approve" && action !== "reject") return res.status(400).json({ error: "invalid_action" })
  const actorUserId = String((req as any).user?._id || "admin")
  const note = String(req.body?.note || "").trim().slice(0, 500) || null
  try {
    const withdrawal = await AffiliateWithdrawal.findById(withdrawalId).lean() as any
    if (!withdrawal) return res.status(404).json({ error: "withdrawal_not_found" })
    if (withdrawal.status !== "pending_approval" || withdrawal.openLock !== true) return res.status(409).json({ error: "withdrawal_not_pending_approval" })
    if (action === "approve") {
      const [settings, creator] = await Promise.all([
        getAffiliatePayoutSettings(),
        User.findById(withdrawal.userId).select("affiliateEnabled affiliateAccessSetByAdmin affiliateWithdrawalsEnabled +stripeGlobalPayoutsAccountId stripeGlobalPayoutsOnboardingStatus").lean() as any,
      ])
      if (settings.withdrawalsEnabled !== true) return res.status(423).json({ error: "global_withdrawals_locked" })
      if (!creator || creator.affiliateWithdrawalsEnabled !== true || !isAffiliateAccessEnabled(creator)) return res.status(423).json({ error: "creator_withdrawals_locked" })
      if (creator.stripeGlobalPayoutsAccountId !== withdrawal.payoutAccountId || !isStripeGlobalPayoutsConfigured()) return res.status(409).json({ error: "payout_setup_not_ready" })
      if (await refreshRecipientStatus(creator) !== "complete") return res.status(409).json({ error: "payout_setup_not_ready" })
      const updated = await AffiliateWithdrawal.findOneAndUpdate(
        { _id: withdrawalId, status: "pending_approval", openLock: true },
        { $set: { status: "approved_pending_payment", approvedAt: new Date() }, $push: { history: { status: "approved_pending_payment", action: "approved_by_admin", actorUserId, note, at: new Date() } } },
        { new: true },
      ).lean() as any
      if (!updated) return res.status(409).json({ error: "withdrawal_changed_concurrently" })
      return res.json({ ok: true, request: publicWithdrawal(updated), stripeDashboardNote: updated.referenceCode, message: "Approved. No money has moved; send the net amount from Stripe Global Payouts in the Dashboard." })
    }

    const updated = await AffiliateWithdrawal.findOneAndUpdate(
      { _id: withdrawalId, status: "pending_approval", openLock: true },
      { $set: { status: "rejected", openLock: false, rejectedAt: new Date(), failureReason: note }, $push: { history: { status: "rejected", action: "rejected_by_admin", actorUserId, note, at: new Date() } } },
      { new: true },
    ).lean() as any
    if (!updated) return res.status(409).json({ error: "withdrawal_changed_concurrently" })
    return res.json({ ok: true, request: publicWithdrawal(updated) })
  } catch (error) {
    console.error("[admin affiliate payouts] decision failed:", error)
    return res.status(500).json({ error: "could_not_update_withdrawal" })
  }
}

export async function adminSetAffiliateWithdrawalAccess(req: Request, res: Response) {
  const userObjectId = asObjectId(req.params.id)
  if (!userObjectId) return res.status(400).json({ error: "invalid_id" })
  if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "enabled_must_be_boolean" })
  try {
    const updated = await User.updateOne({ _id: userObjectId }, { $set: { affiliateWithdrawalsEnabled: req.body.enabled } })
    if (!updated.matchedCount) return res.status(404).json({ error: "user_not_found" })
    return res.json({ ok: true, enabled: req.body.enabled })
  } catch (error) {
    console.error("[admin affiliate payouts] user access update failed:", error)
    return res.status(500).json({ error: "could_not_update_withdrawal_access" })
  }
}

export async function adminUpdateAffiliatePayoutSettings(req: Request, res: Response) {
  const patch: Record<string, number | boolean> = {}
  for (const [field, bodyField, min, max] of [
    ["minimumWithdrawalCents", "minimumWithdrawalCents", 2_500, 10_000_000],
    ["affiliateFeeRateBps", "affiliateFeeRateBps", 0, 5_000],
    ["affiliateFeeFixedCents", "affiliateFeeFixedCents", 0, 10_000],
    ["estimatedMonthlyActiveAccountCostCents", "estimatedMonthlyActiveAccountCostCents", 0, 10_000],
    ["estimatedPayoutFeeRateBps", "estimatedPayoutFeeRateBps", 0, 5_000],
    ["estimatedPayoutFeeFixedCents", "estimatedPayoutFeeFixedCents", 0, 10_000],
  ] as const) {
    if (req.body?.[bodyField] === undefined) continue
    const value = Number(req.body[bodyField])
    if (!Number.isSafeInteger(value) || value < min || value > max) return res.status(400).json({ error: `invalid_${field}` })
    patch[field] = value
  }
  if (req.body?.withdrawalsEnabled !== undefined) {
    if (typeof req.body.withdrawalsEnabled !== "boolean") return res.status(400).json({ error: "withdrawalsEnabled_must_be_boolean" })
    if (req.body.withdrawalsEnabled && (!isStripeGlobalPayoutsConfigured() || !isStripeGlobalPayoutsWebhookConfigured())) {
      return res.status(409).json({ error: "stripe_global_payouts_not_configured" })
    }
    patch.withdrawalsEnabled = req.body.withdrawalsEnabled
  }
  if (!Object.keys(patch).length) return res.status(400).json({ error: "no_valid_settings" })
  try {
    const updated = await AffiliatePayoutSettings.findOneAndUpdate(
      { key: "primary" },
      { $set: { ...patch, updatedBy: String((req as any).user?._id || "admin") }, $setOnInsert: { key: "primary" } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean() as any
    return res.json({ settings: settingsForClient(updated) })
  } catch (error) {
    console.error("[admin affiliate payouts] settings update failed:", error)
    return res.status(500).json({ error: "could_not_update_payout_settings" })
  }
}

export async function getAdminAffiliateWithdrawalSummary() {
  const settings = await getAffiliatePayoutSettings()
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  const [statusGroups, paidThisMonth] = await Promise.all([
    AffiliateWithdrawal.aggregate([
      { $group: {
        _id: "$status",
        count: { $sum: 1 },
        amountCents: { $sum: "$amountCents" },
        feesCents: { $sum: "$feeCents" },
        netCents: { $sum: "$netCents" },
        confirmedStripeFeesCents: { $sum: { $ifNull: ["$stripeFeeCents", 0] } },
        confirmedStripeFeeCount: { $sum: { $cond: [{ $ne: ["$stripeFeeCents", null] }, 1, 0] } },
      } },
    ]),
    AffiliateWithdrawal.aggregate([
      { $match: { paidAt: { $gte: monthStart } } },
      { $group: {
        _id: null,
        accountIds: { $addToSet: "$payoutAccountId" },
        completedCount: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, 1, 0] } },
        paidNetCents: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, "$netCents", 0] } },
        feesRecoveredCents: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, "$feeCents", 0] } },
      } },
    ]),
  ])
  const byStatus = new Map(statusGroups.map((group: any) => [group._id, group]))
  const pending = byStatus.get("pending_approval") as any
  const approved = byStatus.get("approved_pending_payment") as any
  const processing = byStatus.get("processing") as any
  const paid = byStatus.get("paid") as any
  const reservedCents = Number(pending?.amountCents || 0) + Number(approved?.amountCents || 0) + Number(processing?.amountCents || 0)
  const activeMonthlyAccounts = Array.isArray(paidThisMonth[0]?.accountIds) ? paidThisMonth[0].accountIds.length : 0
  const pendingCount = Number(pending?.count || 0)
  const pendingAmountCents = Number(pending?.amountCents || 0)
  const inFlightCount = Number(approved?.count || 0) + Number(processing?.count || 0)
  const completedCount = Number(paid?.count || 0)
  const monthPaidCount = Number(paidThisMonth[0]?.completedCount || 0)
  const estimatedStripeFeesCents = monthPaidCount * Number(settings.estimatedPayoutFeeFixedCents || 0)
    + Math.round((Number(paidThisMonth[0]?.paidNetCents || 0) * Number(settings.estimatedPayoutFeeRateBps || 0)) / 10_000)
  const estimatedAccountCostCents = activeMonthlyAccounts * Number(settings.estimatedMonthlyActiveAccountCostCents || 0)
  const confirmedFeeCount = statusGroups.reduce((sum: number, group: any) => sum + Number(group.confirmedStripeFeeCount || 0), 0)
  return {
    enabled: settings.withdrawalsEnabled === true,
    configured: isStripeGlobalPayoutsConfigured() && isStripeGlobalPayoutsWebhookConfigured(),
    settings: settingsForClient(settings),
    pendingCount,
    pendingAmountCents,
    inFlightCount,
    reservedCents,
    completedCount,
    paidOutGrossCents: Number(paid?.amountCents || 0),
    paidOutNetCents: Number(paid?.netCents || 0),
    feesRecoveredCents: Number(paid?.feesCents || 0),
    monthlyActivePayoutAccounts: activeMonthlyAccounts,
    completedWithdrawalsThisMonth: monthPaidCount,
    estimatedMonthlyAccountCostCents: estimatedAccountCostCents,
    estimatedPayoutFeesCents: estimatedStripeFeesCents,
    estimatedTotalStripeCostCents: estimatedAccountCostCents + estimatedStripeFeesCents,
    estimatedNetPlatformCostCents: Math.max(0, estimatedAccountCostCents + estimatedStripeFeesCents - Number(paidThisMonth[0]?.feesRecoveredCents || 0)),
    feesRecoveredThisMonthCents: Number(paidThisMonth[0]?.feesRecoveredCents || 0),
    confirmedStripeFeesCents: confirmedFeeCount ? statusGroups.reduce((sum: number, group: any) => sum + Number(group.confirmedStripeFeesCents || 0), 0) : null,
    confirmedStripeFeeCount: confirmedFeeCount,
    confirmedFeesSource: confirmedFeeCount ? "payout_webhook" : "not_available_from_webhook",
  }
}

export async function getAdminUserAffiliateWithdrawals(userId: string) {
  const [user, ledger] = await Promise.all([
    User.findById(userId).select("affiliateWithdrawalsEnabled +stripeGlobalPayoutsAccountId stripeGlobalPayoutsCountry stripeGlobalPayoutsEntityType stripeGlobalPayoutsOnboardingStatus stripeGlobalPayoutsUpdatedAt").lean() as any,
    getCreatorLedger(userId),
  ])
  if (!user) return null
  return {
    enabled: user.affiliateWithdrawalsEnabled === true,
    accountId: user.stripeGlobalPayoutsAccountId || null,
    country: user.stripeGlobalPayoutsCountry || null,
    entityType: user.stripeGlobalPayoutsEntityType || null,
    onboardingStatus: user.stripeGlobalPayoutsOnboardingStatus || "not_started",
    updatedAt: user.stripeGlobalPayoutsUpdatedAt || null,
    availableCents: ledger.availableCents,
    reservedCents: ledger.reservedCents,
    paidOutCents: ledger.paidOutCents,
    paidCount: ledger.paidCount,
    history: ledger.requests,
  }
}

function payoutObjectAccountId(object: any): string | null {
  const recipient = object?.to?.recipient || object?.recipient || object?.to?.account || null
  if (typeof recipient === "string") return recipient || null
  if (typeof recipient?.id === "string") return recipient.id
  return null
}

function payoutObjectAmount(object: any): { amountCents: number | null; currency: string | null } {
  const amount = object?.to?.credited || object?.amount || object?.to?.amount
  const value = Number(amount?.value)
  return {
    amountCents: Number.isSafeInteger(value) && value >= 0 ? value : null,
    currency: typeof amount?.currency === "string" ? amount.currency.toLowerCase() : null,
  }
}

function payoutObjectFee(object: any): { amountCents: number | null; currency: string | null } {
  const fee = object?.fees?.total || object?.fee || object?.stripe_fee
  const value = Number(typeof fee === "number" ? fee : fee?.value ?? fee?.amount)
  return {
    amountCents: Number.isSafeInteger(value) && value >= 0 ? value : null,
    currency: typeof fee?.currency === "string" ? fee.currency.toLowerCase() : null,
  }
}

function payoutIntentIdFromObject(object: any): string | null {
  const raw = object?.payout_intent || object?.id
  if (typeof raw === "string" && raw.startsWith("poi_")) return raw
  return typeof raw?.id === "string" ? raw.id : null
}

function withdrawalStatusForEvent(eventType: string, stripeObject: any): "processing" | "paid" | "failed" | "canceled" | "returned" | null {
  const type = eventType.toLowerCase()
  const stripeStatus = String(stripeObject?.status || "").toLowerCase()
  // Thin events are hydrated from Stripe before reaching this function. Prefer
  // the object's current status so a delayed event cannot roll the ledger back.
  if (type.includes("payout_intent")) {
    if (stripeStatus === "canceled" || stripeStatus === "cancelled") return "canceled"
    // A PayoutIntent is the retry/action coordinator. Its `posted` state alone
    // doesn't prove the recipient-side OutboundPayment has posted.
    if (["posted", "processing", "requires_action", "pending"].includes(stripeStatus)) return "processing"
    if (type.endsWith(".canceled")) return "canceled"
    if ([".processing", ".created", ".pending", ".posted", ".requires_action", ".updated"].some((suffix) => type.endsWith(suffix))) return "processing"
  }
  if (type.includes("outbound_payment")) {
    if (stripeStatus === "posted") return "paid"
    if (stripeStatus === "failed") return "failed"
    if (stripeStatus === "canceled" || stripeStatus === "cancelled") return "canceled"
    if (stripeStatus === "returned") return "returned"
    if (stripeStatus === "processing") return "processing"
    if (type.endsWith(".posted")) return "paid"
    if (type.endsWith(".failed")) return "failed"
    if (type.endsWith(".canceled")) return "canceled"
    if (type.endsWith(".returned")) return "returned"
    if ([".processing", ".created", ".under_review"].some((suffix) => type.endsWith(suffix))) return "processing"
  }
  if (stripeStatus === "failed") return "failed"
  if (stripeStatus === "canceled" || stripeStatus === "cancelled") return "canceled"
  if (stripeStatus === "returned") return "returned"
  return null
}

async function handleAccountUpdated(accountId: string) {
  const account = await retrieveGlobalPayoutRecipient(accountId)
  const status = recipientOnboardingState(account)
  await User.updateOne(
    { stripeGlobalPayoutsAccountId: accountId },
    { $set: { stripeGlobalPayoutsOnboardingStatus: status, stripeGlobalPayoutsUpdatedAt: new Date() } },
  )
}

async function handlePayoutEvent(eventType: string, eventObjectId: string, eventObject: any) {
  let stripeObject = eventObject
  let payoutIntentId = payoutIntentIdFromObject(stripeObject)
  let payoutIntent: any = null
  if (eventType.includes("payout_intent") && eventObjectId) {
    stripeObject = await retrieveGlobalPayoutIntent(eventObjectId)
    payoutIntent = stripeObject
    payoutIntentId = eventObjectId
  } else if (eventType.includes("outbound_payment") && eventObjectId) {
    stripeObject = await retrieveGlobalOutboundPayment(eventObjectId)
    payoutIntentId = payoutIntentIdFromObject(stripeObject)
    if (payoutIntentId) payoutIntent = await retrieveGlobalPayoutIntent(payoutIntentId)
  }
  let newStatus = withdrawalStatusForEvent(eventType, stripeObject)
  const isUnsuccessfulAttempt = eventType.includes("outbound_payment")
    && [".failed", ".canceled", ".returned"].some((suffix) => eventType.toLowerCase().endsWith(suffix))
  const attemptFailure = isUnsuccessfulAttempt
  // A failed/returned outbound attempt can be fixed and retried on its existing
  // PayoutIntent. Keep the commission reserved until Stripe says that intent is
  // canceled; only then can the creator safely request those funds again.
  if (isUnsuccessfulAttempt && payoutIntent && String(payoutIntent.status || "").toLowerCase() !== "canceled") {
    newStatus = "processing"
  } else if (isUnsuccessfulAttempt && payoutIntent && String(payoutIntent.status || "").toLowerCase() === "canceled") {
    // Stripe has now closed the intent and returned/voided its funds, so the
    // commission reservation can safely be released.
    newStatus = "canceled"
  }
  if (!newStatus) return { withdrawalId: null, processingStatus: "ignored" as const }

  const accountId = payoutObjectAccountId(stripeObject)
  const amount = payoutObjectAmount(stripeObject)
  const description = String(stripeObject?.description || stripeObject?.metadata?.wecollably_reference || "")
  const reference = /\bWCP-[A-Z0-9]{8}\b/i.exec(description)?.[0]?.toUpperCase()
  const prior = await AffiliateWithdrawal.findOne({
    $or: [
      ...(payoutIntentId ? [{ stripePayoutIntentId: payoutIntentId }] : []),
      { stripeOutboundPaymentId: eventObjectId },
      ...(reference ? [{ referenceCode: reference }] : []),
    ],
  }).lean() as any
  let withdrawal = prior
  if (!withdrawal && accountId && amount.amountCents !== null && amount.currency === "usd") {
    const candidates = await AffiliateWithdrawal.find({
      payoutAccountId: accountId,
      currency: amount.currency || "usd",
      netCents: amount.amountCents,
      status: newStatus === "paid" ? { $in: ["approved_pending_payment", "processing"] } : { $in: ["approved_pending_payment", "processing"] },
    }).limit(2).lean() as any[]
    if (candidates.length === 1) withdrawal = candidates[0]
  }
  if (!withdrawal) return { withdrawalId: null, processingStatus: "unmatched" as const }
  // Never reconcile on a free-form reference alone: require the exact recipient.
  // USD payouts also require the exact net amount. For cross-border recipients,
  // Stripe can credit a converted local-currency amount, so require the unique
  // reference plus recipient identity and a positive credited amount.
  const exactUsdAmount = amount.currency === withdrawal.currency && amount.amountCents === withdrawal.netCents
  const referencedCrossCurrency = Boolean(reference && reference === withdrawal.referenceCode && amount.amountCents !== null && amount.amountCents > 0)
  if (accountId !== withdrawal.payoutAccountId || (!exactUsdAmount && !referencedCrossCurrency)) {
    return { withdrawalId: withdrawal._id, processingStatus: "ignored" as const }
  }

  const eligibleFrom = newStatus === "paid"
    ? ["approved_pending_payment", "processing"]
    : newStatus === "processing" && attemptFailure
      ? ["approved_pending_payment", "processing", "paid"]
    : newStatus === "returned"
      ? ["paid", "approved_pending_payment", "processing"]
      : ["approved_pending_payment", "processing"]
  if (!eligibleFrom.includes(withdrawal.status)) {
    if (newStatus === "processing" && withdrawal.status === "paid" && !attemptFailure) return { withdrawalId: withdrawal._id, processingStatus: "processed" as const }
    if (newStatus === "paid" && withdrawal.status === "paid") return { withdrawalId: withdrawal._id, processingStatus: "processed" as const }
    if (["failed", "canceled", "returned"].includes(newStatus) && ["failed", "canceled", "returned"].includes(withdrawal.status)) return { withdrawalId: withdrawal._id, processingStatus: "processed" as const }
    return { withdrawalId: withdrawal._id, processingStatus: "ignored" as const }
  }

  const now = new Date()
  const fee = payoutObjectFee(stripeObject)
  const type = eventType.toLowerCase()
  const heldForRetry = isUnsuccessfulAttempt && payoutIntent && String(payoutIntent.status || "").toLowerCase() !== "canceled"
  const needsAdminAction = Boolean(heldForRetry)
    || (type.includes("payout_intent") && (type.endsWith(".requires_action") || String(payoutIntent?.status || "").toLowerCase() === "requires_action"))
  const update: Record<string, any> = {
    status: newStatus,
    stripePayoutIntentId: payoutIntentId || withdrawal.stripePayoutIntentId || null,
    ...(eventType.includes("outbound_payment") ? { stripeOutboundPaymentId: eventObjectId } : {}),
    failureReason: needsAdminAction || ["failed", "returned", "canceled"].includes(newStatus)
      ? String(stripeObject?.status_details?.failed?.reason || stripeObject?.status_details?.returned?.reason || (needsAdminAction ? "Stripe requires a manual review or retry." : newStatus === "canceled" ? "Stripe canceled the payout." : "Stripe returned the payout funds.")).slice(0, 500)
      : null,
    ...(newStatus === "processing" ? { openLock: true } : {}),
    ...(newStatus === "paid" ? { paidAt: now, openLock: false, ...(fee.amountCents !== null ? { stripeFeeCents: fee.amountCents, stripeFeeCurrency: fee.currency || "usd" } : {}) } : {}),
    ...(["failed", "canceled", "returned"].includes(newStatus) ? { openLock: false } : {}),
  }
  const historyAction = newStatus === "paid" ? "stripe_payment_confirmed"
    : needsAdminAction ? "stripe_payment_requires_admin_action"
    : newStatus === "processing" ? "stripe_payment_processing"
      : newStatus === "returned" ? "stripe_payment_returned"
        : newStatus === "failed" ? "stripe_payment_failed" : newStatus === "canceled" ? "stripe_payment_canceled" : "stripe_event"
  const updated = await AffiliateWithdrawal.findOneAndUpdate(
    { _id: withdrawal._id, status: withdrawal.status },
    { $set: update, $push: { history: { status: newStatus, action: historyAction, actorUserId: "stripe", note: eventObjectId, at: now } } },
    { new: true },
  ).lean() as any
  return { withdrawalId: updated?._id || null, processingStatus: updated ? "processed" as const : "ignored" as const }
}

export async function stripeGlobalPayoutsWebhook(req: Request, res: Response) {
  const secret = process.env.STRIPE_GLOBAL_PAYOUTS_WEBHOOK_SECRET?.trim()
  if (!secret) return res.status(503).send("Global Payouts webhook is not configured")
  const signature = req.headers["stripe-signature"] as string | undefined
  let event: any
  try {
    const key = process.env.STRIPE_SECRET_KEY
    if (!key) throw new Error("STRIPE_SECRET_KEY not configured")
    const stripe = new Stripe(key, { apiVersion: "2025-08-27.basil" })
    // Global Payouts emits Events v2 thin payloads; use Stripe's V2 parser so
    // signature verification and the related-object reference are handled correctly.
    event = stripe.parseThinEvent((req as any).rawBody, signature || "", secret)
  } catch (error: any) {
    console.warn("[affiliate payouts] webhook signature rejected:", error?.message)
    return res.status(400).send("Invalid Stripe signature")
  }

  const eventId = String(event?.id || "")
  const eventType = String(event?.type || "")
  if (!eventId || !eventType) return res.status(400).send("Invalid Stripe event")
  const alreadyProcessed = await StripePayoutEvent.findOne({ stripeEventId: eventId }).select({ _id: 1 }).lean()
  if (alreadyProcessed) return res.json({ received: true, duplicate: true })

  let result: { withdrawalId: any; processingStatus: "processed" | "unmatched" | "ignored" } = { withdrawalId: null, processingStatus: "ignored" }
  const relatedObjectId = String(event?.related_object?.id || event?.data?.object?.id || "")
  try {
    if (eventType === "v2.core.account.updated" && relatedObjectId) {
      await handleAccountUpdated(relatedObjectId)
      result = { withdrawalId: null, processingStatus: "processed" }
    } else if (eventType.startsWith("v2.money_management.payout_intent.") || eventType.startsWith("v2.money_management.outbound_payment.")) {
      result = await handlePayoutEvent(eventType, relatedObjectId, event?.data?.object || event)
    }
    try {
      await StripePayoutEvent.create({ stripeEventId: eventId, eventType, stripeObjectId: relatedObjectId || null, processingStatus: result.processingStatus, withdrawalId: result.withdrawalId || null })
    } catch (error: any) {
      if (error?.code !== 11000) throw error
    }
    return res.json({ received: true })
  } catch (error) {
    console.error("[affiliate payouts] webhook processing failed:", eventType, error)
    return res.status(500).send("Webhook processing failed")
  }
}

export async function adminRetryAffiliateWithdrawalNotificationById(req: Request, res: Response) {
  return retryAffiliateWithdrawalNotification(req, res)
}
