/**
 * The years slide's fall, as arithmetic.
 *
 * The scene falls endlessly through a self-similar fractal. A literal deep zoom
 * runs out of float32 precision within seconds and dissolves into blocks. In
 * log space a zoom *is* a translation, and the structure repeats every
 * `periodMs`, so wrapping the translation modulo that period gives an endless
 * fall at constant precision: `fallPhase().phase` never leaves `[0, periodMs)`.
 */

/**
 * Each year's share of the fall, proportional to that year's hours.
 *
 * Nothing is given a minimum: a lean year really is a short band, and propping
 * it up would be the picture lying about the number printed beside it. A
 * history with no hours at all divides the fall evenly.
 */
export function yearShares(hours: readonly number[]): number[] {
  let total = 0
  for (const x of hours) total += Math.max(0, x)
  if (total <= 0) return hours.map(() => (hours.length === 0 ? 0 : 1 / hours.length))
  return hours.map((x) => Math.max(0, x) / total)
}

/**
 * Where the fall has got to `t` ms after the intro.
 *
 * `band` is the year being fallen through, clamped to the last so the fall
 * carries on in the final year's colour forever; `bandT` is 0-1 through it and
 * 1 once past the end. Precondition: `traverseMs` and `periodMs` are above zero
 * (the caller owns both constants); at or below zero the result is NaN. A zero-share band is stepped over, never landed in, so
 * nothing divides by it. `phase` is `t` wrapped into `[0, periodMs)`.
 */
export function fallPhase(
  t: number,
  shares: readonly number[],
  traverseMs: number,
  periodMs: number
): { band: number; bandT: number; phase: number } {
  const phase = ((t % periodMs) + periodMs) % periodMs
  const u = t / traverseMs
  let start = 0
  for (let i = 0; i < shares.length; i++) {
    const end = start + shares[i]
    if (shares[i] > 0 && end > u) {
      return { band: i, bandT: Math.min(1, Math.max(0, (u - start) / shares[i])), phase }
    }
    start = end
  }
  return { band: Math.max(0, shares.length - 1), bandT: 1, phase }
}
