/**
 * The skyline behind the projects slide: one tower per project of the year,
 * as tall as its hours. The same ranking the slide's top-five list reads
 * (`ranked(sumBy(...))`), so the tallest tower is the slide's headline.
 */
import { ranked, sumBy } from '../insightKit'
import type { SessionRow } from '../analytics'

export interface Tower {
  name: string
  hours: number
}

/** Every labelled project of the year, most hours first; ties by name. */
export function skyline(rows: readonly SessionRow[], max = 40): Tower[] {
  return ranked(sumBy(rows, (r) => r.project))
    .slice(0, max)
    .map(([name, hours]) => ({ name, hours }))
}
