/**
 * npx esbuild scripts/wrapped-week-check.ts --bundle --platform=node --format=esm --outfile=out/checks/week.mjs && node out/checks/week.mjs
 */
import { labelLeft, weekLayout } from '../src/shared/wrappedScenes/week'

let bad = 0
const ok = (c: boolean, m: string): void => {
  if (!c) bad++
  console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`)
}

// A 2026-shaped year: Mondays from 12/29/2025, 53 of them.
const mondays: string[] = []
for (let d = Date.UTC(2025, 11, 29); mondays.length < 53; d += 7 * 86400000) {
  const t = new Date(d)
  mondays.push(
    `${String(t.getUTCMonth() + 1).padStart(2, '0')}/${String(t.getUTCDate()).padStart(2, '0')}`
  )
}
const year = mondays.map((label, i) => ({ label, value: i === 2 ? 49 : 10, peak: i === 2 }))
const full = weekLayout(year, 2026)
ok(full.envelope.length === 53 && full.envelope[2] === 1, 'peak envelope is 1')
ok(Math.abs(full.envelope[0] - 10 / 49) < 1e-9, 'others are a share of the peak')
ok(full.peak === 2 && full.peakLabel === '01/12', 'peak 01/12')
ok(full.months.length === 12, `twelve months (${full.months.map((m) => m.name).join(' ')})`)
ok(full.months[0].name === 'Jan' && full.months[0].from === 0, 'week of 12/29 is January')
ok(full.months[11].name === 'Dec' && full.months[11].to === 52, 'last week is December')
ok(
  full.months.every((m, i) => i === 0 || m.from === full.months[i - 1].to + 1),
  'months tile the weeks'
)

const empty = weekLayout([], 2026)
ok(empty.envelope.length === 0 && empty.peak === -1 && empty.months.length === 0, 'empty')

const zeros = weekLayout(
  mondays.map((label) => ({ label, value: 0 })),
  2026
)
ok(zeros.peak === -1 && zeros.peakLabel === '', 'all zeros: no peak')
ok(
  zeros.envelope.every((e) => e === 0),
  'all zeros: flat envelope'
)

const one = weekLayout([{ label: '03/02', value: 4, peak: true }], 2026)
ok(one.peak === 0 && one.envelope[0] === 1 && one.months[0].name === 'Mar', 'one week')

const last = weekLayout(
  year.map((b, i) => ({ ...b, peak: i === 52, value: i === 52 ? 60 : 5 })),
  2026
)
ok(last.peak === 52 && last.peakLabel === '12/28', 'peak at the end')

const junk = weekLayout([{ label: 'x', value: 2, peak: true }], 2026)
ok(junk.months.length === 0 && junk.peak === 0, 'unparseable label: no month, still a peak')

ok(labelLeft(100, 40, 10, 1000) === 110, 'label right of the playhead')
ok(labelLeft(980, 40, 10, 1000) === 930, 'label flips left at the edge')

console.log(bad === 0 ? 'all passed' : `${bad} failed`)
process.exit(bad === 0 ? 0 : 1)
