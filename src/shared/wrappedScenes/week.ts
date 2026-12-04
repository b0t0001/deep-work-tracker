/**
 * The `week` scene's figures: the weekly bars as a waveform's envelope, the
 * peak the playhead parks on, and which weeks each month label sits under.
 *
 * Pure, so `scripts/wrapped-week-check.ts` can feed it an empty year, one
 * week, all zeros and a peak at either end.
 */
import type { ChartBar } from '../wrapped'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export interface WeekMonth {
  name: string
  /** First and last bar index of the weeks this month holds. */
  from: number
  to: number
}

export interface WeekLayout {
  /** 0-1 per bar, the bar's hours against the biggest; zeros stay zero. */
  envelope: number[]
  /** The marked bar, or -1 when nothing is (an empty or all-zero year). */
  peak: number
  /** The peak bar's own label (`01/12`), or '' with no peak. */
  peakLabel: string
  months: WeekMonth[]
}

/**
 * A week belongs to the month its Thursday falls in, so the week of Monday
 * 12/29 that holds 1 January is January's. Labels are `MM/DD` with no year: a
 * December label on the first bar is the year before.
 */
function monthOf(label: string, index: number, year: number): number {
  const [m, d] = label.split('/').map(Number)
  if (!Number.isFinite(m) || !Number.isFinite(d)) return -1
  const y = index === 0 && m === 12 ? year - 1 : year
  return new Date(Date.UTC(y, m - 1, d + 3)).getUTCMonth()
}

export function weekLayout(bars: readonly ChartBar[], year: number): WeekLayout {
  const top = Math.max(0, ...bars.map((b) => b.value))
  const envelope = bars.map((b) => (top > 0 ? Math.max(0, b.value) / top : 0))
  const peak = bars.findIndex((b) => b.peak === true && b.value > 0)
  const months: WeekMonth[] = []
  bars.forEach((b, i) => {
    const m = monthOf(b.label, i, year)
    if (m < 0) return
    const last = months[months.length - 1]
    if (last !== undefined && last.name === MONTHS[m]) last.to = i
    else months.push({ name: MONTHS[m], from: i, to: i })
  })
  return { envelope, peak, peakLabel: peak >= 0 ? bars[peak].label : '', months }
}

/**
 * Where the peak's label goes beside its playhead: to the right unless that
 * would run past `limit`, then to the left. Returns the label's left edge.
 */
export function labelLeft(x: number, labelWidth: number, gap: number, limit: number): number {
  return x + gap + labelWidth <= limit ? x + gap : x - gap - labelWidth
}
