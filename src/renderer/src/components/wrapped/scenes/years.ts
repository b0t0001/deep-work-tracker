/**
 * `years`: the endless fall.
 *
 * You are falling down a shaft whose walls are a fractal. The same structure
 * keeps arriving from below, larger each time; it does not end, and the slide
 * finishes mid-fall. *"inevitable, awe-inspiring, monumental - especially the
 * years one"* (12/04/2026), replacing a tree-ring chart that read as a
 * dartboard.
 *
 * **The picture carries no ranking.** The caption already says "229 h in
 * 2023, 546 in 2024, 1,070 in 2025, 1,007 this year", so the art stopped
 * drawing the figures and became a place. The one data channel left is honest
 * and checkable: **each year is a band of the fall, and how long you spend in
 * it is that year's hours**, from `yearShares` over `yearlyHours` - the same
 * figures the sentence is built from.
 *
 * **The zoom rate is not a data channel.** Do not try to make the
 * magnification literally the headline's ratio: that number is in the caption,
 * and at 4.4x total the fall would barely move.
 *
 * ### The set, and why this one
 *
 * In log space a zoom is a translation, so the shader works in `u = log r`,
 * `v = angle` about a vanishing point and the fall translates `u`. A literal
 * deep zoom runs out of float32 within seconds, so the translation is
 * **wrapped modulo the wall's period** and never grows. That period must be
 * exact or the wrap shows a seam, which rules out deep-zooming a Mandelbrot or
 * Julia set directly: their self-similarity is only asymptotic.
 *
 * So the wall is a **log-polar lattice of Julia sets**: `CELLS` cells round
 * the shaft, square in `(u, v)`, each
 * holding the Julia set of `JULIA_C`, sheared half a cell a row into a
 * spiral. The lattice repeats exactly every two rows, which is `PERIOD_U`. Log-polar is conformal, so every cell is the
 * same Julia set - leaned a little by the shear, otherwise undistorted - just
 * larger the nearer it is - each ring of them
 * a copy of the ring inside it, and each one spirals within spirals. That is
 * the visible self-similarity the user asked for (*"some sort of fractal
 * pattern"*): the same shape recurring at smaller scale inside itself, at two
 * levels at once.
 *
 * c = -0.7269 + 0.1889i is chosen for that: its boundary is spiral arms that
 * carry smaller spiral arms. It is drawn by the **distance estimate**, so it
 * comes out as thin strands rather than filled escape bands.
 *
 * ### A shaft, not a burst
 *
 * The first build was rejected as a bullseye: its densest, brightest structure
 * sat at the centre and radiated outward. So the structure now lives on the
 * **walls**. A cell's size on screen is its distance from the vanishing point
 * times the cell's angle, so the near walls at the edges of the view are huge
 * and detailed, and the cells shrink toward the far end. Depth fog takes the
 * light away as they do, and a cell too small to draw is not drawn: **the far
 * end is the deep dark at the vanishing point.** The vanishing point sits right
 * of the text column, so the left wall runs behind the words and the cap below
 * dims it there.
 *
 * ### Strands, not glow
 *
 * Each strand is a sharp core about a device pixel wide with a tight falloff
 * of its own colour - the constellation's LiDAR look, not its Galaxy look. The
 * first build had a wide bloom on every filament, which is the flat glow patch
 * the story's rules forbid, and most of why it read as a music visualizer.
 *
 * ### Colour lives in depth
 *
 * A year is a colour, cobalt - pink - orange - yellow in year order, and the
 * colour runs between them as **one continuous gradient**: each year's own
 * colour sits at the middle of its band and the whole band is spent blending
 * toward its neighbours. It used to hold a band's colour flat and cross in its
 * last 14%, which on a short year was under a cell of fall - *"the color
 * changes are very abrupt and not continuous at all. make it a smooth gradient
 * instead"* (12/16/2026). Colour is a function of **depth**, not of the frame:
 * a wall is coloured by the moment
 * in the fall it belongs to, so the near walls passing out of view are the
 * year just gone and the deep end is the year to come. Both are in frame at
 * once, which is what lets a three-second glance show history above and more
 * of it below. Because the colour is attached to depth, a band boundary is a
 * ring on the wall that travels outward with it.
 *
 * **The last band never closes.** Past the final year the fall carries on in
 * that year's colour and the near walls fray into the dark, because the year
 * is not over. There is no loop: a loop would say the years repeat.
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

/** Nearly still on a single smooth outline, then the fall accelerates to cruise. */
const INTRO_MS = 2400
/** A skipped intro eases the rest of the fall in over this, rather than cutting. */
const SKIP_MS = 350
/** All the years go by in this, after the intro: `fallPhase`'s `traverseMs`. */
const TRAVERSE_MS = 7000
/** One wrap of the wall - two rows of cells - passes in this: `fallPhase`'s `periodMs`. */
const PERIOD_MS = 2200
/** How long the near walls take to fray once the last year is open-ended. */
const FRAY_MS = 4000
/** The clock the still is drawn at: in the long 2025 band. */
const STILL_AT = INTRO_MS + 3200

