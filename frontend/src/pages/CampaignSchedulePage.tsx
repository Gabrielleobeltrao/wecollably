import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Link, useNavigate } from "react-router-dom"
import {
  Megaphone, Calendar,
} from "lucide-react"
import {
  listCampaigns, getCampaign, getBrand,
  type CampaignDetail, type Brand,
} from "../lib/api"
import { gradientFromString, initialOf } from "../lib/brandAvatar"
import { dateKey } from "../lib/campaignSchedule"
import { toPublicUrl } from "../lib/api"
import {
  buildContactSchedule,
  type ContactScheduleResult, type ContactAssignmentKind, type ContactAssignment, type ContactInput,
} from "../lib/contactSchedule"

const HARD_DAILY_CAP = 15

// Mascara emails na UI
function maskEmail(email: string): string {
  if (typeof email !== "string" || !email.includes("@")) return "***"
  const [local, domain] = email.split("@")
  if (!local || !domain) return "***"
  const visible = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1)
  return `${visible}***@${domain}`
}

function fmtTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
}

const KIND_CONFIG: Record<ContactAssignmentKind, { color: string; bg: string; border: string; label: string; short: string }> = {
  initial:      { color: "text-[#5e51a8]",   bg: "bg-[#f0eaff]",   border: "border-[#e9e3ff]", label: "Initial",      short: "INIT" },
  followup:     { color: "text-[#bf2d99]",   bg: "bg-[#fff1f8]",   border: "border-pink-200",  label: "Follow-up",    short: "FU" },
  "re-initial": { color: "text-emerald-700", bg: "bg-emerald-50",  border: "border-emerald-200", label: "Re-initial", short: "RE" },
}

export function buildCampaignScheduleProjection(
  campaign: CampaignDetail,
  accountMonthlyEmailLimit: number | null,
  referenceDate = new Date(),
): ContactScheduleResult {
  const todayStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())
  const configuredStart = campaign.schedule?.startDate ? new Date(campaign.schedule.startDate) : todayStart
  const firstStart = configuredStart > todayStart ? configuredStart : todayStart
  const pendingContacts: ContactInput[] = []
  const knownFollowups: ContactAssignment[] = []
  const schedulable = campaign.status === "active" || campaign.status === "paused" || campaign.status === "draft"
  const followupSteps = campaign.followup?.enabled
    ? (campaign.aiGeneration?.enabled
        ? Number(campaign.followup.steps) || 0
        : (campaign.followup.templateIds || []).filter(Boolean).length)
    : 0
  const followupDelayDays = campaign.followup?.delayDays ?? 7
  const sendDays = campaign.schedule?.sendDays || [1, 2, 3, 4, 5]

  function nextSendWindow(from: Date) {
    const date = new Date(Math.max(from.getTime(), firstStart.getTime()))
    date.setHours(campaign.schedule?.sendHourStart ?? 9, 0, 0, 0)
    while (!sendDays.includes(date.getDay())) date.setDate(date.getDate() + 1)
    return date
  }

  function addKnown(contact: ContactInput, datetime: Date, kind: ContactAssignmentKind, cycle: number, step?: number) {
    knownFollowups.push({ ...contact, datetime: nextSendWindow(datetime), kind, cycle, step })
  }

  for (const item of campaign.queue || []) {
    for (const email of item.emails || []) {
      const contact = { brandId: String(item.brandId), email }
      const state = campaign.contactState?.[contact.brandId]?.[email.toLowerCase()]
      if (state?.state === "replied" || state?.paused || !schedulable) continue
      if (state?.state === "sent") {
        if (state.nextFollowupAt) {
          const due = new Date(state.nextFollowupAt)
          addKnown(contact, due < todayStart ? todayStart : due, "followup", state.cycle || 1, (state.followupIndex || 0) + 1)
        } else if (campaign.status === "paused" && state.stopReason === "campaign_paused" && (state.followupIndex || 0) < (state.followupMax || 0)) {
          const remaining = (state.followupMax || 0) - (state.followupIndex || 0)
          for (let i = 1; i <= remaining; i++) {
            const due = new Date(todayStart)
            due.setDate(due.getDate() + followupDelayDays * i)
            addKnown(contact, due, "followup", state.cycle || 1, (state.followupIndex || 0) + i)
          }
        } else if (state.blockReason === "cycle" && state.blockedUntil) {
          const due = new Date(state.blockedUntil)
          if (due >= todayStart) addKnown(contact, due, "re-initial", (state.cycle || 1) + 1)
        }
        continue
      }
      pendingContacts.push(contact)
    }
  }

  const campaignBudget = accountMonthlyEmailLimit !== null
    ? Math.floor(accountMonthlyEmailLimit * (campaign.campaignQuotaPct ?? 0.8))
    : null
  const combined = buildContactSchedule({
    contacts: pendingContacts,
    followupEnabled: !!campaign.followup?.enabled,
    followupSteps,
    followupDelayDays,
    loopCooldownDays: campaign.schedule?.loopCooldownDays ?? 30,
    sendDays,
    sendHourStart: campaign.schedule?.sendHourStart ?? 9,
    sendHourEnd: campaign.schedule?.sendHourEnd ?? 18,
    maxPerDay: HARD_DAILY_CAP,
    contactsPerWeek: campaign.schedule?.contactsPerWeek ?? 5,
    monthlyEmailBudget: campaignBudget,
    startDate: firstStart,
  })
  for (const assignment of knownFollowups) {
    const key = dateKey(assignment.datetime)
    combined.byDay.set(key, [...(combined.byDay.get(key) || []), assignment])
    combined.flat.push(assignment)
    combined.totalScheduled++
  }
  combined.flat.sort((a, b) => a.datetime.getTime() - b.datetime.getTime())
  for (const assignments of combined.byDay.values()) assignments.sort((a, b) => a.datetime.getTime() - b.datetime.getTime())
  return combined
}

