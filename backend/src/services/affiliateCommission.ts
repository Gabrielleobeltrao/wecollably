import { AffiliatePayment } from "../models/affiliatePayment.js"
import { User } from "../models/user.js"

// Stored as basis points so the value is explicit and can be changed centrally.
export const AFFILIATE_COMMISSION_RATE_BPS = 2_000 // 20% default
export const AFFILIATE_MINIMUM_PAYOUT_CENTS = 2_500 // US$25 minimum

export function getAffiliateCommissionRateBps(user: any): number {
  if (user?.affiliateCommissionRateBps == null) return AFFILIATE_COMMISSION_RATE_BPS
  const rate = Number(user?.affiliateCommissionRateBps)
  return Number.isInteger(rate) && rate >= 0 && rate <= 10_000
    ? rate
    : AFFILIATE_COMMISSION_RATE_BPS
}

export function calculateAffiliateCommissionCents(
  amountPaidCents: number,
  rateBps = AFFILIATE_COMMISSION_RATE_BPS,
): number {
  const amount = Math.max(0, Math.trunc(Number(amountPaidCents) || 0))
  const rate = Math.max(0, Math.min(10_000, Math.trunc(Number(rateBps) || 0)))
  return Math.floor((amount * rate + 5_000) / 10_000)
}

/** Fill paid invoice records that predate commission snapshots, using the
 * creator's current saved rate (or the 20% default for legacy accounts). */
export async function backfillAffiliatePaymentCommissions(referrerUserId?: string): Promise<void> {
  const filter: Record<string, unknown> = {
    amountPaidCents: { $gt: 0 },
    $or: [{ commissionRateBps: null }, { commissionAmountCents: null }],
  }
  if (referrerUserId) filter.referrerUserId = referrerUserId

  const missing = await AffiliatePayment.find(filter)
    .select({ _id: 1, referrerUserId: 1, amountPaidCents: 1, commissionRateBps: 1, commissionAmountCents: 1 })
    .lean() as any[]
  if (!missing.length) return

  const creatorIds = [...new Set(missing.map(payment => String(payment.referrerUserId)))]
  const creators = await User.find({ _id: { $in: creatorIds } })
    .select({ _id: 1, affiliateCommissionRateBps: 1 }).lean() as any[]
  const rateByCreator = new Map(creators.map(creator => [String(creator._id), getAffiliateCommissionRateBps(creator)]))
  const operations = missing.map(payment => {
    const rateBps = payment.commissionRateBps ?? rateByCreator.get(String(payment.referrerUserId)) ?? AFFILIATE_COMMISSION_RATE_BPS
    const fields: Record<string, number> = {}
    if (payment.commissionRateBps == null) fields.commissionRateBps = rateBps
    if (payment.commissionAmountCents == null) {
      fields.commissionAmountCents = calculateAffiliateCommissionCents(payment.amountPaidCents, rateBps)
    }
    return {
      updateOne: {
        filter: { _id: payment._id, $or: [{ commissionRateBps: null }, { commissionAmountCents: null }] },
        update: { $set: fields },
      },
    }
  })
  await AffiliatePayment.bulkWrite(operations as any)
}
