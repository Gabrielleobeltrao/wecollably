import { AffiliatePayment } from "../models/affiliatePayment.js"

// Stored as basis points so the value is explicit and can be changed centrally.
export const AFFILIATE_COMMISSION_RATE_BPS = 1_000 // 10%

export function calculateAffiliateCommissionCents(amountPaidCents: number): number {
  const amount = Math.max(0, Math.trunc(Number(amountPaidCents) || 0))
  return Math.floor((amount * AFFILIATE_COMMISSION_RATE_BPS + 5_000) / 10_000)
}

/** Fill historical paid invoice records that were created before a rate was set. */
export async function backfillAffiliatePaymentCommissions(referrerUserId?: string): Promise<void> {
  const filter: Record<string, unknown> = {
    amountPaidCents: { $gt: 0 },
    $or: [{ commissionRateBps: null }, { commissionAmountCents: null }],
  }
  if (referrerUserId) filter.referrerUserId = referrerUserId

  // Pipeline update keeps each existing snapshot intact and calculates the
  // commission from the actual amount Stripe confirmed as paid.
  await AffiliatePayment.updateMany(filter, [
    {
      $set: {
        commissionRateBps: { $ifNull: ["$commissionRateBps", AFFILIATE_COMMISSION_RATE_BPS] },
        commissionAmountCents: {
          $ifNull: [
            "$commissionAmountCents",
            {
              $floor: {
                $divide: [
                  { $add: [{ $multiply: ["$amountPaidCents", AFFILIATE_COMMISSION_RATE_BPS] }, 5_000] },
                  10_000,
                ],
              },
            },
          ],
        },
      },
    },
  ] as any)
}
