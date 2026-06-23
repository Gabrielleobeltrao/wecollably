// Port do frontend/src/lib/contactSchedule.ts — mesmo algoritmo, 100% paridade.
// Backend usa pra decidir QUEM enviar HOJE + em qual slot.
//
// CRÍTICO: a randomização (LCG seeded por dia) é determinística — mesma seed
// gera mesma ordem. Isso garante que o que a UI mostra no preview bate com o
// que o dispatcher de fato envia.

import { addMonthsClamped, dateKey } from "./campaignSchedule.js"

export type ContactAssignmentKind = "initial" | "followup" | "re-initial"

export type ContactAssignment = {
  brandId: string
  email: string
  datetime: Date
  kind: ContactAssignmentKind
  step?: number
  cycle: number
}

export type ContactScheduleResult = {
  byDay: Map<string, ContactAssignment[]>
  flat: ContactAssignment[]
  totalScheduled: number
  unscheduled: number
  endDate: Date | null
}

export type ContactInput = { brandId: string; email: string }

export function buildContactSchedule({
  contacts,
  followupEnabled,
  followupSteps,
  followupDelayDays,
  loopCooldownDays,
  sendDays,
  sendHourStart,
  sendHourEnd,
  maxPerDay,
  contactsPerWeek,
  monthlyEmailBudget,
  startDate,
  maxDays = 730,
}: {
  contacts: ContactInput[]
  followupEnabled: boolean
  followupSteps: number
  followupDelayDays: number
  loopCooldownDays: number
  sendDays: number[]
  sendHourStart: number
  sendHourEnd: number
  maxPerDay: number
  contactsPerWeek: number
  monthlyEmailBudget: number | null
  startDate: Date
  maxDays?: number
}): ContactScheduleResult {
  const byDay = new Map<string, ContactAssignment[]>()
  const flat: ContactAssignment[] = []
  if (contacts.length === 0 || maxPerDay <= 0 || sendDays.length === 0 || contactsPerWeek <= 0) {
    return { byDay, flat, totalScheduled: 0, unscheduled: 0, endDate: null }
  }

  const byBrand = new Map<string, ContactInput[]>()
  for (const c of contacts) {
    const list = byBrand.get(c.brandId) || []
    list.push(c)
    byBrand.set(c.brandId, list)
  }
  const brandQueues = Array.from(byBrand.values())
  const interleaved: ContactInput[] = []
  let maxLen = 0
  for (const q of brandQueues) maxLen = Math.max(maxLen, q.length)
  for (let i = 0; i < maxLen; i++) {
    for (const q of brandQueues) {
      if (i < q.length) interleaved.push(q[i])
    }
  }

  const sendDaySet = new Set(sendDays)
  let initialsLeftQueue = [...interleaved]
  const pending: Array<{ contact: ContactInput; dueAfter: Date; step: number; cycle: number }> = []
  const pendingRe: Array<{ contact: ContactInput; dueAfter: Date; cycle: number }> = []

  const horizon = new Date(startDate)
  horizon.setDate(horizon.getDate() + maxDays)

  const sendsPerCyclePerEmail = 1 + followupSteps
  const cycleLen = loopCooldownDays
  const dailyTarget = Math.max(1, Math.ceil(contactsPerWeek / sendDays.length))
  const steadyStateRate = (contacts.length > 0 && cycleLen > 0)
    ? Math.max(1, Math.ceil(contacts.length * sendsPerCyclePerEmail * 7 / (cycleLen * sendDays.length)))
    : maxPerDay
  const dailyCap = Math.min(maxPerDay, dailyTarget, steadyStateRate)
  const cooldownMonths = Math.max(1, Math.round(loopCooldownDays / 30))

  function scheduleAfterInitial(contact: ContactInput, initialDate: Date, cycle: number) {
    if (followupEnabled && followupSteps > 0) {
      for (let s = 1; s <= followupSteps; s++) {
        const due = new Date(initialDate)
        due.setDate(due.getDate() + followupDelayDays * s)
        pending.push({ contact, dueAfter: due, step: s, cycle })
      }
    }
    const reDue = addMonthsClamped(initialDate, cooldownMonths)
    if (reDue <= horizon) {
      pendingRe.push({ contact, dueAfter: reDue, cycle: cycle + 1 })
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

  function assignOnDay(contact: ContactInput, kind: ContactAssignmentKind, cycle: number, step?: number) {
    const dKey = dateKey(cursor)
    const dayList = byDay.get(dKey) || []
    const hourWindow = Math.max(1, sendHourEnd - sendHourStart)
    const slot = dayList.length
    const slotsTotal = Math.max(dailyCap, slot + 1)
    const offsetH = ((slot + 0.5) / slotsTotal) * hourWindow
    const hour = Math.floor(sendHourStart + offsetH)
    const minute = Math.floor((sendHourStart + offsetH - hour) * 60)
    const datetime = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), hour, minute, 0)
    const a: ContactAssignment = { brandId: contact.brandId, email: contact.email, datetime, kind, step, cycle }
    dayList.push(a)
    byDay.set(dKey, dayList)
    flat.push(a)
  }

  for (let i = 0; i < maxDays && (initialsLeftQueue.length > 0 || pending.length > 0 || pendingRe.length > 0); i++) {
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
      const brandsToday = new Set<string>()

      // Anti-spam: 1 email por brand POR DIA. Se a única opção disponível é
      // pra uma brand já tocada hoje, NÃO manda — adia pro próximo dia. Antes
      // tinha fallback `pickIdx = 0` que disparava na mesma brand mesmo assim,
      // fazendo cluster de N emails pra um único receiver (Mimecast/Gmail veem
      // como spam e bouncam todos com 554 security policies).
      function tryFireFollowup(): boolean {
        const idx = pending.findIndex((f) => f.dueAfter <= cursor && !brandsToday.has(f.contact.brandId))
        if (idx === -1) return false
        const p = pending.splice(idx, 1)[0]
        assignOnDay(p.contact, "followup", p.cycle, p.step)
        brandsToday.add(p.contact.brandId)
        followupCount++
        return true
      }
      function tryFireInitial(): boolean {
        const reIdx = pendingRe.findIndex((r) => r.dueAfter <= cursor && !brandsToday.has(r.contact.brandId))
        if (reIdx !== -1) {
          const re = pendingRe.splice(reIdx, 1)[0]
          assignOnDay(re.contact, "re-initial", re.cycle)
          brandsToday.add(re.contact.brandId)
          scheduleAfterInitial(re.contact, cursor, re.cycle)
          initialCount++
          return true
        }
        if (initialsLeftQueue.length > 0) {
          const pickIdx = initialsLeftQueue.findIndex((c) => !brandsToday.has(c.brandId))
          if (pickIdx === -1) return false
          const contact = initialsLeftQueue.splice(pickIdx, 1)[0]
          assignOnDay(contact, "initial", 1)
          brandsToday.add(contact.brandId)
          scheduleAfterInitial(contact, cursor, 1)
          initialCount++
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
        weeklyUsed.set(wk, used + dayTotal)
        monthlyUsed.set(mk, usedMonth + dayTotal)
        lastFilled = new Date(cursor)
        totalScheduled += dayTotal
      }
    }
    cursor.setDate(cursor.getDate() + 1)
  }

  flat.sort((a, b) => a.datetime.getTime() - b.datetime.getTime())
  for (const list of byDay.values()) {
    list.sort((a, b) => a.datetime.getTime() - b.datetime.getTime())
  }

  return {
    byDay, flat, totalScheduled,
    unscheduled: initialsLeftQueue.length + pending.length + pendingRe.length,
    endDate: lastFilled,
  }
}
