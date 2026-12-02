import { randomBytes } from "node:crypto"
import { Request, Response } from "express"
import { User } from "../models/user.js"
import { AffiliateAttribution } from "../models/affiliateAttribution.js"
import { AffiliatePayment } from "../models/affiliatePayment.js"
import { AffiliateSupportCode } from "../models/affiliateSupportCode.js"
import { ensureAffiliateReferralCode } from "../services/affiliateCode.js"
import { ensureAffiliateSupportCode, normalizeAffiliateSupportCode } from "../services/affiliateSupportCodes.js"
import { affiliateAccessQuery, isAffiliateAccessEnabled } from "../services/affiliateAccess.js"
import { AFFILIATE_MINIMUM_PAYOUT_CENTS, backfillAffiliatePaymentCommissions, calculateAffiliateCommissionCents, getAffiliateCommissionRateBps } from "../services/affiliateCommission.js"
import { sendPushOnce } from "../services/webPush.js"
import {
  AFFILIATE_ATTRIBUTION_TTL_MS,
  AFFILIATE_COOKIE_DOMAIN,
  AFFILIATE_COOKIE_NAME,
  AFFILIATE_COOKIE_PATH,
  AFFILIATE_LEGACY_COOKIE_PATH,
  hashAffiliateToken,
  signAffiliateToken,
  verifyAffiliateToken,
} from "../services/affiliateAttribution.js"

function trustedFrontendOrigin(origin: string | undefined): boolean {
  if (!origin) return false
  let parsed: URL
  try { parsed = new URL(origin) } catch { return false }

  const configured = [
    process.env.FRONT_BASE_URL,
    ...(process.env.CORS_ORIGIN || "").split(","),
  ].map((value) => {
    try { return new URL(String(value || "").trim()).origin } catch { return null }
  }).filter(Boolean)

  if (configured.includes(parsed.origin)) return true
  return process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(parsed.hostname)
}

function readCookie(req: Request, name: string): string | undefined {
  const prefix = `${name}=`
  const entry = String(req.headers.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix))
  if (!entry) return undefined
  const value = entry.slice(prefix.length)
  try { return decodeURIComponent(value) } catch { return value }
}

function clearAffiliateCookies(res: Response) {
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
  }
  for (const path of new Set([AFFILIATE_COOKIE_PATH, AFFILIATE_LEGACY_COOKIE_PATH])) {
    res.clearCookie(AFFILIATE_COOKIE_NAME, { ...options, path })
    if (AFFILIATE_COOKIE_DOMAIN) {
      res.clearCookie(AFFILIATE_COOKIE_NAME, { ...options, path, domain: AFFILIATE_COOKIE_DOMAIN })
    }
  }
}

function maskEmail(email: string | undefined): string {
  if (!email) return ""
  const [local, domain] = email.split("@")
  if (!domain) return ""
  const visible = local.slice(0, 1)
  return `${visible}${"•".repeat(Math.min(5, Math.max(2, local.length - 1)))}@${domain}`
}

export async function getAffiliateLink(req: Request, res: Response) {
  const userId = (req as any).user?._id
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  try {
    const user = await User.findById(userId).select({ affiliateEnabled: 1, affiliateAccessSetByAdmin: 1 }).lean() as any
    if (!isAffiliateAccessEnabled(user)) return res.status(403).json({ error: "affiliate_program_disabled" })
    const code = await ensureAffiliateReferralCode(userId)
    return res.json({ link: buildAffiliateLink(code) })
  } catch (error) {
    if (error instanceof Error && error.message === "user_not_found") return res.status(404).json({ error: "user_not_found" })
    console.error("[affiliate] could not create referral link:", error)
    return res.status(500).json({ error: "server_error" })
  }
}

