import { useMemo, useState } from "react"
import { Calendar } from "lucide-react"
import { dateKey, type CampaignSchedulePreview } from "../lib/campaignSchedule"

export default function CampaignCalendar({
  sendDays, sendHourStart, sendHourEnd,
  totalBrands, maxPerDay,
  schedulePreview, today,
  showExtras = true,
}: {
  sendDays: number[]
  sendHourStart: number
  sendHourEnd: number
  totalBrands: number
  maxPerDay: number
  schedulePreview: CampaignSchedulePreview
  today: Date
  // Quando false esconde SEND HOURS + BRANDS no stats — usado quando essas
  // informações já aparecem em outro lugar da página (evita duplicação).
  showExtras?: boolean
}) {
  const [viewDate, setViewDate] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })

  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()
  const firstOfMonth = new Date(year, month, 1)
  const startOffset = firstOfMonth.getDay()
  const gridStart = new Date(year, month, 1 - startOffset)
  const cells: Array<{ date: Date; inMonth: boolean }> = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart)
    d.setDate(gridStart.getDate() + i)
    cells.push({ date: d, inMonth: d.getMonth() === month })
  }
  const monthLabel = viewDate.toLocaleDateString(undefined, { month: "long", year: "numeric" })

  function prevMonth() { setViewDate(new Date(year, month - 1, 1)) }
  function nextMonth() { setViewDate(new Date(year, month + 1, 1)) }
  function goToday()   { setViewDate(new Date(today.getFullYear(), today.getMonth(), 1)) }

  function classifyDay(date: Date): {
    kind: "past" | "today" | "scheduled" | "available" | "off" | "ended"
    initial: number
    followup: number
  } {
    const sched = schedulePreview.map.get(dateKey(date))
    const isToday = date.getTime() === today.getTime()
    const inSendDay = sendDays.includes(date.getDay())
    const beyondEnd = schedulePreview.endDate ? date > schedulePreview.endDate : false

    if (date < today && !sched) return { kind: "past", initial: 0, followup: 0 }
    if (sched) {
      return {
        kind: isToday ? "today" : "scheduled",
        initial: sched.initial,
        followup: sched.followup,
      }
    }
    if (isToday) return { kind: "today", initial: 0, followup: 0 }
    if (beyondEnd) return { kind: "ended", initial: 0, followup: 0 }
    if (inSendDay) return { kind: "available", initial: 0, followup: 0 }
    return { kind: "off", initial: 0, followup: 0 }
  }

  const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"]

  const monthStats = useMemo(() => {
    let initial = 0
    let followup = 0
    let peak = 0
    for (const [key, v] of schedulePreview.map.entries()) {
      const y = Number(key.slice(0, 4))
      const m = Number(key.slice(5, 7)) - 1
      if (y === year && m === month) {
        initial += v.initial
        followup += v.followup
        peak = Math.max(peak, v.initial + v.followup)
      }
    }
    return { initial, followup, peak }
  }, [schedulePreview, year, month])
  const endLabel = schedulePreview.endDate
    ? schedulePreview.endDate.toLocaleDateString(undefined, { day: "numeric", month: "short" })
    : "—"
  const monthShort = viewDate.toLocaleDateString(undefined, {
    month: "short",
    ...(year !== today.getFullYear() ? { year: "2-digit" } : {}),
  })

  return (
    <div className="h-full rounded-2xl border border-[#e6e8ec] bg-white p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 text-[#5e51a8]">
          <Calendar size={14} />
          <span className="text-xs font-bold text-[#2f2b54]">Schedule preview</span>
        </div>
        <button
          type="button"
          onClick={goToday}
          className="text-[10px] font-bold text-[#5e51a8] hover:underline"
        >
          Today
        </button>
      </div>

      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={prevMonth}
          aria-label="Previous month"
          className="w-7 h-7 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]"
        >
          ‹
        </button>
        <span className="text-xs font-bold text-[#2f2b54] capitalize">{monthLabel}</span>
        <button
          type="button"
          onClick={nextMonth}
          aria-label="Next month"
          className="w-7 h-7 rounded-full hover:bg-[#f0f2f6] flex items-center justify-center text-[#64748b]"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {DAY_LABELS.map((d, i) => (
          <div key={i} className="text-[9px] font-bold uppercase tracking-wider text-[#98a2b3]">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map(({ date, inMonth }, i) => {
          const { kind, initial, followup } = classifyDay(date)
          const total = initial + followup
          const baseCls = "aspect-square rounded-md flex flex-col items-center justify-center transition relative leading-none p-0.5"
          let cls = ""
          if (!inMonth) {
            cls = "text-[#cbd5e1] text-[10px] font-semibold"
          } else if (kind === "past") {
            cls = "text-[#cbd5e1] text-[10px] font-semibold"
          } else if (kind === "today" && total > 0) {
            cls = "bg-[#5e51a8] text-white ring-2 ring-[#5e51a8]/30 ring-offset-1 font-bold"
          } else if (kind === "today") {
            cls = "bg-[#f0eaff] text-[#5e51a8] ring-2 ring-[#5e51a8]/30 ring-offset-1 font-bold text-[10px]"
          } else if (kind === "scheduled" || kind === "available") {
            cls = "bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] text-[10px] font-semibold"
          } else if (kind === "ended") {
            cls = "text-[#cbd5e1] line-through text-[10px] font-semibold"
          } else {
            cls = "text-[#64748b] text-[10px] font-semibold"
          }
          const hasSends = total > 0 && inMonth
          const isToday = kind === "today"
          return (
            <div key={i} className={`${baseCls} ${cls}`} title={
              hasSends ? `${initial} initial · ${followup} follow-up` : undefined
            }>
              <span className={hasSends ? "text-[9px] opacity-70" : ""}>{date.getDate()}</span>
              {hasSends && (
                <span className="text-[12px] font-bold tabular-nums leading-none flex items-baseline gap-0.5">
                  {initial > 0 && (
                    <span className={isToday ? "text-white" : "text-[#5e51a8]"}>{initial}</span>
                  )}
                  {initial > 0 && followup > 0 && (
                    <span className={isToday ? "text-white/60" : "text-[#cbd5e1]"}>·</span>
                  )}
                  {followup > 0 && (
                    <span className={isToday ? "text-white" : "text-[#bf2d99]"}>{followup}</span>
                  )}
                </span>
              )}
            </div>
          )
        })}
      </div>

      <div className="border-t border-[#f0f2f6] pt-3 flex flex-col gap-1.5 text-[10px] text-[#64748b]">
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-[#5e51a8]" />
          <span>Today</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] border border-[#e9e3ff]" />
          <span>Available send day</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded bg-white border border-[#e6e8ec]" />
          <span>Off day (sender disabled)</span>
        </div>
        <div className="text-[9px] text-[#98a2b3] pl-4 flex items-baseline gap-1.5">
          <span>Numbers:</span>
          <strong className="text-[#5e51a8]">initial</strong>
          <span>·</span>
          <strong className="text-[#bf2d99]">follow-up</strong>
        </div>
      </div>

      {/* Stats footer só aparece quando showExtras=true (Configure page).
          No dashboard de Campaigns esses números já estão nos stat tiles
          e no Schedule info card, então escondemos pra evitar duplicação. */}
      {showExtras && (
        <div className="border-t border-[#f0f2f6] pt-3 grid grid-cols-2 gap-2 text-[10px]">
          <div>
            <div className="font-bold text-[#98a2b3] uppercase tracking-wider">
              Initials <span className="text-[#cbd5e1] font-normal normal-case">· {monthShort}</span>
            </div>
            <div className="text-sm font-bold text-[#5e51a8] tabular-nums">{monthStats.initial || "—"}</div>
          </div>
          <div>
            <div className="font-bold text-[#98a2b3] uppercase tracking-wider">
              Follow-ups <span className="text-[#cbd5e1] font-normal normal-case">· {monthShort}</span>
            </div>
            <div className="text-sm font-bold text-[#bf2d99] tabular-nums">{monthStats.followup || "—"}</div>
          </div>
          <div>
            <div className="font-bold text-[#98a2b3] uppercase tracking-wider">Peak day</div>
            <div className="text-sm font-bold text-[#2f2b54] tabular-nums">
              {monthStats.peak || "—"}<span className="text-[#98a2b3] font-normal text-[9px]"> /{maxPerDay}</span>
            </div>
          </div>
          <div>
            <div className="font-bold text-[#98a2b3] uppercase tracking-wider">Ends</div>
            <div className="text-sm font-bold text-[#2f2b54] tabular-nums">{endLabel}</div>
          </div>
          <div>
            <div className="font-bold text-[#98a2b3] uppercase tracking-wider">Send hours</div>
            <div className="text-sm font-bold text-[#2f2b54] tabular-nums">
              {String(sendHourStart).padStart(2, "0")}–{String(sendHourEnd).padStart(2, "0")}
            </div>
          </div>
          <div>
            <div className="font-bold text-[#98a2b3] uppercase tracking-wider">Brands</div>
            <div className="text-sm font-bold text-[#2f2b54] tabular-nums">
              {totalBrands || "—"}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
