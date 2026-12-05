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
  RING0,
  BIG_LIFE,
  fade,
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
  s0
    .slice(RING0, RING0 + 11)
    .every((s, i) => Math.abs(s[2] - (SMALL_AT + i * SMALL_STEP)) < 1e-5 && s[3] === 0)
)
ok(
  'the rest empty',
  [...s0.slice(1, RING0), ...s0.slice(RING0 + 11)].every((s) => s[2] === -1)
)
ok('first big after January in 6-9 s', pond.nextBig >= BIG_AT + 6 && pond.nextBig <= BIG_AT + 9)

// The drizzle: no drop before 4.6 s, then an interval of 0.04-0.13 s with no lull.
const times: number[] = []
const bigs: number[] = []
const wr = seeded(3)
const watch = newPond(wr, ASPECT)
const seen = new Set<string>()
for (let i = 0; i < N; i++) seen.add(`${i}:${watch.drops[i * 4 + 2]}`)
for (let t = 0; t <= 40; t += 1 / 60) {
  advance(watch, t, wr, ASPECT)
  for (let i = 0; i < N; i++) {
    const at = watch.drops[i * 4 + 2]
    if (seen.has(`${i}:${at}`)) continue
    seen.add(`${i}:${at}`)
    if (watch.drops[i * 4 + 3] === -1) times.push(at)
    else bigs.push(at)
  }
}
times.sort((x, y) => x - y)
bigs.sort((x, y) => x - y)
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
ok('big drops never land in the drizzle ring', bigs.length > 0 && watch.bigSlot < RING0)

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

// Continuity: nothing vanishes in one frame. The user saw the pond "reset every
// like 30 seconds" - January leaving the fronts snapped the specks home, and the
// drizzle recycled big drops mid-wave. Run two minutes at 60 fps and check every
// drop that stops being uploaded, and every front that leaves, was already gone.
{
  const cont = newPond(seeded(11), ASPECT)
  const cr = seeded(12)
  const o = packed()
  let prevAmp = new Map<number, number>()
  let prevFront = new Map<number, number>()
  let worstDrop = 0
  let worstFront = 0
  for (let f = 0; f < 120 * 60; f++) {
    const t = f / 60
    advance(cont, t, cr, ASPECT)
    pack(cont, t, o)
    const amp = new Map<number, number>()
    for (let i = 0; i < o.n; i++) {
      // a drop's identity: where it fell and when (front radius / speed is its age)
      const key = o.d[i * 4] * 1e4 + o.d[i * 4 + 1]
      amp.set(key, o.d[i * 4 + 3] * o.p[i * 4 + 1])
    }
    for (const [k, v] of prevAmp) if (!amp.has(k)) worstDrop = Math.max(worstDrop, v)
    const front = new Map<number, number>()
    for (let j = 0; j < o.nf; j++) front.set(o.f[j * 4] * 1e4 + o.f[j * 4 + 1], o.fl[j])
    for (const [k, v] of prevFront) if (!front.has(k)) worstFront = Math.max(worstFront, v)
    prevAmp = amp
    prevFront = front
  }
  ok(
    'no ripple is cut off visibly (amp * k under 0.002 when it leaves)',
    worstDrop < 0.002,
    worstDrop.toFixed(5)
  )
  ok(
    'no front leaves while it still shoves (under 2% left)',
    worstFront < 0.02,
    worstFront.toFixed(4)
  )
  ok(
    'fade is 1 early and 0 at the end of a life',
    fade(0, BIG_LIFE) === 1 && fade(BIG_LIFE, BIG_LIFE) === 0
  )
}

console.log(failed === 0 ? 'all passed' : `${failed} failed`)
if (failed > 0) process.exit(1)
