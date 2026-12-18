/**
 * The blossom walk's maths (course slide): a path of straights joined by 90-degree
 * arcs, generated lazily by leg index, and the trees that stand beside it.
 * Ported from notes/wrapped-frames/proto/12-course-blossom-walk.html.
 *
 * Screen mapping: a ground point projects to O + (left, ahead) * F / h, so a
 * tree with a NEGATIVE left-normal offset lands on screen-left. That side is
 * the denser one (3 trees against 2), the user's standing request.
 */
export type TreeSpec = {
  x: number
  y: number
  height: number
  lean: [number, number]
  trunkBase: number
  fullness: number
  seed: number
}

export const SPEED = 1.25
export const RETAIN = 40
export const POOL = 384
export const BLOSSOMS_PER_TREE = 320
export const SPECKS = 5000
export const NEAR = 280
export const GUST_EXTRA = 80

const RAD = 2.8
const START = -60
const SEG = 3
// legs examined each side: heading is bounded, so every two legs advance x by >= 21.6 and
// reach (57.4) + arc margin is passed by 12 legs
const LEG_SCAN = 12

function rng(seed: number): () => number {
  let s = (seed * 9301 + 49297) % 2147483647 || 7
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

type Leg = { s0: number; x: number; y: number; h: number; L: number; turn: number }
const legs: Leg[] = []
let legRng = rng(3)
let nx0 = START
let ny0 = 0
let nh0 = 0
let ns0 = START

// Legs are appended in order, so leg i never depends on how far anyone has walked.
function legAt(i: number): Leg {
  while (legs.length <= i) {
    const L = 16 + legRng() * 12
    // heading stays within +-90 degrees of 0, so the path never doubles back:
    // at 0 turn either way, at +-90 turn back to 0
    const flip = legRng() < 0.5 ? -1 : 1
    const turn = Math.abs(nh0) < 1e-6 ? flip : nh0 > 0 ? -1 : 1
    legs.push({ s0: ns0, x: nx0, y: ny0, h: nh0, L, turn })
    const ex = nx0 + Math.cos(nh0) * L
    const ey = ny0 + Math.sin(nh0) * L
    const cx = ex - Math.sin(nh0) * RAD * turn
    const cy = ey + Math.cos(nh0) * RAD * turn
    const h2 = nh0 + (turn * Math.PI) / 2
    nx0 = cx + Math.sin(h2) * RAD * turn
    ny0 = cy - Math.cos(h2) * RAD * turn
    ns0 += L + (RAD * Math.PI) / 2
    nh0 = h2
  }
  return legs[i]
}

function legIndex(s: number): number {
  while (legs.length === 0 || legs[legs.length - 1].s0 <= s) legAt(legs.length)
  let lo = 0
  let hi = legs.length - 1
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1
    if (legs[m].s0 <= s) lo = m
    else hi = m - 1
  }
  return lo
}

type PathPoint = { x: number; y: number; heading: number }

/** Writes into `out` when given, so a per-frame caller allocates nothing. */
export function pathAt(s: number, out: PathPoint = { x: 0, y: 0, heading: 0 }): PathPoint {
  const g = legAt(legIndex(s))
  const d = s - g.s0
  if (d <= g.L) {
    out.x = g.x + Math.cos(g.h) * d
    out.y = g.y + Math.sin(g.h) * d
    out.heading = g.h
    return out
  }
  const a = (d - g.L) / RAD
  const ex = g.x + Math.cos(g.h) * g.L
  const ey = g.y + Math.sin(g.h) * g.L
  const cx = ex - Math.sin(g.h) * RAD * g.turn
  const cy = ey + Math.cos(g.h) * RAD * g.turn
  const h = g.h + g.turn * a
  out.x = cx + Math.sin(h) * RAD * g.turn
  out.y = cy - Math.cos(h) * RAD * g.turn
  out.heading = h
  return out
}

function arcMiddle(g: Leg): number {
  return g.s0 + g.L + RAD * 0.785
}

const segCache = new Map<number, TreeSpec[]>()

/** For the check only: forget every lazily built leg and segment. */
export function _resetWalkCaches(): void {
  legs.length = 0
  legRng = rng(3)
  nx0 = START
  ny0 = 0
  nh0 = 0
  ns0 = START
  segCache.clear()
}

