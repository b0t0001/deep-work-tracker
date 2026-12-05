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
    [0.35, 0.47, 2.4]
  ],
  [
    [2.0, 0.25, 2.1708],
    [0.45, 0.55, 1.9]
  ]
]

/**
 * The tightest turn the ribbon may make, in ribbon units. The lanes sit up to
 * two `LANE_GAP`s off the ribbon's axis, and a turn tighter than that folds the
 * inside lane back on itself - the jerk the user saw on the old ribbon, whose
 * 2.x-frequency terms turned at a radius of 0.11. Long sweeps with a few medium
 * turns, never a hairpin.
 */
export const MIN_RADIUS = 1.5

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

const sum = (terms: readonly Term[], d: boolean): string =>
  terms
    .map(
      ([amp, freq, phase]) =>
        `${(d ? amp * freq : amp).toFixed(5)}*${d ? 'cos' : 'sin'}(${freq.toFixed(4)}*s+${phase.toFixed(4)})`
    )
    .join('+')

/** The same two functions as GLSL, so the shader cannot drift from the layout. */
export const PATH_GLSL = `
vec3 pathAt(float s){ return vec3(${DRIFT.toFixed(4)}*s+${sum(TERMS[0], false)}, ${sum(TERMS[1], false)}, ${sum(TERMS[2], false)}); }
vec3 pathVel(float s){ return vec3(${DRIFT.toFixed(4)}+${sum(TERMS[0], true)}, ${sum(TERMS[1], true)}, ${sum(TERMS[2], true)}); }
`
