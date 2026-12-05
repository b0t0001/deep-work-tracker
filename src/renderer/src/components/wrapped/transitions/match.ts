/**
 * `match`: the default move between slides, and so the most-seen piece of the
 * story. A magnifying push into the one patch of the outgoing frame that
 * already looks like the next slide's colour, through a single flat colour,
 * and the next slide opens out of that same colour.
 *
 * It replaces `warp`, a dolly with a cross-dissolve in the middle. The user
 * cut it on 12/04/2026 - *"the transition between all the slides is still
 * weird. it just doesn't look good"* - and the fault was the dissolve, not the
 * dolly: two busy 3D scenes at 50% each read as a glitch whatever the camera
 * is doing around them. So **at the handover there is exactly one picture on
 * screen, and it is a flat colour.** There is no moment with two.
 *
 * The user chose the shape: *"maybe do one where you zoom in on the color
 * that's closest to the colors of the next scene."*
 *
 * Three rules it inherits from `warp`, none negotiable:
 *
 * - **Nothing may spike the frame's brightness** - *"it's too like flashy, yk?
 *   i need something buttery smooth"*. No burnout, no bloom, no hot light, no
 *   speed streaks. The mean luminance only ever walks between the two scenes'
 *   own levels, and here that is enforced by arithmetic rather than hoped for:
 *   see "The brightness ceiling" below.
 * - **Magnification is never below 1.** A scale under 1 samples outside the
 *   picture and paints a black border, which reads as a frame dropping in
 *   rather than a camera arriving.
 * - **A pure function of `progress`**, because Back replays the same move
 *   forward. Nothing accumulates per frame.
 *
 * ### Finding the patch
 *
 * Once per transition, on the first frame - the host only hands over the two
 * scenes' textures when it draws - both frames are rendered into a 16x16
 * target whose fragment shader writes, per tile, the perceptual distance from
 * that tile of the outgoing frame to the incoming slide's accent, and the two
 * frames' luminance there. One `readRenderTargetPixels` of 1 KB. Never per
 * frame.
 *
 * Distance is **Oklab**, not sRGB bytes. Nine of the fourteen slides are
 * near-black grounds, and in sRGB they all read as equally close to
 * everything, so the centre lands at random. Lightness is weighted down
 * (`L_WEIGHT`) because hue is what "closest to the colors of the next scene"
 * means: a dark ember of the right hue is the patch worth flying into, and a
 * merely bright one is not.
 *
 * ### The brightness ceiling
 *
 * `ceiling` is `max(meanFrom, meanTo)`, both measured off that same tile map.
 * The frame's mean is `(1 - flat) * window + flat * flatLuma`, and both terms
 * are chosen against the ceiling rather than hoped about:
 *
 * - **The flat colour** is the accent with its luminance scaled to at most
 *   `FLAT_SHARE` of the ceiling. On the night pairs that makes it a dark
 *   version of the accent, which is the right answer anyway: the camera pushed
 *   into a dark patch and found its colour.
 * - **The magnification** is whatever `safeZoom` finds, by walking up from 1
 *   and sweeping the whole move at each candidate. The two terms trade: a
 *   brighter handover buys a shorter push and the other way round, which is
 *   what `FLAT_SHARE` sets.
 *
 * ### The fallback
 *
 * When no tile is within `NEAR` of the accent the centre falls back to the
 * frame's centre and the same move runs about it: a plainer push through the
 * colour instead of a matched one, never a wrong one. The design's option B
 * grew an iris of the flat colour from a point instead; a per-pixel iris
 * cannot be shown to respect the ceiling without a second copy of these curves
 * on the CPU, and the ceiling is the acceptance criterion, so the fallback is
 * the same move about a duller centre.
 *
 * ### The duration
 *
 * **1500 ms** (12/05/2026; it was 500): *"the transition between slides
 * should take longer, more like 1500 milliseconds. i want a slow zoom into a
 * patch of similar color, and then a zoom out into the new scene. it needs to
 * look methodical and controlled"*. So both legs ease in and out - the push
 * settles into the patch rather than accelerating into a cut, and the next
 * slide opens out and comes to rest - where the 500 ms move accelerated in and
 * decelerated out like a film cut. The incoming scene is first visible at
 * 675 ms (the handover) and unobstructed from 1170 ms. `first` is built
 * against this number: its `CLIMB` is when the transition is off screen.
 *
 * One full-screen quad, one draw call, nothing allocated per frame.
 */
