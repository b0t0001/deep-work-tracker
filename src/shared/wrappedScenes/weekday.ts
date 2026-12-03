/**
 * The weekday scene's pillars: hours of flexible work per weekday, Monday
 * first, with the winner the slide's headline names.
 *
 * The same rows and the same ranking as the `weekday` slide in `wrapped.ts`
 * - scheduled projects and meetings left out, and the winner taken from
 * `ranked`, so a tie lands where the headline does rather than where a scan
 * of the bars would.
 */
import { WEEKDAYS, flexibleRows, ranked, scheduledProjects, sumBy, weekdayOf } from '../insightKit'
import type { SessionRow } from '../analytics'

export interface Pillar {
  /** `Mon`. */
  label: string
  hours: number
  winner: boolean
}

export function weekdayPillars(
  rows: readonly SessionRow[],
  allRows: readonly SessionRow[]
): Pillar[] {
  const flexible = flexibleRows(rows, scheduledProjects(allRows))
  const by = sumBy(flexible, (r) => WEEKDAYS[weekdayOf(r.date)])
  const winner = ranked(by)[0]?.[0] ?? null
  return [1, 2, 3, 4, 5, 6, 0].map((i) => ({
    label: WEEKDAYS[i].slice(0, 3),
    hours: by.get(WEEKDAYS[i]) ?? 0,
    winner: WEEKDAYS[i] === winner
  }))
}
