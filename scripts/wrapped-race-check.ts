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

// --- no turn tighter than MIN_RADIUS, over far more ribbon than a slide uses
{
  const v = [0, 0, 0]
  let minR = Infinity
  for (let s = 0; s < 200; s += 0.02) {
    pathVel(s, v)
    const acc = TERMS.map((ts) =>
      ts.reduce((q, [amp, freq, ph]) => q - amp * freq * freq * Math.sin(freq * s + ph), 0)
    )
    const c = [
      v[1] * acc[2] - v[2] * acc[1],
      v[2] * acc[0] - v[0] * acc[2],
      v[0] * acc[1] - v[1] * acc[0]
    ]
    minR = Math.min(
      minR,
      Math.hypot(v[0], v[1], v[2]) ** 3 / Math.max(Math.hypot(c[0], c[1], c[2]), 1e-9)
    )
  }
  check(`no turn tighter than ${MIN_RADIUS} (min radius ${minR.toFixed(2)})`, minR >= MIN_RADIUS)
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
  'every derivative amplitude reached the GLSL',
  terms.every(([amp, freq]) => PATH_GLSL.includes((amp * freq).toFixed(5)))
)
check(
  'no integer literals in the GLSL',
  !/[^.\d]\d+[*+)]/.test(PATH_GLSL.replace(/vec3|float/g, ''))
)

console.log(`${passed}/${total} passed`)
process.exit(passed === total ? 0 : 1)
