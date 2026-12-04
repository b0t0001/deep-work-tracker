/**
 * Exercises `src/shared/wrapped.ts` on a year small enough to total by hand.
 *
 *   npx esbuild scripts/wrapped-check.ts --bundle --platform=node --format=esm --alias:@shared=./src/shared --outfile=<tmp>/w.mjs
 *   node <tmp>/w.mjs
 *
 * The alias is not optional: this file imports a scene for the fireworks
 * arithmetic, and scenes reach shared code through the `@shared` path that
 * electron-vite defines. Without it esbuild cannot resolve that import, and a
 * stale bundle left in `out/` will run instead and report an older pass count.
 *
 * Every expected figure below was worked out on paper from the fixture, not
 * read back out of the implementation - a table copied from the code only
 * proves it still does what it did. Always exits 0; a failure is a line.
 */
import { buildWrapped, ringWidths, wrappedYear, yearlyHours } from '../src/shared/wrapped'
import type { SessionRow } from '../src/shared/analytics'
import {
  CLIMB,
  GAP,
  HORIZON,
  SHOW,
  droneCam,
  plannedProgress,
  shellFall,
  shellFloor
} from '../src/renderer/src/components/wrapped/scenes/first'

let passed = 0
let total = 0

function record(name: string, failure: string | null): void {
  total += 1
  if (failure === null) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    console.log(`  FAIL ${name} -- ${failure}`)
  }
}

function eq(name: string, actual: unknown, expected: unknown): void {
  record(
    name,
    JSON.stringify(actual) === JSON.stringify(expected)
      ? null
      : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  )
}

function section(title: string): void {
  console.log('')
  console.log(title)
}

function row(
  date: string,
  project: string | null,
  task: string | null,
  runningS: number,
  plannedS: number,
  unit: string | null = null,
  quantity: number | null = null,
  source = 'app'
): SessionRow {
  return {
    date,
    project,
    task,
    plannedS,
    runningS,
    laps: 1,
    source,
    hour: 9,
    unit,
    quantity
  } as SessionRow
}

/*
 * 2026, by hand:
 *   hours   1 + 2 + 0.5 + 1.5 + 0.5 = 5.5 over 5 sessions on 5 days
 *   HW      1 + 2 + 1.5 + 0.5 = 5.0    Startup 0.5
 *   Mar     3.5   Oct 2.0    average month 5.5 / 2 = 2.75
 *   best day 03/03 at 2 h, one session
 *   streak  03-02..03-04 = 3 days (Oct's is 2)
 *   units   question 10 + 20 + 5 = 35, slide 4
 *   courses CIS 1200 3.0, MATH 1410 2.0
 *   timers  30 min on four runs, 60 on one; median run 60 min
 *   2025    1.0 h, so 5.5 against 1.0 is +450%
 */
const YEAR: SessionRow[] = [
  row('2026-03-02', 'HW', 'CIS 1200 pset', 3600, 1800, 'question', 10),
  row('2026-03-03', 'HW', 'CIS 1200 pset', 7200, 1800, 'question', 20),
  row('2026-03-04', 'Startup', 'deck', 1800, 1800, 'slide', 4),
  row('2026-10-10', 'HW', 'MATH 1410 hw', 5400, 3600, 'question', 5),
  row('2026-10-11', 'HW', 'MATH 1410 hw', 1800, 1800)
]
const LAST: SessionRow[] = [row('2025-05-05', 'HW', 'x', 3600, 1800)]
const ALL = [...YEAR, ...LAST]

type ChartBars = Array<{ label: string; value: number; peak?: boolean }>

const slides = buildWrapped(ALL, 2026)
const by = new Map(slides.map((s) => [s.id, s]))

// ------------------------------------------------------------ the window --

section('--- December only ---')

eq('the first of December is in', wrappedYear('2026-12-01'), 2026)
eq('and the last day too', wrappedYear('2026-12-31'), 2026)
eq('the end of November is not', wrappedYear('2026-11-30'), null)
eq('nor is new year', wrappedYear('2027-01-01'), null)
eq('it always means the year it is December of', wrappedYear('2031-12-09'), 2031)

// ------------------------------------------------------------ the slides --

section('--- the slides, totalled by hand ---')

