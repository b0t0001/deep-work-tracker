/**
 * `match`: the default move between slides, and so the most-seen piece of the
 * story. The camera zooms physically into one patch of the outgoing frame
 * until it fills the screen, the picture changes to a patch of the incoming
 * frame of the same colour, and the camera zooms back out of it into the next
 * slide.
 *
 * The user's shape, 12/16/2026: *"zoom into a patch of the scene whose color
 * is very similar to the next color ... then i want to go into the next scene
 * already zoomed in on a portion whose color is very similar to the previous,
 * and then you zoom back out."* On the near-black grounds that patch is
 * black, which they allowed: *"you can honestly just zoom into that."*
 *
 * What came before, and what is kept from it:
 *
 * - `warp` (cut 12/04) dollied with a cross-dissolve in the middle, and two
 *   busy 3D scenes at 50% each read as a glitch. That rule holds: **the only
 *   blend is at full magnification**, where both pictures are one near-flat
 *   patch of nearly one colour, so the blend has nothing busy to double.
 * - The 12/05 version pushed through a flat colour layer (the next slide's
 *   accent) under a brightness ceiling. Both are gone: the layer was a third
 *   picture neither slide contained (the flat colour now is the paired
 *   patch's own, which both contain), and the ceiling pinned the push near 1 on
 *   most pairs, so it never read as a zoom. The brightness rule it served -
 *   *"it's too like flashy"* - is met by the pairing instead: the two patches
 *   are chosen for being the same colour, so the handover has no jump, and the
 *   frame's brightness walks from one scene's own level to the patch's and on
 *   to the other's over half a second each, never past any of them.
 * - **Magnification is never below 1**, so the window never samples outside
 *   the picture. **A pure function of `progress`**, because Back replays the
 *   same move forward. Nothing accumulates per frame.
 *
 * ### Finding the pair
 *
 * Once, on the first frame (the host only hands over textures when it draws),
 * both frames are rendered into a 32x16 target: the left half is the outgoing
 * frame's 16x16 tiles, the right half the incoming frame's, each pixel the
 * tile's mean colour with its luma spread (detail) in alpha. One readback of
 * 2 KB. On the CPU every outgoing tile is paired with every incoming tile
 * (65,536 pairs) by **Oklab** distance - sRGB bytes make every near-black
 * equally close to everything - and among pairs within `TIE` of the closest
 * the one with the most detail wins: the user asked for *"the interesting
 * areas"*, and on two black grounds that is a black tile with sparks in it
 * rather than an empty one. If the search fails the move runs about the
 * frame centres, a plainer zoom rather than a broken one.
 *
 * The incoming frame is read at its clock's first tick, so a slide whose
 * scene builds from an empty ground is matched on its ground. That is the
 * patch the zoom-out opens from half a second later, and a ground stays a
 * ground.
 *
 * ### Into one colour
 *
 * The frame is a screenshot, so magnifying it 12x blurs it - the user,
 * 12/16/2026: *"there's significant loss in quality of the scene as you zoom
 * in ... when it's all the way zoomed in, the colors should match exactly."*
 * So as the zoom deepens the picture fades into one flat colour, the mean of
 * the two paired tiles, and is entirely that colour at the deepest point; the
 * incoming slide opens out of the same colour. The blur is never seen at the
 * magnifications where it would show, and the handover is an exact match. It
 * is the patch's own colour, not a third picture: both slides contain it.
 *
 * ### The duration
 *
 * **1500 ms: 750 in, 750 out** (12/16/2026: *"right now it's too fast"*; it
 * was 1000, 1500 and 500 before that).
 * Zoom is eased on its logarithm, so the move reads as a constant physical
 * approach rather than a lurch at the end, and each leg eases in and out. The
 * incoming scene emerges from the flat colour from about 1000 ms and is
 * unobstructed at 1500 ms. Two scenes are timed against this: `first`'s `CLIMB` (the rocket
 * still has 500 ms of climb after the move) and `streak`, whose burn is held
 * for `DURATION_MS` so its start is not spent behind the zoom.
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
import type { TransitionFactory } from '../scene'

/** The whole move. `streak` holds its burn for this long. */
export const DURATION_MS = 1500
/** Tiles per side of the one-off search. */
export const GRID = 16
/** Taps per side inside a tile, so a tile's value is its mean and not a point. */
const TAPS = 4
/** The deepest magnification: one tile is about the whole screen. */
export const DEEP = 12
/** Half-width, in progress, of the blend at full magnification. */
export const BLEND = 0.04
/** Oklab distance within which pairs count as equally close, and detail decides. */
export const TIE = 0.02

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

