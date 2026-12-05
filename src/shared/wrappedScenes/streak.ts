/**
 * The streak scene's days: the hours of each day in the slide's run, in date
 * order, so the steel wool throws one loop per day.
 */
import type { SlideChart } from '../wrapped'

const DAY_MS = 86_400_000

function dayNumber(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`) / DAY_MS
}

/** Hours of every day in the chart's run; a day with no entry is 0. `[]` when there is no run. */
export function streakDays(chart: SlideChart | undefined): number[] {
  if (chart === undefined || chart.kind !== 'calendar' || chart.run === undefined) return []
  const first = dayNumber(chart.run[0])
  const last = dayNumber(chart.run[1])
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first) return []
  const hours = new Map<number, number>()
  for (const [date, h] of chart.days) hours.set(dayNumber(date), h)
  const out: number[] = []
  for (let d = first; d <= last; d += 1) out.push(hours.get(d) ?? 0)
  return out
}
