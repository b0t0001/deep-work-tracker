/**
 * The timer scene's dial: the favourite timer length and how often each of
 * the most-used lengths was set, from the same rows as the `timer` slide -
 * `hasPlan`, whole minutes, counted rather than timed.
 */
import { hasPlan, ranked, sumBy } from '../insightKit'
import type { SessionRow } from '../analytics'

export interface TimerLengths {
  /** The favourite, in minutes; null when no row had a plan. */
  favourite: number | null
  /** The eight most-set lengths, shortest first: [minutes, runs]. */
  lengths: Array<[number, number]>
  runs: number
}

export function timerLengths(rows: readonly SessionRow[]): TimerLengths {
  const planned = rows.filter(hasPlan)
  const counts = ranked(
    sumBy(
      planned,
      (r) => String(Math.round(r.plannedS / 60)),
      () => 1
    )
  )
  return {
    favourite: counts.length > 0 ? Number(counts[0][0]) : null,
    lengths: counts
      .slice(0, 8)
      .map(([m, n]): [number, number] => [Number(m), n])
      .sort((a, b) => a[0] - b[0]),
    runs: planned.length
  }
}

/**
 * How far round a dial the favourite sweeps: an hour face for anything up to
 * an hour, then a face of whole hours, so 25 min is 5/12 of the way and 90
 * min three quarters of a two-hour face.
 */
export function dialSweep(minutes: number): { fraction: number; faceMinutes: number } {
  const faceMinutes = Math.max(60, Math.ceil(minutes / 60) * 60)
  return { fraction: Math.min(1, Math.max(0, minutes / faceMinutes)), faceMinutes }
}
