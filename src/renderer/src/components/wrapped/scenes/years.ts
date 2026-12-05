/**
 * `years`: the endless fall.
 *
 * You are falling down a shaft whose walls are the boundary of a self-similar
 * set. The same structure keeps arriving from below, larger each time; it does
 * not end, and the slide finishes mid-fall. *"inevitable, awe-inspiring,
 * monumental - especially the years one"* (12/04/2026), replacing a tree-ring
 * chart that read as a dartboard.
 *
 * **The picture carries no ranking, and that is the unlock.** The caption
 * already says it - "229 h in 2023, 546 in 2024, 1,070 in 2025, 1,007 this
 * year" - so the art stopped drawing the figures and became a place. The one
 * data channel left is honest and checkable: **each year is a band of the
 * fall, and how long you spend in it is that year's hours**, straight from
 * `yearShares` over `yearlyHours`, the same figures the sentence is built
 * from. 2023 goes by quickly; 2025 is the long one.
 *
 * **The zoom rate is not a data channel.** Do not try to make the
 * magnification literally the headline's ratio: that number is in the caption,
 * and at 4.4x total the fall would barely move.
 *
 * ### The set, and why this one
 *
 * The load-bearing trick is that **in log space a zoom is a translation**. The
 * shader works in `u = log r`, `v = angle` about a vanishing point, and the
 * fall translates `u`. A literal deep zoom hits float32's limit within seconds
 * and dissolves into blocks, so the coordinate is **wrapped modulo the set's
 * self-similarity period** and never grows at all.
 *
 * That makes the period the thing to get exactly right, which rules out the
 * obvious choices: a Mandelbrot or Julia set is self-similar only
 * asymptotically, around a Misiurewicz or a repelling fixed point, so its
 * period is a limit rather than a number and a wrap would show a seam. So the
 * set is **built to have the period instead of being mined for one**: a
 * zero-mean fractal sum, in `(u, v)`, of value noise on lattices that close on
 * themselves - `CELLS_V * 2^k` cells round the turn and `CELLS_U * 2^k` over
 * `PERIOD_U` of `u`, `OCTAVES` of them. Every octave is exactly periodic in
 * `u` with period `PERIOD_U` and in `v` with `TAU / CELLS_V`, so the sum is
 * too, and the wrap is arithmetically invisible rather than nearly invisible.
 *
 * Mapped back to the plane that sum is a logarithmic spiral lattice carrying a
 * hierarchy of half-scale copies of itself - a genuine self-affine fractal,
 * and the **zero set of it is what is drawn**: `abs(f) / fwidth(f)` is a
 * screen-space distance estimate, so the boundary comes out as filaments of
 * even width at every scale rather than as filled escape bands. A flat patch
 * of colour would break the story's rule that light is dots or strands, and
 * the distance estimate looks better besides.
 *
 * Octaves fade out as their cells shrink toward a pixel, which is both the
 * anti-aliasing and the best thing in the scene: detail **emerges** as it
 * grows outward, so structure is always arriving from the vanishing point
 * rather than scrolling past.
 *
 * ### Depth
 *
 * Three shells at different `u` offsets, fainter and softer behind, each
 * turning and falling at its own rate. A `u` offset alone is *not* parallax -
 * the lattice is scale-invariant, so a radial scaling is the same translation
 * and the features come out the same size on screen - which is why the rates
 * differ: the near shell rushes past, the far ones creep, and that is the
 * depth cue. It is also what lets a three-second glance work: the shells carry
 * the band above and the band below at once, so the composition does the work
 * a compressed timeline would otherwise have to.
 *
 * ### Colour
 *
 * A band is a colour, cobalt - pink - orange - yellow in year order, the step
 * landing on a band boundary. The deeper shells are coloured a little ahead in
 * time, so the next year rises out of the vanishing point before you reach it.
 *
 * **The last band never closes.** Past the final year the fall carries on in
 * that year's colour and its filaments fray at the rim into the dark, because
 * the year is not over. There is no loop: a loop would say the years repeat.
 *
 * The centre is dark and stays unresolved. A glow there would be a flat patch
 * of light, which the story forbids, and falling toward nothing is the more
 * inevitable of the two readings anyway.
 */