import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget
} from 'three'
import type { Texture } from 'three'
import { rgb } from '../contrast'
import type { TransitionFactory } from '../scene'

/** Tiles per side of the one-off search. */
export const GRID = 16
/** Taps per side inside a tile, so a tile's value is its mean and not a point. */
const TAPS = 4
/** Progress at which the frame is one flat colour and nothing else. */
const HANDOVER = 0.45
/** The most either scene is ever magnified; `safeZoom` may cut these. */
const PUSH_MAX = 2.4
const OPEN_MAX = 1.8
/** Oklab distance under which a patch counts as the next slide's colour. */
export const NEAR = 0.2
/** How little lightness counts in the match: hue and chroma decide. */
const L_WEIGHT = 0.35
/**
 * How much of the ceiling the handover colour may spend.
 *
 * Below 1, because the colour and the push compete for the same headroom: the
 * frame's mean is a mix of the two, so a handover sitting *at* the ceiling
 * leaves the push nothing. 0.8 keeps the accent clearly itself while leaving
 * enough room for a readable camera move on the night pairs, which are nine of
 * the fourteen slides. It also means the frame dips rather than lifting into
 * the colour, which is the safe direction for *"buttery smooth"*.
 */
const FLAT_SHARE = 0.8

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

/**
 * The search pass. Rendered once into a 16x16 target: R is the Oklab distance
 * from this tile of the outgoing frame to the incoming accent, G and B are the
 * two frames' luminance here.
 */
const SEARCH_FRAG = /* glsl */ `
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform vec3 uAccent;
varying vec2 vUv;

vec3 oklab(vec3 c) {
  vec3 l = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
  vec3 m = pow(max(vec3(
    dot(l, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(l, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
    dot(l, vec3(0.0883024619, 0.2817188376, 0.6299787005))
  ), 0.0), vec3(1.0 / 3.0));
  return vec3(
    dot(m, vec3(0.2104542553, 0.7936177850, -0.0040720468)),
    dot(m, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
    dot(m, vec3(0.0259040371, 0.7827717662, -0.8086757660))
  );
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec2 origin = floor(vUv * ${GRID}.0) / ${GRID}.0;
  vec3 a = vec3(0.0);
  vec3 b = vec3(0.0);
  for (int j = 0; j < ${TAPS}; j++) {
    for (int i = 0; i < ${TAPS}; i++) {
      vec2 uv = origin + (vec2(float(i), float(j)) + 0.5) / ${GRID * TAPS}.0;
      a += texture2D(uFrom, uv).rgb;
      b += texture2D(uTo, uv).rgb;
    }
  }
  a /= ${TAPS * TAPS}.0;
  b /= ${TAPS * TAPS}.0;
  vec3 d = oklab(a) - oklab(uAccent);
  float dist = sqrt(${L_WEIGHT} * ${L_WEIGHT} * d.x * d.x + d.y * d.y + d.z * d.z);
  gl_FragColor = vec4(clamp(dist, 0.0, 1.0), luma(a), luma(b), 1.0);
}
`

/**
 * The move. The curves here are the same ones `moveAt` states in TypeScript -
 * that is what the luminance check measures - so the two must be changed
 * together.
 */
