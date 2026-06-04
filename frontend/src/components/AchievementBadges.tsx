import React, { useEffect, useMemo, useState } from "react"
import type { PlanName } from "../lib/api"
import { hasFollowups } from "../lib/api"

/** ---------------- Types ---------------- */
export type AchievementsInput = {
  totalEmailsSent: number
  monthEmailsSent: number
  emailsPerMonthLimit: number
  totalFollowupEmailsSent: number
  monthFollowupsSent: number
}

type Plan = PlanName

type Band = {
  label: "Basic" | "Pro"
  thresholds: number[]          // ascending (e.g., [5, 20, 50])
  titles?: string[]             // per-tier titles (same length as thresholds)
  descriptions?: string[]       // per-tier descriptions (optional)
  proOnly?: boolean             // true => progress only if plan === "pro"
}

type Track = {
  id: "emails" | "followups" | "monthly"
  icon: React.ReactNode
  metric: (s: AchievementsInput) => number
  bands: Band[]
  doneTitle?: string
  doneDescription?: string
}

type BandState = {
  bandIndex: number
  label: Band["label"]
  earnedCount: number           // how many tiers completed in this band
  totalTiers: number
  nextIndex: number             // -1 if band completed
  progress: number              // 0..1 within current tier
  target?: number
  currentValue: number
  title: string
  description: string
  isDone: boolean
  isLockedByPlan: boolean
}

type CompletedItem = {
  id: string
  trackId: Track["id"]
  bandLabel: Band["label"]
  kind: "tier" | "band"
  tierIndex?: number
  threshold?: number
  metricValue?: number
  at: number
}

/** --------------- Icons ----------------- */
const MailIcon = (
  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M4 6h16v12H4z" />
    <path d="m4 7 8 6 8-6" />
  </svg>
)
const LightningIcon = (
  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M13 3 4 14h7l-1 7 9-11h-7l1-7Z" />
  </svg>
)
const TargetIcon = (
  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="2" />
  </svg>
)

/** ------------- Brand Colors ------------ */
const BRAND_DONE = "#e87428"
const BRAND_GRADIENT = "linear-gradient(90deg, #5e51a8, #bf2d99, #e87428, #f3bf3f)"
const SOFT_PURPLE = "#f7f6ff"
const SOFT_PURPLE_BORDER = "#e7e6ff"

/** -------------- Tracks (EN) ------------ */
const TRACKS: Track[] = [
  {
    id: "emails",
    icon: MailIcon,
    metric: (s) => s.totalEmailsSent,
    bands: [
      {
        label: "Basic",
        thresholds: [5, 20, 50],
        titles: ["5 Emails", "20 Emails", "50 Emails"],
        descriptions: ["Solid start.", "Good rhythm.", "Basic track completed."],
      },
      {
        label: "Pro",
        thresholds: [100, 200, 400],
        titles: ["100 Emails", "200 Emails", "400 Emails"],
        descriptions: ["Pro warm-up.", "High output.", "Advanced level."],
        proOnly: true,
      },
    ],
    doneTitle: "Email Legend",
    doneDescription: "You completed all email tracks (Basic + Pro).",
  },
  {
    id: "followups",
    icon: LightningIcon,
    metric: (s) => s.totalFollowupEmailsSent,
    bands: [
      {
        label: "Basic",
        thresholds: [5, 15, 30],
        titles: ["5 Follow-ups", "15 Follow-ups", "30 Follow-ups"],
        descriptions: ["Automation started.", "Momentum building.", "Basic track completed."],
      },
      {
        label: "Pro",
        thresholds: [60, 120, 240],
        titles: ["60 Follow-ups", "120 Follow-ups", "240 Follow-ups"],
        descriptions: ["Pro momentum.", "Strong engine.", "Powerhouse."],
        proOnly: true,
      },
    ],
    doneTitle: "Follow-up Master",
    doneDescription: "All follow-up tracks completed.",
  },
  {
    id: "monthly",
    icon: TargetIcon,
    metric: (s) => s.monthEmailsSent,
    bands: [
      {
        label: "Basic",
        thresholds: [5, 20, 50],
        titles: ["5 Emails this month", "20 Emails this month", "50 Emails this month"],
        descriptions: ["On the board.", "Steady pace.", "Basic monthly completed."],
      },
      {
        label: "Pro",
        thresholds: [100, 200, 400],
        titles: ["60 Emails this month", "120 Emails this month", "240 Emails this month"],
        descriptions: ["Elevated pace.", "High tempo.", "Monthly elite."],
        proOnly: true,
      },
    ],
    doneTitle: "Monthly Pace Maxed",
    doneDescription: "You maxed monthly goals (Basic + Pro).",
  },
]

