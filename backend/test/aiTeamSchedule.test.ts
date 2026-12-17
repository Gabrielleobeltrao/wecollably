import assert from "node:assert/strict"
import test from "node:test"
import { addAiTeamIntervalHours } from "../src/services/aiTeamSchedule.js"

function localClock(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(date)
}

test("daily Collabs interval remains 24 elapsed hours across spring DST", () => {
  const before = new Date("2026-03-08T06:30:00.000Z") // 1:30 AM, before New York jumps forward
  const next = addAiTeamIntervalHours(before, 24)

  assert.equal(next.toISOString(), "2026-03-09T06:30:00.000Z")
  assert.equal((next.getTime() - before.getTime()) / 3_600_000, 24)
  assert.equal(localClock(before, "America/New_York"), "01:30")
  assert.equal(localClock(next, "America/New_York"), "02:30")
})

test("weekly Collabs interval remains 168 elapsed hours across fall DST", () => {
  const before = new Date("2026-11-01T05:30:00.000Z") // 1:30 AM before New York falls back
  const next = addAiTeamIntervalHours(before, 168)

  assert.equal(next.toISOString(), "2026-11-08T05:30:00.000Z")
  assert.equal((next.getTime() - before.getTime()) / 3_600_000, 168)
})

test("Collabs interval helper rejects invalid durations and anchors", () => {
  assert.throws(() => addAiTeamIntervalHours(new Date(Number.NaN), 24), /ai_team_interval_invalid/)
  assert.throws(() => addAiTeamIntervalHours(Date.now(), 0), /ai_team_interval_invalid/)
  assert.throws(() => addAiTeamIntervalHours(Date.now(), Number.NaN), /ai_team_interval_invalid/)
})
