/**
 * Exercises the blossom walk's pure maths (`src/shared/wrappedScenes/walk.ts`).
 *
 *   npx esbuild scripts/wrapped-walk-check.ts --bundle --platform=node --format=esm --outfile=out/checks/walk.mjs
 *   node out/checks/walk.mjs
 *
 * Exits 1 on any failure.
 */
import {
  POOL,
  _resetWalkCaches,
  RETAIN,
  gust,
  gustStrength,
  pathAt,
  retained,
  treesForSegment,
  visibleRadius,
  type TreeSpec
} from '../src/shared/wrappedScenes/walk'

let passed = 0
let total = 0
function check(name: string, ok: boolean, got?: unknown): void {
  total++
  if (ok) passed++
  else console.log(`FAIL ${name}`, got ?? '')
}

// path
const p0 = pathAt(0)
const pf = pathAt(1e5)
check('finite at 0', [p0.x, p0.y, p0.heading].every(Number.isFinite))
check('finite at 1e5', [pf.x, pf.y, pf.heading].every(Number.isFinite), pf)

let worst = 0
let prev = pathAt(0).heading
// arcs: heading changes by exactly +-pi/2 between a straight's end and the next straight
const straights: number[] = []
let straightStart = 0
let inArc = false
for (let s = 0.05; s <= 5000; s += 0.05) {
  const h = pathAt(s).heading
  worst = Math.max(worst, Math.abs(h - prev))
  if (h !== prev && !inArc) {
    inArc = true
    straights.push(s - straightStart)
  } else if (h === prev && inArc) {
    inArc = false
    straightStart = s
  }
  prev = h
}
check('heading continuous', worst <= 0.05 / 2.8 + 1e-9, worst)
// whole legs only: skip the first (starts at -60) and the last
const whole = straights.slice(1, -1)
check('straights 16-28', whole.length > 100 && whole.every((L) => L > 15.8 && L < 28.2), [
  Math.min(...whole),
  Math.max(...whole)
])
{
  // exact turn per arc: compare the heading a hair before and after each arc via legs
  let ok = true
  let s = 0
  let last = pathAt(0).heading
  let n = 0
  for (; s < 5000; s += 0.01) {
    const h = pathAt(s).heading
    if (h === last) continue
    // in an arc: run to its end
    const start = last
    let e = s
    while (Math.abs(pathAt(e + 0.01).heading - pathAt(e).heading) > 0) e += 0.01
    const d = pathAt(e + 0.5).heading - start
    if (Math.abs(Math.abs(d) - Math.PI / 2) > 1e-9) ok = false
    n++
    s = e + 0.5
    last = pathAt(s).heading
  }
  check('arcs turn pi/2', ok && n > 100, n)
}

// trees
{
  const ks = [800, 3, 500, 120, 1500]
  const ss = [0, 17.3, 400, 2500.7]
  const fwd = ks.map((k) => JSON.stringify(treesForSegment(k)))
  const pf2 = ss.map((s) => JSON.stringify(pathAt(s)))
  _resetWalkCaches()
  pathAt(9e4) // build the legs in a different order
  const rev = [...ks]
    .reverse()
    .map((k) => JSON.stringify(treesForSegment(k)))
    .reverse()
  const pr = ss.map((s) => JSON.stringify(pathAt(s)))
  check(
    'deterministic trees across a cache reset',
    rev.every((j, i) => j === fwd[i])
  )
  check(
    'deterministic path across a cache reset',
    pr.every((j, i) => j === pf2[i])
  )
}
let tooNear = 0
let left = 0
let right = 0
let cornerShort = 0
// arc middles
const mids: number[] = []
{
  let last = pathAt(0).heading
  for (let q = 0; q < 4600; q += 0.05) {
    const h = pathAt(q).heading
    if (h !== last && Math.abs(h - last) > 0) {
      // arc start; its middle is about 2.8*pi/4 further
      let e = q
      while (pathAt(e + 0.05).heading !== pathAt(e).heading) e += 0.05
      mids.push((q + e) / 2)
      q = e + 0.05
    }
    last = pathAt(q).heading
  }
}
for (let k = 0; k <= 1500; k++) {
  const trees = treesForSegment(k)
  const sm = k * 3 + 1.5
  if (k * 3 + 3 < 4600 && mids.some((m) => Math.abs(sm - m) < 4.4) && trees.length < 6)
    cornerShort++
  for (const t of trees) {
    let near = 1e9
    let sn = 0
    for (let q = k * 3 - 30; q <= k * 3 + 33; q += 0.25) {
      const pp = pathAt(q)
      const d = Math.hypot(pp.x - t.x, pp.y - t.y)
      if (d < near) {
        near = d
        sn = q
      }
    }
    if (near < 3.6 - 0.2) tooNear++
    const pn = pathAt(sn)
    const lf = (t.x - pn.x) * -Math.sin(pn.heading) + (t.y - pn.y) * Math.cos(pn.heading)
    if (mids.some((m) => Math.abs(sm - m) < 4.6)) continue // ratio is over non-corner segments
    if (lf < 0) left++
    else right++
  }
}
check('no tree within 3.6 of the path', tooNear === 0, tooNear)
const ratio = left / right
check('screen-left to screen-right 1.4-1.6 (non-corner)', ratio >= 1.4 && ratio <= 1.6, {
  left,
  right,
  ratio
})
check('corners have >= 6 trees', cornerShort === 0, cornerShort)
const spec: TreeSpec[] = treesForSegment(3).concat(treesForSegment(40))
check(
  'tree ranges',
  spec.every((t) => t.height >= 5.4 && t.height <= 8 && t.fullness >= 0.3 && t.fullness <= 1)
)

// pool bound and no pop
let max = 0
let maxAt = 0
let popNear = 0
let prevSet = new Map<string, TreeSpec>()
for (let s = 0; s <= 10000; s += 0.5) {
  const cur = retained(s)
  if (cur.length > max) {
    max = cur.length
    maxAt = s
  }
  const set = new Map<string, TreeSpec>()
  for (const t of cur) set.set(`${t.x},${t.y}`, t)
  const c = pathAt(s)
  const changed: TreeSpec[] = []
  for (const [k, t] of set) if (!prevSet.has(k)) changed.push(t)
  for (const [k, t] of prevSet) if (!set.has(k)) changed.push(t)
  if (s > 0)
    for (const t of changed) {
      const d = Math.hypot(t.x + t.lean[0] - c.x, t.y + t.lean[1] - c.y)
      if (d <= visibleRadius(t.height)) popNear++
    }
  prevSet = set
}
check(`retained <= POOL (max ${max} at s=${maxAt})`, max <= POOL, { max, maxAt })
check('no tree enters or leaves inside visibleRadius', popNear === 0, popNear)
check('RETAIN covers the largest visible radius', RETAIN > visibleRadius(8))

// gusts
check(
  'gust is 0 before 2 s',
  Array.from({ length: 40 }, (_, i) => i * 0.05).every((t) => gust(t) === 0)
)
let pk = 0
for (let t = 0; t < 400; t += 0.01) pk = Math.max(pk, gust(t))
check('gust peaks <= 1', pk <= 1 && pk > 0.69, pk)
const ref = gust(2.5) / gustStrength(0)
check(
  'gust repeats every 11.5 s up to its strength',
  Array.from({ length: 20 }, (_, i) => i + 1).every(
    (k) => Math.abs(gust(2.5 + 11.5 * k) / gustStrength(k) - ref) < 1e-9
  )
)

console.log(`${passed}/${total} passed`)
if (passed !== total) process.exit(1)