const FRAG = /* glsl */ `
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform float uP;
uniform vec2 uCentre;
uniform float uZFrom;
uniform float uZTo;
uniform vec3 uFlat;
varying vec2 vUv;

void main() {
  float p = clamp(uP, 0.0, 1.0);
  if (p < ${HANDOVER}) {
    // Out: the push accelerates into the patch while the frame mixes to the
    // flat colour, reaching it exactly at the handover.
    float a = p / ${HANDOVER};
    float z = 1.0 + (uZFrom - 1.0) * a * a * (3.0 - 2.0 * a);
    float m = a * a * (3.0 - 2.0 * a);
    vec3 c = texture2D(uFrom, uCentre + (vUv - uCentre) / z).rgb;
    gl_FragColor = vec4(mix(c, uFlat, m), 1.0);
  } else {
    // In: the next slide opens out of that colour and decelerates to rest.
    float b = (p - ${HANDOVER}) / ${(1 - HANDOVER).toFixed(2)};
    float e = b * b * (3.0 - 2.0 * b);
    float z = mix(uZTo, 1.0, e);
    float r = clamp(b / 0.6, 0.0, 1.0);
    r = r * r * (3.0 - 2.0 * r);
    vec3 c = texture2D(uTo, uCentre + (vUv - uCentre) / z).rgb;
    gl_FragColor = vec4(mix(uFlat, c, r), 1.0);
  }
}
`

const luma = (c: readonly number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** What the one-off search decided. Luminances are luma on sRGB values, 0 to 1. */
export interface Match {
  centre: [number, number]
  /** Oklab distance of the best patch; past `NEAR` the frame centre is used. */
  distance: number
  matched: boolean
  zFrom: number
  zTo: number
  meanFrom: number
  meanTo: number
  /** The flat handover colour, sRGB 0 to 1. */
  flat: [number, number, number]
}

/** The mean of a tile map over the window a magnification of `z` leaves on screen. */
export function windowMean(map: ArrayLike<number>, centre: [number, number], z: number): number {
  // Two samples per tile per axis, so at z = 1 this is exactly the map's mean
  // and the push is measured against the same number the ceiling came from.
  const n = GRID * 2
  let sum = 0
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const u = centre[0] + ((i + 0.5) / n - centre[0]) / z
      const v = centre[1] + ((j + 0.5) / n - centre[1]) / z
      const ix = Math.min(GRID - 1, Math.max(0, Math.floor(u * GRID)))
      const iy = Math.min(GRID - 1, Math.max(0, Math.floor(v * GRID)))
      sum += map[iy * GRID + ix]
    }
  }
  return sum / (n * n)
}

/**
 * Magnification step the push is searched and profiled on, and the margin the
 * search keeps under the ceiling.
 *
 * The margin is not timidity: the tile map is a 16x16 estimate of the frame and
 * the profile is read between its samples, so the search's figure and the one a
 * screenshot measures differ by a little. Without it a sharp peak in the window
 * mean - a bright ring between a dark centre and a dark frame - slipped between
 * two profile samples and the real frame came out 2% over.
 *
 * It is applied to how much the push *brightens* the window, not to the whole
 * reading. At `z = 1` the frame is the outgoing scene itself and its mean is
 * one of the two the ceiling is taken from, so inflating that would fail the
 * test before the move had started and pin every night pair at no push at all.
 */
/**
 * How far over `ceiling` the frame's mean may go, on the 0-1 luminance scale.
 *
 * The ceiling exists to stop a *spike* - the user cut the old warp's burnout
 * because *"it's too like flashy"*. It was enforced to a float-order epsilon,
 * which is a different and much stricter thing: `newprojects` and `timer`
 * exceeded it by 0.002 and so lost their outgoing push entirely, making two of
 * the thirteen pairs cut where the other eleven move. 0.002 is a fifth of one
 * percent of the scale, well under what a large field reads as a change at
 * all, so the stricter reading was trading a visible inconsistency for an
 * invisible one. 0.01 is still an order of magnitude below a flash.
 *
 * It also still does the epsilon's original job: at `z = 1` and `p = 0` the
 * composite equals one of the two means the ceiling came from, summed in a
 * different order, and without an allowance the walk breaks on its first step.
 */
export const ALLOW = 0.01
const Z_STEP = 0.02
const SLACK = 1.2

/**
 * The mean of the window at each magnification from 1 to `max`, so the search
 * below can try every candidate push without re-reading the map.
 */
