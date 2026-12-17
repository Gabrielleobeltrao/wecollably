const HOUR_MS = 60 * 60 * 1000

/**
 * Add an elapsed interval to a scheduler timestamp. Collabs cadence settings
 * are durations (for example every 24 or 168 hours), not local wall-clock
 * appointments; IANA timezone is used for display and Manager context only.
 */
export function addAiTeamIntervalHours(anchor: Date | number, intervalHours: number): Date {
  const anchorMs = anchor instanceof Date ? anchor.getTime() : Number(anchor)
  const hours = Number(intervalHours)
  if (!Number.isFinite(anchorMs) || !Number.isFinite(hours) || hours <= 0) {
    throw new RangeError("ai_team_interval_invalid")
  }
  return new Date(anchorMs + hours * HOUR_MS)
}
