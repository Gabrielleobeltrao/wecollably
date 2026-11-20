import { randomBytes } from "node:crypto"
import { User } from "../models/user.js"

/** Ensure an account has a stable, high-entropy, public referral code. */
export async function ensureAffiliateReferralCode(userId: unknown): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await User.findById(userId).select({ affiliateReferralCode: 1 }).lean() as any
    if (!current) throw new Error("user_not_found")
    if (current.affiliateReferralCode) return String(current.affiliateReferralCode)

    const code = randomBytes(12).toString("hex")
    try {
      const result = await User.updateOne(
        { _id: userId, $or: [{ affiliateReferralCode: { $exists: false } }, { affiliateReferralCode: null }] },
        { $set: { affiliateReferralCode: code } },
      )
      if (result.modifiedCount > 0) return code
    } catch (error: any) {
      if (error?.code !== 11000) throw error
    }
  }

  const latest = await User.findById(userId).select({ affiliateReferralCode: 1 }).lean() as any
  if (latest?.affiliateReferralCode) return String(latest.affiliateReferralCode)
  throw new Error("affiliate_link_unavailable")
}
