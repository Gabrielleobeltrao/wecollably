// Quotas (emails / AI credits / follow-ups) resetam em períodos diferentes
// dependendo do plano:
//   - Pro com Stripe ativo         → `currentPeriodStart` do Stripe
//   - Grant manual ativo           → dia do `planGrantedAt` (YYYY-MM-DD)
//   - Free / sem âncora             → 1º do mês calendário (YYYY-MM)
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
const PAID_PLANS = new Set(["pro", "plus", "max"])

function isActivePaidStripe(user: any): boolean {
  if (!PAID_PLANS.has(user?.plan)) return false
  const st = user?.stripe?.status
  return st ? ACTIVE_STRIPE_STATUSES.has(st) : false
}

/** Tem um grant temporário do admin ativo (data setada e ainda no futuro). */
function isActiveAdminGrant(user: any): boolean {
  if (!PAID_PLANS.has(user?.plan)) return false
  const exp = user?.planExpiresAt
  if (!exp) return false
  return new Date(exp).getTime() > Date.now()
}

/** Para um grant que começou em `grantedAt`, devolve o início do período atual.
 *  Funciona igual billing real: âncora no dia do mês do grant.
 *  Ex: granted dia 10 → períodos rolam todo dia 10. */
function currentPeriodStartFromGrant(grantedAt: Date): dayjs.Dayjs {
  const now = dayjs()
  const granted = dayjs(grantedAt)
  const grantDay = granted.date()
  // Pega a data "dia=grantDay" no mês corrente, ou no mês anterior se já passou
  let start = now.date(grantDay).startOf("day")
  if (start.isAfter(now)) start = start.subtract(1, "month")
  return start
}

/**
 * Chave do período de quota atual. Use esta chave em comparações tipo
 * `usage.monthKey === currentKey ? used : 0`.
 */
export function getQuotaPeriodKey(user: any): string {
  // Uma assinatura Stripe ativa tem prioridade sobre um grant antigo que ainda
  // esteja salvo no perfil; o pagamento define o ciclo de cobrança corrente.
  if (isActivePaidStripe(user) && user?.stripe?.currentPeriodStart) {
    return dayjs(user.stripe.currentPeriodStart).format("YYYY-MM-DD")
  }
  // Grants manuais usam o dia em que foram concedidos como âncora.
  if (isActiveAdminGrant(user) && user?.planGrantedAt) {
    return currentPeriodStartFromGrant(user.planGrantedAt).format("YYYY-MM-DD")
  }
  // Free / sem âncora → mês calendário.
  return dayjs().format("YYYY-MM")
}

/** Start instant for the same quota period, used to reconcile email sends. */
export function getQuotaPeriodStart(user: any): Date {
  const currentKey = getQuotaPeriodKey(user)
  const carryoverStart = user?.emailUsage?.carryoverStartAt
  if (user?.emailUsage?.carryoverPeriodKey === currentKey && carryoverStart) {
    const parsed = new Date(carryoverStart)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }

  if (isActivePaidStripe(user) && user?.stripe?.currentPeriodStart) {
    return dayjs(user.stripe.currentPeriodStart).toDate()
  }
  if (isActiveAdminGrant(user) && user?.planGrantedAt) {
    return currentPeriodStartFromGrant(user.planGrantedAt).toDate()
  }
  return dayjs().startOf("month").toDate()
}

/**
 * Data em que o próximo reset acontece — pra mostrar na UI ("resets on Apr 15").
 * Free = primeiro do mês que vem. Stripe ativo = currentPeriodEnd. Admin grant =
 * próximo "dia do grant" no mês que vem, ou data de expiração se for antes.
 */
export function getNextResetDate(user: any): Date {
  if (isActiveAdminGrant(user) && user?.planGrantedAt) {
    const next = currentPeriodStartFromGrant(user.planGrantedAt).add(1, "month").toDate()
    const exp  = new Date(user.planExpiresAt)
    return next.getTime() < exp.getTime() ? next : exp
  }
  if (isActivePaidStripe(user) && user?.stripe?.currentPeriodEnd) {
    return new Date(user.stripe.currentPeriodEnd)
  }
  return dayjs().add(1, "month").startOf("month").toDate()
}

/**
 * Label legível pra UI. Ex: "Apr 15" (Pro) ou "the 1st" (free).
 */
export function getNextResetLabel(user: any): string {
  if (isActiveAdminGrant(user) && user?.planGrantedAt) {
    return dayjs(getNextResetDate(user)).format("MMM D")
  }
  if (isActivePaidStripe(user) && user?.stripe?.currentPeriodEnd) {
    return dayjs(user.stripe.currentPeriodEnd).format("MMM D")
  }
  return "the 1st"
}