export async function getAffiliateCodes(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const user = await User.findById(userId).select({ affiliateEnabled: 1, affiliateAccessSetByAdmin: 1 }).lean() as any
  if (!user) return res.status(404).json({ error: "user_not_found" })
  if (!isAffiliateAccessEnabled(user)) return res.json({ enabled: false, codes: [] })

  try {
    await ensureAffiliateSupportCode(userId)
    const codes = await AffiliateSupportCode.find({ ownerUserId: userId, active: true })
      .sort({ createdAt: 1 }).select({ code: 1, label: 1, createdAt: 1 }).lean() as any[]
    return res.json({ enabled: true, codes: codes.map(code => ({ code: code.code, label: code.label || "", createdAt: code.createdAt })) })
  } catch (error) {
    console.error("[affiliate] could not list supporter codes:", error)
    return res.status(500).json({ error: "failed_to_load_affiliate_codes" })
  }
}

/** Each referred account with a confirmed payment in the trailing 30-day cycle
 * counts once. A renewal extends that account's cycle; cancellation does not
 * erase a payment already made. */
export async function getAffiliateTierStats(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  try {
    const owner = await User.findById(userId).select({ affiliateEnabled: 1, affiliateAccessSetByAdmin: 1 }).lean() as any
    if (!owner) return res.status(404).json({ error: "user_not_found" })
    if (!isAffiliateAccessEnabled(owner)) return res.status(403).json({ error: "affiliate_program_disabled" })

    const now = Date.now()
    const cycleDays = 30
    const cycleStart = new Date(now - cycleDays * 24 * 60 * 60 * 1000)
    const expiringBefore = new Date(now - (cycleDays - 7) * 24 * 60 * 60 * 1000)
    const [cyclePayers, lifetimePayers, codeAssignments] = await Promise.all([
      AffiliatePayment.aggregate([
        { $match: { referrerUserId: userId, amountPaidCents: { $gt: 0 }, paidAt: { $gte: cycleStart } } },
        { $group: { _id: "$referredUserId", lastPaidAt: { $max: "$paidAt" } } },
      ]),
      AffiliatePayment.aggregate([
        { $match: { referrerUserId: userId, amountPaidCents: { $gt: 0 } } },
        { $group: { _id: "$referredUserId" } },
      ]),
      AffiliateAttribution.find({
        referrerUserId: userId,
        referredUserId: { $exists: true },
        source: "code",
        status: "active",
      }).select({ referredUserId: 1, claimedAt: 1, clickedAt: 1, referralCode: 1 }).lean().exec(),
    ])
    const expiringInSevenDays = cyclePayers.filter((payment: any) =>
      new Date(payment.lastPaidAt).getTime() <= expiringBefore.getTime(),
    ).length

    // Supporter-code users are visible as pending until they make their first
    // confirmed payment attributed to this creator. A payment made before they
    // selected this creator (or paid to a previous creator) does not qualify.
    const codeReferredIds = [...new Set(codeAssignments.map((assignment) => String(assignment.referredUserId)))]
    const codePayments = codeReferredIds.length
      ? await AffiliatePayment.aggregate([
        { $match: { referrerUserId: userId, referredUserId: { $in: codeReferredIds }, amountPaidCents: { $gt: 0 } } },
        { $group: { _id: "$referredUserId", lastPaidAt: { $max: "$paidAt" } } },
      ])
      : []
    const codePaymentByUser = new Map<string, number>(codePayments.map((payment: any) => [String(payment._id), new Date(payment.lastPaidAt).getTime()]))
    const pendingCodeAssignments = codeAssignments
      .filter((assignment) => {
        const attributedAt = new Date(assignment.claimedAt || assignment.clickedAt).getTime()
        return (codePaymentByUser.get(String(assignment.referredUserId)) || 0) < attributedAt
      })
      .sort((a, b) => new Date(b.claimedAt || b.clickedAt).getTime() - new Date(a.claimedAt || a.clickedAt).getTime())
    const recentPendingCodeAssignments = pendingCodeAssignments.slice(0, 10)
    const pendingUsers = recentPendingCodeAssignments.length
      ? await User.find({ _id: { $in: recentPendingCodeAssignments.map((assignment) => String(assignment.referredUserId)) } })
        .select({ name: 1, firstName: 1, lastName: 1, email: 1 }).lean() as any[]
      : []
    const pendingUsersById = new Map(pendingUsers.map((user: any) => [String(user._id), user]))

    return res.json({
      activePaidAffiliates: cyclePayers.length,
      paidAffiliateCount: lifetimePayers.length,
      expiringInSevenDays,
      cycleDays,
      pendingCodeSupporterCount: pendingCodeAssignments.length,
      pendingCodeSupporters: recentPendingCodeAssignments.map((assignment) => {
        const referred = pendingUsersById.get(String(assignment.referredUserId)) as any
        return {
          id: String(assignment.referredUserId),
          name: referred
            ? referred.name || [referred.firstName, referred.lastName].filter(Boolean).join(" ").trim() || "Creator"
            : "Account unavailable",
          email: maskEmail(referred?.email),
          code: assignment.referralCode,
          attributedAt: assignment.claimedAt || assignment.clickedAt,
        }
      }),
    })
  } catch (error) {
    console.error("[affiliate] could not calculate tier progress:", error)
    return res.status(500).json({ error: "failed_to_load_affiliate_tiers" })
  }
}

