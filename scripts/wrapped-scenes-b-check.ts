/**
 * The figures behind Wrapped's skyline, dial, hourglass and dominoes
 * (`src/shared/wrappedScenes/{projects,bigday,longest,streak}.ts`), on years
 * small enough to total by hand, and checked against the slides themselves:
 * a scene that disagrees with the headline over it is the one failure here
 * that the user would see.
 *
 *   npx esbuild scripts/wrapped-scenes-b-check.ts --bundle --platform=node --format=esm --outfile=<tmp>/b.mjs
 *   node <tmp>/b.mjs
 *
 * Exits 1 on any failure.
 */
import { buildWrapped } from '../src/shared/wrapped'
import { skyline } from '../src/shared/wrappedScenes/projects'
import { bigDay } from '../src/shared/wrappedScenes/bigday'
import { longestSession } from '../src/shared/wrappedScenes/longest'
import { longestStreak } from '../src/shared/wrappedScenes/streak'
import type { SessionRow } from '../src/shared/analytics'

let passed = 0
let failed = 0
function eq(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a === e) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failed += 1
    console.log(`  FAIL ${name} -- expected ${e}, got ${a}`)
  }
}

function row(
  date: string,
  project: string | null,
  hours: number,
  source: string,
  startMin?: number
): SessionRow {
  return {
    date,
    project,
    task: null,
    plannedS: 3600,
    runningS: Math.round(hours * 3600),
    laps: 1,
    source,
    hour: startMin === undefined ? null : Math.floor(startMin / 60),
    unit: null,
    quantity: null,
    ...(startMin === undefined ? {} : { startMin, endMin: startMin + hours * 60 })
  }
}

// By hand: Startup 3+1+3.5 = 7.5 h, HW 2+1.5+0.5 = 4.0 h, Job 0.5 h (+ a zero).
// Days: 01-10 4.0 (all app), 01-11 3.0, 01-12 1.5, 01-13 3.5, 03-05 1.0.
// Longest run 01-10..01-13. Longest session 3.5 h = 210 min on 01-13.
const year: SessionRow[] = [
  row('2026-01-10', 'HW', 2, 'app', 540),
  row('2026-01-10', 'HW', 1.5, 'app', 780),
  row('2026-01-10', 'Job', 0.5, 'app', 1320),
  row('2026-01-11', 'Startup', 3, 'import'),
  row('2026-01-12', 'Startup', 1, 'import'),
  row('2026-01-12', 'HW', 0.5, 'manual'),
  row('2026-01-13', 'Startup', 3.5, 'import'),
  row('2026-02-01', 'Job', 0, 'app', 600),
  row('2026-03-05', null, 1, 'app', 600)
]

console.log('\nprojects: a tower per project, as tall as its hours')
eq('towers', skyline(year), [
  { name: 'Startup', hours: 7.5 },
  { name: 'HW', hours: 4 },
  { name: 'Job', hours: 0.5 }
])
eq('capped', skyline(year, 2).length, 2)
eq('nothing', skyline([]), [])

console.log('\nbigday: the arcs of the biggest day')
eq('timed day', bigDay(year), {
  date: '2026-01-10',
  hours: 4,
  timed: true,
  arcs: [
    { startMin: 540, lengthMin: 120 },
    { startMin: 780, lengthMin: 90 },
    { startMin: 1320, lengthMin: 30 }
  ],
  hero: 0
})
const imported = [
  row('2026-05-01', 'HW', 1, 'import'),
  row('2026-05-01', 'HW', 2, 'app', 480),
  row('2026-05-02', 'HW', 1, 'app', 60)
]
eq('a day with any untimed session is end to end, no times', bigDay(imported), {
  date: '2026-05-01',
  hours: 3,
  timed: false,
  arcs: [
    { startMin: 0, lengthMin: 60 },
    { startMin: 60, lengthMin: 120 }
  ],
  hero: 1
})
const over = [row('2026-06-01', 'PER', 13, 'import'), row('2026-06-01', 'PER', 13, 'import')]
eq('past 24 h is squeezed onto the dial, first of equals is the hero', bigDay(over), {
  date: '2026-06-01',
  hours: 26,
  timed: false,
  arcs: [
    { startMin: 0, lengthMin: 720 },
    { startMin: 720, lengthMin: 720 }
  ],
  hero: 0
})
eq('no day', bigDay([]), null)

console.log('\nlongest: one grain per minute')
eq('longest', longestSession(year), { date: '2026-01-13', hours: 3.5, minutes: 210 })
eq(
  'the earliest of equals',
  longestSession([row('2026-01-02', 'A', 2, 'app', 0), row('2026-01-01', 'B', 2, 'import')])?.date,
  '2026-01-01'
)
eq('none', longestSession([]), null)

console.log('\nstreak: a domino per day')
eq('streak', longestStreak(year), {
  from: '2026-01-10',
  to: '2026-01-13',
  days: [
    { date: '2026-01-10', hours: 4 },
    { date: '2026-01-11', hours: 3 },
    { date: '2026-01-12', hours: 1.5 },
    { date: '2026-01-13', hours: 3.5 }
  ]
})
eq(
  'the earliest of equal runs, across a month end',
  longestStreak([
    row('2026-01-31', 'A', 1, 'app', 0),
    row('2026-02-01', 'A', 1, 'app', 0),
    row('2026-03-01', 'A', 1, 'app', 0),
    row('2026-03-02', 'A', 1, 'app', 0)
  ])?.from,
  '2026-01-31'
)
eq('none', longestStreak([]), null)

console.log('\nthe scenes agree with the slides over them')
const slides = buildWrapped(year, 2026)
const slide = (id: string): string | undefined => slides.find((s) => s.id === id)?.headline
eq('tallest tower is the projects headline', skyline(year)[0].name, slide('projects'))
eq('dial hours are the bigday headline', `${bigDay(year)?.hours.toFixed(1)} h`, slide('bigday'))
eq(
  'hourglass is the longest headline',
  `${longestSession(year)?.hours.toFixed(1)} h`,
  slide('longest')
)
eq('dominoes are the streak headline', `${longestStreak(year)?.days.length}`, slide('streak'))

console.log(`\n${passed}/${passed + failed} passed`)
if (failed > 0) process.exit(1)