eq('only this year counts', by.get('hours')?.headline, '5.5 h')
eq('and the sessions and days under it', by.get('hours')?.detail, '5 sessions across 5 days')

eq('the year opens on what was worked on', by.get('first')?.headline, 'CIS 1200 pset')
eq('with its project and date', by.get('first')?.detail, 'HW, 03/02, 60 min')

eq('the top project', by.get('projects')?.headline, 'HW')
eq('with its share of the year', by.get('projects')?.detail, '5.0 h of 5.5 h')
eq('and the list behind it, largest first', by.get('projects')?.rows, [
  { label: 'HW', value: '5.0 h', share: 1 },
  { label: 'Startup', value: '0.5 h', share: 0.1 }
])

// HW goes back to 2025 in ALL, so only Startup is new this year.
eq('the projects that are new this year', by.get('newprojects')?.headline, '1')
eq('named in the singular', by.get('newprojects')?.caption, 'new project this year')
eq('with the biggest of them', by.get('newprojects')?.detail, 'the biggest was Startup at 0.5 h')

eq('the biggest month', by.get('month')?.headline, 'March')
eq(
  'against an average one',
  by.get('month')?.detail,
  '3.5 h, against 2.8 h in an average month this year'
)

/* 03/02 is a Monday, so the three March sessions are one week (3.5 h) and
   the two October ones another (2.0 h), from the Monday of 10/05. */
eq('the biggest week', by.get('week')?.headline, '3.5 h')
eq(
  'dated from its Monday, against the weeks that had work',
  by.get('week')?.detail,
  'the week of 03/02, against 2.8 h in an average week you worked'
)

eq('the biggest day', by.get('bigday')?.headline, '2.0 h')
eq('and when it was', by.get('bigday')?.caption, 'in one day, on 03/03')
eq(
  'with how many sessions made it',
  by.get('bigday')?.detail,
  '1 session, your longest day of the year'
)

/*
 * 03/03 is both the biggest day and the longest session, at 2.0 h either way,
 * so the longest-session slide is left out rather than repeating the figure
 * the slide before it just showed. It returns as soon as a day is more than
 * one session: 06/01 below totals 2.5 h from a 1.5 h run and a 1.0 h one.
 */
eq('a day that was one session says it once', by.get('longest'), undefined)

const SPLIT: SessionRow[] = [
  row('2026-06-01', 'HW', 'morning', 5400, 3600),
  row('2026-06-01', 'HW', 'evening', 3600, 3600),
  row('2026-06-03', 'HW', 'x', 1800, 1800),
  row('2026-06-04', 'HW', 'y', 1800, 1800),
  row('2026-06-05', 'HW', 'z', 1800, 1800)
]
const split = new Map(buildWrapped(SPLIT, 2026).map((s) => [s.id, s]))

eq('a split day is still the biggest day', split.get('bigday')?.headline, '2.5 h')
eq('and the longest run inside it is its own slide', split.get('longest')?.headline, '1.5 h')
eq('with where it was and when', split.get('longest')?.detail, 'HW, "morning", on 06/01')

eq('the longest streak is the March one', by.get('streak')?.headline, '3')
eq('with its dates', by.get('streak')?.detail, '03/02 to 03/04, your longest streak of 2026')

eq('the headline output is the biggest unit', by.get('output')?.headline, '35')
eq('and it carries a verb', by.get('output')?.caption, 'questions answered')
eq('over the sessions that had one', by.get('output')?.detail, 'across 3 sessions')

/*
 * Questions took 4.5 h of the 5 h that produced anything and slides 0.5 h, so
 * the bars are 1 and 0.5/4.5. Asserted to four places because the
 * quantity-based bar it must not be - 4 slides against 35 questions - is
 * 0.1143 against 0.1111, and three places would not tell them apart.
 */
eq(
  'the list behind it, each in its own unit',
  by.get('output')?.rows?.map((r) => `${r.label} ${r.value}`),
  ['questions 35', 'slides 4']
)
eq(
  'with bars drawn from hours, never from quantities',
  by.get('output')?.rows?.map((r) => Number(r.share.toFixed(4))),
  [1, 0.1111]
)
/*
 * **The headline unit follows hours, not counts.**
 *
 * A year of 1,300 words in three quarters of an hour and 20 questions in four:
 * words win the count thirteen hundred to twenty, and questions took five
 * times the work. By
 * count, words win every real year - an essay has thousands of them - so a
 * scene built for questions would never be the one on screen.
 *
 * The figure stays that unit's own quantity, so the sentence is still
 * "20 questions answered", and `unitKey` is what the scene is found by.
 */
