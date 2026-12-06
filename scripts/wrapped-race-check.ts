/**
 * The `projects` race: who runs and how fast, and the ribbon they run along.
 *
 * The ribbon's two halves are generated from one table, so what is checked is
 * that the generator is right: `pathVel` must be the derivative of `pathAt`
 * (against a central difference), x must always advance, and the GLSL must
 * carry the same terms the CPU does.
 */
import {
  DRIFT,
  MIN_PACE,
  PATH_GLSL,
  TERMS,
  MIN_RADIUS,
  LANE_FLOOR,
  LANE_GAP,
  SURGE_EVERY,
  SURGE_FALL,
  SURGE_RISE,
  SURGE_T0,
  laneAt,
  laneSqueeze,
  pathAcc,
  surgeHeights,
  surgeShape,
  surgeSlot,
  pathAt,
  pathVel,
  racers
} from '../src/shared/wrappedScenes/race'
import type { SlideRow } from '../src/shared/wrapped'

let passed = 0
let total = 0
function check(name: string, ok: boolean): void {
  total++
  if (ok) passed++
  else console.log(`FAIL ${name}`)
}

const row = (label: string, value: string, share: number): SlideRow => ({ label, value, share })

// --- racers
check('no rows', racers([]).length === 0)
check('undefined rows', racers(undefined).length === 0)

const one = racers([row('HW', '299 h', 1)])
check('one racer', one.length === 1 && one[0].pace === 1 && one[0].label === 'HW')

const real = racers([
  row('HW', '299 h', 1),
  row('Entrepreneurship', '165 h', 165 / 299),
  row('Startup', '119 h', 119 / 299),
  row('Scioly', '90.2 h', 90.2 / 299),
  row('Sprocket', '85.5 h', 85.5 / 299)
])
check('five racers', real.length === 5)
check('leader is HW', real[0].label === 'HW' && real[0].pace === 1)
check(
  'the true order',
  real.every((r, i) => i === 0 || r.pace <= real[i - 1].pace)
)
check('values kept', real[4].value === '85.5 h')

const messy = racers([
  row('Slow', '2 h', 0.004),
  row('Fast', '100 h', 1),
  row('Broken', '? h', Number.NaN),
  row('Negative', '0 h', -3),
  row('Over', '9 h', 4)
])
check(
  'non-finite shares are usable',
  messy.every((r) => r.pace >= MIN_PACE && r.pace <= 1)
)
check('re-ranked', messy[0].label === 'Fast' || messy[0].label === 'Over')
check(
  'clamped above',
  messy.every((r) => r.pace <= 1)
)

const many = racers(
  Array.from({ length: 30 }, (_, i) => row(`P${i}`, `${30 - i} h`, (30 - i) / 30))
)
check('capped at five', many.length === 5)
check('capped at a given max', racers([row('a', '1 h', 1), row('b', '1 h', 1)], 1).length === 1)
check('max 0', racers([row('a', '1 h', 1)], 0).length === 0)

// --- the ribbon
const p = [0, 0, 0]
const q = [0, 0, 0]
const v = [0, 0, 0]
let worst = 0
let minX = Infinity
for (let s = -6; s <= 60; s += 0.013) {
  const h = 1e-4
  pathVel(s, v)
  minX = Math.min(minX, v[0])
  pathAt(s + h, p)
  pathAt(s - h, q)
  for (let a = 0; a < 3; a++) worst = Math.max(worst, Math.abs((p[a] - q[a]) / (2 * h) - v[a]))
  if (!p.every(Number.isFinite) || !v.every(Number.isFinite)) {
    check(`finite at ${s}`, false)
    break
  }
}
check(`pathVel is the derivative (worst ${worst.toExponential(2)})`, worst < 1e-4)
check(`x always advances (min dx/ds ${minX.toFixed(3)})`, minX > 0.05)

// The sum of |amp * freq| on x must stay under DRIFT, or the check above only
// passed because the sweep missed the turning point.
const xSwing = TERMS[0].reduce((a, [amp, freq]) => a + Math.abs(amp * freq), 0)
check(`x terms cannot outrun the drift (${xSwing.toFixed(3)} < ${DRIFT})`, xSwing < DRIFT)

