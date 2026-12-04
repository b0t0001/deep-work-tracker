/**
 * The month slide's chart, as plain numbers: twelve columns scaled to the
 * tallest, which one is the peak, and the one figure label the poster carries.
 * Pure, so `scripts/wrapped-month-check.ts` can feed it an empty or a
 * single-month year.
 */
import type { ChartBar } from '../wrapped'

/** The most columns the scene's shader has room for; the month chart has 12. */
export const MAX_COLUMNS = 16

export interface MonthPlan {
  /** Each column's height as a fraction of the tallest, 0-1. */
  heights: number[]
  /** The peak column's index, or -1 when the year has no hours at all. */
  peak: number
  /** One letter under each column: `J`, `F`, `M`... */
  initials: string[]
  /** The peak's figure, formatted as the slide's detail line formats hours; '' with no peak. */
  figure: string
}

/** Hours as `buildWrapped` writes them: whole and grouped from 100, one decimal below. */
export function hoursLabel(hours: number): string {
  return hours >= 100 ? Math.round(hours).toLocaleString('en-US') : hours.toFixed(1)
}

export function monthPlan(bars: readonly ChartBar[] | undefined): MonthPlan {
  const list = (bars ?? []).slice(0, MAX_COLUMNS)
  const max = list.reduce((m, b) => Math.max(m, b.value), 0)
  const marked = list.findIndex((b) => b.peak === true)
  // A zero is never the peak, whatever the flag says: an empty year points at nothing.
  const peak = max > 0 ? (marked >= 0 ? marked : list.findIndex((b) => b.value === max)) : -1
  return {
    heights: list.map((b) => (max > 0 ? Math.max(0, b.value) / max : 0)),
    peak,
    initials: list.map((b) => b.label.charAt(0).toUpperCase()),
    figure: peak >= 0 ? `${hoursLabel(list[peak].value)} h` : ''
  }
}

/** Column `i` of `n` rising, 0-1, at `t` ms: left to right, each eased out. */
export function riseAt(i: number, n: number, t: number, stagger: number, each: number): number {
  const local = (t - i * stagger) / each
  const c = Math.min(1, Math.max(0, local))
  return n > 0 ? 1 - Math.pow(1 - c, 3) : 0
}
