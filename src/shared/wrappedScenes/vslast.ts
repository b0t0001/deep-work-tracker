/**
 * The ridgelines behind the `vslast` slide: one line per week, Monday to
 * Sunday, last year's weeks then this year's. Weeks are keyed by their Monday
 * (`weekOf`), as the `week` slide keys them, so this year's tallest ridge is
 * the week that slide names.
 */
import { dateOf, dayHours, dayNumber, weekOf } from '../insightKit'
import { rowsOfYear } from '../wrapped'
import type { SessionRow } from '../analytics'

export interface Ridges {
  /** Each week's seven daily hours, Monday first. Days outside the year are 0. */
  last: number[][]
  current: number[][]
  /** Index into `current` of the week with the most hours; earliest wins a tie. */
  hero: number
  /** The tallest single day across both years, for scaling. */
  peakDay: number
}

function weeksOf(all: readonly SessionRow[], year: number): number[][] {
  const days = dayHours(rowsOfYear(all, year))
  const first = dayNumber(weekOf(`${year}-01-01`))
  const last = dayNumber(weekOf(`${year}-12-31`))
  const weeks: number[][] = []
  for (let monday = first; monday <= last; monday += 7) {
    weeks.push(Array.from({ length: 7 }, (_, d) => days.get(dateOf(monday + d)) ?? 0))
  }
  return weeks
}

export function ridges(all: readonly SessionRow[], year: number): Ridges {
  const last = weeksOf(all, year - 1)
  const current = weeksOf(all, year)
  let hero = 0
  let best = -1
  current.forEach((week, i) => {
    const total = week.reduce((a, b) => a + b, 0)
    if (total > best) {
      best = total
      hero = i
    }
  })
  const peakDay = Math.max(0, ...last.flat(), ...current.flat())
  return { last, current, hero, peakDay }
}

/**
 * One ridge as a smooth line, `samples` points across thirteen days with the
 * week in the middle: flat tails of three days either side, the pulsar plot's
 * shape. Each day is a Gaussian bump whose height is its hours, so the
 * line passes near each day's value rather than inventing peaks between them.
 */
export function ridgeProfile(week: readonly number[], samples: number): number[] {
  const out: number[] = []
  for (let i = 0; i < samples; i += 1) {
    // Days run 3..9 on a 0..13 axis, each centred in its own slot.
    const x = (i / (samples - 1)) * 13
    let y = 0
    week.forEach((hours, d) => {
      const dx = x - (3.5 + d)
      y += hours * Math.exp(-(dx * dx) / (2 * 0.45 * 0.45))
    })
    out.push(y)
  }
  return out
}