/**
 * Cells round the shaft. Each is square in (u, v), so its side is a twelfth of
 * a turn and each ring is 1.69x the one inside it. Six made each ring 2.85x
 * and left three rings on screen, which read as a mandala of stamped rosettes
 * rather than a lined shaft.
 */
const CELLS = 12
const CELL = (2 * Math.PI) / CELLS
/**
 * The wrap: two rows, because the lattice is sheared half a cell a row - a
 * logarithmic spiral - and so lines up with itself again every second row.
 */
const PERIOD_U = 2 * CELL
const SHEAR = 0.5
/** The Julia set on every cell, and how much of the complex plane a cell spans. */
const JULIA_C = [-0.7269, 0.1889]
const SPAN = 2.8
/** Iterations at the open, and at cruise: the spirals emerge as these rise. */
const ITER_OPEN = 5
const ITER = 44
/**
 * The two layers: the wall, and a fainter, finer one half a cell behind it
 * falling a little slower, which is what makes it a shaft and not a decal.
 */
const LAYERS = 2
const RATE = [1, 0.82]
const AMP = [1, 0.34]
const WIDTH = [0.95, 0.7]
/** Where in the cell lattice the second layer sits, in cells. */
const OFFSET = [
  [0, 0],
  [0.5, 0.43]
]
/** Each layer's turn, in radians a second: different, for parallax. */
const SPIN = [0.018, 0.032]
/**
 * Depth is measured in cells, down the shaft from one unit of radius. A wall
 * `d` cells deep is coloured by the moment `d - NOW_DEPTH` cells of fall from
 * now. The now ring sits on the near walls, where the light is, so the year
 * being fallen through is the one that fills the frame; the walls at the very
 * edges are the year just gone and the depths are the year to come. At 2.8
 * the now ring was down in the fog, and mid-2025 was mostly 2024 on screen.
 */
const NOW_DEPTH = 1.2
/** Colour samples down the shaft, one a cell from one cell outside the near wall. */
const DEPTH_SAMPLES = 12
/**
 * How far under `capFor`'s own cap this scene holds its light behind a line.
 * A shaft fills the frame, so the cap is reached on real pixels rather than
 * never, and capped exactly at `capFor` the story check read 4.36:1 on 0.9% of
 * the headline's glyphs: the shader's single power-law scale is a touch
 * optimistic for a saturated colour, whose weak channel falls into sRGB's
 * linear toe and darkens less than the scale says.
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

const f4 = (x: number): string => x.toFixed(5)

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
/** Each layer's own wrapped fall in u, and its own turn. */
uniform float uFall[${LAYERS}];
uniform float uSpin[${LAYERS}];
uniform vec2 uOffset[${LAYERS}];
uniform float uAmp[${LAYERS}];
uniform float uWide[${LAYERS}];
/** Live iterations: few at the open, so the set is one smooth outline. */
uniform float uIter;
/** 0 until the last year runs out, then 1: the near walls fray. */
uniform float uFray;
/** The year's colour down the shaft, one sample a cell of depth. */
uniform vec3 cDepth[${DEPTH_SAMPLES}];
uniform vec4 uRects[3];
uniform float uCaps[3];
uniform vec3 cNight;