// --- turns: some tighter than the old all-sweeps 1.5, none under MIN_RADIUS
const radiusOf = (v: number[], acc: number[]): number => {
  const c = [
    v[1] * acc[2] - v[2] * acc[1],
    v[2] * acc[0] - v[0] * acc[2],
    v[0] * acc[1] - v[1] * acc[0]
  ]
  return Math.hypot(v[0], v[1], v[2]) ** 3 / Math.max(Math.hypot(c[0], c[1], c[2]), 1e-12)
}
{
  const v = [0, 0, 0]
  const acc = [0, 0, 0]
  let minR = Infinity
  let accWorst = 0
  const vp = [0, 0, 0]
  const vm = [0, 0, 0]
  for (let s = 0; s < 200; s += 0.01) {
    pathVel(s, v)
    pathAcc(s, acc)
    pathVel(s + 1e-4, vp)
    pathVel(s - 1e-4, vm)
    for (let a = 0; a < 3; a++)
      accWorst = Math.max(accWorst, Math.abs((vp[a] - vm[a]) / 2e-4 - acc[a]))
    minR = Math.min(minR, radiusOf(v, acc))
  }
  check(
    `pathAcc is the derivative of pathVel (worst ${accWorst.toExponential(2)})`,
    accWorst < 1e-4
  )
  check(`no turn tighter than ${MIN_RADIUS} (min radius ${minR.toFixed(3)})`, minR >= MIN_RADIUS)
  check(`some turns tighter than the old sweeps' 1.5 (min ${minR.toFixed(3)})`, minR < 1.2)
  console.log(`ribbon: tightest radius ${minR.toFixed(3)}`)
}

// --- every lane, squeezed, stays above LANE_FLOOR: radius from finite differences
{
  const h = 2e-3
  const a = [0, 0, 0]
  const b = [0, 0, 0]
  const c = [0, 0, 0]
  let worst = Infinity
  let worstD = 0
  let jump = 0
  for (const d of [-2, -1, 1, 2].map((k) => k * LANE_GAP)) {
    for (let s = 0; s < 200; s += 0.01) {
      laneAt(s - h, d, a)
      laneAt(s, d, b)
      laneAt(s + h, d, c)
      const v1 = [0, 1, 2].map((k) => (c[k] - a[k]) / (2 * h))
      const a1 = [0, 1, 2].map((k) => (c[k] - 2 * b[k] + a[k]) / (h * h))
      const r = radiusOf(v1, a1)
      if (r < worst) {
        worst = r
        worstD = d
      }
    }
  }
  for (let s = 0; s < 200; s += 0.01) {
    const d2 = laneSqueeze(s + 0.01) - 2 * laneSqueeze(s) + laneSqueeze(s - 0.01)
    jump = Math.max(jump, Math.abs(d2) / 1e-4)
  }
  check(
    `every lane's radius >= ${LANE_FLOOR} (min ${worst.toFixed(3)}, lane ${worstD})`,
    worst >= LANE_FLOOR
  )
  check(`the squeeze has no kink (max |f''| ${jump.toFixed(2)})`, jump < 50)
  check(
    'the squeeze is 0..1',
    [0, 3.3, 17, 99].every((s) => laneSqueeze(s) > 0 && laneSqueeze(s) <= 1)
  )
  console.log(`lanes: tightest radius ${worst.toFixed(3)} (floor ${LANE_FLOOR})`)
}

