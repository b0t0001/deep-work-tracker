/**
 * Exercises the month pond's pure parts (`src/shared/wrappedScenes/month.ts`):
 * the drop schedule, the near-water range, the CPU cull and the packing.
 *
 *   npx esbuild scripts/wrapped-month-check.ts --bundle --platform=node --format=esm --outfile=out/checks/month.mjs
 *   node out/checks/month.mjs
 *
 * Exits 1 on any failure.
 */
import {
  BIG_AT,
  FRONTS,
  N,
  SMALL_AT,
  SMALL_STEP,
  advance,
  nearQ,
  newPond,
  pack,
  packed,
  toQ
} from '../src/shared/wrappedScenes/month'

let failed = 0
function ok(name: string, pass: boolean, detail = ''): void {
  if (!pass) failed += 1
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` -- ${detail}`}`)
}

function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0
    return a / 4294967296
  }
}

const ASPECT = 16 / 9
const slots = (d: Float32Array): number[][] =>
  Array.from({ length: N }, (_, i) => [...d.subarray(i * 4, i * 4 + 4)])

// The opening: January in slot 0, eleven small drops 0.16 s apart from 1.9 s.
const rand = seeded(7)
const pond = newPond(rand, ASPECT)
const s0 = slots(pond.drops)
const jan = toQ(0.34, -0.26)
ok('January: slot 0, big, at 4.6 s', s0[0][2] === Math.fround(BIG_AT) && s0[0][3] === 1)
ok(
  'January: in the near water at toQ(0.34, -0.26)',
  Math.abs(s0[0][0] - jan[0]) < 1e-6 && Math.abs(s0[0][1] - jan[1]) < 1e-6
)
ok(
  'eleven small drops at 1.9 s + i * 0.16 s',
  s0.slice(1, 12).every((s, i) => Math.abs(s[2] - (SMALL_AT + i * SMALL_STEP)) < 1e-5 && s[3] === 0)
)
ok(
  'the rest empty',
  s0.slice(12).every((s) => s[2] === -1)
)
ok('first big after January in 6-9 s', pond.nextBig >= BIG_AT + 6 && pond.nextBig <= BIG_AT + 9)

// The drizzle: no drop before 4.6 s, then an interval of 0.04-0.13 s with no lull.
const times: number[] = []
const bigs: number[] = []
const wr = seeded(3)
const watch = newPond(wr, ASPECT)
for (let t = 0; t <= 40; t += 1 / 60) {
  const before = watch.slot
  advance(watch, t, wr, ASPECT)
  for (let s = before; s !== watch.slot; s = s + 1 >= N ? 1 : s + 1) {
    const at = watch.drops[s * 4 + 2]
    if (watch.drops[s * 4 + 3] === -1) times.push(at)
    else bigs.push(at)
  }
}
const gaps = times.slice(1).map((t, i) => t - times[i])
ok('drizzle starts at 4.6 s', Math.abs(times[0] - 4.6) < 1e-6, String(times[0]))
ok(
  'drizzle interval 0.04-0.13 s',
  gaps.every((g) => g >= 0.04 - 1e-6 && g <= 0.13 + 1e-6),
  `${Math.min(...gaps)}..${Math.max(...gaps)}`
)
const bigGaps = bigs.slice(1).map((t, i) => t - bigs[i])
ok(
  'a big drop every 6-9 s',
  bigs.length >= 4 && bigGaps.every((g) => g >= 6 - 1e-6 && g <= 9 + 1e-6)
)
ok('slot 0 is never recycled', watch.drops[2] === Math.fround(BIG_AT) && watch.drops[3] === 1)

// nearQ: always the near water, never past the screen rows it was drawn from.
const nr = seeded(11)
const lo = toQ(0, -0.48)[1]
const hi = toQ(0, -0.2)[1]
let nearOk = true
for (let i = 0; i < 2000; i++) {
  const q = nearQ(nr, ASPECT)
  if (q[1] < lo - 1e-9 || q[1] > hi + 1e-9) nearOk = false
}
ok('nearQ lands between screen y -0.48 and -0.2', nearOk)

// The cull and the packing.
const out = packed()
const early = newPond(seeded(1), ASPECT)
pack(early, 1.0, out)
ok('before any drop: nothing uploaded, no fronts', out.n === 0 && out.nf === 0 && out.nb === 0)
pack(early, 2.0, out)
ok('at 2.0 s: only the drops already fallen (1.9 s)', out.n === 1)
pack(early, 4.7, out)
ok('January: one front, one crater, a shake', out.nf === 1 && out.nb === 1 && out.shake[1] !== 0)
const smallsLive = out.n - 1
ok(
  'January erases every smaller, older drop',
  Array.from({ length: out.n }, (_, i) => out.e[i * 4]).filter((v) => v === 1).length === smallsLive
)
pack(early, 6.0, out)
ok('crater gone after 1.2 s', out.nb === 0 && out.shake[0] === 0 && out.shake[1] === 0)
const late = newPond(seeded(5), ASPECT)
advance(late, 60, seeded(9), ASPECT)
pack(late, 60, out)
ok('never more than N live drops', out.n <= N)
ok('never more than four fronts', out.nf <= FRONTS)
let cullOk = true
for (let i = 0; i < out.n; i++) if (out.d[i * 4 + 3] * out.p[i * 4 + 1] < 0.0008) cullOk = false
ok('every uploaded drop is alive (amp * k >= 0.0008)', cullOk)
// small drops from 1.9 s are long dead at 60 s: the cull dropped them
ok('dead drops are not uploaded', out.n < N)
const fr = Array.from({ length: out.nf }, (_, j) => out.f[j * 4 + 2])
ok(
  'fronts newest first (smallest radius first)',
  fr.every((r, j) => j === 0 || r >= fr[j - 1])
)

console.log(failed === 0 ? 'all passed' : `${failed} failed`)
if (failed > 0) process.exit(1)