const byHours = new Map(
  buildWrapped(
    [
      row('2026-04-01', 'HW', 'essay', 1800, 1800, 'word', 900),
      row('2026-04-02', 'HW', 'CIS 1200 pset', 14400, 14400, 'question', 20),
      row('2026-04-03', 'HW', 'reflection', 900, 900, 'word', 400),
      // Two unquantified sessions, only to clear `minSessions`.
      row('2026-04-04', 'HW', 'reading', 1800, 1800),
      row('2026-04-05', 'HW', 'reading', 1800, 1800)
    ],
    2026
  ).map((s) => [s.id, s])
)
eq('the headline unit is the one with the most hours', byHours.get('output')?.headline, '20')
eq(
  'with its own quantity, not the bigger count',
  byHours.get('output')?.caption,
  'questions answered'
)
eq('and the unit key that picks its scene', byHours.get('output')?.unitKey, 'question')
eq('only the output slide carries one', by.get('month')?.unitKey, undefined)

// A unit on its own is a figure, not a ranking: no bars, and no mention of
// them in the detail.
eq(
  'one kind of output gets no list',
  buildWrapped(
    YEAR.map((r) => (r.unit === null ? r : { ...r, unit: 'question', quantity: 5 })),
    2026
  ).find((s) => s.id === 'output')?.detail,
  'across 4 sessions'
)

eq('the top course', by.get('course')?.headline, 'CIS 1200')
eq('with the runner-up named', by.get('course')?.detail, '3.0 h, ahead of MATH 1410 at 2.0 h')

eq('the favourite timer', by.get('timer')?.headline, '30 min')
eq(
  'how often it was set, and a typical run',
  by.get('timer')?.detail,
  '4 of 5 runs, and a typical run went 60 min'
)

eq('this year against last', by.get('vslast')?.headline, '+450%')
eq('with both figures', by.get('vslast')?.detail, '5.5 h this year against 1.0 h last')

eq('and a closing slide', by.get('closing')?.caption, 'That was 2026.')

/* ------------------------------------------------------------- the stem --
 *
 * The years slide is a trunk in cross-section, one growth ring a year, and
 * the ring's **width** is that year's hours. The headline is therefore read
 * straight off the picture, so the two must not be able to drift apart: the
 * scene sizes its rings from `ringWidths` over the same `yearlyHours` the
 * sentence is written from, and that relationship is what is asserted here.
 */
section('--- the stem, one ring a year ---')

eq('one entry per year, from the first year with work', yearlyHours(ALL, 2026), [
  [2025, 1],
  [2026, 5.5]
])
eq(
  'a year in the middle with nothing in it still keeps its ring',
  yearlyHours([...ALL, row('2023-06-06', 'HW', 'x', 3600, 1800)], 2026).map(([y, hrs]) => [y, hrs]),
  [
    [2023, 1],
    [2024, 0],
    [2025, 1],
    [2026, 5.5]
  ]
)
eq('this year against the first', by.get('years')?.headline, '5.5x')
eq(
  'with the sentence it completes',
  by.get('years')?.caption,
  'the work you did in your first year'
)
eq(
  'and every year behind it, the unit said once',
  by.get('years')?.detail,
  '1.0 h in 2025, 5.5 this year'
)
eq(
  'a single tracked year has no earlier ring to be held against',
  buildWrapped(YEAR, 2026).some((s) => s.id === 'years'),
  false
)
eq(
  'nor does a history that moved under the 20% the insight rules ask for',
  buildWrapped(
    [...YEAR, ...YEAR.map((r) => ({ ...r, date: r.date.replace('2026', '2025') }))],
    2026
  ).some((s) => s.id === 'years'),
  false
)

/*
 * The real history, worked out by hand: 229 + 546 + 1,070 + 1,007 = 2,852 h,
 * and 1,007 / 229 = 4.397, which is the `4.4x` the slide states. The widths
 * must be those hours over that total and nothing else - a minimum width, or
 * a square root to "balance" the picture, would make the ring the headline
 * is about stop meaning the number printed beside it.
 */
