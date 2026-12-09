// Sistema de créditos pra ações que usam LLM. Renova mensalmente,
// NÃO acumula entre meses (use-or-lose). Cobrado depois da chamada,
// porque o custo só é conhecido pelo total_tokens da resposta do provider.

import { User, PLAN_LIMITS, AI_CREDITS_TOKENS_PER_UNIT, hasPlanFeature, normalizePlan } from "../models/user.js"
import { getQuotaPeriodKey, getNextResetDate } from "../lib/quotaPeriod.js"
import { notifyUsageThresholdAlerts } from "./webPush.js"

export type AiCreditsStatus = {
  limit:     number
  used:      number
  remaining: number
  monthKey:  string
  resetAt:   string // ISO date — quando o próximo reset acontece
}

function planLimit(plan: string | null | undefined): number {
  return PLAN_LIMITS[normalizePlan(plan)].aiCredits
}

/**
 * Lê o status atual de créditos do user (com reset por período aplicado).
 * NÃO mutates DB — só calcula. Use chargeAiCredits pra debitar.
 */
export function getAiCreditsStatus(user: any): AiCreditsStatus {
  const limit = planLimit(user?.plan || "free")
  const mk = getQuotaPeriodKey(user)
  const used = user?.aiCreditsUsage?.monthKey === mk ? (user.aiCreditsUsage.used || 0) : 0
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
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
  return { allowed: !planRequired && status.remaining > 0, planRequired, status }
}

/**
 * Debita `cost` créditos do user com uma atualização atômica no Mongo.
 * O pipeline evita que duas chamadas concorrentes leiam o mesmo `used` e uma
 * sobrescreva o débito da outra. Se o ciclo persistido mudou, inicia em `cost`.
 * Retorna o status atualizado.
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
      },
    } }],
    { new: true },
  ).select({ aiCreditsUsage: 1 }).lean()
  if (!updated) throw new Error("user_not_found")
  const newUsed = Math.max(0, Number(updated.aiCreditsUsage?.used) || 0)
  void notifyUsageThresholdAlerts(userId)

  const limit = planLimit(u.plan || "free")
  return {
    limit,
    used:      newUsed,
    remaining: Math.max(0, limit - newUsed),
    monthKey:  mk,
    resetAt:   getNextResetDate(u).toISOString(),
  }
}
