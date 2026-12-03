/**
 * The hourglass behind the longest-session slide: one grain per minute of the
 * year's longest session, found exactly as the slide finds it (date order,
 * the first of equals).
 */
import type { SessionRow } from '../analytics'

export interface Longest {
  date: string
  hours: number
  /** Whole minutes, the grain count. */
  minutes: number
}

export function longestSession(rows: readonly SessionRow[]): Longest | null {
  if (rows.length === 0) return null
  const ordered = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const l = ordered.reduce((a, b) => (b.runningS > a.runningS ? b : a))
  return { date: l.date, hours: l.runningS / 3600, minutes: Math.round(l.runningS / 60) }
}