export function treesForSegment(k: number): TreeSpec[] {
  const hit = segCache.get(k)
  if (hit) return hit
  const r = rng(k * 7919 + 17)
  const out: TreeSpec[] = []
  const sm = k * SEG + 1.5
  const gi = legIndex(sm)
  const gl = legAt(gi)
  const corner =
    Math.abs(sm - arcMiddle(gl)) < 4.5 || (gi > 0 && Math.abs(sm - arcMiddle(legAt(gi - 1))) < 4.5)
  // side = sign of the left-normal offset; -1 is screen-left, the dense side
  for (const side of [1, -1]) {
    const n = (side < 0 ? 3 : 2) + (corner ? 2 : 0)
    for (let i = 0; i < n; i++) {
      let p = pathAt(0)
      let tx = 0
      let ty = 0
      let ok = false
      // too near the path: move outward (3 tries), then re-roll the position (4 times), then drop
      for (let roll = 0; roll < 5 && !ok; roll++) {
        const s0 = k * SEG + r() * SEG
        p = pathAt(s0)
        let off = 4.7 + r() * 5.2
        for (let tries = 0; tries < 4 && !ok; tries++, off += 2) {
          tx = p.x - Math.sin(p.heading) * side * off
          ty = p.y + Math.cos(p.heading) * side * off
          let near = 1e9
          for (let q = s0 - 30; q <= s0 + 30; q += 1) {
            const pp = pathAt(q)
            near = Math.min(near, Math.hypot(pp.x - tx, pp.y - ty))
          }
          ok = near >= 3.6
        }
      }
      // the tree's draws are made either way, so a drop never shifts its neighbours
      const height = 5.4 + r() * 2.6
      const lean = 0.6 + r() * 0.9
      const trunkBase = 0.32 + r() * 0.18
      const fullness = 0.3 + r() * 0.7
      const seed = Math.floor(r() * 1e9)
      if (!ok) continue
      const nxn = -Math.sin(p.heading)
      const nyn = Math.cos(p.heading)
      out.push({
        x: tx,
        y: ty,
        height,
        lean: [-nxn * side * lean, -nyn * side * lean],
        trunkBase,
        fullness,
        seed
      })
    }
  }
  if (segCache.size > 4000) segCache.clear()
  segCache.set(k, out)
  return out
}

export function visibleRadius(height: number): number {
  return (1.3 / 0.33) * height
}

export function gustStrength(k: number): number {
  return 0.7 + 0.3 * Math.abs(Math.sin(k * 91.7))
}

export function gust(t: number): number {
  const P = 11.5
  const k = Math.floor(t / P)
  const p = t - k * P - 2
  if (p < 0) return 0
  const up = Math.min(1, p / 1.1)
  const e = up * up * (3 - 2 * up)
  const down = p < 2.6 ? 1 : Math.max(0, 1 - (p - 2.6) / 2.6)
  return e * down * down * gustStrength(k)
}

export function beam(a: number, t: number): number {
  return Math.max(
    0,
    0.45 * Math.sin(a * 7 + t * 0.25) +
      0.35 * Math.sin(a * 13 - t * 0.4 + 1) +
      0.3 * Math.sin(a * 3 + t * 0.15 + 2) -
      0.05
  )
}

/** Every tree whose crown is within RETAIN of the walker. */
export function retained(s: number): TreeSpec[] {
  const c = pathAt(s)
  // a base is at most 4.7 + 5.2 + 3 * 2 = 15.9 from its path point (outward tries) and a crown 1.5 from its base
  const reach = RETAIN + 15.9 + 1.5
  const ci = legIndex(s)
  const ks = new Set<number>()
  // The path can double back, so legs are chosen by where they are, not how far along.
  for (let i = Math.max(0, ci - LEG_SCAN); i <= ci + LEG_SCAN; i++) {
    const g = legAt(i)
    const e = legAt(i + 1)
    const x0 = Math.min(g.x, e.x) - RAD - reach
    const x1 = Math.max(g.x, e.x) + RAD + reach
    const y0 = Math.min(g.y, e.y) - RAD - reach
    const y1 = Math.max(g.y, e.y) + RAD + reach
    if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue
    const end = g.s0 + g.L + (RAD * Math.PI) / 2
    for (let k = Math.floor(g.s0 / SEG) - 1; k <= Math.floor(end / SEG); k++) ks.add(k)
  }
  const out: TreeSpec[] = []
  for (const k of ks) {
    if (k < 0) continue
    for (const t of treesForSegment(k)) {
      if (Math.hypot(t.x + t.lean[0] - c.x, t.y + t.lean[1] - c.y) <= RETAIN) out.push(t)
    }
  }
  return out
}