type AffiliateReferralStatus = "Active" | "Pending" | "Cancelled"

/**
 * Returns the current referral roster and an append-only activity view for one
 * affiliate. Attribution is mutable when a creator changes their support code,
 * while AffiliatePayment is immutable and records who earned each paid cycle.
 * Keeping those sources separate lets an old creator remain Active for their
 * paid 30-day cycle while the newly selected creator appears Pending.
 */
export async function listAffiliateReferrals(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1)
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || "10"), 10) || 10))
  const requestedStatus = String(req.query.status || "All")
  const validStatuses = ["All", "Active", "Pending", "Cancelled"] as const
  const status = validStatuses.includes(requestedStatus as any) ? requestedStatus as typeof validStatuses[number] : "All"

  try {
    const owner = await User.findById(userId).select({ affiliateEnabled: 1, affiliateAccessSetByAdmin: 1, affiliateCommissionRateBps: 1 }).lean() as any
    if (!owner) return res.status(404).json({ error: "user_not_found" })
    if (!isAffiliateAccessEnabled(owner)) return res.status(403).json({ error: "affiliate_program_disabled" })

    const [attributions, paymentSummaries, recentPayments] = await Promise.all([
      AffiliateAttribution.find({
        referredUserId: { $type: "string" },
        $or: [
          { referrerUserId: userId },
          { history: { $elemMatch: { $or: [{ fromReferrerUserId: userId }, { toReferrerUserId: userId }] } } },
        ],
      }).select({ referrerUserId: 1, referralCode: 1, referredUserId: 1, claimedAt: 1, clickedAt: 1, source: 1, status: 1, history: 1 }).lean().exec(),
      AffiliatePayment.aggregate([
        { $match: { referrerUserId: userId, amountPaidCents: { $gt: 0 } } },
        { $sort: { paidAt: -1, _id: -1 } },
        { $group: {
          _id: "$referredUserId",
          latestPayment: { $first: "$$ROOT" },
          firstPaidAt: { $min: "$paidAt" },
          paymentCount: { $sum: 1 },
          totalCommissionCents: { $sum: { $ifNull: ["$commissionAmountCents", 0] } },
        } },
      ]),
      AffiliatePayment.find({ referrerUserId: userId, amountPaidCents: { $gt: 0 } })
        .sort({ paidAt: -1, _id: -1 }).limit(50)
        .select({ referredUserId: 1, amountPaidCents: 1, commissionAmountCents: 1, currency: 1, paidAt: 1, referralCode: 1 }).lean().exec(),
    ])

    const attributionByReferredId = new Map<string, any>()
    const referredIds = new Set<string>()
    for (const attribution of attributions) {
      const referredId = String(attribution.referredUserId || "")
      if (!referredId) continue
      referredIds.add(referredId)
      attributionByReferredId.set(referredId, attribution)
    }
    const paymentByReferredId = new Map<string, any>()
    for (const summary of paymentSummaries) {
      const referredId = String(summary._id)
      referredIds.add(referredId)
      paymentByReferredId.set(referredId, summary)
    }

    const referredUsers = referredIds.size
      ? await User.find({ _id: { $in: [...referredIds] } })
        .select({ name: 1, firstName: 1, lastName: 1, email: 1, plan: 1, stripe: 1 }).lean() as any[]
      : []
    const usersById = new Map(referredUsers.map((referred: any) => [String(referred._id), referred]))

    const now = Date.now()
    const activeCycleMs = 30 * 24 * 60 * 60 * 1000
    const referrals = [...referredIds].map((referredUserId) => {
      const attribution = attributionByReferredId.get(referredUserId)
      const paymentSummary = paymentByReferredId.get(referredUserId)
      const referred = usersById.get(referredUserId) as any
      const history = Array.isArray(attribution?.history) ? attribution.history : []
      const assignmentsForOwner = history
        .filter((event: any) => String(event.toReferrerUserId || "") === userId && event.toReferralCode)
        .sort((a: any, b: any) => new Date(a.at).getTime() - new Date(b.at).getTime())
      const latestAssignment = assignmentsForOwner.at(-1)
      const firstAssignment = assignmentsForOwner[0]
      const currentlyAssigned = attribution?.status === "active" && String(attribution.referrerUserId) === userId
      const assignedAt = latestAssignment?.at || (currentlyAssigned ? attribution?.claimedAt || attribution?.clickedAt : null)
      const lastPaidAt = paymentSummary?.latestPayment?.paidAt ? new Date(paymentSummary.latestPayment.paidAt) : null
      const paidInCurrentRelationship = !!lastPaidAt && (!assignedAt || lastPaidAt.getTime() >= new Date(assignedAt).getTime())
      const paymentAgeMs = lastPaidAt ? now - lastPaidAt.getTime() : null
      const paidInCycle = paymentAgeMs != null && paymentAgeMs >= 0 && paymentAgeMs <= activeCycleMs
      const subscriptionCancelled = referred?.stripe?.status === "canceled" || referred?.stripe?.cancelAtPeriodEnd === true
      const explicitlyCancelledForOwner = attribution?.status === "cancelled"
        && String(attribution.referrerUserId) === userId
      let referralStatus: AffiliateReferralStatus
      if (subscriptionCancelled || explicitlyCancelledForOwner) referralStatus = "Cancelled"
      else if (paidInCycle && (!currentlyAssigned || paidInCurrentRelationship)) referralStatus = "Active"
      else if (currentlyAssigned && (!paidInCurrentRelationship || !paidInCycle)) referralStatus = "Pending"
      else referralStatus = "Cancelled"

      const name = referred
        ? referred.name || [referred.firstName, referred.lastName].filter(Boolean).join(" ").trim() || "Creator"
        : "Account unavailable"
      const latestPayment = paymentSummary?.latestPayment
      const commissionRateBps = getAffiliateCommissionRateBps(owner)
      const lastCommissionCents = latestPayment
        ? latestPayment.commissionAmountCents ?? calculateAffiliateCommissionCents(Number(latestPayment.amountPaidCents || 0), commissionRateBps)
        : 0
      const joinedAt = firstAssignment?.at || attribution?.claimedAt || attribution?.clickedAt || paymentSummary?.firstPaidAt || null
      return {
        id: referredUserId,
        name,
        email: maskEmail(referred?.email),
        joinedAt,
        status: referralStatus,
        plan: referred?.plan ? String(referred.plan).replace(/^./, (char: string) => char.toUpperCase()) : "Free",
        source: firstAssignment?.action === "linked" ? "link" : attribution?.source || "link",
        lastPaymentAt: lastPaidAt,
        lastPaymentCents: Number(latestPayment?.amountPaidCents || 0),
        lastCommissionCents,
        currency: String(latestPayment?.currency || "usd"),
        paymentCount: Number(paymentSummary?.paymentCount || 0),
        totalCommissionCents: Number(paymentSummary?.totalCommissionCents || 0),
      }
    }).sort((a, b) => new Date(b.joinedAt || 0).getTime() - new Date(a.joinedAt || 0).getTime())

    const counts = {
      All: referrals.length,
      Active: referrals.filter((referral) => referral.status === "Active").length,
      Pending: referrals.filter((referral) => referral.status === "Pending").length,
      Cancelled: referrals.filter((referral) => referral.status === "Cancelled").length,
    }
    const filteredReferrals = status === "All" ? referrals : referrals.filter((referral) => referral.status === status)
    const total = filteredReferrals.length
    const pageItems = filteredReferrals.slice((page - 1) * limit, page * limit)

    const nameById = new Map(referrals.map((referral) => [referral.id, referral]))
    const activity: any[] = []
    for (const attribution of attributions) {
      const referredUserId = String(attribution.referredUserId || "")
      const referral = nameById.get(referredUserId)
      if (!referral) continue
      const history = Array.isArray(attribution.history) ? attribution.history : []
      history.forEach((event: any, index: number) => {
        const fromOwner = String(event.fromReferrerUserId || "") === userId
        const toOwner = String(event.toReferrerUserId || "") === userId
        if (!fromOwner && !toOwner) return
        let action = "support_changed"
        let title = "Changed creator support"
        if (event.action === "cancelled" && fromOwner) {
          action = "cancelled"
          title = "Cancelled creator support"
        } else if (toOwner && fromOwner) {
          action = "code_updated"
          title = "Updated supporter code"
        } else if (toOwner && event.action === "linked") {
          action = "joined"
          title = "Joined through your referral link"
        } else if (toOwner && event.action === "code_assigned") {
          action = "joined"
          title = "Selected your supporter code"
        } else if (toOwner && event.action === "admin_assigned") {
          action = "joined"
          title = "Added as your referral"
        } else if (toOwner) {
          action = "returned"
          title = "Switched support to you"
        } else if (fromOwner && event.toReferrerUserId) {
          action = "support_changed"
          title = "Switched to another creator"
        }
        activity.push({
          id: `attribution-${String(attribution._id)}-${index}`,
          referredUserId,
          name: referral.name,
          email: referral.email,
          action,
          title,
          at: event.at,
          code: toOwner ? event.toReferralCode || null : event.fromReferralCode || null,
        })
      })
    }
    for (const payment of recentPayments) {
      const referredUserId = String(payment.referredUserId)
      const referral = nameById.get(referredUserId)
      if (!referral) continue
      const commissionRateBps = getAffiliateCommissionRateBps(owner)
      const commissionAmountCents = payment.commissionAmountCents ?? calculateAffiliateCommissionCents(Number(payment.amountPaidCents || 0), commissionRateBps)
      activity.push({
        id: `payment-${String(payment._id)}`,
        referredUserId,
        name: referral.name,
        email: referral.email,
        action: "payment_confirmed",
        title: "Payment confirmed",
        at: payment.paidAt,
        amountPaidCents: Number(payment.amountPaidCents || 0),
        commissionAmountCents,
        currency: String(payment.currency || "usd"),
      })
    }
    activity.sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime())

    return res.json({
      referrals: pageItems,
      activity: activity.slice(0, 30),
      counts,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    })
  } catch (error) {
    console.error("[affiliate] could not list referrals:", error)
    return res.status(500).json({ error: "failed_to_list_affiliate_referrals" })
  }
}