const stem = ringWidths([229, 546, 1070, 1007])
eq('the rings fill the radius between them', Number(stem.reduce((a, b) => a + b, 0).toFixed(9)), 1)
eq(
  "each ring is its year's share of the hours",
  stem.map((x) => Number((x * 2852).toFixed(6))),
  [229, 546, 1070, 1007]
)
eq(
  'so the outermost over the innermost is the headline',
  Number((stem[3] / stem[0]).toFixed(1)),
  4.4
)
eq('a year that fell back is drawn narrower, never smoothed', stem[3] < stem[2], true)
eq('and nothing is propped up to a minimum', ringWidths([10, 0, 90])[1], 0)
eq('a history with no hours at all divides the radius evenly', ringWidths([0, 0]), [0.5, 0.5])
eq('and an empty one has no rings', ringWidths([]), [])
/*
 * The scene draws a boundary as an explicit line rather than as the edge
 * between two tones, so what it puts on screen is the running total of the
 * shares - and that is now measurable. Off a 1600x900 capture, averaged over
 * 14 rays, each width is within 0.23% of its share and no single ray is more
 * than 1.9% out; the old bark edge measured about 6% under its uniform and
 * inverted the down year at two angles.
 */
eq(
  'the lines are drawn at the running totals, the last of them the outer edge',
  stem.map((_, i) =>
    Number(
      stem
        .slice(0, i + 1)
        .reduce((a, b) => a + b, 0)
        .toFixed(4)
    )
  ),
  [0.0803, 0.2717, 0.6469, 1]
)

// ------------------------------------------- what it refuses to say -------

section('--- the insight rules ---')

eq(
  'a year with almost nothing in it gets no story at all',
  buildWrapped([row('2026-04-01', 'HW', 'x', 3600, 1800)], 2026),
  []
)

eq(
  'a first year has nothing to compare against, so no comparison slide',
  buildWrapped(YEAR, 2026).some((s) => s.id === 'vslast'),
  false
)

eq(
  'nor when the change is under 20%',
  buildWrapped(
    [...YEAR, ...YEAR.map((r) => ({ ...r, date: r.date.replace('2026', '2025') }))],
    2026
  ).some((s) => s.id === 'vslast'),
  false
)

eq(
  'a year with no quantities has no output slide',
  buildWrapped(
    YEAR.map((r) => ({ ...r, unit: null, quantity: null })),
    2026
  ).some((s) => s.id === 'output'),
  false
)

eq(
  'and a year with no course codes has no course slide',
  buildWrapped(
    YEAR.map((r) => ({ ...r, task: 'reading' })),
    2026
  ).some((s) => s.id === 'course'),
  false
)

eq(
  'a manual-only year has no favourite timer - there was no timer',
  buildWrapped(
    YEAR.map((r) => ({ ...r, source: 'manual' })),
    2026
  ).some((s) => s.id === 'timer'),
  false
)

// -------------------------------------------------- the gated slides -----

/*
 * Three slides need more than this year holds, and a slide that is silent for
 * want of data looks exactly like one that is broken. Each is checked on a
 * fixture that clears its threshold and again where it does not.
 */
section('--- the slides that wait for enough data ---')

eq('5.5 h is not ten workdays', by.get('equivalent'), undefined)
eq('and 5.5 h over five sessions names no strongest weekday', by.get('weekday'), undefined)
eq('nor a peak two hours, on five timed sessions', by.get('peak'), undefined)

/*
 * Twenty app-timed sessions of an hour over five days: ten at 2 PM and one at
 * 3 PM, so the peak pair is 14-16 holding 11 h of 20. The single 3 PM hour is
 * what breaks the tie - with ten hours in one hour and nothing beside it, the
 * 13-15 pair holds the same 10 h and a first-wins scan takes the earlier one.
 */
const TIMED_AT = [14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 15, 8, 9, 10, 11, 12, 17, 18, 19, 20]
const TIMED: SessionRow[] = TIMED_AT.map((hour, i) => ({
  ...row(`2026-05-${String(11 + (i % 5)).padStart(2, '0')}`, 'HW', 'reading', 3600, 3600),
  hour
}))
const timed = new Map(buildWrapped(TIMED, 2026).map((s) => [s.id, s]))

