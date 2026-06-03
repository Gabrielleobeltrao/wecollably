// Schedule engine compartilhado entre CampaignNew (configuração + preview)
// e Campaigns (dashboard mostrando o schedule da campanha rodando).
//
// Mesma lógica/inputs — só extraído pra reuso. Veja comentários detalhados
// nas funções pra entender o algoritmo (batching randômico, calendar-aligned
// cooldown, hard caps de semanal/mensal/diário, etc).

export function dateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

// Garante que o startDate do simulador é "amanhã ou depois" quando a data
// raw cai hoje ou no futuro. Dia atual é sempre pulado porque, dependendo da
// hora, não daria pra fazer envios (ex: campanha criada às 17h numa janela
// 9-18 só teria 1h). Datas no passado são preservadas (histórico de
// campanhas já rodando).
export function effectiveStartDate(rawStart: Date, today: Date): Date {
  if (rawStart < today) return rawStart
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  return rawStart < tomorrow ? tomorrow : rawStart
}

// Soma N meses calendário, clampando pro último dia válido se o dia original
// não existe no mês de destino (Jan 31 + 1 = Feb 28, não March 3).
export function addMonthsClamped(date: Date, months: number): Date {
  const targetYear = date.getFullYear()
  const targetMonthIdx = date.getMonth() + months
  const lastDayOfTarget = new Date(targetYear, targetMonthIdx + 1, 0).getDate()
  const day = Math.min(date.getDate(), lastDayOfTarget)
  return new Date(targetYear, targetMonthIdx, day)
}

export type ScheduleDayPayload = { initial: number; followup: number }
export type CampaignSchedulePreview = {
  map: Map<string, ScheduleDayPayload>
  endDate: Date | null
  totalScheduled: number
  unscheduled: number
}

export function buildCampaignSchedule({
  totalInitials,
  followupEnabled,
  followupSteps,
  followupDelayDays,
  loopCooldownDays,
  sendDays,
  maxPerDay,
  contactsPerWeek,
  monthlyEmailBudget,
  startDate,
  maxDays = 730,
}: {
  totalInitials: number
  followupEnabled: boolean
  followupSteps: number
  followupDelayDays: number
  loopCooldownDays: number
  sendDays: number[]
  maxPerDay: number
  contactsPerWeek: number
  monthlyEmailBudget: number | null
  startDate: Date
  maxDays?: number
}): CampaignSchedulePreview {
  const map = new Map<string, ScheduleDayPayload>()
  if (totalInitials <= 0 || maxPerDay <= 0 || sendDays.length === 0 || contactsPerWeek <= 0) {
    return { map, endDate: null, totalScheduled: 0, unscheduled: 0 }
  }

  const sendDaySet = new Set(sendDays)
  let initialsLeft = totalInitials
  const pending: Array<{ dueAfter: Date; step: number; cycle: number }> = []
  const pendingRe: Array<{ dueAfter: Date; cycle: number }> = []
  const horizon = new Date(startDate)
  horizon.setDate(horizon.getDate() + maxDays)

  const sendsPerCyclePerEmail = 1 + followupSteps
  const cycleLen = loopCooldownDays
  const dailyTarget = Math.max(1, Math.ceil(contactsPerWeek / sendDays.length))
  const steadyStateRate = (totalInitials > 0 && cycleLen > 0)
    ? Math.max(1, Math.ceil(totalInitials * sendsPerCyclePerEmail * 7 / (cycleLen * sendDays.length)))
    : maxPerDay
  const dailyCap = Math.min(maxPerDay, dailyTarget, steadyStateRate)
  const cooldownMonths = Math.max(1, Math.round(loopCooldownDays / 30))

  function scheduleAfterInitial(initialDate: Date, cycle: number) {
    if (followupEnabled && followupSteps > 0) {
      for (let s = 1; s <= followupSteps; s++) {
        const due = new Date(initialDate)
        due.setDate(due.getDate() + followupDelayDays * s)
        pending.push({ dueAfter: due, step: s, cycle })
      }
    }
    const reDue = addMonthsClamped(initialDate, cooldownMonths)
    if (reDue <= horizon) {
      pendingRe.push({ dueAfter: reDue, cycle: cycle + 1 })
    }
  }

  const weeklyUsed = new Map<string, number>()
  const monthlyUsed = new Map<string, number>()
  function weekKeyOf(d: Date): string {
    const start = new Date(d)
    start.setDate(d.getDate() - d.getDay())
    return dateKey(start)
  }
  function monthKeyOf(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
  }

  const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())
  let lastFilled: Date | null = null
  let totalScheduled = 0

  for (let i = 0; i < maxDays && (initialsLeft > 0 || pending.length > 0 || pendingRe.length > 0); i++) {
    if (sendDaySet.has(cursor.getDay())) {
      const wk = weekKeyOf(cursor)
      const mk = monthKeyOf(cursor)
      const used = weeklyUsed.get(wk) || 0
      const usedMonth = monthlyUsed.get(mk) || 0
      const weeklyRoom = Math.max(0, contactsPerWeek - used)
      const monthlyRoom = monthlyEmailBudget !== null
        ? Math.max(0, monthlyEmailBudget - usedMonth)
        : Infinity
      let room = Math.min(dailyCap, weeklyRoom, monthlyRoom)

      let initialCount = 0
      let followupCount = 0

      function tryFireFollowup(): boolean {
        const idx = pending.findIndex((f) => f.dueAfter <= cursor)
        if (idx === -1) return false
        pending.splice(idx, 1)
        followupCount++
        return true
      }
      function tryFireInitial(): boolean {
        const reIdx = pendingRe.findIndex((r) => r.dueAfter <= cursor)
        if (reIdx !== -1) {
          const re = pendingRe.splice(reIdx, 1)[0]
          initialCount++
          scheduleAfterInitial(cursor, re.cycle)
          return true
        }
        if (initialsLeft > 0) {
          initialsLeft--
          initialCount++
          scheduleAfterInitial(cursor, 1)
          return true
        }
        return false
      }

      let rngSeed = (cursor.getFullYear() * 10000 + (cursor.getMonth() + 1) * 100 + cursor.getDate()) >>> 0
      function nextRand(): number {
        rngSeed = (rngSeed * 1664525 + 1013904223) >>> 0
        return rngSeed / 4294967296
      }

      while (room > 0) {
        const batchSize = 1 + Math.floor(nextRand() * 3)
        const startWithFu = nextRand() < 0.5
        let firedThisRound = 0
        for (let b = 0; b < batchSize && room > 0; b++) {
          const ok = startWithFu ? tryFireFollowup() : tryFireInitial()
          if (!ok) break
          room--
          firedThisRound++
        }
        if (firedThisRound === 0) {
          const fallback = startWithFu ? tryFireInitial() : tryFireFollowup()
          if (!fallback) break
          room--
        }
      }

      const dayTotal = initialCount + followupCount
      if (dayTotal > 0) {
        map.set(dateKey(cursor), { initial: initialCount, followup: followupCount })
        weeklyUsed.set(wk, used + dayTotal)
        monthlyUsed.set(mk, usedMonth + dayTotal)
        lastFilled = new Date(cursor)
        totalScheduled += dayTotal
      }
    }
    cursor.setDate(cursor.getDate() + 1)
  }

  return {
    map,
    endDate: lastFilled,
    totalScheduled,
    unscheduled: initialsLeft + pending.length + pendingRe.length,
  }
}