async function findActiveSupportCode(rawCode: unknown) {
  const code = normalizeAffiliateSupportCode(rawCode)
  if (!code) return null
  const codeDoc = await AffiliateSupportCode.findOne({ code, active: true }).lean() as any
  if (!codeDoc) return null
  const owner = await User.findOne({ _id: codeDoc.ownerUserId, ...affiliateAccessQuery })
    .select({ _id: 1, name: 1, firstName: 1, lastName: 1, email: 1 }).lean() as any
  return owner ? { codeDoc, owner } : null
}

async function storeSupportCodeAttribution(input: {
  referredUserId: string
  referrerUserId: string
  code: string
  actorUserId: string
}) {
  const now = new Date()
  const current = await AffiliateAttribution.findOne({ referredUserId: input.referredUserId }).lean() as any
  const keepsSameCreator = current?.status === "active" && String(current.referrerUserId) === input.referrerUserId
  if (current?.status === "active" && String(current.referrerUserId) === input.referrerUserId && current.referralCode === input.code) {
    return { changed: false }
  }

  const tokenId = randomBytes(32).toString("base64url")
  const historyEvent = {
    action: "code_assigned",
    fromReferrerUserId: current ? String(current.referrerUserId) : null,
    fromReferralCode: current ? String(current.referralCode) : null,
    toReferrerUserId: input.referrerUserId,
    toReferralCode: input.code,
    performedByUserId: input.actorUserId,
    at: now,
  }

  if (current) {
    const result = await AffiliateAttribution.updateOne(
      { _id: current._id },
      {
        $set: {
          referrerUserId: input.referrerUserId,
          referralCode: input.code,
          tokenHash: hashAffiliateToken(tokenId),
          clickedAt: now,
          // Changing between aliases owned by the same creator must not restart
          // the referral's qualification cycle.
          claimedAt: keepsSameCreator ? current.claimedAt || current.clickedAt : now,
          source: "code",
          status: "active",
        },
        $unset: { expiresAt: 1, cancelledAt: 1, cancelledByUserId: 1 },
        $push: { history: historyEvent },
      },
    )
    if (result.modifiedCount === 0) throw new Error("referral_changed_concurrently")
  } else {
    await AffiliateAttribution.create({
      referrerUserId: input.referrerUserId,
      referralCode: input.code,
      tokenHash: hashAffiliateToken(tokenId),
      clickedAt: now,
      referredUserId: input.referredUserId,
      claimedAt: now,
      source: "code",
      status: "active",
      history: [historyEvent],
    })
  }

  return {
    changed: true,
    notifyReferrer: !keepsSameCreator,
  }
}

