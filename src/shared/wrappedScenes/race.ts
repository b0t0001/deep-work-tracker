/**
 * The `projects` slide's race: the year's top projects as trails of light
 * running along one arbitrary ribbon through space, each at a speed
 * proportional to the hours worked.
 *
 * Two things live here rather than in the scene, because both are logic a
 * check can hold: who races and how fast (`racers`), and the ribbon itself.
 *
 * The ribbon is written **once**, as a table of sine terms, and both the CPU
 * evaluator and the GLSL the scene compiles are generated from it - including
 * the derivative. A path the vertex shader and the label layout disagreed
 * about would put every label somewhere the light is not, and hand-writing the
 * derivative twice is exactly the drift that cannot be seen in a screenshot.
 *
 * `scripts/wrapped-race-check.ts` covers both.
 */
import type { SlideRow } from '../wrapped'

/** Below this a project would barely move and its trail could not be read. */
export const MIN_PACE = 0.12

export interface Racer {
  label: string
  value: string
  /** 0..1 - the project's hours against the leader's. The trail's speed. */
  pace: number
}

/** The top `max` projects, fastest first, every pace usable. */
export function racers(rows: readonly SlideRow[] | undefined, max = 5): Racer[] {
  const out = (rows ?? []).map((r) => ({
    label: r.label,
    value: r.value,
    pace: Number.isFinite(r.share) ? Math.min(1, Math.max(MIN_PACE, r.share)) : MIN_PACE
  }))
  // The standing on screen must be the true order, whatever order rows arrive in.
  // Sort is stable, so projects level on hours keep the order they were ranked in.
  out.sort((a, b) => b.pace - a.pace)
  return out.slice(0, Math.max(0, max))
}

/**
 * The ribbon: `x = DRIFT * s` plus, on each axis, a few `amp * sin(freq * s +
 * phase)`. It means nothing - it banks, dives and sweeps through depth so the
 * trails have somewhere beautiful to go.
 *
 * `DRIFT` is larger than the sum of the x term's `amp * freq`, so x always
 * advances: how far along the ribbon a trail is stays how far right it is on
 * screen, which is what makes the standing readable at a glance.
 */
export const DRIFT = 0.85
type Term = readonly [amp: number, freq: number, phase: number]
export const TERMS: readonly (readonly Term[])[] = [
  [[0.6, 0.37, 0.4]],
  [
    [1.1, 0.23, 1.1],
    [0.35, 0.47, 2.4],
    [0.25, 0.9, 0.3]
  ],
  [
    [2.0, 0.25, 2.1708],
    [0.45, 0.55, 1.9],
    [0.4, 1.0, 4.0]
  ]
]

/**
 * The tightest turn the ribbon may make, in ribbon units, and the tightest any
 * lane may make. The lanes ride up to `LANE_MAX` off the ribbon's axis, so a
 * lane on the inside of a turn tighter than that would fold back on itself -
 * the jerk the user saw on an older ribbon that turned at 0.11. Rather than
 * keep every turn a long sweep (which read as too smooth), the lanes bunch
 * toward the axis through a tight turn (`laneSqueeze`), so the ribbon can turn
 * hard while no lane's own radius goes under `LANE_FLOOR`.
 */
export const MIN_RADIUS = 0.6
export const LANE_FLOOR = 0.35

/** The gap between two lanes, and the furthest any lane sits off the axis. */
export const LANE_GAP = 0.72
export const LANE_MAX = 2 * LANE_GAP
/** Through a turn, `kappa_B * LANE_MAX * squeeze` stays under about `SQUEEZE`. */
const SQUEEZE = 1.0
/**
 * The squeeze sums the bend at `2 * TAPS + 1` points `WIDE` apart, so it starts
 * before a turn and eases out after it. Read at one point it snapped open
 * between two bends and the lane's own radius fell to 0.05 on a 2.9 sweep.
 */
const WIDE = 0.45
const TAPS = 3

/** The point on the ribbon at `s`, written into `out` as x, y, z. */
export function pathAt(s: number, out: number[]): void {
  for (let a = 0; a < 3; a++) {
    let v = a === 0 ? DRIFT * s : 0
    for (const [amp, freq, phase] of TERMS[a]) v += amp * Math.sin(freq * s + phase)
    out[a] = v
  }
}

