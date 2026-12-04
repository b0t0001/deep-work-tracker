/**
 * npx esbuild scripts/wrapped-week-check.ts --bundle --platform=node --format=esm --outfile=out/checks/week.mjs && node out/checks/week.mjs
 */
import {
  MAX_LINES,
  flyby,
  labelLeft,
  ridgeCurve,
  ridgeHeight,
  textLines,
  weekRidges
} from '../src/shared/wrappedScenes/week'
import type { SessionRow } from '../src/shared/analytics'

let bad = 0
const ok = (c: boolean, m: string): void => {
  if (!c) bad++
  console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`)
}

const row = (date: string, hours: number): SessionRow =>
  ({
    date,
    project: 'HW',
    task: 'x',
    plannedS: 3600,
    runningS: hours * 3600,
    laps: 1,
    source: 'app',
    hour: 9,
    unit: null,
    quantity: null
  }) as SessionRow

// 2026: Mondays from 12/29/2025 to 12/28/2026, 53 of them.
const empty = weekRidges([], 2026)
ok(empty.weeks.length === 53, `an empty year still has every week (${empty.weeks.length})`)
ok(empty.peak === -1 && empty.peakLabel === '' && empty.topHours === 0, 'empty: no peak')
ok(
  empty.weeks.every((w) => w.hours === 0 && w.days.length === 7),
  'empty: 53 flat weeks of seven days'
)
ok(empty.weeks[0].label === '12/29' && empty.weeks[52].label === '12/28', 'first and last Monday')
ok(
  empty.months.length === 12 && empty.months[0].name === 'Jan' && empty.months[0].from === 0,
  `twelve months, the week of 12/29 is January (${empty.months.map((m) => m.name).join(' ')})`
)
ok(empty.months[11].name === 'Dec' && empty.months[11].from === 48, 'December starts at week 48')

// One week of work: 01/12 through 01/18, the biggest day on the Saturday.
const oneWeek = weekRidges(
  [row('2026-01-12', 6), row('2026-01-14', 3), row('2026-01-17', 15)],
  2026
)
ok(oneWeek.peak === 2 && oneWeek.peakLabel === '01/12', 'one week of work: peak is 01/12')
ok(Math.abs(oneWeek.weeks[2].hours - 24) < 1e-9, 'its hours are the week total')
ok(
  oneWeek.weeks[2].days.map((h) => Math.round(h)).join(',') === '6,0,3,0,0,15,0',
  `Monday first (${oneWeek.weeks[2].days.join(',')})`
)
ok(oneWeek.topHours === 24, 'the biggest week sets the scale')
ok(
  oneWeek.weeks.filter((w) => w.hours > 0).length === 1,
  'every other week stays in the sequence at zero'
)

// Two sessions on one day add up; a date outside the year is ignored.
const addsUp = weekRidges(
  [row('2026-03-02', 2), row('2026-03-02', 1.5), row('2024-05-05', 9)],
  2026
)
ok(
  Math.abs(addsUp.topHours - 3.5) < 1e-9,
  'two sessions on one day add up, other years are not in it'
)

// A peak at either end.
const first = weekRidges([row('2025-12-30', 9), row('2026-06-02', 2)], 2026)
ok(first.peak === 0 && first.peakLabel === '12/29', 'peak at the start, in the week of 12/29')
const last = weekRidges([row('2026-12-30', 9), row('2026-06-02', 2)], 2026)
ok(last.peak === 52 && last.peakLabel === '12/28', 'peak at the end')

// A week whose hours all fall on one day: one spike, zero at both ends.
const spike = ridgeCurve([0, 0, 0, 10, 0, 0, 0], 48)
ok(spike.length === 49, '49 samples across the week')
ok(spike[0] === 0 && spike[48] === 0, 'the curve closes on its baseline')
ok(
  Math.abs(Math.max(...spike) - 1) < 0.02,
  `the one day reaches full height (${Math.max(...spike)})`
)
ok(
  spike.every((v) => v >= 0 && v < 1.2),
  'never below zero, never far above the biggest day of the week'
)
ok(
  spike.filter((v) => v > 0.5).length < 12,
  `a single day is a narrow spike (${spike.filter((v) => v > 0.5).length} samples over half)`
)

// All zeros is a flat line, not a NaN.
const flat = ridgeCurve([0, 0, 0, 0, 0, 0, 0], 48)
ok(flat.length === 49 && flat.every((v) => v === 0), 'all zeros: a flat line')
ok(
  ridgeCurve([], 1).every((v) => v === 0),
  'no days: still a curve'
)
ok(ridgeCurve([1, 2, 3, 4, 5, 6, 7], 0).length === 2, 'zero samples does not divide by zero')

// The shape is the week's own: the same hours on two days is not the same ridge.
const spread = ridgeCurve([2, 2, 2, 2, 2, 2, 2], 48)
const stacked = ridgeCurve([7, 7, 0, 0, 0, 0, 0], 48)
ok(
  stacked.filter((v) => v > 0.5).length < spread.filter((v) => v > 0.5).length,
  'two heavy days make a narrower ridge than the same hours spread'
)

// Amplification: a quiet week flattens far below the biggest one.
ok(ridgeHeight(45.5, 45.5, 1.25) === 1, 'the biggest week is full height')
ok(
  ridgeHeight(21, 45.5, 1.25) < 0.4,
  `an average week stands under 40% of it (${ridgeHeight(21, 45.5, 1.25).toFixed(3)})`
)
ok(
  ridgeHeight(2, 45.5, 1.25) < 0.025,
  `a two-hour week is nearly a line (${ridgeHeight(2, 45.5, 1.25).toFixed(4)})`
)
ok(ridgeHeight(0, 45.5, 1.25) === 0, 'a dead week is flat')
ok(
  ridgeHeight(5, 0, 1.25) === 0 && ridgeHeight(9, 4, 1.25) === 1,
  'no divide by zero, never past 1'
)

ok(labelLeft(100, 40, 10, 1000) === 110, 'label right of the crest')
ok(labelLeft(980, 40, 10, 1000) === 930, 'label flips left at the edge')

// A fake measure: 0.55 em a character, read from the font's px size.
const fake = (text: string, font: string): number =>
  text.length * 0.55 * parseFloat(font.split(' ')[1])
const slide = {
  headline: '49.0 h',
  caption: 'was your biggest week',
  detail: 'the week of 01/12, against 21.0 h'
}
const lines = textLines(slide, 1600, 900, fake)
ok(lines !== null && lines.length === 3, 'three lines measured')
if (lines !== null) {
  ok(
    lines.every((k, i) => i === 0 || k.t >= lines[i - 1].t),
    'lines run downward'
  )
  ok(
    lines[0].l === 96 && lines.every((k) => k.r > k.l && k.r < 1600 * 0.66),
    'inside the box width'
  )
  ok(lines[2].b < 900 * 0.71, 'bottom above the box bottom')
}
ok(textLines({ headline: '', caption: '' }, 1600, 900, fake) === null, 'no text: null')
ok(textLines(slide, 1600, 900, () => NaN) === null, 'unmeasurable: null')
const long = textLines({ headline: 'x', caption: 'word '.repeat(400).trim() }, 1600, 900, fake)
ok(long === null, `more than ${MAX_LINES} lines: null (falls back to the box)`)
const tiny = textLines({ headline: '1 h', caption: 'a' }, 300, 200, fake)
ok(tiny !== null && tiny.length === 2, 'tiny window still measures')

// The flyby: one eased parameter, so the hand-over to the resting view has no
// kink. Checked numerically rather than by eye - a kink is exactly what the
// user called "jerky" on another slide.
const flyLay = { width: 1600, height: 900, base: 837, dy: 15, x0: 32, dx: 1.7, ridgeW: 1352 }
const WEEKS = 53
const ZOOM = 3.6
const at = (p: number): ReturnType<typeof flyby> => flyby(p, WEEKS, ZOOM, flyLay)
ok(at(0).scale === ZOOM && Math.abs(at(0).cy - flyLay.base) < 1e-9, 'opens tight on week 1')
ok(
  Math.abs(at(1).scale - 1) < 1e-9 &&
    Math.abs(at(1).cx - 800) < 1e-9 &&
    Math.abs(at(1).cy - 450) < 1e-9,
  'lands on the resting wide view'
)
{
  const h = 1e-4
  const speed = (p: number): number[] => {
    const a = at(p - h)
    const b = at(p + h)
    return [(b.scale - a.scale) / (2 * h), (b.cx - a.cx) / (2 * h), (b.cy - a.cy) / (2 * h)]
  }
  const steps: number[] = []
  let fastest = 0
  let prev = speed(0.005)
  for (let p = 0.015; p < 0.9999; p += 0.01) {
    const now = speed(p)
    fastest = Math.max(fastest, ...now.map(Math.abs))
    steps.push(Math.max(...now.map((v, i) => Math.abs(v - prev[i]))))
    prev = now
  }
  const arriving = Math.max(...speed(1 - h).map(Math.abs))
  ok(
    arriving < fastest / 100,
    `the camera arrives at rest (${arriving.toFixed(2)} against ${fastest.toFixed(0)} px per unit at its fastest)`
  )
  // A kink is an outlier in the change of speed, not a large change of speed:
  // an even curve has a large one everywhere.
  const sorted = [...steps].sort((a, b) => a - b)
  const mid = sorted[Math.floor(sorted.length / 2)]
  const worst = sorted[sorted.length - 1]
  ok(
    worst < 6 * mid + 1,
    `no kink along the path (worst ${worst.toFixed(1)}, typical ${mid.toFixed(1)})`
  )
}
{
  let mono = true
  let prevScale = at(0).scale
  for (let p = 0.01; p <= 1.0001; p += 0.01) {
    const s = at(p).scale
    if (s > prevScale + 1e-9 || s < 1 - 1e-9) mono = false
    prevScale = s
  }
  ok(mono, 'the magnification only ever eases down, and never below 1')
}
ok(at(-1).scale === ZOOM && at(2).scale === 1, 'progress outside 0-1 is clamped')
ok(
  Number.isFinite(flyby(0.5, 1, ZOOM, flyLay).cy) &&
    Number.isFinite(flyby(0.5, 0, ZOOM, flyLay).cy),
  'one week, and no weeks at all'
)

console.log(bad === 0 ? 'all passed' : `${bad} failed`)
process.exit(bad === 0 ? 0 : 1)