export async function getAffiliateSupport(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  try {
    const [attribution, lastPayment] = await Promise.all([
      AffiliateAttribution.findOne({ referredUserId: userId }).lean() as any,
      AffiliatePayment.findOne({ referredUserId: userId }).sort({ paidAt: -1 }).select({ paidAt: 1 }).lean() as any,
    ])
    const activeAttribution = attribution?.status === "active" ? attribution : null
    const owner = activeAttribution
      ? await User.findById(activeAttribution.referrerUserId).select({ name: 1, firstName: 1, lastName: 1, email: 1 }).lean() as any
      : null
    return res.json({
      canChange: true,
      pendingSince: activeAttribution?.claimedAt || activeAttribution?.clickedAt || null,
      lastPaymentAt: lastPayment?.paidAt || null,
      current: activeAttribution ? {
        referrerUserId: String(activeAttribution.referrerUserId),
        name: owner ? owner.name || [owner.firstName, owner.lastName].filter(Boolean).join(" ").trim() || owner.email : "Creator unavailable",
        code: activeAttribution.referralCode,
        source: activeAttribution.source || "link",
        status: "active",
      } : null,
    })
  } catch (error) {
    console.error("[affiliate] could not load supported creator:", error)
    return res.status(503).json({ error: "could_not_verify_payment_history" })
  }
}

