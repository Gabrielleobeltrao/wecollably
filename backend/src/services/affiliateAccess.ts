/** Affiliate access is closed until an admin explicitly approves the creator. */
export function isAffiliateAccessEnabled(user: any): boolean {
  return user?.affiliateAccessSetByAdmin === true && user?.affiliateEnabled === true
}

export const affiliateAccessQuery = {
  affiliateAccessSetByAdmin: true,
  affiliateEnabled: true,
}