// ============================================================
// CampaignScheduleView — o conteúdo do schedule (calendário + detalhe do
// dia). Recebe a campanha já carregada pra poder viver tanto na página
// quanto num modal, sem refazer o fetch nem duplicar o layout.
// ============================================================
export function CampaignScheduleView({ campaign, brands, compact = false, leadingContent }: {
  campaign: CampaignDetail
  brands: Record<string, Brand | null>
  compact?: boolean
  leadingContent?: ReactNode
}) {
  const [viewDate, setViewDate] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  const today = useMemo(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), d.getDate())
  }, [])

  // Limite mensal da conta (vem do localStorage user)
  const accountMonthlyEmailLimit = useMemo<number | null>(() => {
    try {
      const u = JSON.parse(localStorage.getItem("user") || "null") || {}
      return typeof u.emailsPerMonthLimit === "number" && u.emailsPerMonthLimit > 0
        ? u.emailsPerMonthLimit
        : null
    } catch { return null }
  }, [])

  // Roda o engine de contact-level scheduling
  const schedule: ContactScheduleResult | null = useMemo(() => {
    if (!campaign) return null
    return buildCampaignScheduleProjection(campaign, accountMonthlyEmailLimit, today)
  }, [campaign, today, accountMonthlyEmailLimit])

  // Grid 6×7 do mês visível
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
  const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"]

  // Assignments do dia selecionado (default = hoje)
  const firstUpcomingDay = schedule?.flat.find((assignment) => assignment.datetime >= today)?.datetime || schedule?.flat[0]?.datetime
  const selectedKey = selectedDay || (firstUpcomingDay ? dateKey(firstUpcomingDay) : dateKey(today))

  useEffect(() => {
    if (selectedDay || !firstUpcomingDay) return
    setViewDate(new Date(firstUpcomingDay.getFullYear(), firstUpcomingDay.getMonth(), 1))
  }, [selectedDay, firstUpcomingDay?.getFullYear(), firstUpcomingDay?.getMonth()])
  const selectedAssignments = schedule?.byDay.get(selectedKey) || []
  const selectedDate = (() => {
    const [y, m, d] = selectedKey.split("-").map(Number)
    return new Date(y, m - 1, d)
  })()

  function prevMonth() { setViewDate(new Date(year, month - 1, 1)) }
  function nextMonth() { setViewDate(new Date(year, month + 1, 1)) }
  function goToday()   { setViewDate(new Date(today.getFullYear(), today.getMonth(), 1)); setSelectedDay(dateKey(today)) }

  // Sem queue não há o que projetar (campanha recém-criada, por exemplo).
  if (!schedule) {
    return (
      <p className="text-xs text-[#98a2b3] italic text-center py-10">
        Nothing scheduled yet — pick contacts to see the plan.
      </p>
    )
  }

  return (
    <>
      {campaign.status !== "active" && campaign.status !== "completed" && campaign.status !== "archived" && (
        <div className="mb-3 rounded-xl border border-[#e9e3ff] bg-[#faf7ff] px-3 py-2 text-[11px] text-[#64748b]">
          <strong className="text-[#5e51a8]">Schedule preview.</strong> {campaign.status === "draft" ? "These are projected send dates; nothing goes out until you launch the campaign." : "The campaign is paused. Dates show the projected sequence if you resume it now."}
        </div>
      )}
      {schedule.totalScheduled === 0 && (
        <div className="mb-3 rounded-xl border border-dashed border-[#e6e8ec] bg-[#fafbfc] px-3 py-2 text-[11px] text-[#64748b]">
          {campaign.status === "completed"
            ? "This campaign is complete, so it has no upcoming sends."
            : campaign.status === "archived"
              ? "Archived campaigns do not have upcoming sends."
              : "No upcoming sends are in this schedule. Add contacts or resume paused contacts, or check their status in the campaign sequence."}
        </div>
      )}
      <div className={`grid min-h-0 grid-cols-1 items-stretch gap-2.5 ${compact && leadingContent ? "lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.3fr)_minmax(0,1.3fr)]" : compact ? "grid-cols-1" : "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"}`}>
        {leadingContent}
        {/* ===== Coluna do meio: calendário mensal ===== */}
        <section className={`order-1 h-full min-w-0 rounded-2xl border border-[#e6e8ec] bg-white flex flex-col ${compact ? "gap-2 p-3" : "gap-3 p-4"} lg:order-none`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[#5e51a8]">
              <Calendar size={14} />
              <span className="text-xs font-bold text-[#2f2b54]">Month view</span>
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
              const k = dateKey(date)
              const list = schedule.byDay.get(k) || []
              const counts = list.reduce(
                (acc, a) => {
                  if (a.kind === "initial" || a.kind === "re-initial") acc.initial++
                  else if (a.kind === "followup") acc.followup++
                  return acc
                },
                { initial: 0, followup: 0 },
              )
              const total = counts.initial + counts.followup
              const isToday = k === dateKey(today)
              const isSelected = k === selectedKey
              const hasSends = total > 0 && inMonth
              const baseCls = "aspect-square rounded-md flex flex-col items-center justify-center transition relative leading-none p-0.5 cursor-pointer"
              let cls = ""
              if (!inMonth) {
                cls = "text-[#cbd5e1] text-[10px] font-semibold cursor-default"
              } else if (isSelected) {
                cls = "bg-[#5e51a8] text-white ring-2 ring-[#5e51a8]/40 ring-offset-1 font-bold"
              } else if (isToday) {
                cls = "bg-[#f0eaff] text-[#5e51a8] ring-2 ring-[#5e51a8]/30 ring-offset-1 font-bold text-[10px]"
              } else if (hasSends) {
                cls = "bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] text-[10px] font-semibold hover:ring-2 hover:ring-[#5e51a8]/20"
              } else {
                cls = "text-[#64748b] text-[10px] font-semibold hover:bg-[#f8f9fb]"
              }
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => inMonth && setSelectedDay(k)}
                  disabled={!inMonth}
                  className={`${baseCls} ${cls}`}
                  title={hasSends ? `${counts.initial} initial · ${counts.followup} follow-up` : undefined}
                >
                  <span className={hasSends ? "text-[9px] opacity-70" : ""}>{date.getDate()}</span>
                  {hasSends && (
                    <span className="text-[11px] font-bold tabular-nums leading-none flex items-baseline gap-0.5">
                      {counts.initial > 0 && (
                        <span className={isSelected ? "text-white" : "text-[#5e51a8]"}>{counts.initial}</span>
                      )}
                      {counts.initial > 0 && counts.followup > 0 && (
                        <span className={isSelected ? "text-white/60" : "text-[#cbd5e1]"}>·</span>
                      )}
                      {counts.followup > 0 && (
                        <span className={isSelected ? "text-white" : "text-[#bf2d99]"}>{counts.followup}</span>
                      )}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Legend compacta */}
          <div className="border-t border-[#f0f2f6] pt-2 text-[10px] text-[#98a2b3] flex items-center gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-[#5e51a8]" /> Selected
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-gradient-to-br from-[#f7f3ff] to-[#fff1f8] border border-[#e9e3ff]" /> Has sends
            </span>
            <span>
              Numbers: <strong className="text-[#5e51a8]">init</strong> · <strong className="text-[#bf2d99]">fu</strong>
            </span>
          </div>

        </section>

        {/* ===== Coluna direita: detalhe do dia selecionado ===== */}
        <section className="order-2 flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-[#e6e8ec] bg-white lg:order-none">
          <div className={`${compact ? "px-3 pt-3 pb-2" : "px-4 pt-4 pb-3"} shrink-0 border-b border-[#f0f2f6]`}>
            <div className="text-[10px] font-bold text-[#98a2b3] uppercase tracking-wider">
              {selectedDate.toLocaleDateString(undefined, { weekday: "long" })}
            </div>
            <div className="text-base font-bold text-[#2f2b54] mt-0.5">
              {selectedDate.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
            </div>
            <div className="text-[11px] text-[#64748b] mt-1 flex items-center gap-2 flex-wrap">
              <span className="tabular-nums">
                <strong className="text-[#5e51a8]">{selectedAssignments.filter((a) => a.kind === "initial" || a.kind === "re-initial").length}</strong> initial
              </span>
              <span>·</span>
              <span className="tabular-nums">
                <strong className="text-[#bf2d99]">{selectedAssignments.filter((a) => a.kind === "followup").length}</strong> follow-up
              </span>
              <span>·</span>
              <span className="tabular-nums">
                <strong className="text-[#2f2b54]">{selectedAssignments.length}</strong> total
              </span>
            </div>
          </div>

          {selectedAssignments.length === 0 ? (
            <div className={`flex flex-col items-center justify-center text-center px-4 ${compact ? "py-6" : "py-12"}`}>
              <Calendar size={28} className="text-[#cbd5e1]" />
              <p className="mt-3 text-sm text-[#64748b]">No sends this day.</p>
            </div>
          ) : (
            <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain divide-y divide-[#f0f2f6]">
              {selectedAssignments.map((a, i) => {
                const brand = brands[a.brandId]
                const name = brand?.name || `Brand ${a.brandId.slice(-6)}`
                const imgUrl = brand?.imageUrl ? toPublicUrl(brand.imageUrl) : null
                const cfg = KIND_CONFIG[a.kind]
                // Range de horas: do timestamp do slot até o próximo (ou
                // 30min depois se for o último). Dá uma janela tipo
                // "9:00 – 10:30" em vez de hora pontual.
                const next = selectedAssignments[i + 1]
                const endTime = next
                  ? next.datetime
                  : new Date(a.datetime.getTime() + 30 * 60 * 1000)
                return (
                  <li key={i} className={`${compact ? "px-2.5 py-2 gap-2" : "px-4 py-3 gap-3"} hover:bg-[#fafbfc] transition flex items-center`}>
                    {/* Range de horas */}
                    <div className="shrink-0 w-20 text-right">
                      <div className="text-[11px] font-bold text-[#2f2b54] tabular-nums leading-tight">
                        {fmtTime(a.datetime)}
                      </div>
                      <div className="text-[9px] text-[#98a2b3] tabular-nums leading-tight">
                        – {fmtTime(endTime)}
                      </div>
                    </div>
                    {/* Avatar brand — foto se houver, gradient+letra como fallback */}
                    <div className={`w-8 h-8 rounded-full shrink-0 overflow-hidden flex items-center justify-center ${
                      imgUrl ? "bg-gray-200" : `bg-gradient-to-br ${gradientFromString(name)}`
                    }`}>
                      {imgUrl ? (
                        <img src={imgUrl} alt={name} className="w-full h-full object-cover" loading="lazy" />
                      ) : (
                        <span className="text-white text-[10px] font-bold">{initialOf(name)}</span>
                      )}
                    </div>
                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-[#2f2b54] truncate">{name}</span>
                        <span className={`text-[9px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 ${cfg.bg} ${cfg.color}`}>
                          {a.kind === "followup" && a.step ? `${cfg.short} #${a.step}` : a.kind === "re-initial" ? `${cfg.short} · cycle ${a.cycle}` : cfg.short}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#64748b] mt-0.5 tabular-nums">
                        {maskEmail(a.email)}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}

// ============================================================
// CampaignSchedulePage — rota /campaigns/schedule. Mantida pra links diretos
// e refresh; o caminho normal agora é o modal, aberto do próprio dashboard.
// ============================================================
export default function CampaignSchedulePage() {
  const navigate = useNavigate()
  const { campaign, brands, loading, err } = useCampaignWithBrands()

  return (
    <main className="flex flex-col w-full px-4 lg:px-10 pb-10">
      <div className="mt-10 flex items-center gap-3 flex-wrap">
        <div className="w-9 h-9 rounded-full bg-[#f0eaff] text-[#5e51a8] flex items-center justify-center shrink-0">
          <Calendar size={16} />
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold text-[#2f2b54] flex items-center gap-2 truncate">
            <Megaphone size={18} className="text-[#5e51a8]" /> Campaign schedule
          </h1>
          <p className="text-xs text-[#64748b] mt-1">
            Day-by-day plan. Multi-contact brands spread out.
          </p>
        </div>
        <Link
          to="/campaigns"
          className="h-10 px-4 rounded-full border border-[#e6e8ec] text-sm font-bold text-[#64748b] hover:bg-[#f0f2f6] inline-flex items-center"
        >
          Back to dashboard
        </Link>
      </div>

      {loading && <p className="mt-8 text-sm text-[#64748b] text-center py-12">Loading…</p>}
      {err && (
        <div className="mt-6 rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{err}</div>
      )}
      {!loading && !err && !campaign && (
        <div className="mt-8 rounded-2xl border-2 border-dashed border-[#e6e8ec] bg-[#fafbfc] p-8 text-center">
          <p className="text-sm text-[#64748b]">No campaign yet.</p>
          <button onClick={() => navigate("/campaigns")} className="mt-4 text-xs font-bold text-[#5e51a8] hover:underline">
            → Go to campaigns
          </button>
        </div>
      )}

      {!loading && campaign && (
        <div className="mt-6">
          <CampaignScheduleView campaign={campaign} brands={brands} />
        </div>
      )}
    </main>
  )
}

// Loader compartilhado: pega a campanha prioritária + as brands dela.
function useCampaignWithBrands() {
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null)
  const [brands, setBrands] = useState<Record<string, Brand | null>>({})
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    listCampaigns()
      .then(async (items) => {
        if (!alive) return
        const order: Record<string, number> = {
          active: 0, paused: 1, draft: 2, completed: 3, archived: 4,
        }
        const sorted = [...items].sort((a, b) => (order[a.status] ?? 99) - (order[b.status] ?? 99))
        const top = sorted[0]
        if (!top) { setCampaign(null); return }
        const detail = await getCampaign(top._id)
        if (!alive) return
        setCampaign(detail)
        const results = await Promise.allSettled(detail.brandIds.map((id) => getBrand(id)))
        if (!alive) return
        const map: Record<string, Brand | null> = {}
        detail.brandIds.forEach((id, i) => {
          const r = results[i]
          map[id] = r.status === "fulfilled" ? r.value : null
        })
        setBrands(map)
      })
      .catch((e) => alive && setErr(e?.message || "Failed to load"))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])

  return { campaign, brands, loading, err }
}