export async function applyAffiliateSupportCode(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })
  const normalizedCode = normalizeAffiliateSupportCode(req.body?.code)
  if (!normalizedCode) return res.status(400).json({ error: "code_required" })

  try {
    // Reject every code belonging to the signed-in account, including the
    // primary referral-link code and inactive/older supporter-code aliases.
    const [account, ownSupportCode] = await Promise.all([
      User.findById(userId).select({ affiliateReferralCode: 1 }).lean() as any,
      AffiliateSupportCode.findOne({ ownerUserId: userId, code: normalizedCode }).select({ _id: 1 }).lean(),
    ])
    if (
      (account?.affiliateReferralCode && normalizeAffiliateSupportCode(account.affiliateReferralCode) === normalizedCode)
      || ownSupportCode
    ) return res.status(400).json({ error: "self_referral_not_allowed" })

    const resolved = await findActiveSupportCode(normalizedCode)
    if (!resolved) return res.status(404).json({ error: "support_code_not_found" })
    const referrerUserId = String(resolved.owner._id)
    if (referrerUserId === userId) return res.status(400).json({ error: "self_referral_not_allowed" })

    const result = await storeSupportCodeAttribution({
      referredUserId: userId,
      referrerUserId,
      code: resolved.codeDoc.code,
      actorUserId: userId,
    })
    if (result.changed && result.notifyReferrer) {
      void sendPushOnce(
        referrerUserId,
        `affiliate:code-used:${userId}`,
        "affiliate",
        {
          title: "Someone used your creator code",
          body: "A creator selected your code. They’ll appear in your Affiliate dashboard until their first confirmed payment.",
          url: "/profile-influencer?section=affiliate",
        },
      ).catch(error => console.warn("[affiliate] supporter-code push failed:", error?.message || error))
    }
    return res.json({ ok: true, changed: result.changed })
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ error: "referral_attribution_conflict" })
    if (error?.message === "referral_changed_concurrently") return res.status(409).json({ error: error.message })
    console.error("[affiliate] could not apply support code:", error)
    return res.status(500).json({ error: "failed_to_apply_support_code" })
  }
}

