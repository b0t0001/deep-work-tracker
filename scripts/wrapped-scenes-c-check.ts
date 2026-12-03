/**
 * Exercises `src/shared/wrappedScenes/{peak,course}.ts`, the figures behind
 * Wrapped's peak and course scenes.
 *
 *   npx esbuild scripts/wrapped-scenes-c-check.ts --bundle --platform=node --format=esm --outfile=<tmp>/c.mjs
 *   node <tmp>/c.mjs
 *
 * The expected figures were worked out by hand from the fixture, and each
 * scene is then held to the slide `buildWrapped` writes from the same rows:
 * a scene whose winner disagreed with the headline over it would be worse
 * than no scene. Exits 1 on any failure.
 */
import { buildWrapped } from '../src/shared/wrapped'
import { hourWindow } from '../src/shared/insightKit'
import { dayLight, peakAtNight } from '../src/shared/wrappedScenes/peak'
import { courseStacks } from '../src/shared/wrappedScenes/course'
import type { SessionRow } from '../src/shared/analytics'

let passed = 0
let total = 0
function eq(name: string, actual: unknown, expected: unknown): void {
  total += 1
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) passed += 1
  console.log(
    ok
      ? `  ok   ${name}`
      : `  FAIL ${name} -- expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  )
}

function row(p: Partial<SessionRow> & { date: string; runningS: number }): SessionRow {
  return {
    project: null,
    task: null,
    plannedS: 0,
    laps: 1,
    source: 'import',
    hour: null,
    unit: null,
    quantity: null,
    ...p
  }
}

const H = 3600
/*
 * Flexible HW: Mon 3 h + Mon 4 h, Tue 2 h + a manual Tue 1 h, Wed 1 h.
 * Scheduled, so out of the weekday: JPL on Thursday 5 h (a named project),
 * a Startup meeting on Friday 6 h (a meeting), and twenty Scioly app runs.
 */
const fixture: SessionRow[] = [
  row({ date: '2026-11-02', runningS: 3 * H, project: 'HW', task: 'CIS 1200 HW', plannedS: 1500 }),
  row({
    date: '2026-11-03',
    runningS: 2 * H,
    project: 'HW',
    task: 'MATH 1410 pset',
    plannedS: 1500
  }),
  row({
    date: '2026-11-04',
    runningS: 1 * H,
    project: 'HW',
    task: 'CIS 1200 review',
    plannedS: 1500
  }),
  row({ date: '2026-11-09', runningS: 4 * H, project: 'HW', task: 'essay draft', plannedS: 1500 }),
  row({
    date: '2026-11-10',
    runningS: 1 * H,
    project: 'HW',
    task: 'MATH 1410 notes',
    plannedS: 300,
    source: 'manual',
    hour: 5
  }),
  row({ date: '2026-11-05', runningS: 5 * H, project: 'JPL', task: 'CAD', plannedS: 3600 }),
  row({
    date: '2026-11-06',
    runningS: 6 * H,
    project: 'Startup',
    task: 'Startup meeting',
    plannedS: 3600
  })
]
const appDays = ['2026-11-05', '2026-11-06', '2026-11-11', '2026-11-12', '2026-11-13']
for (let i = 0; i < 20; i += 1) {
  fixture.push(
    row({
      date: appDays[i % 5],
      runningS: H / 2,
      project: 'Scioly',
      source: 'app',
      hour: i < 10 ? 21 : i < 16 ? 22 : 9,
      plannedS: i < 12 ? 1800 : 1500
    })
  )
}
const slides = buildWrapped(fixture, 2026)
const slide = (id: string): string | undefined => slides.find((s) => s.id === id)?.headline

console.log('\npeak')
const day = dayLight(fixture)
eq('9 PM holds 5 h', day.perHour[21], 5)
eq('10 PM holds 3 h', day.perHour[22], 3)
eq('9 AM holds 2 h', day.perHour[9], 2)
eq('the manual row at 5 AM is not timed', day.perHour[5], 0)
eq('total is app-timed only', day.total, 10)
eq('peak starts at 9 PM', day.peakStart, 21)
eq('peak is the headline', slide('peak'), hourWindow(day.peakStart))
const wrap = dayLight([
  row({ date: '2026-11-02', runningS: 2 * H, source: 'app', hour: 23 }),
  row({ date: '2026-11-02', runningS: 2 * H, source: 'app', hour: 0 }),
  row({ date: '2026-11-02', runningS: 3 * H, source: 'app', hour: 12 })
])
eq('a peak wraps past midnight', wrap.peakStart, 23)
eq('10 PM-12 AM is a moon', peakAtNight(22), true)
eq('9-11 PM is a moon', peakAtNight(21), true)
eq('11 PM-1 AM is a moon', peakAtNight(23), true)
eq('4-6 AM is a moon', peakAtNight(4), true)
eq('5-7 AM is a sun', peakAtNight(5), false)
eq('2-4 PM is a sun', peakAtNight(14), false)
eq('5-7 PM is a sun', peakAtNight(17), false)
eq('6-8 PM, centred on 7 PM, is a moon', peakAtNight(18), true)

console.log('\ncourse')
eq('CIS 1200 4 h, MATH 1410 3 h', courseStacks(fixture), [
  { name: 'CIS 1200', hours: 4 },
  { name: 'MATH 1410', hours: 3 }
])
eq('top course is the headline', slide('course'), 'CIS 1200')

console.log(`\n${passed}/${total} passed`)
if (passed !== total) process.exit(1)
