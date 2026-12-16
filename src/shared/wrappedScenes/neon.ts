/**
 * When each letter of the closing neon sign lights (`notes/wrapped-frames/proto/15-closing-neon.html`,
 * `lit`). Pure: no renderer imports, so the check script can run it under Node.
 */

export const NEON = {
  START: 0.8,
  GAP: 1.0,
  FLICKER: [1, 0, 1, 0, 0, 1, 0.3, 1, 0, 1],
  STEP: 0.055,
  SETTLE: 0.55,
  CAPTION_AFTER: 0.9
} as const

// Deterministic per (seed, i, k): two LCG steps over a mixed seed, as `rng` does in timer.ts.
function hash(seed: number, i: number, k: number): number {
  let s =
    ((Math.imul(seed, 374761393) ^ Math.imul(i + 1, 668265263) ^ Math.imul(k + 1, 1274126177)) >>>
      0) %
      2147483647 || 1
  s = (s * 16807) % 2147483647
  s = (s * 16807) % 2147483647
  return (s - 1) / 2147483646
}

/**
 * Lit value of letter `i` at time `t` (seconds): 0 before it lights, then the
 * flicker pattern (any nonzero entry is fully on), then 1, or 0.4 on the
 * occasional seeded flicker.
 */
export function litAt(i: number, t: number, seed: number): number {
  const on = NEON.START + i * NEON.GAP
  if (t < on) return 0
  const d = t - on
  if (d < NEON.SETTLE) {
    const f = NEON.FLICKER
    return f[Math.floor(d / NEON.STEP) % f.length] ? 1 : 0
  }
  return hash(seed, i, Math.floor(t * 60)) < 0.002 ? 0.4 : 1
}

/** Indexes of the characters that light. Spaces are skipped, every other character lights. */
export function signGlyphs(text: string): number[] {
  const out: number[] = []
  for (let c = 0; c < text.length; c++) if (!/\s/.test(text[c])) out.push(c)
  return out
}

/** When the caption can appear: after the last letter has lit and settled. */
export function signIntroMs(text: string): number {
  const n = signGlyphs(text).length
  return Math.round((NEON.START + Math.max(0, n - 1) * NEON.GAP + NEON.CAPTION_AFTER) * 1000)
}

/** Lit value of a letter `msSinceSkip` after a skip, easing from `from` up to 1 over 350 ms. */
export function skipLit(from: number, msSinceSkip: number): number {
  const p = Math.min(1, Math.max(0, msSinceSkip / 350))
  const e = p * p * (3 - 2 * p)
  return from + (1 - from) * e
}

/**
 * Left-aligned glyph centres, from 0. Scaled down only when the total is wider
 * than `maxWidth`; `xs` are in the scaled space, so a glyph of width `w` spans
 * `xs[i] ± (w·scale)/2`.
 */
export function signLayout(
  widths: number[],
  spacing: number,
  maxWidth: number
): { scale: number; xs: number[] } {
  const total = widths.reduce((a, w) => a + w, 0) + spacing * Math.max(0, widths.length - 1)
  const scale = total > maxWidth && total > 0 ? maxWidth / total : 1
  const xs: number[] = []
  let left = 0
  for (const w of widths) {
    xs.push((left + w / 2) * scale)
    left += w + spacing
  }
  return { scale, xs }
}