export async function trackAffiliateSupportCode(req: Request, res: Response) {
  if (!trustedFrontendOrigin(req.get("origin"))) return res.status(403).json({ error: "untrusted_origin" })
  const normalizedCode = normalizeAffiliateSupportCode(req.body?.code)
  if (!normalizedCode) return res.status(400).json({ error: "code_required" })

  const resolved = await findActiveSupportCode(normalizedCode)
  if (!resolved) return res.status(404).json({ error: "support_code_not_found" })
  try {
    const tokenId = randomBytes(32).toString("base64url")
    const now = new Date()
    await AffiliateAttribution.create({
      referrerUserId: String(resolved.owner._id),
      referralCode: resolved.codeDoc.code,
      tokenHash: hashAffiliateToken(tokenId),
      clickedAt: now,
      expiresAt: new Date(now.getTime() + AFFILIATE_ATTRIBUTION_TTL_MS),
      source: "code",
    })
    clearAffiliateCookies(res)
    res.cookie(AFFILIATE_COOKIE_NAME, signAffiliateToken(tokenId), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: AFFILIATE_COOKIE_PATH,
      domain: AFFILIATE_COOKIE_DOMAIN,
      maxAge: AFFILIATE_ATTRIBUTION_TTL_MS,
    })
    return res.status(204).end()
  } catch (error) {
    console.error("[affiliate] support code tracking failed:", error)
    return res.status(500).json({ error: "affiliate_tracking_failed" })
  }
}

