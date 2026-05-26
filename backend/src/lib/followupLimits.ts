/**
 * Limites rígidos de cadência de follow-up — anti-spam.
 * Aplicados em:
 *   - POST/PATCH /user/me   (user.controller.ts updateMe)
 *   - PATCH /admin/users/:id (admin.controller.ts updateUserByAdmin)
 *   - scheduler/followupSender.ts (clamp em runtime)
 *
 * Frontend espelha esses números em UI (min/max nos inputs).
 */
export const FOLLOWUP_LIMITS = {
  // dias entre follow-ups
  delayDays: { min: 3, max: 30, default: 7 },
  // quantos follow-ups por contato (não inclui o email inicial)
  maxCount:  { min: 1, max: 3,  default: 2 },
  // limite mensal de follow-ups — null/0 = ilimitado (sujeito ao plano).
  // Anti-spam real está no maxCount + delayDays. Esse aqui é só um teto opcional.
  monthlyLimit: { min: 10, max: 5000, default: null as number | null },
} as const

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, Math.floor(n)))
}

export type FollowupSettingsInput = {
  enabled?: unknown
  delayDays?: unknown
  maxCount?: unknown
  monthlyLimit?: unknown
}

export type SanitizedFollowupSettings = {
  enabled: boolean
  delayDays: number
  maxCount: number
  monthlyLimit: number | null   // null = ilimitado (mensagens podem ir pra brands diferentes)
}

/** Sanitiza valores arbitrários do body em settings dentro dos limites. */
export function sanitizeFollowupSettings(input: FollowupSettingsInput | undefined | null): SanitizedFollowupSettings {
  const i = input || {}
  // monthlyLimit: null/undefined/"" → ilimitado. Número → clampado entre min e max.
  let monthlyLimit: number | null = null
  if (i.monthlyLimit !== null && i.monthlyLimit !== undefined && i.monthlyLimit !== "") {
    const n = Number(i.monthlyLimit)
    if (Number.isFinite(n) && n > 0) {
      monthlyLimit = clamp(n, FOLLOWUP_LIMITS.monthlyLimit.min, FOLLOWUP_LIMITS.monthlyLimit.max)
    } // else: trata 0 ou inválido como ilimitado
  }
  return {
    enabled:      !!i.enabled,
    delayDays:    clamp(Number(i.delayDays ?? FOLLOWUP_LIMITS.delayDays.default),
                        FOLLOWUP_LIMITS.delayDays.min, FOLLOWUP_LIMITS.delayDays.max),
    maxCount:     clamp(Number(i.maxCount ?? FOLLOWUP_LIMITS.maxCount.default),
                        FOLLOWUP_LIMITS.maxCount.min, FOLLOWUP_LIMITS.maxCount.max),
    monthlyLimit,
  }
}
