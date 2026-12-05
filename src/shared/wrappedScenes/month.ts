/**
 * The month slide's pond, as plain numbers: where drops land, when, and what
 * the shader is handed each frame. Pure, so `scripts/wrapped-month-check.ts`
 * can pin the schedule, the near-water range, the CPU cull and the packing
 * without a WebGL context. Every value is the approved mockup's
 * (`pond-white-v18.html`); change them there first.
 *
 * Coordinates: a screen point `p` is centred, y up, in units of the height; the
 * water plane `q` is what `toQ` projects it to, with the horizon at p.y = HOR.
 */

/** Drop slots the shader holds. Slot 0 is January's and is never recycled. */
export const N = 64
export const HOR = 0.28
export const ZOOM_MS = 1800
export const SMALL_AT = 1.9
export const SMALL_STEP = 0.16
export const BIG_AT = 4.6
export const RAIN_AT = 4.6
/** How many big fronts the shader can shove specks with and erase ripples behind. */
export const FRONTS = 4
/**
 * Seconds each kind of drop lives, ending on a smooth fade rather than a cut.
 * Nothing in the pond may vanish in one frame: the user saw the scene
 * "noticeably reset every like 30 seconds" when January dropped out of the
 * four fronts (the specks it had shoved snapped home) and when a big drop's
 * slot was recycled by the drizzle. A big drop's life is shorter than the
 * shortest gap that could push it out of the fronts (FRONTS x 6 s), and the
 * drizzle ring wraps slower than a raindrop lives.
 */
export const RAIN_LIFE = 3.5
export const SMALL_LIFE = 5
export const BIG_LIFE = 22
/** Slots 0..FRONTS-1 hold the big drops, in turn; the rest are the drizzle ring. */
export const RING0 = FRONTS
/** 1 for most of a life, easing to exactly 0 at its end. */
export function fade(age: number, life: number): number {
  const x = Math.min(1, Math.max(0, (age - 0.6 * life) / (0.4 * life)))
  return 1 - x * x * (3 - 2 * x)
}

export type Rand = () => number

export function toQ(px: number, py: number): [number, number] {
  const k = 0.55 / Math.max(HOR - py, 0.004)
  return [px * k * 1.25, k * 2.0]
}

const between = (rand: Rand, a: number, b: number): number => a + rand() * (b - a)

/** A point in the near water, where the big drops always land. */
export function nearQ(rand: Rand, aspect: number): [number, number] {
  return toQ(between(rand, -0.4 * aspect, 0.45 * aspect), between(rand, -0.48, -0.2))
}
/** Anywhere on the visible water. */
export function anyQ(rand: Rand, aspect: number): [number, number] {
  return toQ(between(rand, -0.5 * aspect, 0.5 * aspect), between(rand, -0.5, 0.22))
}

/**
 * The drop list: per slot x, y (water plane), start time in seconds (-1 for
 * an empty slot) and strength b: 1 for January, 0.75 a later big drop, 0 a
 * small one, -1 drizzle.
 */
export interface Pond {
  drops: Float32Array
  slot: number
  bigSlot: number
  next: number
  nextBig: number
}

export function newPond(rand: Rand, aspect: number): Pond {
  const drops = new Float32Array(N * 4).fill(-1)
  const big = toQ(0.34, -0.26)
  drops.set([big[0], big[1], BIG_AT, 1], 0)
  for (let i = 0; i < 11; i++) {
    const q = anyQ(rand, aspect)
    drops.set([q[0], q[1], SMALL_AT + i * SMALL_STEP, 0], (RING0 + i) * 4)
  }
  return {
    drops,
    slot: RING0 + 11,
    bigSlot: 1,
    next: RAIN_AT,
    nextBig: BIG_AT + between(rand, 6, 9)
  }
}

/** Schedule every drop due by `t` seconds: drizzle with no lull, a big one every 6-9 s. */
export function advance(pond: Pond, t: number, rand: Rand, aspect: number): void {
  while (t > pond.next) {
    const q = anyQ(rand, aspect)
    pond.drops.set([q[0], q[1], pond.next, -1], pond.slot * 4)
    pond.slot = pond.slot + 1 >= N ? RING0 : pond.slot + 1
    pond.next += between(rand, 0.04, 0.13)
  }
  while (t > pond.nextBig) {
    const q = nearQ(rand, aspect)
    pond.drops.set([q[0], q[1], pond.nextBig, 0.75], pond.bigSlot * 4)
    pond.bigSlot = (pond.bigSlot + 1) % FRONTS
    pond.nextBig += between(rand, 6, 9)
  }
}

