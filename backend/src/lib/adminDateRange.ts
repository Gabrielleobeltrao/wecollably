/** Date windows used by the admin dashboards. Calendar-day windows are based
 * on America/New_York; rolling windows remain exact durations. */
export type AdminDateWindow = "24h" | "today" | "7d" | "30d" | "90d" | "all"

const NY_TZ = "America/New_York"

function nyParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date)
  return Object.fromEntries(parts.map(part => [part.type, part.value])) as Record<string, string>
}

/** Convert a New York wall-clock date/time into UTC, including DST offsets. */
function newYorkWallTimeToUtc(year: number, month: number, day: number, hour = 0, minute = 0, second = 0) {
  const target = Date.UTC(year, month - 1, day, hour, minute, second)
  let guess = target
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = nyParts(new Date(guess))
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second))
    const delta = target - represented
    if (!delta) break
    guess += delta
  }
  return new Date(guess)
}

export function newYorkTodayStart(now = new Date()) {
  const parts = nyParts(now)
  return newYorkWallTimeToUtc(Number(parts.year), Number(parts.month), Number(parts.day))
}

export function newYorkDateStart(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  return newYorkWallTimeToUtc(Number(match[1]), Number(match[2]), Number(match[3]))
}

export function newYorkDateEnd(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const next = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1))
  const nextDate = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`
  const nextStart = newYorkDateStart(nextDate)
  return nextStart ? new Date(nextStart.getTime() - 1) : null
}

export function adminWindowStart(window: unknown, now = new Date()): Date | null {
  const key = String(window || "")
  if (key === "today") return newYorkTodayStart(now)
  if (key === "24h") return new Date(now.getTime() - 24 * 60 * 60 * 1000)
  if (key === "7d") return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  if (key === "30d") return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  if (key === "90d") return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000)
  return null
}
