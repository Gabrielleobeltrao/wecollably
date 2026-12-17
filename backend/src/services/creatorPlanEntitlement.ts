import { normalizePlan } from "../models/user.js"

/** Shared server-side entitlement check for Max inbox capabilities. */
export function isActiveMaxInboxPlan(user: any, now = Date.now()): boolean {
  if (normalizePlan(user?.plan) !== "max") return false
  const expiresAt = user?.planExpiresAt ? new Date(user.planExpiresAt).getTime() : null
  if (expiresAt != null && (!Number.isFinite(expiresAt) || expiresAt <= now)) return false

  // A scheduled Stripe cancellation remains entitled through the paid period,
  // then stops even if the final subscription webhook is delayed. Permanent or
  // time-limited admin gifts use planExpiresAt and ignore stale Stripe state.
  const isGifted = Boolean(user?.planGrantedAt)
  if (!isGifted) {
    const stripeStatus = String(user?.stripe?.status || "").toLowerCase()
    if (["canceled", "unpaid", "incomplete_expired"].includes(stripeStatus)) return false
    if (user?.stripe?.cancelAtPeriodEnd === true) {
      const periodEnd = user?.stripe?.currentPeriodEnd ? new Date(user.stripe.currentPeriodEnd).getTime() : NaN
      if (!Number.isFinite(periodEnd) || periodEnd <= now) return false
    }
  }
  return expiresAt == null || (Number.isFinite(expiresAt) && expiresAt > now)
}

/** Admins also own a Creator workspace; creator features stay scoped to their own account. */
export function isCreatorWorkspaceAccount(user: any): boolean {
  return ["creator", "adm"].includes(String(user?.role || "").toLowerCase())
}

/** Max automation entitlement for Creator workspaces, including the platform admin's own workspace. */
export function isActiveMaxCreatorPlan(user: any, now = Date.now()): boolean {
  return isCreatorWorkspaceAccount(user) && isActiveMaxInboxPlan(user, now)
}
