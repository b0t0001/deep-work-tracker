/**
 * Exercises the figures behind Scenes D's slides.
 *
 *   npx esbuild scripts/wrapped-scenes-d-check.ts --bundle --platform=node --format=esm --outfile=<tmp>/d.mjs
 *   node <tmp>/d.mjs
 *
 * Every expected figure was worked out on paper from the fixtures, and each
 * scene's figures are also held against the slide it sits behind, so a scene
 * cannot disagree with the headline over it. Always exits 0; a failure is a line.
 */
import { buildWrapped, type Slide } from '../src/shared/wrapped'
import { powerLabel, tenSteps } from '../src/shared/wrappedScenes/closing'
import { yearCity } from '../src/shared/wrappedScenes/flyby'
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

console.log('\nbigday: the year as a city, a block per day')
{
  // 2026-01-01 is a Thursday, so its week starts Monday 2025-12-29: Jan 1 is
  // week 0, weekday 3, and Monday Jan 5 opens week 1. Dec 31 (a Thursday) is
  // 367 days after that Monday: week 52, so 53 weeks.
  const all = [
    row('2026-01-05', 3),
    row('2026-01-17', 6),
    row('2026-01-17', 9),
    row('2026-03-02', 4),
    row('2026-03-03', 1),
    row('2025-06-01', 20)
  ]
  const city = yearCity(all, 2026)
  eq('a block for every day', city?.blocks.length, 365)
  eq('Jan 1 is a Thursday in week 0', [city?.blocks[0].week, city?.blocks[0].weekday], [0, 3])
  eq('Jan 5 opens week 1 on Monday', [city?.blocks[4].week, city?.blocks[4].weekday], [1, 0])
  eq('Jan 17 is week 2, Saturday', [city?.blocks[16].week, city?.blocks[16].weekday], [2, 5])
  eq('53 weeks', city?.weeks, 53)
  eq('a day with no work is 0', city?.blocks[1].hours, 0)
  near('Jan 17 sums its sessions', city?.blocks[16].hours ?? -1, 15)
  eq('hero is Jan 17, not last year', city ? city.blocks[city.hero].date : null, '2026-01-17')
  const s = slide(all, 2026, 'bigday')
  eq("hero is the slide's day", s?.chart?.kind === 'calendar' ? s.chart.mark : null, '2026-01-17')
  eq('no work, no city', yearCity([row('2025-06-01', 2)], 2026), null)
  // A tie goes to the earlier day, as ranked() orders it.
  const tie = yearCity([row('2026-05-02', 5), row('2026-02-01', 5)], 2026)
  eq('tie: the earlier day', tie ? tie.blocks[tie.hero].date : null, '2026-02-01')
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
