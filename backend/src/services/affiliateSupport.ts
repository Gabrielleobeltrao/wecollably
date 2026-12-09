import { AffiliateAttribution } from "../models/affiliateAttribution.js"
import { AffiliateSupportCode } from "../models/affiliateSupportCode.js"
import { User } from "../models/user.js"
import { affiliateAccessQuery } from "./affiliateAccess.js"
import { hashAffiliateToken } from "./affiliateAttribution.js"
import { normalizeAffiliateSupportCode } from "./affiliateSupportCodes.js"
import { sendPushOnce } from "./webPush.js"

export async function resolveActiveAffiliateSupportCode(rawCode: unknown) {
  const code = normalizeAffiliateSupportCode(rawCode)
  if (!code) return null
  const codeDoc = await AffiliateSupportCode.findOne({ code, active: true }).lean() as any
  if (!codeDoc) return null
  const owner = await User.findOne({ _id: codeDoc.ownerUserId, ...affiliateAccessQuery })
    .select({ _id: 1, name: 1, firstName: 1, lastName: 1 }).lean() as any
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
    return { changed: false, notifyReferrer: false }
  }

  const tokenHash = hashAffiliateToken(randomBytes(32).toString("base64url"))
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
          tokenHash,
          clickedAt: now,
          // Switching between aliases owned by the same creator must not restart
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
      tokenHash,
      clickedAt: now,
      referredUserId: input.referredUserId,
      claimedAt: now,
      source: "code",
      status: "active",
      history: [historyEvent],
    })
  }

  return { changed: true, notifyReferrer: !keepsSameCreator }
}

/** Apply the same validated attribution update used by the Affiliate settings API. */
export async function applyAffiliateSupportCodeForUser(input: {
  referredUserId: string
  rawCode: unknown
  actorUserId?: string
}) {
  const userId = String(input.referredUserId || "")
  const code = normalizeAffiliateSupportCode(input.rawCode)
  if (!userId || !code) throw new Error("code_required")

  const [account, ownSupportCode] = await Promise.all([
    User.findById(userId).select({ affiliateReferralCode: 1 }).lean() as any,
    AffiliateSupportCode.findOne({ ownerUserId: userId, code }).select({ _id: 1 }).lean(),
  ])
  if (!account) throw new Error("user_not_found")
  if ((account.affiliateReferralCode && normalizeAffiliateSupportCode(account.affiliateReferralCode) === code) || ownSupportCode) {
    throw new Error("self_referral_not_allowed")
  }

  const resolved = await resolveActiveAffiliateSupportCode(code)
  if (!resolved) throw new Error("support_code_not_found")
  const referrerUserId = String(resolved.owner._id)
  if (referrerUserId === userId) throw new Error("self_referral_not_allowed")

  const result = await storeSupportCodeAttribution({
    referredUserId: userId,
    referrerUserId,
    code: String(resolved.codeDoc.code),
    actorUserId: String(input.actorUserId || userId),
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
  return {
    ...result,
    code: String(resolved.codeDoc.code),
    ownerName: String(resolved.owner.name || [resolved.owner.firstName, resolved.owner.lastName].filter(Boolean).join(" ").trim() || "Creator"),
  }
}
import { randomBytes } from "node:crypto"
