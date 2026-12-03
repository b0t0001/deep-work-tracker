/**
 * The peak scene's day: app-timed hours started in each hour of the clock,
 * and the two-hour window the `peak` slide names.
 *
 * App-recorded rows only - the only rows with a clock time. Same scan as the
 * slide: the first start hour whose pair (wrapping past midnight) is largest.
 */
import type { SessionRow } from '../analytics'

export interface DayLight {
  /** Hours per start hour, 0-23. */
  perHour: number[]
  /** The first hour of the peak two. */
  peakStart: number
  total: number
}

/**
 * Whether the peak two hours are at night, so the scene raises a moon
 * rather than a sun. The user: peak hours of 10-12 PM should show the moon.
 * Night is judged at the window's middle: 7 PM up to 6 AM.
 */
export function peakAtNight(peakStart: number): boolean {
  const middle = (peakStart + 1) % 24
  return middle >= 19 || middle < 6
}

export function dayLight(rows: readonly SessionRow[]): DayLight {
  const perHour = new Array<number>(24).fill(0)
  for (const r of rows) {
    if (r.source === 'app' && r.hour !== null) perHour[r.hour] += r.runningS / 3600
  }
  let peakStart = 0
  let peak = -1
  for (let i = 0; i < 24; i += 1) {
    const pair = perHour[i] + perHour[(i + 1) % 24]
    if (pair > peak) {
      peak = pair
      peakStart = i
    }
  }
  return { perHour, peakStart, total: perHour.reduce((a, b) => a + b, 0) }
}
