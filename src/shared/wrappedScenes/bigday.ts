/**
 * The dial behind the biggest-day slide: that day's sessions as arcs round a
 * 24-hour clock. The day is the slide's (`ranked(dayHours(rows))[0]`).
 *
 * Clock times exist only for app-recorded rows. If any session of the day
 * lacks one, the whole day is laid end to end from the top of the dial and
 * `timed` is false, so the scene draws no hours and implies no times - half a
 * day at real hours and half invented would be worse than neither.
 */
import { dayHours, ranked } from '../insightKit'
import type { SessionRow } from '../analytics'

export interface DayArc {
  /** Minutes after midnight the arc starts (or its place in the chain). */
  startMin: number
  /** Running minutes. */
  lengthMin: number
}

export interface BigDay {
  date: string
  hours: number
  timed: boolean
  arcs: DayArc[]
  /** Index of the longest arc, the one in gold. */
  hero: number
}

export function bigDay(rows: readonly SessionRow[]): BigDay | null {
  const best = ranked(dayHours(rows))[0]
  if (best === undefined) return null
  const [date, hours] = best
  const day = rows.filter((r) => r.date === date && r.runningS > 0)
  const timed = day.every((r) => r.startMin !== undefined)
  let arcs: DayArc[]
  if (timed) {
    arcs = day
      .map((r) => ({ startMin: r.startMin as number, lengthMin: r.runningS / 60 }))
      .sort((a, b) => a.startMin - b.startMin)
  } else {
    // End to end; squeezed to fit the dial if overlapping timers ran past 24 h.
    const total = day.reduce((s, r) => s + r.runningS / 60, 0)
    const k = total > 1440 ? 1440 / total : 1
    let at = 0
    arcs = day.map((r) => {
      const arc = { startMin: at, lengthMin: (r.runningS / 60) * k }
      at += arc.lengthMin
      return arc
    })
  }
  let hero = 0
  arcs.forEach((a, i) => {
    if (a.lengthMin > arcs[hero].lengthMin) hero = i
  })
  return { date, hours, timed, arcs, hero }
}