import {
  Color,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4
} from 'three'
import { TEXT_LINES, capFor, display, lineRects, placeRects } from '../contrast'
import { warmUp } from '../sceneKitA'
import { yearlyHours } from '@shared/wrapped'
import { fallPhase, yearShares } from '@shared/wrappedScenes/years'
import type { SceneContext, WrappedScene } from '../scene'

/** Nearly still on a single filament, then the fall accelerates to cruise. */
const INTRO_MS = 2400
/** A skipped intro eases the rest of the fall in over this, rather than cutting. */
const SKIP_MS = 350
/** All the years go by in this, after the intro: `fallPhase`'s `traverseMs`. */
const TRAVERSE_MS = 7000
/** One self-similarity period of the fall: `fallPhase`'s `periodMs`. */
const PERIOD_MS = 2800
/** How long the rim takes to fray once the last year is open-ended. */
const FRAY_MS = 4000
/** The clock the still is drawn at: in the third band, well into the fall. */
const STILL_AT = INTRO_MS + 4200

/** The self-similarity period, in `u = log r`. One period is e^this of zoom. */
const PERIOD_U = 2.2
/** Octave-0 lattice: cells over one period of `u`, and cells round the turn. */
const CELLS_U = 2
const CELLS_V = 12
/** How many halvings of the lattice the sum carries. */
const OCTAVES = 5
/** Each octave's share of the one before it. */
const GAIN = 0.55
/** Angular cells the lattice twists through per period: the spiral. */
const TWIST_CELLS = 2
/** How many shells, and how fast, how bright and how soft each one is. */
const SHELLS = 3
/** Where in the cycle each shell sits: a different point of it, not a different scale. */
const SHELL_U = [0, 1.21, 2.63]
const RATE = [1, 0.74, 0.54]
const AMP = [1, 0.5, 0.26]
const WIDTH = [1.3, 2.2, 3.6]
/**
 * How far along the fall each shell is coloured, in ms: the near one a little
 * behind, the far ones ahead, so a boundary is crossed shell by shell and the
 * band above and the band below are in frame at once. Deliberately a fraction
 * of a band and not a whole one - at a full band apart the brightest shell's
 * own year was swamped by the two coming up behind it, and the slide read as
 * one wrong colour.
 */
const LEAD = [-500, 350, 900]
/** The last share of a band spent crossing into the next year's colour. */
const CROSS = 0.14
/**
 * How far under `capFor`'s own cap this scene holds its light behind a line.
 *
 * Every other scene places its art clear of the words and caps as a safety
 * net; a shaft fills the frame, so here the cap is the only thing holding the
 * contrast and it is reached on real pixels rather than never. Capped exactly
 * at `capFor` the story check read 4.36:1 on 0.9% of the headline's glyphs -
 * the shader's single power-law scale is a touch optimistic for a saturated
 * filament, whose blue channel falls into sRGB's linear toe and so darkens
 * less than the scale says. A margin is cheaper than modelling the toe, and
 * it only darkens what is already behind a letter.
 */
const CAP_MARGIN = 0.72

/**
 * Two colours mixed in the display values a render target holds, which is
 * where a painter's intuition about mixing is right. A linear mix of the same
 * two is far paler.
 */
function tint(x: Color, y: Color, t: number): Color {
  return new Color(x.r + (y.r - x.r) * t, x.g + (y.g - x.g) * t, x.b + (y.b - x.b) * t)
}

/** The same, for two palette hexes. */
function blend(a: string, b: string, t: number): Color {
  return tint(display(a), display(b), t)
}

const clampTo = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v))

const VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const FRAG = /* glsl */ `
precision highp float;

uniform float uPR;
/** The vanishing point, in device pixels, and device pixels per unit radius. */
uniform vec2 uCenter;
uniform float uUnit;
/** Each shell's own wrapped fall, in u, its own turn, and where in the cycle it sits. */
uniform float uFall[${SHELLS}];
uniform float uSpin[${SHELLS}];
uniform float uShell[${SHELLS}];
/** How bright and how soft each shell is: the near one sharp, the far ones blurred. */
uniform float uAmp[${SHELLS}];
uniform float uWide[${SHELLS}];
/** How many octaves are live: 1 at the open, all of them by the end of the intro. */
uniform float uOct;
/** 0 until the last year runs out, then 1: the rim frays. */
uniform float uFray;
uniform vec3 cShell[${SHELLS}];
uniform vec4 uRects[3];
uniform float uCaps[3];
uniform vec3 cNight;

const float TAU = 6.2831853;
const float PU = ${PERIOD_U.toFixed(4)};
const float CU = ${CELLS_U.toFixed(1)};
const float CV = ${CELLS_V.toFixed(1)};
/*
 * The spiral. A whole number of angular cells per period of u, so shifting u
 * by one period shifts v by a whole number of its own periods and the field is
 * still exactly periodic - which is the only reason the wrap is seamless.
 */
const float TWIST = ${TWIST_CELLS.toFixed(1)} * (TAU / ${CELLS_V.toFixed(1)}) / ${PERIOD_U.toFixed(4)};

float h21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/*
 * Zero-mean value noise on a lattice that closes on itself: m cells on each
 * axis, so the field is exactly periodic and the fall can be wrapped. Zero
 * mean matters as much as the period - an octave fading out must not shift the
 * level the filaments are drawn at, or they would crawl as the detail
 * emerges.
 */
float pnoise(vec2 p, vec2 m, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 w = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, m) + seed;
  vec2 b = mod(i + 1.0, m) + seed;
  float n00 = h21(a);
  float n10 = h21(vec2(b.x, a.y));
  float n01 = h21(vec2(a.x, b.y));
  float n11 = h21(b);
  return mix(mix(n00, n10, w.x), mix(n01, n11, w.x), w.y) * 2.0 - 1.0;
}

/*
 * The fractal sum at one point of one shell.
 *
 * A loop, never one block per octave: GLSL has no call - the compiler inlines
 * every one - and a scene on this project went from a 4,091 ms compile to
 * 310 ms by looping alone.
 *
 * foot is u-units per device pixel. An octave whose cells are approaching a
 * pixel across is faded out, which is the anti-aliasing and also what makes
 * detail emerge as it grows rather than appear all at once.
 */
float field(float u, float v, float foot, float seed) {
  float f = 0.0;
  float amp = 1.0;
  float m = 1.0;
  for (int k = 0; k < ${OCTAVES}; k++) {
    float cell = min(PU / (CU * m), TAU / (CV * m));
    float live = clamp(uOct - float(k), 0.0, 1.0) * (1.0 - smoothstep(0.18, 0.46, foot / cell));
    f += amp * live * pnoise(
      vec2(v * (CV * m) / TAU, u * (CU * m) / PU),
      vec2(CV * m, CU * m),
      seed + float(k) * 37.0
    );
    amp *= ${GAIN.toFixed(3)};
    m *= 2.0;
  }
  return f;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 d = px - uCenter;
  float rpx = max(length(d), 0.5);
  float rUnit = rpx / uUnit;
  float lr = log(rUnit);
  float ang = atan(d.y, d.x);
  /* u and v are both radians-of-arc over radius here, so one device pixel is
     the same step in either: the metric of log-polar space. */
  float foot = 1.0 / rpx;

  /* The filaments stop short of the vanishing point - there is no detail left
     to draw there - and fray out past the rim, further in once the last year
     has run out. */
  float inner = smoothstep(0.030, 0.155, rUnit);
  float rim = mix(1.50, 1.08, uFray);
  float outer = 1.0 - smoothstep(rim, rim + 1.5, rUnit);
  float vis = inner * outer;

  vec3 col = cNight;
  /* Nothing to draw out past the rim. The early return leaves fwidth below in
     non-uniform flow, which is undefined - but only for a quad straddling this
     edge, where vis is about zero and multiplies the garbage away. */
  if (vis <= 0.002) {
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  for (int s = 0; s < ${SHELLS}; s++) {
    float u = lr + uShell[s] - uFall[s];
    float v = ang + uSpin[s] + TWIST * u;
    float f = field(u, v, foot, float(s) * 131.0);
    // abs(f)/|grad f| in pixels: the distance estimate, so a filament is the
    // same width at every scale.
    float q = abs(f) / max(fwidth(f), 1e-6);
    float w = uWide[s] * uPR;
    float core = exp(-(q * q) / (w * w));
    float halo = 1.0 / (1.0 + (q * q) / (9.0 * w * w));
    col += cShell[s] * (core + 0.27 * halo) * uAmp[s] * vis;
  }

  /*
   * The safety net under the type: only this scene's own light, only right
   * under the words, never a plate. A shaft fills the frame by definition, so
   * unlike the scenes that place their art clear of the lines this one really
   * does need it - a filament dims as it passes behind a letter.
   */
  vec3 lsp = mix(col / 12.92, pow((col + 0.055) / 1.055, vec3(2.4)), step(0.04045, col));
  float L = dot(lsp, vec3(0.2126, 0.7152, 0.0722));
  float k = 1.0;
  for (int i = 0; i < 3; i++) {
    vec4 rc = uRects[i];
    vec2 g = max(max(rc.xy - px, px - rc.zw), 0.0);
    float near = 1.0 - smoothstep(4.0 * uPR, 20.0 * uPR, length(g));
    float ki = L > uCaps[i] ? pow(uCaps[i] / L, 1.0 / 2.4) : 1.0;
    k = min(k, mix(1.0, ki, near));
  }
  col *= k;

  gl_FragColor = vec4(col, 1.0);
}
`