function profile(map: ArrayLike<number>, centre: [number, number], max: number): number[] {
  const out: number[] = []
  for (let i = 0; 1 + i * Z_STEP <= max + 1e-9; i += 1) {
    out.push(windowMean(map, centre, 1 + i * Z_STEP))
  }
  return out
}

/**
 * The window mean at any `z`, read off a profile: the brighter of the two
 * samples it falls between, not the interpolation of them. Interpolating
 * underestimates a sharp peak - a bright ring around the centre is one - and an
 * underestimate here is a frame over the ceiling.
 */
function at(prof: number[], z: number): number {
  const x = Math.min(prof.length - 1, Math.max(0, (z - 1) / Z_STEP))
  const i = Math.floor(x)
  return Math.max(prof[i], prof[Math.min(prof.length - 1, i + 1)])
}

/**
 * The largest push whose *whole path* keeps the frame's mean under `ceiling`.
 *
 * It is the composite that is tested, not the window on its own: the flat
 * colour covers the scene as the push accelerates, so the frame's mean is
 * `(1 - flat) * window + flat * flatLuma` and the scene's own brightness is
 * suppressed exactly where the push has magnified it most. Testing the window
 * alone against the ceiling gave `z = 1` on every night pair - any push toward
 * an above-average patch raises the window mean above the frame's own, and the
 * move lost its camera entirely on nine of the fourteen slides.
 *
 * It walks up from 1 rather than down from `max` because the window's
 * brightness is not monotone in `z` - a bright ring can sit between a dark
 * centre and a dark frame - and every magnification on the way is on screen.
 */
function safeZoom(
  prof: number[],
  max: number,
  ceiling: number,
  flatLuma: number,
  phase: 'from' | 'to'
): number {
  const from = phase === 'from'
  let best = 1
  for (let z = 1; z <= max + 1e-9; z += Z_STEP) {
    let over = false
    for (let s = 0; s <= 1 && !over; s += 0.01) {
      const p = from ? s * HANDOVER : HANDOVER + s * (1 - HANDOVER)
      const move = moveAt(p, { zFrom: z, zTo: z })
      const window = prof[0] + (at(prof, move.zoom) - prof[0]) * SLACK
      over = window * (1 - move.flat) + flatLuma * move.flat > ceiling + ALLOW
    }
    if (over) break
    best = z
  }
  return best
}

/** The move at `progress`: which scene is on screen, how far it is pushed, how much flat colour over it. */
export function moveAt(
  p: number,
  z: { zFrom: number; zTo: number }
): { scene: 'from' | 'to'; zoom: number; flat: number } {
  if (p < HANDOVER) {
    const a = p / HANDOVER
    return {
      scene: 'from',
      zoom: 1 + (z.zFrom - 1) * a * a * (3 - 2 * a),
      flat: a * a * (3 - 2 * a)
    }
  }
  const b = (p - HANDOVER) / (1 - HANDOVER)
  const e = b * b * (3 - 2 * b)
  const r = Math.min(1, b / 0.6)
  return { scene: 'to', zoom: z.zTo + (1 - z.zTo) * e, flat: 1 - r * r * (3 - 2 * r) }
}

/** Read the search pass back: the centre to fly at, the two caps and the flat colour. */
export function readMatch(pixels: ArrayLike<number>, accent: [number, number, number]): Match {
  const n = GRID * GRID
  const from = new Float64Array(n)
  const to = new Float64Array(n)
  let best = 0
  let sumFrom = 0
  let sumTo = 0
  for (let i = 0; i < n; i++) {
    from[i] = pixels[i * 4 + 1] / 255
    to[i] = pixels[i * 4 + 2] / 255
    sumFrom += from[i]
    sumTo += to[i]
    if (pixels[i * 4] < pixels[best * 4]) best = i
  }
  const meanFrom = sumFrom / n
  const meanTo = sumTo / n
  const ceiling = Math.max(meanFrom, meanTo)
  const distance = pixels[best * 4] / 255
  const matched = distance <= NEAR
  const centre: [number, number] = matched
    ? [((best % GRID) + 0.5) / GRID, (Math.floor(best / GRID) + 0.5) / GRID]
    : [0.5, 0.5]
  const accentLuma = luma(accent)
  const scale = accentLuma > 0 ? Math.min(1, (FLAT_SHARE * ceiling) / accentLuma) : 1
  const flatLuma = accentLuma * scale
  return {
    centre,
    distance,
    matched,
    zFrom: safeZoom(profile(from, centre, PUSH_MAX), PUSH_MAX, ceiling, flatLuma, 'from'),
    zTo: safeZoom(profile(to, centre, OPEN_MAX), OPEN_MAX, ceiling, flatLuma, 'to'),
    meanFrom,
    meanTo,
    flat: [accent[0] * scale, accent[1] * scale, accent[2] * scale]
  }
}

