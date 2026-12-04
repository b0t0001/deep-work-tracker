/**
 * npx esbuild scripts/wrapped-lanterns-check.ts --bundle --platform=node --format=esm --outfile=out/checks/lanterns.mjs && node out/checks/lanterns.mjs
 */
import { rng } from '../src/renderer/src/components/wrapped/sceneKitA'
import {
  BAND_Q,
  hazeBand,
  keepOut,
  lanternLayout,
  MAX_LANTERNS
} from '../src/shared/wrappedScenes/lanterns'

let bad = 0
const ok = (c: boolean, m: string): void => {
  if (!c) bad++
  console.log(`${c ? 'ok  ' : 'FAIL'} ${m}`)
}
const BOX = { left: 0.04, top: 0.27, right: 0.66, bottom: 0.71 }
const row = (label: string, h: number): { label: string; value: string } => ({
  label,
  value: `${h} h`
})
const year = [119, 80, 52, 40, 31, 22, 15, 9].map((h, i) => row(`P${i}`, h))

const sane = (name: string, ls: ReturnType<typeof lanternLayout>, aspect: number): void => {
  const out = keepOut(BOX)
  ok(
    ls.every((l) => [l.x, l.y, l.h].every(Number.isFinite)),
    `${name}: no NaN`
  )
  ok(
    ls.every((l) => l.x > 0 && l.x < 1 && l.y > 0 && l.y + l.h < 1),
    `${name}: inside the frame`
  )
  ok(
    ls.every(
      (l) =>
        l.x - (0.45 * l.h) / aspect > out.right ||
        l.y + l.h * 1.08 < out.bottom ||
        l.y - 0.05 > out.top
    ),
    `${name}: clear of the text`
  )
}

const empty = lanternLayout([], 0, 16 / 9, BOX, rng(41))
ok(empty.length === 0, 'empty: no lanterns, no throw')

const one = lanternLayout([row('Solo', 3)], 1, 16 / 9, BOX, rng(41))
ok(one.length === 1 && one[0].label === 'Solo' && one[0].hue === 0, 'one row: one orange lantern')
sane('one', one, 16 / 9)

const ten = lanternLayout(year, 10, 16 / 9, BOX, rng(41))
ok(ten.length === 10, 'headline 10 over 8 rows: ten lanterns')
ok(ten.filter((l) => l.label === '').length === 2, 'two unnamed pads')
ok(
  ten[0].label === 'P0' && ten[0].h === Math.max(...ten.map((l) => l.h)),
  'biggest first and largest'
)
ok(
  ten.every((l, i) => i === 0 || l.h <= ten[i - 1].h),
  'sizes follow hours'
)
sane('ten', ten, 16 / 9)
sane('ten at 1150x700', lanternLayout(year, 10, 1150 / 700, BOX, rng(41)), 1150 / 700)
ok(
  JSON.stringify(ten) === JSON.stringify(lanternLayout(year, 10, 16 / 9, BOX, rng(41))),
  'deterministic'
)

const forty = lanternLayout(
  Array.from({ length: 40 }, (_, i) => row(`Q${i}`, 40 - i)),
  40,
  16 / 9,
  BOX,
  rng(41)
)
ok(forty.length === MAX_LANTERNS, '40 rows: 40 lanterns')
ok(forty[0].h < ten[0].h, 'a crowded sky makes the lanterns smaller')
sane('forty', forty, 16 / 9)

ok(lanternLayout(year, 400, 16 / 9, BOX, rng(41)).length === MAX_LANTERNS, 'capped at 40')
ok(
  lanternLayout([row('Z', 0)], 1, 16 / 9, BOX, rng(41))[0].h > 0,
  'zero hours still a visible lantern'
)

// --- hazeBand: the floor is thinned, and thinned unevenly ---
{
  const r = rng(9)
  // A mote that already has a tall band is never touched.
  let moved = 0
  for (let i = 0; i < 2000; i++) {
    const q = BAND_Q + r() * (1 - BAND_Q)
    if (hazeBand(r(), q, r()) !== q) moved++
  }
  ok(moved === 0, 'a tall mote keeps its band')

  // Across the floor, roughly half the short motes are given a tall band.
  const N = 4000
  const COLS = 24
  const kept: number[] = []
  for (let c = 0; c < COLS; c++) {
    const x = (c + 0.5) / COLS
    let k = 0
    for (let i = 0; i < N; i++) if (hazeBand(x, r() * BAND_Q, r()) < BAND_Q) k++
    kept.push(k / N)
  }
  const mean = kept.reduce((a, b) => a + b, 0) / COLS
  ok(mean > 0.4 && mean < 0.65, `the floor keeps ${(mean * 100).toFixed(0)}% of its motes`)

  // Uneven: the emptiest column far thinner than the fullest, or this is the
  // flat halving the user ruled out.
  const lo = Math.min(...kept)
  const hi = Math.max(...kept)
  ok(hi - lo > 0.25, `uneven across x: ${(lo * 100).toFixed(0)}% to ${(hi * 100).toFixed(0)}%`)

  // Every band stays a usable 0-1 draw.
  let bad01 = 0
  for (let i = 0; i < 4000; i++) {
    const q = hazeBand(r(), r(), r())
    if (!(q >= 0 && q <= 1)) bad01++
  }
  ok(bad01 === 0, 'every band stays within 0-1')

  ok(hazeBand(0.3, 0.1, 0.7) === hazeBand(0.3, 0.1, 0.7), 'hazeBand is pure')
}

console.log(bad === 0 ? 'all ok' : `${bad} failed`)
process.exit(bad === 0 ? 0 : 1)
