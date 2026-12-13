// Tracks token-equivalent AI usage by account. Plus increments its billable
// allowance; Max records usage for visibility but never deducts or blocks it.
// The period resets with the account quota cycle.

import { User, PLAN_LIMITS, AI_CREDITS_TOKENS_PER_UNIT, hasPlanFeature, normalizePlan } from "../models/user.js"
import { getQuotaPeriodKey, getNextResetDate } from "../lib/quotaPeriod.js"
import { notifyUsageThresholdAlerts } from "./webPush.js"

export type AiCreditsStatus = {
  limit:     number | null
  used:      number
  remaining: number | null
  unlimited: boolean
  monthKey:  string
  resetAt:   string // ISO date — quando o próximo reset acontece
}

function planLimit(plan: string | null | undefined): number | null {
  return PLAN_LIMITS[normalizePlan(plan)].aiCredits
}

/**
 * Reads current plan AI usage/allowance (with the billing period applied).
 * Does not mutate the DB; successful model calls are recorded by chargeAiCredits.
 */
export function getAiCreditsStatus(user: any): AiCreditsStatus {
  const limit = planLimit(user?.plan || "free")
  const mk = getQuotaPeriodKey(user)
  const unlimited = limit === null
  const usage = user?.aiCreditsUsage
  const usageInPeriod = usage?.monthKey === mk
  const rawUsed = usageInPeriod ? (usage.used || 0) : 0
  const used = unlimited ? rawUsed : usageInPeriod ? (usage.charged ?? rawUsed) : 0
  return {
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    unlimited,
    monthKey:  mk,
    resetAt:   getNextResetDate(user).toISOString(),
  }
}

/**
 * Converte tokens totais em unidades de crédito (ceil up).
 * 1 crédito = AI_CREDITS_TOKENS_PER_UNIT tokens (atualmente 100).
 */
export function tokensToCredits(totalTokens: number): number {
  if (!totalTokens || totalTokens < 0) return 0
  return Math.ceil(totalTokens / AI_CREDITS_TOKENS_PER_UNIT)
}

/**
 * Pre-check: retorna { allowed: true/false, status }. Use ANTES da chamada
 * pra bloquear quando o user já está sem créditos. NÃO debita nada.
 */
export function precheckAiCredits(user: any): { allowed: boolean; planRequired: boolean; status: AiCreditsStatus } {
  const status = getAiCreditsStatus(user)
  const planRequired = !hasPlanFeature(user?.plan, "aiWriting")
  return { allowed: !planRequired && (status.unlimited || (status.remaining ?? 0) > 0), planRequired, status }
}

/**
 * Atomically records the token-equivalent usage. Finite plans also add it to
 * `charged`; Max only records usage. Concurrent requests cannot overwrite one
 * another. Returns the updated plan-specific status.
 */
export async function chargeAiCredits(
  userId: string,
  cost: number,
): Promise<AiCreditsStatus> {
  if (cost <= 0) cost = 1 // mínimo 1 crédito pra qualquer call que retornou

  // Lê o user inteiro (precisa de plan + stripe.* pra derivar o período).
  // Grants manuais usam `planGrantedAt` + `planExpiresAt` como ciclo de quota.
  // Sem esses campos, o débito cai no mês calendário mesmo que a UI mostre o
  // período ancorado no dia em que o admin concedeu o plano.
  const u = await User.findById(userId)
    .select({ plan: 1, stripe: 1, planGrantedAt: 1, planExpiresAt: 1, aiCreditsUsage: 1 })
    .lean() as any
  if (!u) throw new Error("user_not_found")
  if (!hasPlanFeature(u.plan, "aiWriting")) throw new Error("ai_plan_required")
  const mk = getQuotaPeriodKey(u)

  const billable = planLimit(u.plan || "free") !== null
  const updated: any = await User.findOneAndUpdate(
    { _id: userId },
    [{ $set: {
      aiCreditsUsage: {
        monthKey: { $literal: mk },
        used: {
          $cond: [
            { $eq: ["$aiCreditsUsage.monthKey", { $literal: mk }] },
            { $add: [{ $ifNull: ["$aiCreditsUsage.used", 0] }, cost] },
            cost,
          ],
        },
        charged: {
          $cond: [
            { $eq: ["$aiCreditsUsage.monthKey", { $literal: mk }] },
            { $add: [
              { $ifNull: ["$aiCreditsUsage.charged", { $ifNull: ["$aiCreditsUsage.used", 0] }] },
              billable ? cost : 0,
            ] },
            billable ? cost : 0,
          ],
        },
      },
    } }],
    { new: true },
  ).select({ aiCreditsUsage: 1 }).lean()
  if (!updated) throw new Error("user_not_found")
  const rawUsed = Math.max(0, Number(updated.aiCreditsUsage?.used) || 0)
  void notifyUsageThresholdAlerts(userId)

  const limit = planLimit(u.plan || "free")
  const unlimited = limit === null
  const newUsed = unlimited
    ? rawUsed
    : Math.max(0, Number(updated.aiCreditsUsage?.charged ?? rawUsed) || 0)
  return {
    limit,
    used:      newUsed,
    remaining: limit === null ? null : Math.max(0, limit - newUsed),
    unlimited,
    monthKey:  mk,
    resetAt:   getNextResetDate(u).toISOString(),
  }
}
