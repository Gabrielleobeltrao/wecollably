import { useMemo } from "react"
import type { PlanName, PlanFeatures } from "../lib/api"
import { hasFollowups } from "../lib/api"

export type WelcomeUser = {
  firstName?: string
  plan: PlanName
  planFeatures?: PlanFeatures
  monthEmailsSent: number
  emailsPerMonthLimit: number
  emailQuotaUnlimited?: boolean
  monthFollowupsSent: number
}

function timeGreeting(date = new Date()) {
  const h = date.getHours()
  if (h < 6)  return "Good early morning"
  if (h < 12) return "Good morning"
  if (h < 18) return "Good afternoon"
  return "Good evening"
}

type WelcomeMsg = { title: string; subtitle: string }

function makeWelcomeMessage(user: WelcomeUser): WelcomeMsg {
  const name = user.firstName?.trim()
  const greeting = timeGreeting()
  const used = user.monthEmailsSent || 0
  const limit = user.emailsPerMonthLimit || 0
  const pct = limit > 0 ? Math.round((used / limit) * 100) : 0
  const fu = user.monthFollowupsSent || 0

  if (user.emailQuotaUnlimited) {
    return {
      title: `${greeting}${name ? `, ${name}` : ""}!`,
      subtitle: `Talent access includes unlimited email sending. You've sent ${used} emails this month.`,
    }
  }

  if (limit === 0 && user.plan === "free") {
    return {
      title: `${greeting}${name ? `, ${name}` : ""}!`,
      subtitle:
        "Kick off your outreach with your first email. When you're ready to scale, Pro unlocks higher sending and Plus adds automatic follow-ups.",
    }
  }
  if (limit > 0 && pct >= 80 && user.plan === "free") {
    return {
      title: `${greeting}${name ? `, ${name}` : ""}! You're ${100 - pct}% away from your monthly limit.`,
      subtitle: `You've sent ${used} of ${limit} emails this month. Consider upgrading to keep your outreach going.`,
    }
  }
  if (used === 0) {
    return {
      title: `${greeting}${name ? `, ${name}` : ""}! Ready to get started?`,
      subtitle: "You haven't sent any outreach emails this month. A small cadence now can boost your reply rate.",
    }
  }
  if (fu === 0 && used > 0 && hasFollowups(user.planFeatures)) {
    return {
      title: `${greeting}${name ? `, ${name}` : ""}! Nice momentum — let's keep it going.`,
      subtitle: `You've sent ${used}${limit ? ` of ${limit}` : ""} emails this month. Turn on or fine-tune follow-ups to get more replies from each send.`,
    }
  }
  if (fu === 0 && used > 0) {
    return {
      title: `${greeting}${name ? `, ${name}` : ""}! Nice momentum — let's keep it going.`,
      subtitle: `You've sent ${used}${limit ? ` of ${limit}` : ""} emails this month. Keep finding brands and managing your conversations in one inbox.`,
    }
  }
  if (hasFollowups(user.planFeatures) && pct >= 40) {
    return {
      title: `${greeting}${name ? `, ${name}` : ""}! You're making great use of your plan.`,
      subtitle: `This month: ${used}${limit ? ` / ${limit}` : ""} emails and ${fu} automatic follow-ups. Keep the momentum!`,
    }
  }

  return {
    title: `${greeting}${name ? `, ${name}` : ""}!`,
    subtitle: `So far this month you've sent ${used}${limit ? ` of ${limit}` : ""} emails and ${fu} follow-ups. What will you ship today?`,
  }
}

type Props = { user?: WelcomeUser | null }

export default function WelcomeMessage({ user }: Props) {
  const msg = useMemo(() => (user ? makeWelcomeMessage(user) : null), [user])
  const nearLimit =
    user &&
    user.plan === "free" &&
    user.emailsPerMonthLimit > 0 &&
    user.monthEmailsSent / user.emailsPerMonthLimit >= 0.8

  return (
    <div className="w-full mb-6">
      {msg ? (
        <>
          <h1 className="text-xl text-center lg:text-left font-semibold text-[#2f2b54]">{msg.title}</h1>
          <p className="mt-1 text-sm text-center lg:text-left text-[#64748b] leading-relaxed">{msg.subtitle}</p>
          {nearLimit && (
            <span className="inline-block mt-3 text-xs px-2 py-1 rounded-full bg-[#fff7e6] text-[#8a6100]">
              You're close to your monthly limit — consider upgrading.
            </span>
          )}
        </>
      ) : (
        <div className="h-10 bg-gray-100 animate-pulse rounded-md" />
      )}
    </div>
  )
}
