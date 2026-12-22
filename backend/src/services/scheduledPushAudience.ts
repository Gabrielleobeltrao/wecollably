import { User } from "../models/user.js"
import { WebPushPreference, WebPushSubscription } from "../models/webPush.js"
import { TalentRelationship } from "../models/talentRelationship.js"

export const SCHEDULED_PUSH_PLANS = ["free", "pro", "plus", "max"] as const
export type ScheduledPushPlan = typeof SCHEDULED_PUSH_PLANS[number]
export type ScheduledPushSignupWindow = "all" | "7d" | "30d" | "90d"

export type ScheduledPushAudience = {
  plans: ScheduledPushPlan[]
  accountTypes: Array<"talent_user" | "talent_manager">
  signupWindow: ScheduledPushSignupWindow
  verifiedOnly: boolean
  emails: string[]
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const SIGNUP_WINDOWS = new Set<string>(["all", "7d", "30d", "90d"])

export function parseScheduledPushAudience(input: unknown): ScheduledPushAudience | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null
  const raw = input as Record<string, unknown>
  const plans = raw.plans ?? []
  const accountTypes = raw.accountTypes ?? []
  const signupWindow = raw.signupWindow ?? "all"
  const verifiedOnly = raw.verifiedOnly ?? false
  const emails = raw.emails ?? []

  if (!Array.isArray(plans) || plans.some(plan => typeof plan !== "string" || !SCHEDULED_PUSH_PLANS.includes(plan as ScheduledPushPlan))) return null
  if (!Array.isArray(accountTypes) || accountTypes.some(type => type !== "talent_user" && type !== "talent_manager")) return null
  if (typeof signupWindow !== "string" || !SIGNUP_WINDOWS.has(signupWindow)) return null
  if (typeof verifiedOnly !== "boolean") return null
  if (!Array.isArray(emails) || emails.length > 100 || emails.some(email => typeof email !== "string" || !EMAIL_RE.test(email.trim()))) return null

  return {
    plans: [...new Set(plans as ScheduledPushPlan[])],
    accountTypes: [...new Set(accountTypes as Array<"talent_user" | "talent_manager">)],
    signupWindow: signupWindow as ScheduledPushSignupWindow,
    verifiedOnly,
    emails: [...new Set((emails as string[]).map(email => email.trim().toLowerCase()))],
  }
}

/** Recipients must both match the saved audience and have opted into product updates. */
export async function resolveScheduledPushAudience(audience: ScheduledPushAudience) {
  const optedInUserIds = await WebPushPreference.find({ productUpdates: true }).distinct("userId")
  if (!optedInUserIds.length) return { userIds: [] as string[], subscriptions: [] as any[] }

  const userQuery: Record<string, any> = { _id: { $in: optedInUserIds } }
  if (audience.accountTypes.length) {
    const relationships = await TalentRelationship.find({ status: "active" }).select("managerUserId creatorUserId").lean()
    const ids = new Set<string>()
    for (const relationship of relationships as any[]) {
      if (audience.accountTypes.includes("talent_user")) ids.add(String(relationship.creatorUserId))
      if (audience.accountTypes.includes("talent_manager")) ids.add(String(relationship.managerUserId))
    }
    userQuery._id = { $in: [...ids] }
  }
  if (audience.plans.length) userQuery.plan = { $in: audience.plans }
  if (audience.verifiedOnly) userQuery.emailVerified = true
  if (audience.emails.length) userQuery.email = { $in: audience.emails }
  if (audience.signupWindow !== "all") {
    const days = Number(audience.signupWindow.slice(0, -1))
    userQuery.createdAt = { $gte: new Date(Date.now() - days * 86_400_000) }
  }

  const users = await User.find(userQuery).select("_id").lean()
  const userIds = users.map((user: any) => String(user._id))
  if (!userIds.length) return { userIds, subscriptions: [] as any[] }
  const subscriptions = await WebPushSubscription.find({ active: true, userId: { $in: userIds } }).lean()
  return { userIds, subscriptions }
}
