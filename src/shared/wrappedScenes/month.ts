/**
 * The month slide's plan, as plain numbers: which month is the peak, the one
 * figure the poster carries, and how far the peak stands above an average
 * month, which sizes the storm. Only the peak carries a figure; the other
 * months are never ranked or labelled. Pure, so `scripts/wrapped-month-check.ts`
 * can feed it an empty or a single-month year.
 */
import type { ChartBar } from '../wrapped'

export interface MonthPlan {
  /** The peak month's index, or -1 when the year has no hours at all. */
  peak: number
  /** The peak's figure, formatted as the slide's detail line formats hours; '' with no peak. */
  figure: string
  /** Peak hours over the average month (total over months with work); 0 with no peak. */
  lift: number
}

/** Hours as `buildWrapped` writes them: whole and grouped from 100, one decimal below. */
export function hoursLabel(hours: number): string {
  return hours >= 100 ? Math.round(hours).toLocaleString('en-US') : hours.toFixed(1)
}

export function monthPlan(bars: readonly ChartBar[] | undefined): MonthPlan {
  const list = bars ?? []
  const max = list.reduce((m, b) => Math.max(m, b.value), 0)
  const marked = list.findIndex((b) => b.peak === true)
  // A zero is never the peak, whatever the flag says: an empty year points at nothing.
  const peak = max > 0 ? (marked >= 0 ? marked : list.findIndex((b) => b.value === max)) : -1
  if (peak < 0) return { peak, figure: '', lift: 0 }
  const worked = list.filter((b) => b.value > 0)
  const average = worked.reduce((t, b) => t + b.value, 0) / worked.length
  return { peak, figure: `${hoursLabel(list[peak].value)} h`, lift: list[peak].value / average }
}

/**
 * How large the storm stands, from the lift. A `lift` of 0 (a year with no
 * hours) and of 1 (one month of work) both come back as 1, so both still draw
 * the storm an average month would raise; above that the tower and the mass in
 * it grow together, capped so the mass never outruns the frame. Here rather
 * than in the scene because the scene needs a WebGL context to instantiate and
 * this is the one data-driven branch it has.
 */
export function stormScale(lift: number): number {
  return Math.min(2.6, Math.max(1, lift > 0 ? lift : 1))
}