const float CELL = ${f4(CELL)};
const float SPAN = ${f4(SPAN)};
const vec2 JC = vec2(${f4(JULIA_C[0])}, ${f4(JULIA_C[1])});

/*
 * Distance from z to the Julia set, in units of the complex plane; a large
 * number for a point that never escapes, so the inside stays dark and only
 * the boundary is drawn.
 *
 * A loop with a uniform bound, never unrolled: GLSL inlines every call, and a
 * scene on this project went from a 4,091 ms compile to 310 ms by looping.
 */
float juliaDist(vec2 z) {
  vec2 dz = vec2(1.0, 0.0);
  float m2 = dot(z, z);
  for (int i = 0; i < ${ITER}; i++) {
    if (float(i) >= uIter || m2 > 1.0e4) break;
    dz = 2.0 * vec2(z.x * dz.x - z.y * dz.y, z.x * dz.y + z.y * dz.x);
    z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + JC;
    m2 = dot(z, z);
  }
  if (m2 <= 1.0e4) return 1.0e3;
  float m = sqrt(m2);
  return 0.5 * m * log(m) / max(length(dz), 1.0e-6);
}

/* The colour at a depth in cells, interpolated down the samples. */
vec3 depthColour(float d) {
  float x = clamp(d + 1.0, 0.0, ${(DEPTH_SAMPLES - 1).toFixed(1)});
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${DEPTH_SAMPLES}; i++) {
    c += cDepth[i] * max(0.0, 1.0 - abs(x - float(i)));
  }
  return c;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 dv = px - uCenter;
  float rpx = max(length(dv), 0.5);
  float rUnit = rpx / uUnit;
  float lr = log(rUnit);
  float ang = atan(dv.y, dv.x);
  /* One cell on screen, in device pixels: its angle times its radius. */
  float cellPx = CELL * rpx;
  float depth = -lr / CELL;

  /*
   * Light lives on the near walls. Fog takes it away down the shaft, and a
   * cell too small to draw is not drawn, so the far end is the deep dark.
   * Once the last year is open-ended the nearest walls fray into the dark too.
   */
  float fog = 0.12 + 0.88 * smoothstep(0.05, 1.15, rUnit);
  float aa = smoothstep(16.0 * uPR, 70.0 * uPR, cellPx);
  float rim = mix(2.6, 1.25, uFray);
  float fray = 1.0 - smoothstep(rim, rim + 1.1, rUnit);
  float vis = fog * aa * fray;

  vec3 col = cNight;
  if (vis <= 0.002) {
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  vec3 hue = depthColour(depth);
  float light = 0.0;
  for (int l = 0; l < ${LAYERS}; l++) {
    /* Cell coordinates: x round the shaft, y down it. One cell is CELL of
       either, which is what keeps every Julia set square and undistorted. */
    vec2 p = vec2(ang + uSpin[l], lr - uFall[l]) / CELL + uOffset[l];
    // The spiral: rows slide round by half a cell each, so the wall winds
    // down the shaft instead of standing in rings.
    p.x += ${SHEAR.toFixed(2)} * p.y;
    /* The set's long axis runs down the shaft, not round it. Lying round it,
       each row closed into a ring and the wall read as a fractal bullseye;
       standing along it, the sheared columns join into spiral strands that
       converge on the vanishing point, which is what walls in perspective do. */
    vec2 z = (fract(p).yx - 0.5) * SPAN;
    float dPx = juliaDist(z) * cellPx / SPAN;
    float w = uWide[l] * uPR;
    float core = 1.0 - smoothstep(0.35 * w, 1.15 * w, dPx);
    float glint = 0.24 * exp(-dPx / (1.4 * uPR));
    light += (core + glint) * uAmp[l];
  }
  col += hue * light * vis;

  /*
   * The safety net under the type: only this scene's own light, only right
   * under the words, never a plate. The left wall runs behind the text, so
   * here a strand dims as it passes behind a letter.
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
   * The band lengths come from the same helper the slide's own sentence is
   * built from, so the picture cannot drift out of step with the figures
   * printed beside it. `scripts/wrapped-years-check.ts` holds the arithmetic.
   */
  const hours = yearlyHours(ctx.allRows, ctx.year).map(([, hrs]) => hrs)
  const shares = yearShares(hours)
  const count = Math.max(1, shares.length)

  /*
   * Four stops over however many years there are - with four, exactly one
   * each. Cobalt alone is dark enough on night that the first year's strands
   * would barely show, so it is lifted a little toward the light.
   */
  const STOPS = [
    blend(P.cobalt, P.light, 0.38),
    display(P.pink),
    display(P.orange),
    display(P.yellow)
  ]
  /** A year's colour; a fractional year lies on the gradient between two. */
  const yearColour = (i: number): Color => {
    const x = count <= 1 ? 0 : (clampTo(0, i, count - 1) / (count - 1)) * (STOPS.length - 1)
    const a = Math.min(STOPS.length - 1, Math.floor(x))
    return tint(STOPS[a], STOPS[Math.min(STOPS.length - 1, a + 1)], x - a)
  }

  /**
   * The colour of the stretch of shaft at fall time `tf`: continuous in `tf`,
   * each year's colour exactly at the middle of its band. `yearColour` clamps,
   * so the first half-band and the open-ended last year hold their colours.
   */
  const bandColour = (tf: number): Color => {
    const { band, bandT } = fallPhase(tf, shares, TRAVERSE_MS, PERIOD_MS)
    return yearColour(band + bandT - 0.5)
  }

  const uniforms = {
    uPR: { value: 1 },
    uCenter: { value: new Vector2() },
    uUnit: { value: 1 },
    uFall: { value: new Array<number>(LAYERS).fill(0) },
    uSpin: { value: new Array<number>(LAYERS).fill(0) },
    uOffset: { value: OFFSET.map(([x, y]) => new Vector2(x, y)) },
    uAmp: { value: AMP.slice() },
    uWide: { value: WIDTH.slice() },
    uIter: { value: ITER_OPEN },
    uFray: { value: 0 },
    cDepth: { value: Array.from({ length: DEPTH_SAMPLES }, () => new Color()) },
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
   * Where the shaft points: right of the text column, so the left wall runs
   * behind the words and the open side gets the depth. The unit of radius is
   * half the window's height, so the composition is the same at every aspect.
   */
  const layout = (): void => {
    const ratio = pr()
    uniforms.uPR.value = ratio
    uniforms.uCenter.value.set(0.68 * width * ratio, 0.5 * height * ratio)
    uniforms.uUnit.value = 0.5 * height * ratio
  }
  layout()

  /** Past this the shader is linked whether the promise has said so or not. */
  const COMPILE_DEADLINE_MS = 700
  /** One cell of fall, in ms. */
  const CELL_MS = PERIOD_MS / 2

  const draw = (t: number, fall: number): void => {
    if (!ready && t < COMPILE_DEADLINE_MS) return
    ready = true
    placeRects(renderer, width, height, lineRects(), uniforms.uRects.value)

    for (let l = 0; l < LAYERS; l++) {
      const { phase } = fallPhase(fall * RATE[l], shares, TRAVERSE_MS, PERIOD_MS)
      uniforms.uFall.value[l] = (phase / PERIOD_MS) * PERIOD_U
      uniforms.uSpin.value[l] = (t / 1000) * SPIN[l]
    }
    // Sample i is i - 1 cells deep: the wall there reaches the now ring that
    // many cells of fall from now, less NOW_DEPTH.
    for (let i = 0; i < DEPTH_SAMPLES; i++) {
      uniforms.cDepth.value[i].copy(bandColour(fall + (i - 1 - NOW_DEPTH) * CELL_MS))
    }
    const open = clampTo(0, (fall + INTRO_MS) / INTRO_MS, 1)
    uniforms.uIter.value = ITER_OPEN + (ITER - ITER_OPEN) * open * open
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
