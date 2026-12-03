/**
 * The dominoes behind the streak slide: one per day of the year's longest run
 * of worked days, the same run the slide reports, with each day's hours.
 */
import { dateOf, dayHours, dayNumber, longestRun, runsOf } from '../insightKit'
import type { SessionRow } from '../analytics'

export interface Streak {
  from: string
  to: string
  days: Array<{ date: string; hours: number }>
}

export function longestStreak(rows: readonly SessionRow[]): Streak | null {
  const hours = dayHours(rows)
  const run = longestRun(runsOf(hours.keys()))
  if (run === null) return null
  const first = dayNumber(run.from)
  const days = Array.from({ length: run.length }, (_, i) => {
    const date = dateOf(first + i)
    return { date, hours: hours.get(date) ?? 0 }
  })
  return { from: run.from, to: run.to, days }
}
