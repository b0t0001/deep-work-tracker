/**
 * Exercises the month scene's chart plan (`src/shared/wrappedScenes/month.ts`).
 *
 *   npx esbuild scripts/wrapped-month-check.ts --bundle --platform=node --format=esm --outfile=out/checks/month.mjs
 *   node out/checks/month.mjs
 *
 * Covers a full year, an empty chart, a year of zeros, a one-month year, the
 * lift of the peak over the average month, and the two lifts the scene has to
 * draw a storm for anyway. Exits 1 on any failure.
 */
import { hoursLabel, monthPlan, stormScale } from '../src/shared/wrappedScenes/month'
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
eq('full: peak is January', full.peak, 0)
eq('full: figure', full.figure, '162 h')
// 302.5 h over four months with work, so a 75.625 h average
eq('full: lift is the peak over the average month', Math.round(full.lift * 1000) / 1000, 2.142)

const empty = monthPlan(undefined)
eq('empty: no peak', empty.peak, -1)
eq('empty: no figure', empty.figure, '')

const zeros = monthPlan(year([]))
eq('zeros: no peak', zeros.peak, -1)
eq('zeros: no peak even if flagged', monthPlan(year([], 3)).peak, -1)
eq('zeros: no figure', zeros.figure, '')

const one = monthPlan(year([0, 0, 0, 0, 0, 0, 0, 0, 0, 7.25]))
eq('one month: unflagged peak found', one.peak, 9)
eq('one month: figure keeps a decimal', one.figure, '7.3 h')

eq('hours: grouped from 100', hoursLabel(1234.4), '1,234')
eq('zeros: lift is 0, never NaN', monthPlan(year([])).lift, 0)
eq('empty: lift is 0', monthPlan(undefined).lift, 0)
eq('one month: average is that month, so lift is exactly 1', monthPlan(year([0, 0, 7.25])).lift, 1)
eq(
  'lift ignores months with no work',
  monthPlan(year([10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10])).lift,
  1
)

// The scene's one data-driven branch: a year with no hours and a year with one
// month of work must both still raise the storm an average month would.
eq('storm: a year with no hours still draws a storm', stormScale(0), 1)
eq('storm: one month of work draws the average storm', stormScale(1), 1)
eq('storm: a peak four times the average is capped', stormScale(4), 2.6)
eq('storm: the lift carries through between', stormScale(1.8), 1.8)
eq('storm: NaN draws the average storm, never NaN', stormScale(NaN), 1)

console.log(failed === 0 ? 'all passed' : `${failed} failed`)
if (failed > 0) process.exit(1)