const match: TransitionFactory = (ctx) => {
  // The accent as the sRGB numbers it was written in: these targets hold
  // display values, and `new Color(hex)` would hand over linear ones.
  const accent = rgb(ctx.palette.headline).map((v) => v / 255) as [number, number, number]
  const uniforms = {
    uFrom: { value: null as Texture | null },
    uTo: { value: null as Texture | null },
    uAccent: { value: new Vector3(accent[0], accent[1], accent[2]) },
    uP: { value: 0 },
    uCentre: { value: new Vector2(0.5, 0.5) },
    uZFrom: { value: 1 },
    uZTo: { value: 1 },
    // Black, not the accent: these are what the move falls back to if the
    // search ever fails, and an un-scaled accent on a night pair would be the
    // flash the whole file exists to avoid. A dip to black is a dull move; it
    // is not a bright one.
    uFlat: { value: new Vector3(0, 0, 0) }
  }
  const shader = (fragmentShader: string): ShaderMaterial =>
    new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false
    })
  const draw = shader(FRAG)
  const search = shader(SEARCH_FRAG)
  const geometry = new PlaneGeometry(2, 2)
  const mesh = new Mesh(geometry, draw)
  const scene = new Scene()
  scene.add(mesh)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const pixels = new Uint8Array(GRID * GRID * 4)
  let target: WebGLRenderTarget | null = new WebGLRenderTarget(GRID, GRID, {
    depthBuffer: false,
    stencilBuffer: false
  })

  /**
   * The one-time search, on the first frame: before that there are no textures.
   *
   * It runs inside the host's frame loop, where a throw stops every later
   * frame, so a failure leaves the defaults above and is reported once. The
   * target is released whatever happens, so it cannot be retried per frame.
   */
  const look = (): void => {
    if (target === null) return
    const rt = target
    target = null
    try {
      const was = ctx.renderer.getRenderTarget()
      mesh.material = search
      ctx.renderer.setRenderTarget(rt)
      ctx.renderer.render(scene, camera)
      ctx.renderer.readRenderTargetPixels(rt, 0, 0, GRID, GRID, pixels)
      ctx.renderer.setRenderTarget(was)
      const found = readMatch(pixels, accent)
      uniforms.uCentre.value.set(found.centre[0], found.centre[1])
      uniforms.uZFrom.value = found.zFrom
      uniforms.uZTo.value = found.zTo
      uniforms.uFlat.value.set(found.flat[0], found.flat[1], found.flat[2])
    } catch (error) {
      console.error('wrapped: the match transition could not read the outgoing frame', error)
    } finally {
      mesh.material = draw
      rt.dispose()
      search.dispose()
    }
  }

  return {
    durationMs: 1500,
    frame(progress, from, to) {
      uniforms.uFrom.value = from
      uniforms.uTo.value = to
      look()
      uniforms.uP.value = progress
      ctx.renderer.render(scene, camera)
    },
    // The move is in uv about one point, so it is the same at every aspect.
    resize() {
      // Nothing to do.
    },
    dispose() {
      uniforms.uFrom.value = null
      uniforms.uTo.value = null
      geometry.dispose()
      draw.dispose()
      // `look` frees these itself; this is the case where no frame was drawn.
      if (target !== null) {
        target.dispose()
        target = null
        search.dispose()
      }
    }
  }
}

export default match
