/**
 * Exercises `sessionOrder` in `src/shared/wrappedScenes/galaxy.ts`.
 *
 *   npx esbuild scripts/wrapped-galaxy-check.ts --bundle --platform=node --format=esm --outfile=out/checks/galaxy.mjs
 *   node out/checks/galaxy.mjs
 */
import { sessionOrder } from '../src/shared/wrappedScenes/galaxy'
import type { SessionRow } from '../src/shared/analytics'

let failed = 0
function eq(name: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failed += 1
  console.log(
    ok
      ? `  ok   ${name}`
      : `  FAIL ${name} -- expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  )
}

function row(date: string, runningS = 1500, startMin?: number): SessionRow {
  return {
    date,
    project: 'HW',
    task: null,
    plannedS: 1800,
    runningS,
    laps: 1,
    source: 'app',
    hour: null,
    unit: null,
    quantity: null,
    ...(startMin === undefined ? {} : { startMin })
  }
}

eq(
  'date then start time',
  sessionOrder([row('2026-01-02'), row('2026-01-01', 1500, 600), row('2026-01-01', 1500, 60)]),
  [1, 0.5, 0]
)
eq('empty', sessionOrder([]), [])
eq(
  'zero-length row excluded',
  sessionOrder([row('2026-01-02'), row('2026-01-01', 0), row('2026-01-01')]),
  [1, 0]
)
eq('single row', sessionOrder([row('2026-05-05')]), [0])
eq('same moment keeps input order', sessionOrder([row('2026-01-01'), row('2026-01-01')]), [0, 1])
eq(
  'rows with a start follow rows without, same day',
  sessionOrder([row('2026-01-01', 1500, 5), row('2026-01-01')]),
  [1, 0]
)
console.log(failed === 0 ? 'all passed' : `${failed} failed`)
