/**
 * Exercises the month scene's chart plan (`src/shared/wrappedScenes/month.ts`).
 *
 *   npx esbuild scripts/wrapped-month-check.ts --bundle --platform=node --format=esm --outfile=out/checks/month.mjs
 *   node out/checks/month.mjs
 *
 * Covers a full year, an empty chart, a year of zeros, a one-month year and the
 * column rise. Exits 1 on any failure.
 */
import { hoursLabel, monthPlan, riseAt } from '../src/shared/wrappedScenes/month'
import type { ChartBar } from '../src/shared/wrapped'

let failed = 0
function eq(name: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failed += 1
  console.log(
    `  ${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` -- expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`
  )
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const year = (values: number[], peak = -1): ChartBar[] =>
  MONTHS.map((label, i) => ({
    label,
    value: values[i] ?? 0,
    ...(i === peak ? { peak: true } : {})
  }))

const full = monthPlan(year([162, 80, 40, 0, 0, 0, 0, 0, 0, 0, 0, 20.5], 0))
eq('full: twelve columns', full.heights.length, 12)
eq('full: peak is January', full.peak, 0)
eq('full: tallest is 1', full.heights[0], 1)
eq('full: February is half', full.heights[1], 80 / 162)
eq('full: initials', full.initials.join(''), 'JFMAMJJASOND')
eq('full: figure', full.figure, '162 h')

const empty = monthPlan(undefined)
eq('empty: no columns', empty.heights.length, 0)
eq('empty: no peak', empty.peak, -1)
eq('empty: no figure', empty.figure, '')

const zeros = monthPlan(year([]))
eq('zeros: twelve flat columns', zeros.heights, new Array(12).fill(0))
eq('zeros: no peak even if flagged', monthPlan(year([], 3)).peak, -1)
eq('zeros: no figure', zeros.figure, '')

const one = monthPlan(year([0, 0, 0, 0, 0, 0, 0, 0, 0, 7.25]))
eq('one month: unflagged peak found', one.peak, 9)
eq('one month: figure keeps a decimal', one.figure, '7.3 h')
eq('one month: the rest are zero', one.heights.filter((h) => h === 0).length, 11)

eq('hours: grouped from 100', hoursLabel(1234.4), '1,234')
eq('rise: column 0 starts at 0', riseAt(0, 12, 0, 110, 900), 0)
eq('rise: column 3 waits its turn', riseAt(3, 12, 300, 110, 900), 0)
eq('rise: done at its end', riseAt(11, 12, 11 * 110 + 900, 110, 900), 1)
eq('rise: no columns, nothing rises', riseAt(0, 0, 5000, 110, 900), 0)

console.log(failed === 0 ? 'all passed' : `${failed} failed`)
if (failed > 0) process.exit(1)