/** --------- Continuous Tier Bar ---------- */
/** Single continuous bar (no markers). Custom labels below (e.g., "20 emails"). */
type ContinuousTierBarProps = {
  value: number
  thresholds: number[]
  gradient: string
  brand: string
  unitLabels: string[]  // labels to show below, same length as thresholds
}

function ContinuousTierBar({ value, thresholds, gradient, unitLabels }: ContinuousTierBarProps) {
  const max = thresholds[thresholds.length - 1] || 1
  const pct = Math.max(0, Math.min(1, value / max))

  return (
    <div className="mt-2">
      {/* continuous fill */}
      <div className="relative w-full h-2 bg-white rounded-full border border-gray-200 overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{ width: `${pct * 100}%`, background: gradient, transition: "width 300ms ease" }}
        />
      </div>

      {/* custom labels (equal columns) */}
      <div
        className="mt-1 grid text-center"
        style={{ gridTemplateColumns: `repeat(${thresholds.length}, minmax(0, 1fr))`, gap: "0.25rem" }}
      >
        {thresholds.map((t, i) => {
          const hit = value >= t
          return (
            <div
              key={i}
              className="text-[10px] leading-tight px-1 py-0.5 rounded border"
              style={{
                background: hit ? "#fff6f0" : "#f5f5f5",
                color: hit ? BRAND_DONE : "#6b7280",
                borderColor: hit ? `${BRAND_DONE}4D` : "#e5e7eb",
              }}
            >
              {unitLabels[i]}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** --------------- Helpers ---------------- */
function computeBandStates(track: Track, s: AchievementsInput, plan: Plan): BandState[] {
  const v = track.metric(s)
  return track.bands.map((band, idx) => {
    const totalTiers = band.thresholds.length
    const isLockedByPlan = !!band.proOnly && !hasFollowups(plan)

    if (isLockedByPlan) {
      const title = band.titles?.[0] ?? `${band.label}`
      const description = band.descriptions?.[0] ?? "Available on Pro plan."
      return {
        bandIndex: idx,
        label: band.label,
        earnedCount: 0,
        totalTiers,
        nextIndex: 0,
        progress: 0,
        target: band.thresholds[0],
        currentValue: v,
        title,
        description,
        isDone: false,
        isLockedByPlan: true,
      }
    }

    let earnedCount = 0
    for (const t of band.thresholds) if (v >= t) earnedCount++

    const isDone = earnedCount >= totalTiers
    const nextIndex = isDone ? -1 : earnedCount

    if (isDone) {
      const title = `${band.label} • Completed`
      const description = band.descriptions?.[totalTiers - 1] ?? "Track completed."
      return {
        bandIndex: idx,
        label: band.label,
        earnedCount,
        totalTiers,
        nextIndex,
        progress: 1,
        target: undefined,
        currentValue: v,
        title,
        description,
        isDone: true,
        isLockedByPlan: false,
      }
    }

    const target = band.thresholds[nextIndex]
    const prevTarget = nextIndex > 0 ? band.thresholds[nextIndex - 1] : 0
    const range = target - prevTarget
    const progress = Math.max(0, Math.min(1, (v - prevTarget) / range))
    const title = band.titles?.[nextIndex] ?? `${band.label} • target ${target}`
    const description = band.descriptions?.[nextIndex] ?? "On your way to the next milestone."

    return {
      bandIndex: idx,
      label: band.label,
      earnedCount,
      totalTiers,
      nextIndex,
      progress,
      target,
      currentValue: v,
      title,
      description,
      isDone: false,
      isLockedByPlan: false,
    }
  })
}

const TRACK_LABEL: Record<Track["id"], string> = {
  emails: "Emails",
  followups: "Follow-ups",
  monthly: "Monthly",
}

function unitLabelList(trackId: Track["id"], thresholds: number[]): string[] {
  // build "5 emails", "20 emails", "40 emails this month", etc.
  const noun =
    trackId === "emails" ? "emails" :
    trackId === "followups" ? "follow-ups" :
    "emails"
  return thresholds.map(t => `${t} ${noun}`)
}

function statsFor(id: Track["id"], s: AchievementsInput) {
  if (id === "emails") return s.totalEmailsSent
  if (id === "followups") return s.totalFollowupEmailsSent
  return s.monthEmailsSent
}

function humanMessage(item: CompletedItem) {
  const what = TRACK_LABEL[item.trackId] ?? item.trackId
  const band = item.bandLabel
  if (item.kind === "band") {
    return `All ${what} • ${band} goals completed!`
  }
  if (item.threshold !== undefined) {
    const noun =
      item.trackId === "emails" ? "emails" :
      item.trackId === "followups" ? "follow-ups" :
      "emails this month"
    return `You sent ${item.threshold} ${noun} — ${band} Tier ${String(item.tierIndex! + 1).padStart(2, "0")} completed!`
  }
  return `${what} • ${band} • Tier ${String(item.tierIndex! + 1).padStart(2, "0")} completed!`
}

function timeShort(ts: number) {
  try {
    return new Date(ts).toLocaleString()
  } catch {
    return ""
  }
}

/** ---------------- Component -------------- */
type Props = {
  stats: AchievementsInput
  plan: Plan
  className?: string
}

export default function AchievementBadges({ stats, plan, className = "" }: Props) {
  const tracksWithBands = useMemo(
    () => TRACKS.map((t) => ({ track: t, bands: computeBandStates(t, stats, plan) })),
    [stats, plan]
  )

  const [celebrate, setCelebrate] = useState<string | null>(null)

  // Completed feed: load + derive (per-tier)
  const [completed, setCompleted] = useState<CompletedItem[]>(() => {
    try {
      const raw = localStorage.getItem("achievements.completed.v2")
      const fromLS: CompletedItem[] = raw ? JSON.parse(raw) : []
      const derivedNow: CompletedItem[] = TRACKS.flatMap((t) =>
        computeBandStates(t, stats, plan)
          .filter((b) => !b.isLockedByPlan)
          .flatMap((b) => {
            const bandCfg = t.bands[b.bandIndex]
            const items: CompletedItem[] = []
            for (let tier = 0; tier < b.earnedCount; tier++) {
              items.push({
                id: `${t.id}:${b.label}:tier-${tier + 1}`,
                trackId: t.id,
                bandLabel: b.label,
                kind: "tier",
                tierIndex: tier,
                threshold: bandCfg.thresholds[tier],
                metricValue: statsFor(t.id, stats),
                at: Date.now(),
              })
            }
            if (b.isDone) {
              items.push({
                id: `${t.id}:${b.label}:band-completed`,
                trackId: t.id,
                bandLabel: b.label,
                kind: "band",
                at: Date.now(),
              })
            }
            return items
          })
      )
      const map = new Map<string, CompletedItem>()
      ;[...fromLS, ...derivedNow].forEach((c) => map.set(c.id, c))
      return Array.from(map.values()).sort((a, b) => b.at - a.at).slice(0, 20)
    } catch {
      return []
    }
  })

  // Per-tier recording
  useEffect(() => {
    const key = "achievements.bandTiers.v3"
    const prevRaw = localStorage.getItem(key)
    const prev: Record<string, number[]> = prevRaw ? JSON.parse(prevRaw) : {}
    const now: Record<string, number[]> = {}
    let leveledUp = false
    const newlyCompleted: CompletedItem[] = []

    for (const tw of tracksWithBands) {
      const arr = tw.bands.map((b) => b.earnedCount)
      now[tw.track.id] = arr
      const prevArr = prev[tw.track.id] ?? []

      tw.bands.forEach((b, i) => {
        const before = prevArr[i] ?? 0
        if (b.earnedCount > before && !b.isLockedByPlan) {
          leveledUp = true
          const bandCfg = TRACKS.find(t => t.id === tw.track.id)!.bands[i]
          for (let tier = before; tier < b.earnedCount; tier++) {
            newlyCompleted.push({
              id: `${tw.track.id}:${b.label}:tier-${tier + 1}`,
              trackId: tw.track.id,
              bandLabel: b.label,
              kind: "tier",
              tierIndex: tier,
              threshold: bandCfg.thresholds[tier],
              metricValue: statsFor(tw.track.id, stats),
              at: Date.now(),
            })
          }
          if (b.isDone) {
            newlyCompleted.push({
              id: `${tw.track.id}:${b.label}:band-completed`,
              trackId: tw.track.id,
              bandLabel: b.label,
              kind: "band",
              at: Date.now(),
            })
          }
        }
      })
    }

    if (leveledUp) {
      setCelebrate("New achievement unlocked!")
      localStorage.setItem(key, JSON.stringify(now))

      if (newlyCompleted.length) {
        const storageKey = "achievements.completed.v2"
        const byId = new Map<string, CompletedItem>(completed.map((c) => [c.id, c]))
        newlyCompleted.forEach((c) => byId.set(c.id, c))
        const nextList = Array.from(byId.values()).sort((a, b) => b.at - a.at).slice(0, 20)
        setCompleted(nextList)
        localStorage.setItem(storageKey, JSON.stringify(nextList))
      }

      const t = setTimeout(() => setCelebrate(null), 3000)
      return () => clearTimeout(t)
    } else {
      localStorage.setItem(key, JSON.stringify(now))
    }
  }, [tracksWithBands]) // eslint-disable-line react-hooks/exhaustive-deps

  const cardBorderDone = { borderColor: `${BRAND_DONE}4D` }
  const textDone = { color: BRAND_DONE }

  return (
    <div className={`rounded-[20px] border bg-white p-4 ${className}`}>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-base font-semibold text-[#2f2b54]">Achievements</h3>
        {celebrate && (
          <span className="text-xs px-2 py-1 rounded-full" style={{ background: "#fff6f0", color: BRAND_DONE }}>
            {celebrate}
          </span>
        )}
      </div>

      {/* one column per track */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {tracksWithBands.map(({ track, bands }) => {
          const allDone = bands.every((b) => b.isDone || b.isLockedByPlan) && bands.some((b) => b.isDone)
          return (
            <div key={track.id} className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="text-gray-600">{track.icon}</div>
                <div className="font-semibold text-[#2f2b54] capitalize">{track.id}</div>
                {allDone && (
                  <span
                    className="ml-auto text-[10px] px-2 py-0.5 rounded-full"
                    style={{ background: "#fff6f0", color: BRAND_DONE }}
                    title={track.doneDescription ?? "Completed"}
                  >
                    {track.doneTitle ?? "Completed"}
                  </span>
                )}
              </div>

              {bands.map((b) => {
                const base = "rounded-xl p-3 border flex items-start gap-2"
                const doneCls = "bg-[#fff6f0] text-[13px]"
                const activeCls = "bg-gray-50 text-gray-700"
                const lockedCls = "bg-gray-100 text-gray-400"
                const bandCfg = TRACKS.find(t => t.id === track.id)!.bands[b.bandIndex]
                const unitLabels = unitLabelList(track.id, bandCfg.thresholds)

                return (
                  <div
                    key={`${track.id}-${b.bandIndex}`}
                    className={`${base} ${b.isDone ? doneCls : b.isLockedByPlan ? lockedCls : activeCls}`}
                    style={b.isDone ? cardBorderDone : undefined}
                    title={b.description}
                  >
                    <div className="mt-0.5">
                      <div style={b.isDone ? textDone : {}}>{track.icon}</div>
                    </div>
                    <div className="flex-1">
                      <div className="text-sm font-semibold flex items-center gap-2">
                        {b.label}
                        {b.isDone && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: "#fff6f0", color: BRAND_DONE }}>
                            Completed ✓
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] opacity-80 leading-snug">{b.title}</div>

                      {/* continuous bar with custom labels */}
                      {!b.isLockedByPlan && (
                        <>
                          <ContinuousTierBar
                            value={b.currentValue}
                            thresholds={bandCfg.thresholds}
                            gradient={BRAND_GRADIENT}
                            brand={BRAND_DONE}
                            unitLabels={unitLabels}
                          />
                          {!b.isDone && (
                            <div className="mt-1 text-[10px] opacity-70">
                              {b.target ? `${b.currentValue}/${b.target}` : `${b.currentValue}`}
                            </div>
                          )}
                          {!b.isDone && (
                            <div className="mt-1 text-[10px] opacity-70">
                              Tier {Math.min(b.earnedCount + 1, b.totalTiers)} of {b.totalTiers}
                            </div>
                          )}
                          {b.isDone && (
                            <div className="mt-1 text-[10px] opacity-80" style={{ color: BRAND_DONE }}>
                              All tiers completed
                            </div>
                          )}
                        </>
                      )}

                      {b.isLockedByPlan && (
                        <div className="mt-2 text-[10px] opacity-70">
                          Available on <span className="font-medium">Pro</span> plan.
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>

      {/* Humanized “Recently completed” feed */}
      {completed.length > 0 && (
        <div className="mt-4 rounded-xl border" style={{ background: SOFT_PURPLE, borderColor: SOFT_PURPLE_BORDER }}>
          <div className="flex items-center justify-between px-3 pt-3">
            <div className="text-xs font-semibold text-[#2f2b54]">Recently completed</div>
          </div>
          <div className="p-3 pt-2 space-y-2">
            {completed.slice(0, 6).map((c) => (
              <div
                key={c.id}
                className="flex items-start gap-2 rounded-lg px-3 py-2 bg-white border"
                style={{ borderColor: SOFT_PURPLE_BORDER }}
              >
                <div className="text-xl" aria-hidden>🎉</div>
                <div className="flex-1">
                  <div className="text-sm font-semibold text-[#2f2b54]">
                    {humanMessage(c)}
                  </div>
                  <div className="text-[11px] text-gray-600">
                    {timeShort(c.at)}
                  </div>
                </div>
                <div className="text-xs px-2 py-1 rounded-full" style={{ background: SOFT_PURPLE, color: "#2f2b54" }}>
                  {TRACK_LABEL[c.trackId]}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}