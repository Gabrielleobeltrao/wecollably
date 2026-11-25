import { getMailDomain } from "./adminEmail.js"

export const AFFILIATE_WITHDRAWAL_NOTIFICATION_LOCAL_PART = "affiliate-payouts"
export const AFFILIATE_WITHDRAWAL_NOTIFICATION_DISPLAY_NAME = "Affiliate Payouts"

export function getAffiliateWithdrawalNotificationAddress(): string {
  const domain = getMailDomain()
  if (!domain) throw new Error("MAIL_FROM_DOMAIN not configured")
  return `${AFFILIATE_WITHDRAWAL_NOTIFICATION_LOCAL_PART}@${domain}`
}