/** What one frame uploads: only live drops, packed from the front of each array. */
export interface Packed {
  /** x, y, front radius, amplitude */
  d: Float32Array
  /** 1/w^2, wavenumber, spreading, band half-width (the per-pixel cull) */
  p: Float32Array
  /** per drop, which of the fronts erase it (1) */
  e: Float32Array
  /** fronts: x, y, radius, half-width */
  f: Float32Array
  /** per front, how much of its shove is left: 1, fading to 0 at the end of its life */
  fl: Float32Array
  /** craters: x, y, depth, 1/r^2 */
  b: Float32Array
  n: number
  nf: number
  nb: number
  shake: [number, number]
}

export function packed(): Packed {
  return {
    d: new Float32Array(N * 4),
    p: new Float32Array(N * 4),
    e: new Float32Array(N * 4),
    f: new Float32Array(FRONTS * 4),
    fl: new Float32Array(FRONTS),
    b: new Float32Array(FRONTS * 4),
    n: 0,
    nf: 0,
    nb: 0,
    shake: [0, 0]
  }
}

const mix = (a: number, b: number, w: number): number => a + (b - a) * w

/** Fill `out` for time `t`: cull dead and future drops on the CPU, newest four fronts. */
export function pack(pond: Pond, t: number, out: Packed): void {
  const D = pond.drops
  const fronts: [number, number][] = []
  for (let i = 0; i < N; i++) {
    const t0 = D[i * 4 + 2]
    if (D[i * 4 + 3] > 0.5 && t0 >= 0 && t > t0 && t - t0 < BIG_LIFE) fronts.push([t0, i])
  }
  fronts.sort((a, c) => c[0] - a[0])
  fronts.length = Math.min(fronts.length, FRONTS)
  fronts.forEach(([t0, i], j) => {
    const b = D[i * 4 + 3]
    out.f.set(
      [D[i * 4], D[i * 4 + 1], mix(0.34, 0.46, b) * (t - t0), 0.5 * mix(0.045, 0.32, b)],
      j * 4
    )
    out.fl[j] = fade(t - t0, BIG_LIFE)
  })
  out.nf = fronts.length
  let n = 0
  let nb = 0
  let sx = 0
  let sy = 0
  for (let i = 0; i < N; i++) {
    const t0 = D[i * 4 + 2]
    if (t0 < 0) continue
    const age = t - t0
    if (age < 0) continue
    const rain = D[i * 4 + 3] < 0
    const b = Math.max(0, D[i * 4 + 3])
    const k = rain ? 75 : mix(60, 34, b)
    const life = rain ? RAIN_LIFE : b > 0.5 ? BIG_LIFE : SMALL_LIFE
    if (age >= life) continue
    const amp =
      (rain ? 0.006 : mix(0.01, 0.045, b)) *
      Math.exp(-age * (rain ? 1.9 : mix(1.1, 0.2, b))) *
      fade(age, life)
    if (b > 0.5 && nb < FRONTS && age < 1.2) {
      out.b.set(
        [D[i * 4], D[i * 4 + 1], -0.1 * b * Math.exp(-age * 4.5), 1 / (0.09 * 0.09)],
        nb * 4
      )
      nb++
      // a quarter-strength shake, January's the strongest
      const s = 0.004 * b * Math.exp(-age * 4.5)
      sx += s * 0.35 * Math.sin(age * 19)
      sy += s * Math.sin(age * 23)
    }
    if (amp * k < 0.0008) continue // dead: too faint to tilt a pixel, never uploaded
    const w = rain ? 0.032 : mix(0.045, 0.22, b)
    out.e.fill(0, n * 4, n * 4 + 4)
    if (D[i * 4 + 3] <= 0.5) fronts.forEach(([bt], j) => (out.e[n * 4 + j] = bt > t0 ? 1 : 0))
    out.d.set([D[i * 4], D[i * 4 + 1], mix(0.34, 0.46, b) * age, amp], n * 4)
    out.p.set([1 / (w * w), k, mix(5, 0.9, b), 3 * w], n * 4)
    n++
  }
  out.n = n
  out.nb = nb
  out.shake = [sx, sy]
}