eq('the peak two hours', timed.get('peak')?.headline, '2–4 PM')
eq(
  'with its share, its hours and its sessions',
  timed.get('peak')?.detail,
  '55% of the 20.0 h this app timed, over 20 sessions'
)
eq(
  'one session short of the floor says nothing',
  buildWrapped(TIMED.slice(0, 19), 2026).some((s) => s.id === 'peak'),
  false
)
eq(
  'and an imported row carries no clock time, however many there are',
  buildWrapped(
    TIMED.map((r) => ({ ...r, source: 'import' })),
    2026
  ).some((s) => s.id === 'peak'),
  false
)

eq('twenty hours is two and a half workdays', timed.get('equivalent')?.headline, '2.5')
eq('with the basis named', timed.get('equivalent')?.detail, '20.0 h in all, at 8 h a day')

/*
 * Six Wednesdays and two Mondays at 1.5 h: 12 h, of which Wednesday holds
 * 9 h against 12/7 = 1.7 h on an average day of the week - well past the 20%
 * lift a weekday needs before it is a pattern.
 */
const WED = ['03-04', '03-11', '03-18', '03-25', '04-01', '04-08']
const MON = ['03-02', '03-09']
const WEEKDAY: SessionRow[] = [...WED, ...MON].map((md) =>
  row(`2026-${md}`, 'HW', 'reading', 5400, 5400)
)
const weekday = new Map(buildWrapped(WEEKDAY, 2026).map((s) => [s.id, s]))

eq('the day of the week with the most on it', weekday.get('weekday')?.headline, 'Wednesday')
eq(
  'against an average day, and saying which rows it read',
  weekday.get('weekday')?.detail,
  '9.0 h against 1.7 h on an average day of the week, flexible work only'
)

// A flat week has enough hours and no strongest day; 3% above average is not
// a pattern, which is the floor these rules exist for.
eq(
  'an even week names no day at all',
  buildWrapped(
    ['03-02', '03-03', '03-04', '03-05', '03-06', '03-07', '03-08'].map((md) =>
      row(`2026-${md}`, 'HW', 'reading', 5400, 5400)
    ),
    2026
  ).some((s) => s.id === 'weekday'),
  false
)

// A scheduled project is not a pattern of when you choose to work: every one
// of these is on a Wednesday and JPL is on the named list.
eq(
  'and a scheduled project never makes one',
  buildWrapped(
    WED.concat(WED).map((md, i) => row(`2026-${md}`, 'JPL', `reading ${i}`, 5400, 5400)),
    2026
  ).some((s) => s.id === 'weekday'),
  false
)

// ------------------------------------------------------- the charts -----

/*
 * Every series totalled by hand from the same fixture.
 *
 * 2026-01-01 is a Thursday, so the year's weeks start from the Monday of
 * 2025-12-29 and there are 53 of them. March 2nd is 63 days after that Monday,
 * which is week 9; October 5th is 280 days after it, which is week 40.
 */
section('--- the charts ---')

const bars = (id: string): Array<[string, number]> => {
  const chart = by.get(id)?.chart
  return chart !== undefined && chart.kind === 'bars'
    ? chart.bars.map((b) => [b.label, Number(b.value.toFixed(4))])
    : []
}
const peakOf = (id: string): string | null => {
  const chart = by.get(id)?.chart
  if (chart === undefined || chart.kind !== 'bars') return null
  const peak = chart.bars.filter((b) => b.peak)
  return peak.length === 1 ? peak[0].label : `${peak.length} peaks`
}

eq('twelve months, zeros and all', bars('month').length, 12)
eq(
  'with March and October carrying the year',
  bars('month').filter(([, v]) => v > 0),
  [
    ['Mar', 3.5],
    ['Oct', 2]
  ]
)
eq('and March picked out', peakOf('month'), 'Mar')

eq('a bar for every week the year touches', bars('week').length, 53)
eq('the March week is the tenth', bars('week')[9], ['03/02', 3.5])
eq('and the October one the forty-first', bars('week')[40], ['10/05', 2])
eq('the biggest week is the one the slide names', peakOf('week'), '03/02')

