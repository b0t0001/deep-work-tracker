/**
 * Exercises `src/shared/wrappedScenes/{equivalent,vslast,closing}.ts`, the
 * figures behind the office tower, the ridgelines and the powers-of-ten pull-out.
 *
 *   npx esbuild scripts/wrapped-scenes-d-check.ts --bundle --platform=node --format=esm --outfile=<tmp>/d.mjs
 *   node <tmp>/d.mjs
 *
 * Every expected figure was worked out on paper from the fixtures, and each
 * scene's figures are also held against the slide it sits behind, so a scene
 * cannot disagree with the headline over it. Always exits 0; a failure is a line.
 */
import { buildWrapped, type Slide } from '../src/shared/wrapped'
import { towerGrid, workdayWindows } from '../src/shared/wrappedScenes/equivalent'
import { ridgeProfile, ridges } from '../src/shared/wrappedScenes/vslast'
import { powerLabel, tenSteps } from '../src/shared/wrappedScenes/closing'
import type { SessionRow } from '../src/shared/analytics'

let passed = 0
let total = 0
function record(name: string, failure: string | null): void {
  total += 1
  if (failure === null) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else console.log(`  FAIL ${name} -- ${failure}`)
}
function eq(name: string, actual: unknown, expected: unknown): void {
  record(
    name,
    JSON.stringify(actual) === JSON.stringify(expected)
      ? null
      : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  )
}
function near(name: string, actual: number, expected: number, tol = 1e-3): void {
  record(name, Math.abs(actual - expected) <= tol ? null : `expected ${expected}, got ${actual}`)
}

function row(date: string, hours: number): SessionRow {
  return {
    date,
    project: 'HW',
    task: 'x',
    plannedS: 0,
    runningS: Math.round(hours * 3600),
    laps: 1,
    source: 'app',
    hour: null,
    unit: null,
    quantity: null
  }
}
const slide = (all: SessionRow[], year: number, id: string): Slide | undefined =>
  buildWrapped(all, year).find((s) => s.id === id)

console.log('\nequivalent: one window per eight-hour workday')
{
  // Five 4 h sessions: 20 h, 2.5 workdays.
  const rows = ['01', '02', '03', '04', '05'].map((d) => row(`2026-02-${d}`, 4))
  const w = workdayWindows(rows)
  near('workdays', w.workdays, 2.5)
  eq('full windows', w.full, 2)
  near('partial window', w.partial, 0.5)
  eq('matches the slide headline', slide(rows, 2026, 'equivalent')?.headline, '2.5')
  // ceil(3 / 10) = 1 lit floor, plus max(3, ceil(0.35)) dark ones.
  eq('small tower', towerGrid(2), { bays: 10, floors: 4 })
  // ceil(115 / 10) = 12 lit floors, plus max(3, ceil(4.2)) = 5.
  eq('real-size tower', towerGrid(114), { bays: 10, floors: 17 })
  eq('a whole number of workdays', workdayWindows([row('2026-01-01', 16)]).partial, 0)
}

console.log('\nvslast: a ridge per week, Monday first')
{
  const all = [
    row('2025-03-05', 2), // Wed of the week of Mon 2025-03-03, the 10th from Mon 2024-12-30
    row('2025-12-31', 1), // Wed of the week of Mon 2025-12-29, the 53rd
    row('2026-01-01', 3), // Thu of that same week, which is 2026's first
    row('2026-03-02', 2), // Mon 2026-03-02, 63 days after Mon 2025-12-29: index 9
    row('2026-03-02', 2.5),
    row('2026-03-04', 1),
    row('2026-12-29', 0.5) // Tue of the week of Mon 2026-12-28, 2026's 53rd
  ]
  const r = ridges(all, 2026)
  eq('2025 has 53 weeks', r.last.length, 53)
  eq('2026 has 53 weeks', r.current.length, 53)
  eq('2025 week 9', r.last[9], [0, 0, 2, 0, 0, 0, 0])
  eq('2025 last week keeps only 2025 days', r.last[52], [0, 0, 1, 0, 0, 0, 0])
  eq('2026 first week keeps only 2026 days', r.current[0], [0, 0, 0, 3, 0, 0, 0])
  eq('2026 week 9, two sessions on Monday', r.current[9], [4.5, 0, 1, 0, 0, 0, 0])
  eq('2026 last week', r.current[52], [0, 0.5, 0, 0, 0, 0, 0])
  eq('hero is the 5.5 h week', r.hero, 9)
  near('peak day', r.peakDay, 4.5)
  const sum = (w: number[][]): number => w.flat().reduce((a, b) => a + b, 0)
  near('this year sums to 9 h', sum(r.current), 9)
  near('last year sums to 3 h', sum(r.last), 3)
  eq(
    'matches the slide detail',
    slide(all, 2026, 'vslast')?.detail,
    '9.0 h this year against 3.0 h last'
  )
  const prof = ridgeProfile([1, 0, 0, 0, 0, 0, 0], 14)
  eq('profile length', prof.length, 14)
  // x = 3 is half a day from Monday's centre at 3.5: exp(-0.25 / 0.405) = 0.5394.
  near('profile beside Monday', prof[3], 0.5394)
  near('profile tail is flat', prof[0], 0)
  // A tie: two 2 h weeks, the earlier wins, as `ranked` breaks ties by key.
  const tie = ridges(
    ['2026-02-02', '2026-02-09'].map((d) => row(d, 2)),
    2026
  )
  eq('a tie goes to the earlier week', tie.hero, 5)
}

console.log('\nclosing: powers of ten')
{
  // log10(2014) = 3.30
  eq('1,007 h', tenSteps(1007), [10, 100, 1000])
  // log10(600) = 2.78
  eq('300 h', tenSteps(300), [1, 10, 100])
  // log10(6) = 0.78; never below an hour
  eq('3 h', tenSteps(3), [1])
  eq('nothing', tenSteps(0), [])
  eq('label 1000', powerLabel(1000), '10³')
  eq('label 1', powerLabel(1), '10⁰')
  eq('label 10', powerLabel(10), '10¹')
}

console.log(`\n${passed}/${total} passed`)