/** d/ds of `pathAt`: the ribbon's tangent, unnormalized. */
export function pathVel(s: number, out: number[]): void {
  for (let a = 0; a < 3; a++) {
    let v = a === 0 ? DRIFT : 0
    for (const [amp, freq, phase] of TERMS[a]) v += amp * freq * Math.cos(freq * s + phase)
    out[a] = v
  }
}

/** d2/ds2 of `pathAt`. */
export function pathAcc(s: number, out: number[]): void {
  for (let a = 0; a < 3; a++) {
    let v = 0
    for (const [amp, freq, phase] of TERMS[a]) v -= amp * freq * freq * Math.sin(freq * s + phase)
    out[a] = v
  }
}

const v3 = [0, 0, 0]
const a3 = [0, 0, 0]
/** (kappa_B * LANE_MAX / SQUEEZE)^2 at `s`: the ribbon's turn along the lane stack. */
function bend(s: number): number {
  pathVel(s, v3)
  pathAcc(s, a3)
  // Only the part of the turn along B - the way the lanes are stacked - can
  // fold one; a turn across the stack leaves every lane a parallel copy.
  const vl = Math.hypot(v3[0], v3[1], v3[2])
  const tx = v3[0] / vl,
    ty = v3[1] / vl,
    tz = v3[2] / vl
  const nl = Math.hypot(tz, tx)
  const nx = -tz / nl,
    nz = tx / nl
  const kb = (a3[0] * -ty * nz + a3[1] * (nz * tx - nx * tz) + a3[2] * nx * ty) / (vl * vl)
  return kb * kb * (LANE_MAX / SQUEEZE) ** 2
}
/**
 * 0..1: how far out the lanes ride at `s` - about 0.83 on average, 0.49 at the
 * tightest. Built from `kappa_B^2`, which is smooth even where the turn passes
 * through zero, so the squeeze has no kink. Mirrored in the GLSL below.
 */
export function laneSqueeze(s: number): number {
  let b = 0
  for (let j = -TAPS; j <= TAPS; j++) b += bend(s + j * WIDE)
  return 1 / Math.sqrt(1 + b)
}

const p3 = [0, 0, 0]
/**
 * A point on the lane `d` off the ribbon's axis at `s` (before the squeeze),
 * in the frame the shader uses: N = T x up, B = N x T, the lane along B.
 */
export function laneAt(s: number, d: number, out: number[]): void {
  pathAt(s, p3)
  pathVel(s, v3)
  const vl = Math.hypot(v3[0], v3[1], v3[2])
  const tx = v3[0] / vl,
    ty = v3[1] / vl,
    tz = v3[2] / vl
  // N = T x (0,1,0) = (-tz, 0, tx), normalised
  const nl = Math.hypot(tz, tx)
  const nx = -tz / nl,
    nz = tx / nl
  // B = N x T
  const bx = -ty * nz,
    by = nz * tx - nx * tz,
    bz = nx * ty
  const k = d * laneSqueeze(s)
  out[0] = p3[0] + bx * k
  out[1] = p3[1] + by * k
  out[2] = p3[2] + bz * k
}

/**
 * Bursts of speed, after the field has strung out. A trail surges ahead and
 * eases back to exactly where it was: its extra speed is a raised-cosine pulse
 * up (`SURGE_RISE` s) then a longer, shallower one down (`SURGE_FALL` s) with
 * the same area, so position, speed and acceleration are all continuous and
 * the offset returns to zero. One trail at a time, in `SURGE_ORDER`, every
 * `SURGE_EVERY` s - longer than a surge, so no two ever overlap.
 *
 * A surge never overtakes: its height is capped at 78% of the gap to the trail
 * ahead (`surgeHeights`), so the standing the slide reads is true at every
 * instant, not only once the surge settles.
 */
export const SURGE_T0 = 6.0
export const SURGE_EVERY = 3.5
export const SURGE_RISE = 0.9
export const SURGE_FALL = 2.47
const SURGE_ORDER = [1, 3, 0, 4, 2]