export async function listAffiliatePayments(req: Request, res: Response) {
  const userId = String((req as any).user?._id || "")
  if (!userId) return res.status(401).json({ error: "unauthorized" })

  const page = Math.max(1, Number.parseInt(String(req.query.page || "1"), 10) || 1)
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || "10"), 10) || 10))

  try {
    const filter = { referrerUserId: userId }
    await backfillAffiliatePaymentCommissions(userId)
    const [payments, total, commissionTotalsByCurrency, creator] = await Promise.all([
      AffiliatePayment.find(filter).sort({ paidAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean() as any,
      AffiliatePayment.countDocuments(filter),
      AffiliatePayment.aggregate([
        { $match: filter },
        { $group: { _id: "$currency", amountCents: { $sum: { $ifNull: ["$commissionAmountCents", 0] } } } },
        { $sort: { _id: 1 } },
      ]),
      User.findById(userId).select({ affiliateCommissionRateBps: 1 }).lean() as any,
    ])
    const referredIds = [...new Set(payments.map((payment: any) => String(payment.referredUserId)))]
    const users = referredIds.length
      ? await User.find({ _id: { $in: referredIds } }).select({ name: 1, firstName: 1, lastName: 1, email: 1 }).lean() as any[]
      : []
    const usersById = new Map(users.map((user: any) => [String(user._id), user]))

    const currentCommissionRateBps = getAffiliateCommissionRateBps(creator)
    return res.json({
      data: payments.map((payment: any) => {
        const referred = usersById.get(String(payment.referredUserId)) as any
        const commissionRateBps = payment.commissionRateBps ?? currentCommissionRateBps
        return {
          id: String(payment._id),
          referredUserId: String(payment.referredUserId),
          referredName: referred
            ? referred.name || [referred.firstName, referred.lastName].filter(Boolean).join(" ").trim() || referred.email
            : "Account unavailable",
          referredEmail: maskEmail(referred?.email),
          stripeInvoiceId: payment.stripeInvoiceId,
          referralCode: payment.referralCode || null,
          amountPaidCents: payment.amountPaidCents,
          currency: payment.currency,
          paidAt: payment.paidAt,
          billingReason: payment.billingReason || null,
          commissionRateBps,
          commissionAmountCents: payment.commissionAmountCents ?? calculateAffiliateCommissionCents(payment.amountPaidCents, commissionRateBps),
        }
      }),
      commissionRateBps: currentCommissionRateBps,
      minimumPayoutCents: AFFILIATE_MINIMUM_PAYOUT_CENTS,
      commissionTotalsByCurrency: commissionTotalsByCurrency.map((item: any) => ({ currency: item._id, amountCents: item.amountCents })),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    })
  } catch (error) {
    console.error("[affiliate] could not list confirmed payments:", error)
    return res.status(500).json({ error: "failed_to_list_affiliate_payments" })
  }
}

function buildAffiliateLink(code: string): string {
  const frontendBase = String(process.env.FRONT_BASE_URL || "http://localhost:5180").trim().replace(/\/+$/, "")
  const link = new URL(frontendBase)
  link.searchParams.set("ref", code)
  return link.toString()
}

export async function trackAffiliateClick(req: Request, res: Response) {
  if (!trustedFrontendOrigin(req.get("origin"))) {
    return res.status(403).json({ error: "untrusted_origin" })
  }

  const code = typeof req.body?.code === "string" ? req.body.code.trim() : ""
  const refreshExisting = req.body?.refreshExisting === true
  if (!/^[a-f0-9]{24}$/.test(code)) {
    return res.status(204).end()
  }

  try {
    // First-touch attribution: keep the first valid click until signup or expiry.
    const existingTokenId = verifyAffiliateToken(readCookie(req, AFFILIATE_COOKIE_NAME))
    if (existingTokenId) {
      const existingClick = await AffiliateAttribution.findOne({
        tokenHash: hashAffiliateToken(existingTokenId),
        referredUserId: { $exists: false },
        expiresAt: { $gt: new Date() },
      }).select({ _id: 1, expiresAt: 1 }).lean() as any
      if (existingClick) {
        clearAffiliateCookies(res)
        const remainingTtl = Math.max(1, new Date(existingClick.expiresAt).getTime() - Date.now())
        res.cookie(AFFILIATE_COOKIE_NAME, signAffiliateToken(existingTokenId), {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: AFFILIATE_COOKIE_PATH,
          domain: AFFILIATE_COOKIE_DOMAIN,
          maxAge: remainingTtl,
        })
        return res.status(204).end()
      }
    }

    // Pre-signup refresh only migrates a still-valid cookie; it must not start
    // a new attribution window for an old sessionStorage value.
    if (refreshExisting) return res.status(204).end()

    const referrer = await User.findOne({ affiliateReferralCode: code, ...affiliateAccessQuery }).select({ _id: 1 }).lean() as any
    if (!referrer) return res.status(204).end()

    const tokenId = randomBytes(32).toString("base64url")
    const now = new Date()
    await AffiliateAttribution.create({
      referrerUserId: String(referrer._id),
      referralCode: code,
      tokenHash: hashAffiliateToken(tokenId),
      clickedAt: now,
      expiresAt: new Date(now.getTime() + AFFILIATE_ATTRIBUTION_TTL_MS),
    })

    // Remove host-only cookies from the old API-only flow and prior root-domain
    // cookies before issuing the current shared-domain attribution cookie.
    clearAffiliateCookies(res)
    res.cookie(AFFILIATE_COOKIE_NAME, signAffiliateToken(tokenId), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: AFFILIATE_COOKIE_PATH,
      domain: AFFILIATE_COOKIE_DOMAIN,
      maxAge: AFFILIATE_ATTRIBUTION_TTL_MS,
    })
    return res.status(204).end()
  } catch (error) {
    console.error("[affiliate] click tracking failed:", error)
    return res.status(500).json({ error: "affiliate_tracking_failed" })
  }
}