// --- surges
{
  const dt = 1e-3
  let jumpX = 0
  let jumpV = 0
  let peak = 0
  for (const m of [1, 2, 3, 5])
    for (let slot = 0; slot < m; slot++) {
      let pv = NaN
      for (let u = 0; u < 60; u += dt) {
        const x0 = surgeShape(u, slot, m)
        const x1 = surgeShape(u + dt, slot, m)
        jumpX = Math.max(jumpX, Math.abs(x1 - x0))
        const v = (x1 - x0) / dt
        if (!Number.isNaN(pv)) jumpV = Math.max(jumpV, Math.abs(v - pv))
        pv = v
        peak = Math.max(peak, x0)
      }
    }
  check(`surge position continuous (max step ${jumpX.toFixed(4)})`, jumpX < 0.01)
  check(`surge speed continuous (max step ${jumpV.toFixed(4)})`, jumpV < 0.02)
  check(`surge peaks at 1 (${peak.toFixed(4)})`, Math.abs(peak - 1) < 1e-3)
  check('no surge before SURGE_T0', surgeShape(SURGE_T0 - 0.01, 0, 5) === 0)
  // settles: back to exactly zero once the rise and fall are done
  const end = SURGE_T0 + SURGE_RISE + SURGE_FALL
  check(
    'settles to the cruise position',
    surgeShape(end + 0.01, 0, 5) === 0 && Math.abs(surgeShape(end - 1e-6, 0, 5)) < 1e-6
  )
  check('a surge is shorter than the gap between turns', SURGE_RISE + SURGE_FALL < SURGE_EVERY)
  // never two at once, every field size
  let both = 0
  for (const n of [1, 2, 3, 4, 5]) {
    const slots = Array.from({ length: n }, (_, i) => surgeSlot(i, n))
    check(
      `slots are a permutation for n=${n}`,
      [...slots].sort().join() === slots.map((_, i) => i).join()
    )
    for (let u = 0; u < 120; u += 0.01) {
      const on = slots.filter((sl) => surgeShape(u, sl, n) > 0).length
      if (on > 1) both++
    }
  }
  check(`never two surges at once (${both} instants)`, both === 0)
  // order holds at every instant, and nothing runs backwards, on the real field
  const V = [1, 165 / 299, 119 / 299, 90.2 / 299, 85.5 / 299].map((p) => 2.4 * p)
  const cruise = V.reduce((a, b) => a + b, 0) / V.length
  const settle = 2.7
  const H = surgeHeights(V, cruise, settle)
  const pos = (i: number, u: number): number =>
    cruise * u + (V[i] - cruise) * settle + H[i] * surgeShape(u, surgeSlot(i, 5), 5)
  let swaps = 0
  let slowest = Infinity
  for (let u = 3; u < 120; u += 0.01) {
    for (let i = 1; i < 5; i++) if (pos(i, u) >= pos(i - 1, u)) swaps++
    for (let i = 0; i < 5; i++) slowest = Math.min(slowest, (pos(i, u + 0.01) - pos(i, u)) / 0.01)
  }
  check(`a surge never overtakes (${swaps})`, swaps === 0)
  check(
    `easing back never stalls (slowest ${(slowest / cruise).toFixed(2)} x cruise)`,
    slowest > 0.3 * cruise
  )
  check(
    'surge heights are usable',
    H.every((h) => h >= 0 && h <= 1)
  )
  console.log(`surge heights ${H.map((h) => h.toFixed(2)).join(' ')}`)
}

pathAt(0, p)
check('s = 0 is finite', p.every(Number.isFinite))

// --- the generated GLSL carries every term
check(
  'GLSL has both functions',
  /vec3 pathAt\(/.test(PATH_GLSL) && /vec3 pathVel\(/.test(PATH_GLSL)
)
const terms = TERMS.flat()
check(
  'every amplitude and frequency reached the GLSL',
  terms.every(
    ([amp, freq]) => PATH_GLSL.includes(amp.toFixed(5)) && PATH_GLSL.includes(freq.toFixed(4))
  )
)
check(
  'GLSL has the squeeze and the surge',
  /float laneSqueeze\(/.test(PATH_GLSL) &&
    /float surge\(/.test(PATH_GLSL) &&
    /vec3 pathAcc\(/.test(PATH_GLSL)
)
check(
  'every acceleration amplitude reached the GLSL',
  terms.every(([amp, freq]) => PATH_GLSL.includes((amp * freq * freq).toFixed(5)))
)
check(
  'every derivative amplitude reached the GLSL',
  terms.every(([amp, freq]) => PATH_GLSL.includes((amp * freq).toFixed(5)))
)
check(
  'no integer literals in the GLSL',
  !/[^.\d]\d+[*+)]/.test(PATH_GLSL.replace(/vec3|float/g, ''))
)

console.log(`${passed}/${total} passed`)
process.exit(passed === total ? 0 : 1)