/** Trail `i`'s turn in the rotation of `n`. */
export function surgeSlot(i: number, n: number): number {
  return SURGE_ORDER.filter((j) => j < n).indexOf(i)
}

/** 0..1: trail in `slot` of `m`'s surge offset at time `u`, peak 1. */
export function surgeShape(u: number, slot: number, m: number): number {
  const k = u - SURGE_T0 - slot * SURGE_EVERY
  if (k < 0 || slot < 0) return 0
  let t = k % (m * SURGE_EVERY)
  if (t < SURGE_RISE)
    return t / SURGE_RISE - Math.sin((2 * Math.PI * t) / SURGE_RISE) / (2 * Math.PI)
  t -= SURGE_RISE
  if (t < SURGE_FALL)
    return 1 - t / SURGE_FALL + Math.sin((2 * Math.PI * t) / SURGE_FALL) / (2 * Math.PI)
  return 0
}

/**
 * Each trail's surge height in ribbon units. `settle` is how far the cruise
 * positions sit apart per unit of speed (the race's own integral), so the gap
 * to the trail ahead is `(speeds[i-1] - speeds[i]) * settle`. Capped at 78% of
 * that gap, and so the easing back never drops below 35% of the cruise.
 */
export function surgeHeights(speeds: readonly number[], cruise: number, settle: number): number[] {
  return speeds.map((v, i) => {
    let h = Math.min(1.3, (0.65 * cruise * SURGE_FALL) / 2)
    if (i > 0) h = Math.min(h, 0.78 * (speeds[i - 1] - v) * settle)
    return h < 0.08 ? 0 : h
  })
}

const sum = (terms: readonly Term[], d: boolean | 'acc'): string =>
  terms
    .map(
      ([amp, freq, phase]) =>
        `${(d === 'acc' ? amp * freq * freq : d ? amp * freq : amp).toFixed(5)}*${d === true ? 'cos' : 'sin'}(${freq.toFixed(4)}*s+${phase.toFixed(4)})`
    )
    .join('+')

/** The same functions as GLSL, so the shader cannot drift from the layout. */
const f4 = (x: number): string => x.toFixed(4)
export const PATH_GLSL = `
vec3 pathAt(float s){ return vec3(${DRIFT.toFixed(4)}*s+${sum(TERMS[0], false)}, ${sum(TERMS[1], false)}, ${sum(TERMS[2], false)}); }
vec3 pathVel(float s){ return vec3(${DRIFT.toFixed(4)}+${sum(TERMS[0], true)}, ${sum(TERMS[1], true)}, ${sum(TERMS[2], true)}); }
vec3 pathAcc(float s){ return -vec3(${sum(TERMS[0], 'acc')}, ${sum(TERMS[1], 'acc')}, ${sum(TERMS[2], 'acc')}); }
float bend(float s){
  vec3 v = pathVel(s); vec3 T = normalize(v);
  vec3 N = normalize(cross(T, vec3(0.0, 1.0, 0.0)));
  float kb = dot(pathAcc(s), cross(N, T)) / dot(v, v);
  return kb * kb * ${f4((LANE_MAX / SQUEEZE) ** 2)};
}
float laneSqueeze(float s){
  float b = 0.0;
  for (int j = -${TAPS}; j <= ${TAPS}; j++) b += bend(s + float(j) * ${f4(WIDE)});
  return 1.0 / sqrt(1.0 + b);
}
float surge(float u, float slot, float m){
  float k = u - ${f4(SURGE_T0)} - slot * ${f4(SURGE_EVERY)};
  if (k < 0.0 || slot < 0.0) return 0.0;
  float t = mod(k, m * ${f4(SURGE_EVERY)});
  if (t < ${f4(SURGE_RISE)}) return t / ${f4(SURGE_RISE)} - sin(${f4((2 * Math.PI) / SURGE_RISE)} * t) * ${f4(1 / (2 * Math.PI))};
  t -= ${f4(SURGE_RISE)};
  if (t < ${f4(SURGE_FALL)}) return 1.0 - t / ${f4(SURGE_FALL)} + sin(${f4((2 * Math.PI) / SURGE_FALL)} * t) * ${f4(1 / (2 * Math.PI))};
  return 0.0;
}
`