/** The search pass: left half the outgoing tiles, right half the incoming; rgb mean, a luma spread. */
const SEARCH_FRAG = /* glsl */ `
uniform sampler2D uFrom;
uniform sampler2D uTo;
varying vec2 vUv;

void main() {
  float half_ = step(0.5, vUv.x);
  vec2 tile = vec2(fract(vUv.x * 2.0), vUv.y);
  vec2 origin = floor(tile * ${GRID}.0) / ${GRID}.0;
  vec3 sum = vec3(0.0);
  float l1 = 0.0;
  float l2 = 0.0;
  for (int j = 0; j < ${TAPS}; j++) {
    for (int i = 0; i < ${TAPS}; i++) {
      vec2 uv = origin + (vec2(float(i), float(j)) + 0.5) / ${GRID * TAPS}.0;
      vec3 c = mix(texture2D(uFrom, uv).rgb, texture2D(uTo, uv).rgb, half_);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      sum += c;
      l1 += l;
      l2 += l * l;
    }
  }
  float n = ${TAPS * TAPS}.0;
  float spread = sqrt(max(0.0, l2 / n - (l1 / n) * (l1 / n)));
  gl_FragColor = vec4(sum / n, clamp(spread * 2.0, 0.0, 1.0));
}
`

/** The move; the curves are `zoomAt` and `blendAt` below, and must change with them. */
const FRAG = /* glsl */ `
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform vec2 uCFrom;
uniform vec2 uCTo;
uniform float uZoom;
uniform float uBlend;
uniform float uFlat;
uniform vec3 uFlatColour;
varying vec2 vUv;

void main() {
  vec3 a = texture2D(uFrom, uCFrom + (vUv - uCFrom) / uZoom).rgb;
  vec3 b = texture2D(uTo, uCTo + (vUv - uCTo) / uZoom).rgb;
  gl_FragColor = vec4(mix(mix(a, b, uBlend), uFlatColour, uFlat), 1.0);
}
`

const smooth = (k: number): number => {
  const c = Math.min(1, Math.max(0, k))
  return c * c * (3 - 2 * c)
}

/** Magnification at `p`: 1 at both ends, `DEEP` at the middle, eased on its logarithm. */
export function zoomAt(p: number): number {
  const leg = p < 0.5 ? p / 0.5 : (1 - p) / 0.5
  return Math.pow(DEEP, smooth(leg))
}

/**
 * How far the picture has faded into the paired colour at `p`: 0 at both ends,
 * rising with the zoom's own (log) progress and solid from 85% of the way in,
 * so the deepest stretch - and the swap inside it - is one exact colour.
 */
export function flatAt(p: number): number {
  const leg = p < 0.5 ? p / 0.5 : (1 - p) / 0.5
  return smooth((smooth(leg) - 0.2) / 0.65)
}

/** How much of the incoming frame is on screen at `p`. */
export const blendAt = (p: number): number => smooth((p - 0.5 + BLEND) / (2 * BLEND))

function oklab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
  const [lr, lg, lb] = [lin(r), lin(g), lin(b)]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

export interface Pair {
  from: [number, number]
  to: [number, number]
  distance: number
  /** The colour the zoom fades into: the mean of the two tiles, as stored (0-1). */
  colour: [number, number, number]
}

/**
 * Read the search pass back: a 2*GRID by GRID RGBA map, rows bottom-up as GL
 * reads them. The closest pair of tiles by Oklab, ties broken toward detail.
 */
