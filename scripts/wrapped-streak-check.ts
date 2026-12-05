/**
 * Exercises `streakDays`.
 *
 *   npx esbuild scripts/wrapped-streak-check.ts --bundle --platform=node --format=esm --outfile=out/checks/streak.mjs
 *   node out/checks/streak.mjs
 */
import { streakDays } from '../src/shared/wrappedScenes/streak'
import type { SlideChart } from '../src/shared/wrapped'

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
const cal = (run: [string, string] | undefined, days: Array<[string, number]>): SlideChart => ({
  kind: 'calendar',
  from: '2026-01-01',
  to: '2026-12-31',
  days,
  run
})

eq(
  'gap days are 0',
  streakDays(
    cal(
      ['2026-01-01', '2026-01-03'],
      [
        ['2026-01-01', 2],
        ['2026-01-03', 5]
      ]
    )
  ),
  [2, 0, 5]
)
eq('bars chart', streakDays({ kind: 'bars', bars: [] }), [])
eq('undefined', streakDays(undefined), [])
eq('no run', streakDays(cal(undefined, [['2026-01-01', 2]])), [])
eq('one day', streakDays(cal(['2026-02-28', '2026-02-28'], [['2026-02-28', 1.5]])), [1.5])
eq(
  'crosses a month and year',
  streakDays(cal(['2026-12-31', '2027-01-01'], [['2027-01-01', 3]])),
  [0, 3]
)
eq('empty days', streakDays(cal(['2026-03-01', '2026-03-02'], [])), [0, 0])
eq('backwards run', streakDays(cal(['2026-03-02', '2026-03-01'], [])), [])
console.log(failed === 0 ? 'all ok' : `${failed} failed`)
