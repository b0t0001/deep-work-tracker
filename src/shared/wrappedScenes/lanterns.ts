/**
 * Where the newprojects slide's sky lanterns hang: one per new project, sized
 * by its hours, kept out of the text's way. Pure, so the layout is checked by
 * `scripts/wrapped-lanterns-check.ts` rather than by eye alone.
 */

export const MAX_LANTERNS = 40

export interface Lantern {
  label: string
  hours: number
  /** Bottom-centre of the paper body, as fractions of the frame; y measured up from the bottom. */
  x: number
  y: number
  /** Body height as a fraction of the frame height. */
  h: number
  /** 0 orange, 1 yellow, 2 pink: the biggest is orange, as in the frame. */
  hue: number
}

type Box = { left: number; top: number; right: number; bottom: number }

/** The part of the text box the words actually occupy (y up), padded. */
export function keepOut(box: Box): Box {
  return {
    left: 0,
    right: Math.min(box.right, 0.56),
    bottom: 1 - box.bottom - 0.04,
    top: 1 - box.top + 0.04
  }
}

/**
 * `rows` are the chart's projects in hours order; `count` is the headline's
 * number of new projects, which can exceed the rows the chart names - those
 * get a small unnamed lantern each, so the sky holds as many as the headline says.
 */
export function lanternLayout(
  rows: ReadonlyArray<{ label: string; value: string }>,
  count: number,
  aspect: number,
  box: Box,
  /** A seeded random source (the scenes' `rng`), so the sky is the same on every visit. */
  rand: () => number
): Lantern[] {
  const named = rows.slice(0, MAX_LANTERNS).map((r) => ({
    label: r.label,
    hours: Math.max(0, parseFloat(r.value) || 0)
  }))
  const total = Math.min(MAX_LANTERNS, Math.max(named.length, Number.isFinite(count) ? count : 0))
  const least = named.length > 0 ? Math.min(...named.map((n) => n.hours)) : 1
  while (named.length < total) named.push({ label: '', hours: least * 0.6 })
  if (named.length === 0) return []

  const most = Math.max(...named.map((n) => n.hours), 1e-6)
  const crowd = Math.min(1, Math.sqrt(9 / named.length))
  const sized = named
    .map((n) => ({ ...n, h: (0.06 + 0.19 * Math.sqrt(n.hours / most)) * crowd }))
    .sort((a, b) => b.hours - a.hours)

  const out = keepOut(box)
  const placed: Lantern[] = []
  sized.forEach((n, i) => {
    const halfW = (0.45 * n.h) / aspect
    const fits = (x: number, y: number): boolean => {
      if (x - halfW < 0.02 || x + halfW > 0.985 || y < 0.15 || y + n.h * 1.08 > 0.9) return false
      const clear = x - halfW > out.right || y + n.h * 1.08 < out.bottom || y - 0.05 > out.top
      return clear && x - halfW > 0.28
    }
    let best = { x: 0.79, y: 0.52 - n.h / 2, score: -Infinity }
    if (i > 0) {
      for (let k = 0; k < 400; k += 1) {
        const x = 0.02 + rand() * 0.96
        const y = 0.05 + rand() * 0.9
        if (!fits(x, y)) continue
        let gap = Infinity
        for (const p of placed) {
          const dx = (x - p.x) * aspect
          const dy = y + n.h / 2 - (p.y + p.h / 2)
          gap = Math.min(gap, Math.hypot(dx, dy) - 0.62 * (n.h + p.h))
        }
        const score = gap + 0.04 * x
        if (score > best.score) best = { x, y, score }
      }
    }
    placed.push({ label: n.label, hours: n.hours, x: best.x, y: best.y, h: n.h, hue: i % 3 })
  })
  return placed
}

/**
 * Above this draw a haze mote is already a tall one and is left alone. The
 * scene turns the draw into a band height with `mix(0.22, 1.0, pow(q, 2.2))`,
 * so 0.62 is a band of about 0.49 - a mote that reaches halfway up the frame.
 */
export const BAND_Q = 0.62

/**
 * How high a haze mote's band reaches, given its x and its raw draw.
 *
 * The scene confines each mote to a band rising from the floor, and the 2.2
 * power crushes most draws toward the shortest band - so most of the 4,000
 * motes live in the bottom fifth of the frame and it reads as a carpet. The
 * user, 12/04/2026: *"still too many dots towards the bottom on the lantern
 * slide. cut the density by like 50%, but don't make it uniform."*
 *
 * So a mote whose band would be short is kept with a probability that depends
 * on how short it is and on where it stands along a slow irregular wave across
 * x. One that is not kept is given a tall band instead of being dropped, so
 * the buffer stays one size and the counts the shader was tuned against do not
 * change. The wave is what makes the floor keep drifts and gaps rather than
 * thinning evenly, which is the flat halving the user ruled out.
 *
 * `x`, `q` and `r` are each 0-1; `r` is the draw that decides it.
 */
export function hazeBand(x: number, q: number, r: number): number {
  if (q >= BAND_Q) return q
  const clump = 0.5 + 0.5 * Math.sin(x * 11.3) * Math.cos(x * 4.7 + 1.9)
  const depth = 1 - q / BAND_Q
  return r <= 1 - depth * (0.65 + 0.7 * clump) ? q : BAND_Q + r * (1 - BAND_Q)
}
