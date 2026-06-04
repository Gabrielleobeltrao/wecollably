// Quotas (emails / AI credits / follow-ups) resetam em períodos diferentes
// dependendo do plano:
//   - Free / sem subscription ativa → 1º do mês calendário (YYYY-MM)
//   - Pro com Stripe ativo         → dia do `currentPeriodStart` (YYYY-MM-DD)
//
// Por que: se o user paga no dia 15, ele recebe quota cheia AGORA. Se a gente
// resetasse no dia 1, no próximo mês ele ganharia quota cheia de novo — paga
// 1 mês mas pega benefício de 2. Usando o dia do pagamento como âncora, cada
// renovação reseta exatamente 30 dias depois.
//
// O monthKey persistido em emailUsage/aiCreditsUsage/followupUsage compara
// strings — quando muda, considera "novo período" e reseta o contador.

import dayjs from "dayjs"

const ACTIVE_STRIPE_STATUSES = new Set(["active", "trialing"])

function isActivePro(user: any): boolean {
  if (user?.plan !== "pro") return false
  const st = user?.stripe?.status
  return st ? ACTIVE_STRIPE_STATUSES.has(st) : false
}

/**
 * Chave do período de quota atual. Use esta chave em comparações tipo
 * `usage.monthKey === currentKey ? used : 0`.
 */
export function getQuotaPeriodKey(user: any): string {
  if (isActivePro(user) && user?.stripe?.currentPeriodStart) {
    return dayjs(user.stripe.currentPeriodStart).format("YYYY-MM-DD")
  }
  return dayjs().format("YYYY-MM")
}

/**
 * Data em que o próximo reset acontece — pra mostrar na UI ("resets on Apr 15").
 * Free = primeiro do mês que vem. Pro ativo = currentPeriodEnd.
 */
export function getNextResetDate(user: any): Date {
  if (isActivePro(user) && user?.stripe?.currentPeriodEnd) {
    return new Date(user.stripe.currentPeriodEnd)
  }
  return dayjs().add(1, "month").startOf("month").toDate()
}

/**
 * Label legível pra UI. Ex: "Apr 15" (Pro) ou "the 1st" (free).
 */
export function getNextResetLabel(user: any): string {
  if (isActivePro(user) && user?.stripe?.currentPeriodEnd) {
    return dayjs(user.stripe.currentPeriodEnd).format("MMM D")
  }
  return "the 1st"
}
