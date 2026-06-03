// Port do frontend/src/lib/campaignSchedule.ts — mesmo algoritmo, 100% paridade.
// Backend usa só `addMonthsClamped` + `dateKey` pra ajudar a montar contactSchedule.

export function dateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function effectiveStartDate(rawStart: Date, today: Date): Date {
  if (rawStart < today) return rawStart
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  return rawStart < tomorrow ? tomorrow : rawStart
}

export function addMonthsClamped(date: Date, months: number): Date {
  const targetYear = date.getFullYear()
  const targetMonthIdx = date.getMonth() + months
  const lastDayOfTarget = new Date(targetYear, targetMonthIdx + 1, 0).getDate()
  const day = Math.min(date.getDate(), lastDayOfTarget)
  return new Date(targetYear, targetMonthIdx, day)
}
