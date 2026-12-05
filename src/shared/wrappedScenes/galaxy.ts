/**
 * The hours scene's pop-in order: when each counted session of the year
 * lights up, as a fraction 0..1 of the intro.
 *
 * Ordered by date, then by start time where the row has one (app rows).
 * Rows with no running time are not sessions and are left out, so the result
 * is one entry per counted row, in input order. Ties keep input order.
 */
import type { SessionRow } from '../analytics'

export function sessionOrder(rows: readonly SessionRow[]): number[] {
  const counted = rows.filter((r) => r.runningS > 0)
  const rank = counted
    .map((_, i) => i)
    .sort(
      (a, b) =>
        (counted[a].date < counted[b].date ? -1 : counted[a].date > counted[b].date ? 1 : 0) ||
        (counted[a].startMin ?? -1) - (counted[b].startMin ?? -1) ||
        a - b
    )
  const out = new Array<number>(counted.length)
  rank.forEach((i, k) => {
    out[i] = counted.length > 1 ? k / (counted.length - 1) : 0
  })
  return out
}