eq('seven weekdays, Monday first', weekday.get('weekday')?.chart?.kind, 'bars')
eq(
  'with Wednesday nine hours against Monday three',
  (weekday.get('weekday')?.chart as { bars: Array<{ label: string; value: number }> }).bars.map(
    (b) => [b.label, Number(b.value.toFixed(4))]
  ),
  [
    ['Mon', 3],
    ['Tue', 0],
    ['Wed', 9],
    ['Thu', 0],
    ['Fri', 0],
    ['Sat', 0],
    ['Sun', 0]
  ]
)

/*
 * Twenty-four hours, and **both** hours of the peak window marked: the slide
 * says 2-4 PM, so marking only the 2 PM bar would point at half of what it
 * claims.
 */
const clock = timed.get('peak')?.chart
const clockBars = clock !== undefined && clock.kind === 'bars' ? clock.bars : ([] as ChartBars)
eq('a bar an hour', clockBars.length, 24)
eq('ten hours at 2 PM and one at 3', [clockBars[14]?.value, clockBars[15]?.value], [10, 1])
eq(
  'both hours of the window marked, and only those',
  clockBars.map((b, i) => (b.peak === true ? i : -1)).filter((i) => i >= 0),
  [14, 15]
)
eq(
  'labelled every sixth hour',
  clockBars.map((b) => b.label).filter((l) => l !== ''),
  ['12a', '6a', '12p', '6p']
)

// Counts of each length, shortest first - the figure says which won, the
// chart says by how much.
eq('the timer lengths, back in order of length', bars('timer'), [
  ['30', 4],
  ['60', 1]
])
eq('with the favourite picked out', peakOf('timer'), '30')

eq('the courses by hours', bars('course'), [
  ['CIS 1200', 3],
  ['MATH 1410', 2]
])

const cal = by.get('bigday')?.chart
eq(
  'the biggest day is marked on the year',
  cal?.kind === 'calendar' ? cal.mark : null,
  '2026-03-03'
)
eq('over the five days that had work', cal?.kind === 'calendar' ? cal.days.length : null, 5)
const streakCal = by.get('streak')?.chart
eq(
  'and the streak is a run on the same calendar',
  streakCal?.kind === 'calendar' ? streakCal.run : null,
  ['2026-03-02', '2026-03-04']
)

const grid = by.get('newprojects')?.chart
eq('the new projects are a month-by-month heatmap', grid?.kind, 'grid')
eq(
  'one row per project, carrying its own name and total',
  grid?.kind === 'grid' ? grid.rows.map((r) => [r.label, r.value]) : null,
  [['Startup', '0.5 h']]
)
eq(
  'and its half hour sitting in March',
  grid?.kind === 'grid' ? grid.rows[0].cells.map((c) => Number(c.toFixed(4))) : null,
  [0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0]
)

/*
 * The slides that must stay plain. A chart that only redraws the number
 * beside it is the kind of thing the user cuts: the total, the first session,
 * the equivalence and the closing card each say everything they have.
 */
eq(
  'a chart only where it adds something',
  ['hours', 'first', 'equivalent', 'closing'].filter((id) => by.get(id)?.chart !== undefined),
  []
)

section('--- the fireworks slide ---')

/*
 * The lake mirrors the whole sky, so a bloom that reaches past the shoreline
 * meets its own reflection coming the other way and the two fuse into one mass
 * straddling it: *"it kinda seems like the fireworks are launching like in the
 * water sometimes"*. The shore is `y = HORIZON`, a break sits `HORIZON - y`
 * above it, and `shellFloor` is how far that shell's lowest ember falls - the
 * sphere plus the droop, which for a willow is mostly the droop. Asserted over
 * every entry, because this came back the last time the composition was tuned.
 */
const drowned = SHOW.filter((s) => HORIZON - s.y < shellFloor(s)).map(
  (s) => `x${s.x} y${s.y} r${s.r} short by ${(shellFloor(s) - (HORIZON - s.y)).toFixed(3)}`
)
eq('every bloom breaks clear of the waterline', drowned, [])

/*
 * And the answer is not to put everything at the top: *"i like the occasional
 * low firework heights"*. Each low shell sits within 0.01 of its own floor, so
 * it is as low as its physics allows and not a hair higher.
 */
const lowShells = SHOW.filter((s) => s.y >= 0.45)
eq('five shells still break low over the water', lowShells.length, 5)
eq(
  'and each of them is as low as its own physics allows',
  lowShells.filter((s) => HORIZON - s.y - shellFloor(s) > 0.01).length,
  0
)