export function pickPair(pixels: ArrayLike<number>): Pair {
  const n = GRID * GRID
  const lab = (half: number): { c: [number, number, number][]; d: number[] } => {
    const c: [number, number, number][] = []
    const d: number[] = []
    for (let i = 0; i < n; i++) {
      const o = (Math.floor(i / GRID) * GRID * 2 + half * GRID + (i % GRID)) * 4
      c.push(oklab(pixels[o] / 255, pixels[o + 1] / 255, pixels[o + 2] / 255))
      d.push(pixels[o + 3] / 255)
    }
    return { c, d }
  }
  const a = lab(0)
  const b = lab(1)
  const dist = new Float64Array(n * n)
  let best = Infinity
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const [x, y, z] = [a.c[i][0] - b.c[j][0], a.c[i][1] - b.c[j][1], a.c[i][2] - b.c[j][2]]
      const v = Math.sqrt(x * x + y * y + z * z)
      dist[i * n + j] = v
      if (v < best) best = v
    }
  }
  let pick = 0
  let detail = -1
  for (let k = 0; k < n * n; k++) {
    if (dist[k] > best + TIE) continue
    const s = a.d[Math.floor(k / n)] + b.d[k % n]
    if (s > detail) {
      detail = s
      pick = k
    }
  }
  const fi = Math.floor(pick / n)
  const ti = pick % n
  const at = (half: number, i: number): number =>
    (Math.floor(i / GRID) * GRID * 2 + half * GRID + (i % GRID)) * 4
  const [oa, ob] = [at(0, fi), at(1, ti)]
  const colour: [number, number, number] = [0, 1, 2].map(
    (k) => (pixels[oa + k] + pixels[ob + k]) / 2 / 255
  ) as [number, number, number]
  const centre = (i: number): [number, number] => [
    ((i % GRID) + 0.5) / GRID,
    (Math.floor(i / GRID) + 0.5) / GRID
  ]
  return { from: centre(fi), to: centre(ti), distance: dist[pick], colour }
}

const match: TransitionFactory = (ctx) => {
  const uniforms = {
    uFrom: { value: null as Texture | null },
    uTo: { value: null as Texture | null },
    uCFrom: { value: new Vector2(0.5, 0.5) },
    uCTo: { value: new Vector2(0.5, 0.5) },
    uZoom: { value: 1 },
    uBlend: { value: 0 },
    uFlat: { value: 0 },
    // Black until the search runs; a failed search keeps it and zooms into black.
    uFlatColour: { value: new Vector3(0, 0, 0) }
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
  const pixels = new Uint8Array(GRID * 2 * GRID * 4)
  let target: WebGLRenderTarget | null = new WebGLRenderTarget(GRID * 2, GRID, {
    depthBuffer: false,
    stencilBuffer: false
  })

  /**
   * The one-time search, on the first frame. It runs inside the host's frame
   * loop, where a throw stops every later frame, so a failure leaves the
   * centres and is reported once; the target is released whatever happens.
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
      ctx.renderer.readRenderTargetPixels(rt, 0, 0, GRID * 2, GRID, pixels)
      ctx.renderer.setRenderTarget(was)
      const pair = pickPair(pixels)
      uniforms.uCFrom.value.set(pair.from[0], pair.from[1])
      uniforms.uCTo.value.set(pair.to[0], pair.to[1])
      uniforms.uFlatColour.value.set(pair.colour[0], pair.colour[1], pair.colour[2])
    } catch (error) {
      console.error('wrapped: the match transition could not read the frames', error)
    } finally {
      mesh.material = draw
      rt.dispose()
      search.dispose()
    }
  }

  return {
    durationMs: DURATION_MS,
    frame(progress, from, to) {
      uniforms.uFrom.value = from
      uniforms.uTo.value = to
      look()
      uniforms.uZoom.value = zoomAt(progress)
      uniforms.uBlend.value = blendAt(progress)
      uniforms.uFlat.value = flatAt(progress)
      ctx.renderer.render(scene, camera)
    },
    // The move is in uv about fixed points, so it is the same at every aspect.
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