export default function years(ctx: SceneContext): WrappedScene {
  const { renderer, palette } = ctx
  const P = palette.hues
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const pr = (): number => renderer.getPixelRatio()

  /*
   * The band widths come from the same helper the slide's own sentence is
   * built from, so the picture cannot drift out of step with the figures
   * printed beside it. `scripts/wrapped-years-check.ts` holds the arithmetic.
   */
  const hours = yearlyHours(ctx.allRows, ctx.year).map(([, hrs]) => hrs)
  const shares = yearShares(hours)
  const count = Math.max(1, shares.length)

  /*
   * Four stops over however many years there are - with four, exactly one
   * each, which is the case the story was written for. Cobalt alone is dark
   * enough on night that the first year's filaments would barely show, so it
   * is lifted a little toward the light before the ramp starts.
   */
  const STOPS = [
    blend(P.cobalt, P.light, 0.38),
    display(P.pink),
    display(P.orange),
    display(P.yellow)
  ]
  const yearColour = (i: number): Color => {
    const x = count <= 1 ? 0 : (clampTo(0, i, count - 1) / (count - 1)) * (STOPS.length - 1)
    const a = Math.min(STOPS.length - 1, Math.floor(x))
    return tint(STOPS[a], STOPS[Math.min(STOPS.length - 1, a + 1)], x - a)
  }

  /** The colour of the stretch of shaft at `tf`, crossing on a band boundary. */
  const bandColour = (tf: number): Color => {
    const { band, bandT } = fallPhase(tf, shares, TRAVERSE_MS, PERIOD_MS)
    const x = Math.max(0, (bandT - 1 + CROSS) / CROSS)
    return tint(yearColour(band), yearColour(band + 1), x)
  }

  const uniforms = {
    uPR: { value: 1 },
    uCenter: { value: new Vector2() },
    uUnit: { value: 1 },
    uFall: { value: new Array<number>(SHELLS).fill(0) },
    uSpin: { value: new Array<number>(SHELLS).fill(0) },
    uShell: { value: SHELL_U.slice() },
    uAmp: { value: AMP.slice() },
    uWide: { value: WIDTH.slice() },
    uOct: { value: 1 },
    uFray: { value: 0 },
    cShell: { value: Array.from({ length: SHELLS }, () => new Color()) },
    uRects: { value: TEXT_LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4)) },
    uCaps: {
      value: [capFor(palette.headline, 1), capFor(palette.text, 1), capFor(palette.text, 0.75)].map(
        (c) => c * CAP_MARGIN
      )
    },
    cNight: { value: display(palette.background) }
  }

  const material = new ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    depthTest: false,
    depthWrite: false
  })
  const geometry = new PlaneGeometry(2, 2)
  const scene = new Scene()
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  scene.add(mesh)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  let ready = false
  const done = (): void => {
    ready = true
  }
  warmUp(renderer, [[scene, camera]]).then(done, done)

  /*
   * Where the shaft points.
   *
   * The vanishing point sits in the open part of the frame rather than dead
   * centre, so the coarse outer filaments - the brightest of them - are on the
   * side the text is not, and the rim fade quiets what is left behind the
   * words. The unit of radius is half the window's height, so the composition
   * is the same shape at every aspect.
   */
  const layout = (): void => {
    const ratio = pr()
    uniforms.uPR.value = ratio
    uniforms.uCenter.value.set(0.63 * width * ratio, 0.5 * height * ratio)
    uniforms.uUnit.value = 0.5 * height * ratio
  }
  layout()

  /** Past this the shader is linked whether the promise has said so or not. */
  const COMPILE_DEADLINE_MS = 700

  const draw = (t: number, fall: number): void => {
    if (!ready && t < COMPILE_DEADLINE_MS) return
    ready = true
    placeRects(renderer, width, height, lineRects(), uniforms.uRects.value)

    /*
     * The fall clock: `fall` is ms after the intro, negative during it. The
     * intro eases so the fall starts from rest and is at cruise by the time
     * the text lands; `fallPhase` wraps the rest.
     */
    for (let s = 0; s < SHELLS; s++) {
      const { phase } = fallPhase(fall * RATE[s], shares, TRAVERSE_MS, PERIOD_MS)
      uniforms.uFall.value[s] = (phase / PERIOD_MS) * PERIOD_U
      // Each shell turns at its own rate: the one parallax a scale-invariant
      // lattice can have, since a u offset is a radial scaling and so shows
      // the same feature size.
      uniforms.uSpin.value[s] = (t / 1000) * 0.016 * (s + 1)
      uniforms.cShell.value[s].copy(bandColour(fall + LEAD[s]))
    }
    uniforms.uOct.value = 1 + (OCTAVES - 1) * clampTo(0, (fall + INTRO_MS) / INTRO_MS, 1)
    uniforms.uFray.value = clampTo(0, (fall - TRAVERSE_MS) / FRAY_MS, 1)
    renderer.render(scene, camera)
  }

  /** Velocity starts at rest and reaches cruise exactly as the intro ends. */
  const intro = (x: number): number => x * x * (2 - x)

  const fallAt = (t: number): number =>
    t >= INTRO_MS ? t - INTRO_MS : -INTRO_MS * (1 - intro(clampTo(0, t / INTRO_MS, 1)))

  let skip = false
  let skipAt = -1
  let skipGap = 0

  return {
    introMs: INTRO_MS,
    frame(t: number): void {
      if (skip) {
        skip = false
        skipAt = t
        skipGap = Math.max(0, INTRO_MS - t)
      }
      const k = skipAt < 0 ? 0 : Math.min(1, (t - skipAt) / SKIP_MS)
      draw(t, fallAt(t + skipGap * k * k * (3 - 2 * k)))
    },
    still(): void {
      draw(STILL_AT, fallAt(STILL_AT))
    },
    skipIntro(): void {
      skip = true
    },
    resize(w: number, h: number): void {
      width = Math.max(1, w)
      height = Math.max(1, h)
      layout()
    },
    dispose(): void {
      geometry.dispose()
      material.dispose()
    }
  }
}