/*
 * The opening: the drone rides a rocket for 500 ms and the pull-back takes
 * over when that rocket breaks. *"it's too jerky and i got no idea what's
 * going on"* - jerky is a discontinuity, so the two halves must meet in the
 * same place at the same speed. Sampled at 1 ms, finer than any frame.
 */
eq('the hero breaks half a second in', CLIMB, 0.5)
const CAM_W = 1600
const CAM_H = 900
const cam = (ms: number): [number, number, number] =>
  droneCam(ms / 1000, plannedProgress(ms), CAM_W, CAM_H)
/** Position in frame heights and zoom in multiples of itself, so all three compare. */
const scaled = (ms: number): number[] => {
  const [x, y, z] = cam(ms)
  return [x / CAM_H, y / CAM_H, z / 4.2]
}
const gap = (a: number[], b: number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
eq(
  'the climb and the pull-back meet in the same place',
  gap(scaled(CLIMB * 1000 - 0.001), scaled(CLIMB * 1000)) < 1e-6,
  true
)
/*
 * Equal speed, read as the one-sided difference either side of the handover.
 * Both are near zero by construction - the rise curve brings the rocket head
 * to rest at its apex and `smooth` leaves the pull-back flat - which is what
 * makes the join invisible rather than merely continuous.
 */
const vBefore = scaled(CLIMB * 1000).map((v, i) => v - scaled(CLIMB * 1000 - 1)[i])
const vAfter = scaled(CLIMB * 1000 + 1).map((v, i) => v - scaled(CLIMB * 1000)[i])
eq('and at the same speed', gap(vBefore, vAfter) < 1e-4, true)
/*
 * No kink anywhere else either: the largest change in speed from one
 * millisecond to the next over the whole 3 s intro. A discontinuity would
 * stand out by orders of magnitude rather than by a few percent.
 */
let kink = 0
for (let ms = 1; ms <= 3000; ms++) {
  const d = gap(
    scaled(ms + 1).map((v, i) => v - scaled(ms)[i]),
    scaled(ms).map((v, i) => v - scaled(ms - 1)[i])
  )
  kink = Math.max(kink, d)
}
eq('the camera never changes speed abruptly', kink < 1e-4, true)
console.log(`  (worst change in speed over the intro: ${kink.toExponential(2)} per ms squared)`)

/*
 * What the drone can see while it climbs: the union of its window at the two
 * ends of the move. The hero breaks exactly as the climb ends, so a shell
 * launched n gaps before it is n gaps old by then - and each of the five
 * before it has to be clear of that window, wide of it or with its whole
 * bloom still above it. Otherwise the shot is *"a photo of a different
 * firework with a thread beside it"*, which is what launch order alone did.
 */
const ends = [0, CLIMB].map((t) => cam(t * 1000))
const left = Math.min(...ends.map(([x, , z]) => (x - CAM_W / z / 2) / CAM_W))
const right = Math.max(...ends.map(([x, , z]) => (x + CAM_W / z / 2) / CAM_W))
const top = Math.min(...ends.map(([, y, z]) => (y - CAM_H / z / 2) / CAM_H))
const intruders = [1, 2, 3, 4, 5]
  .map((back) => ({ back, s: SHOW[SHOW.length - 1 - back] }))
  .filter(
    ({ back, s }) =>
      s.x + (s.r * CAM_H) / CAM_W > left &&
      s.x - (s.r * CAM_H) / CAM_W < right &&
      s.y + shellFall(s, GAP * back) > top
  )
  .map(({ back, s }) => `${back} before the hero: x${s.x} y${s.y}`)
eq('the five shells before the hero break outside the drone shot', intruders, [])
console.log(
  `  (the drone sees x ${left.toFixed(3)}-${right.toFixed(3)}, nothing above y ${top.toFixed(3)})`
)

section('--- the stack ---')

// One slide per id, because the story is rendered as a stack keyed on it.
eq('every slide id is distinct', slides.length, new Set(slides.map((s) => s.id)).size)

console.log('')
console.log(`${slides.length} slides: ${slides.map((s) => s.id).join(', ')}`)
console.log('')
console.log(`${passed}/${total} passed`)
process.exit(0)
