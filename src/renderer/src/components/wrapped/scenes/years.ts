/**
 * `years`: the history as a stem cut across the grain, one growth ring a year.
 *
 * The datum and the physical fact are the same fact here, which is why this
 * shape was chosen: a tree really does lay down a wide ring in a good season
 * and a narrow one in a lean one, so nothing is illustrated by analogy. Each
 * ring's **width** is that year's hours, so the ratio the headline states -
 * this year against the first - is read straight off the picture. Width, not
 * area: the outer rings enclose far more of the face only because the
 * circumference is larger, exactly as on a real stem.
 *
 * A year that fell back is drawn as it is. 2026 is narrower than 2025, and a
 * narrow ring after a broad one is the thing rings are read for.
 *
 * **It is a drawing of a cross-section, not a picture of one.** The first
 * build of this scene researched real end grain and reproduced it, and it
 * looked like a photograph of a stump - the one photographic object in a story
 * that is otherwise strands, dots and lines on a flat ground. The user:
 * *"the tree ring looks too much like an actual tree. it should be more
 * abstract."* So the research is kept for what it was actually for, the
 * **structure**:
 *
 * - The pith sits **off centre** and the outer rings carry further than the
 *   inner ones, because a real stem is eccentric.
 * - No boundary is a circle. They wander on a slow field over angle *and*
 *   depth, so no two of them share an outline and the face is not a target.
 * - A ring boundary is **sharp**. On a true ring it is sharp the whole way
 *   round; a gradual or broken boundary is what a false ring looks like.
 * - Radial lines run outward across the rings in **generations**: a set starts
 *   where the circumference has opened enough room for it, so new lines appear
 *   part way out rather than every line beginning at the pith.
 *
 * and the **surface** - earlywood-to-latewood gradients, heartwood, bark,
 * fissures, saw arcs, photographic grain - is gone rather than turned down.
 * What is left is the story's own graphic language: a boundary is a fine drawn
 * line, the wood between them is implied by dense radial strands, and both are
 * flat palette-C colour on night. The same vocabulary as `first`'s firework
 * trails and `week`'s waveforms.
 *
 * Colour carries the year, flatly: the rings step cobalt - pink - yellow from
 * the pith outward, so they are countable at a glance and the step falls
 * exactly on a drawn boundary. Nothing is wood-coloured. Ground **night** and
 * headline **cyan** are unchanged - cyan because it is the one palette hue the
 * drawing itself does not use, and night because `course` is already ink on
 * paper and two paper landscapes in one story is the clash to avoid.
 *
 * Motion: the stem grows. Each year takes the same time and a wide ring is
 * therefore laid faster, which is the honest reading - fast in spring, slowing
 * into the line that closes the season - with the drawing edge riding the
 * growing rim. Then it turns, very slowly.
 *
 * Text: the disc is placed from the measured width of the slide's own three
 * lines, so the art never reaches them. The luminance cap under each line is a
 * safety net for a window shape the placement did not expect, and on the sizes
 * this was built at it does nothing.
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
import { yearShares as ringWidths } from '@shared/wrappedScenes/years'
import type { SceneContext, WrappedScene } from '../scene'

/** The stem is grown over this long, and the text waits for it. */
const INTRO_MS = 3000
/** A skipped intro eases the rest of the growth in over this, rather than cutting. */
const SKIP_MS = 350
/** The clock the still frame is drawn at: grown, and a little way into the turn. */
const STILL_AT = INTRO_MS + 5000
/** The most rings the shader will draw. The history would have to run to 2038. */
const MAX_RINGS = 16
/** How close two strands are allowed to run at the rim, in device pixels. */
const STRAND_GAP_PX = 6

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
/** The pith, in device pixels. */
uniform vec2 uCenter;
/** How far the outer rings sit off the pith: a real stem is eccentric. */
uniform vec2 uDrift;
/** The finished outer radius, and the pith's own. */
uniform float uRw;
uniform float uPith;
/** Each ring's width in device pixels, innermost first. */
uniform float uW[${MAX_RINGS}];
uniform int uCount;
/** How far out the drawing has got: uRw once it has finished growing. */
uniform float uGrow;
uniform float uSpin;
/** The arc two strands of one generation keep between them, in device pixels. */
uniform float uGap;
uniform vec4 uRects[3];
uniform float uCaps[3];
uniform vec3 cNight;
uniform vec3 cIn;
uniform vec3 cMid;
uniform vec3 cOut;
uniform vec3 cLine;

const float TAU = 6.2831853;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

/*
 * Noise around the disc, sampled on a circle in the noise field rather than on
 * the angle itself.
 *
 * Reading noise straight from atan's output puts a seam down the picture where
 * the angle wraps at the half turn: the first capture of this scene had a step
 * bitten out of the outline exactly there. A circle of radius f closes on
 * itself, so it cannot. Depth moves the sample, so the field varies with how
 * far out it is and no two boundaries share an outline.
 */
float ringNoise(float a, float f, float depth) {
  return noise2(vec2(cos(a), sin(a)) * f + vec2(depth, depth * 0.73) + 17.0);
}

/*
 * Which ring a depth falls in, or -1 inside the pith and past the rim.
 *
 * A loop, never one block per ring. GLSL has no call - the compiler inlines
 * every one - and a scene on this project went from a 4,091 ms compile to
 * 310 ms by looping alone. The ring count is a uniform, so the same program
 * draws a fourth December and a fourteenth.
 */
float ringAt(float r) {
  float inR = uPith;
  float idx = -1.0;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    if (i >= uCount) break;
    float w = uW[i];
    if (r >= inR && r < inR + w) idx = float(i);
    inR += w;
  }
  return idx;
}

/* The year's own colour, flat across its whole ring: cobalt out to yellow. */
vec3 hueOf(float idx) {
  float t = clamp(idx / max(float(uCount - 1), 1.0), 0.0, 1.0);
  return mix(mix(cIn, cMid, clamp(t * 2.0, 0.0, 1.0)), cOut, clamp(t * 2.0 - 1.0, 0.0, 1.0));
}

/*
 * The boundaries, as explicit drawn lines.
 *
 * This is the whole difference between a drawing and a photograph of end
 * grain: a boundary is a stroke, not the edge between two tones. It is also
 * what makes the picture exactly as measurable as the number printed beside
 * it - the outermost edge is a line at a known radius rather than a bark
 * fissure that measured 6% under its uniform.
 *
 * The line at uGrow is the drawing edge during the intro and the outermost
 * boundary once it has stopped, so the two are the same stroke and the growth
 * never shows a seam.
 */
float boundaries(float r, float lw) {
  float d = (r - uPith) / lw;
  float m = exp(-d * d);
  d = (r - uGrow) / lw;
  m = max(m, exp(-d * d));
  float inR = uPith;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    if (i >= uCount) break;
    inR += uW[i];
    d = (r - inR) / lw;
    m = max(m, exp(-d * d));
  }
  return m;
}

/*
 * The wood between the boundaries, implied rather than textured: fine strands
 * running radially outward from the pith.
 *
 * They come in generations that each double the count, and a generation starts
 * where the circumference has opened uGap between its own lines - which is
 * the real structure (rays appear part way out on a stem rather than fanning
 * from the pith) used as the drawing's own mechanism: it keeps the strands
 * about as far apart at the rim as near the middle, so the face is neither a
 * starburst at the pith nor a solid wash at the edge. Each strand breaks up
 * along its length; one of even weight the whole way reads as motion blur.
 */
float strands(float a, float r) {
  float m = 0.0;
  /* The first generation is as close together at the pith as the last is at
     the rim, so the innermost year - the narrowest ring, and the one the
     headline is a ratio against - is drawn rather than lost in a fade. */
  float n = max(12.0, floor(TAU * uPith / uGap));
  float st = uPith;
  for (int k = 0; k < 5; k++) {
    float s = (a / TAU + 0.5) * n;
    float cell = floor(s);
    float h1 = hash11(cell + float(k) * 311.0);
    float h2 = hash11(cell * 1.7 + float(k) * 97.0 + 5.0);
    // Jittered, so a generation does not switch on along one clean circle.
    if (r >= max(uPith, st * (0.70 + 0.60 * h2))) {
      float wpx = uPR * (0.55 + 0.55 * h1);
      float arc = (fract(s) - 0.5) * (TAU * r / n);
      float along = 0.34 + 0.86 * noise2(vec2(cell * 0.37 + float(k) * 13.0, r / uRw * 14.0));
      m += exp(-arc * arc / (wpx * wpx)) * (0.40 + 0.60 * h1) * along;
    }
    n *= 2.0;
    st *= 2.0;
  }
  return m * smoothstep(uPith * 0.95, uPith * 1.35, r);
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec3 col = cNight;

  // The disc turns about its pith, so outline and strands turn together.
  vec2 d0 = px - uCenter;
  float cs = cos(uSpin);
  float sn = sin(uSpin);
  vec2 q = vec2(d0.x * cs - d0.y * sn, d0.x * sn + d0.y * cs);

  float r0 = length(q);
  // The pith off centre: the outer rings carry further than the inner ones.
  vec2 qs = q - uDrift * clamp(r0 / uRw, 0.0, 1.15);
  float a = atan(qs.y, qs.x);
  /* Boundaries wander on a slow field, so the disc is not a target. The two
     sines vary with angle alone, which is a uniform scale along any one ray
     and so cannot change a ratio of widths; only the noise term varies with
     depth, and it is deliberately shallow - at 0.07 over a depth factor of
     0.9 two neighbouring boundaries could wander far enough apart to invert
     the down year, and 2 rays in 14 measured off a capture did. */
  float wob = 1.0
    + 0.044 * sin(a * 2.0 + 1.1)
    + 0.024 * sin(a * 3.0 - 0.7)
    + 0.055 * (ringNoise(a, 1.6, r0 / uRw * 0.4) - 0.5);
  float r = length(qs) / wob;

  float lw = max(1.15 * uPR, 0.8 * max(fwidth(r), 0.0001));
  if (r > uGrow + 4.0 * lw) {
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  vec3 hue = hueOf(max(ringAt(r), 0.0));
  // Inside the rim only: strands are the wood, and there is none past the edge.
  float inside = 1.0 - smoothstep(uGrow - 0.6 * uPR, uGrow + 0.6 * uPR, r);
  // The pith is a dot, not a hole: a dark disc inside a drawn circle reads as
  // a pupil, and the first second of the intro is nothing but those two.
  float core = 1.0 - smoothstep(uPith * 0.45, uPith * 0.92, r);

  col += hue * strands(a, r) * 0.62 * inside;
  col += (cLine * 0.80 + hue * 0.45) * boundaries(r, lw);
  col += hueOf(0.0) * core * 0.85;

  /*
   * The safety net under the type. The disc is placed clear of the measured
   * lines, so this is a no-op at every size it was built at; it exists for a
   * window shape the placement did not expect. Only this scene's own light is
   * dimmed, and only right under the words - never a plate.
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
  const { renderer, palette, slide } = ctx
  const P = palette.hues
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)
  const pr = (): number => renderer.getPixelRatio()

  /*
   * The ring widths come from the same helper the slide's own sentence is
   * built from, so the picture cannot drift out of step with the figures
   * printed beside it. `scripts/wrapped-check.ts` holds them to each other.
   */
  const hours = yearlyHours(ctx.allRows, ctx.year).map(([, hrs]) => hrs)
  const shares = ringWidths(hours).slice(0, MAX_RINGS)
  const count = Math.max(1, shares.length)

  const uniforms = {
    uPR: { value: 1 },
    uCenter: { value: new Vector2() },
    uDrift: { value: new Vector2() },
    uRw: { value: 1 },
    uPith: { value: 1 },
    uW: { value: new Array<number>(MAX_RINGS).fill(0) },
    uCount: { value: count },
    uGrow: { value: 0 },
    uSpin: { value: 0 },
    uGap: { value: STRAND_GAP_PX },
    uRects: { value: TEXT_LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4)) },
    uCaps: {
      value: [capFor(palette.headline, 1), capFor(palette.text, 1), capFor(palette.text, 0.75)]
    },
    cNight: { value: display(palette.background) },
    /*
     * The years step through palette C rather than through a wood tone. Cobalt
     * alone is dark enough on night that the innermost and narrowest ring
     * would barely show, so it is lifted a little toward the light before the
     * ramp starts; the step from one ring to the next still lands exactly on a
     * drawn boundary.
     */
    cIn: { value: blend(P.cobalt, P.light, 0.4) },
    cMid: { value: display(P.pink) },
    cOut: { value: display(P.yellow) },
    cLine: { value: display(P.light) }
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
   * The stem at rest, in device pixels: the ring widths innermost first, the
   * pith and the outer radius. `draw` scales all of them together for the
   * intro's pull-back, so these are the unscaled truth and the uniforms are
   * what is on screen this frame.
   *
   * `pithPx + sum(ringPx) === woodPx` exactly, which is what makes the
   * outermost drawn boundary land on the radius the uniforms say it does.
   */
  let ringPx: number[] = []
  let pithPx = 1
  let woodPx = 1

  /*
   * Where the stem goes.
   *
   * The three lines are measured with main.css's own sizes rather than read
   * from the DOM, because the text is not rendered at all while the intro
   * runs - a placement that read `lineRects()` would jump the moment it
   * appeared. The disc's left tangent sits a margin clear of the widest line,
   * and the disc is as large as what is left allows: it runs off the right
   * edge and off the top and bottom, which is how a cross-section is drawn.
   */
  const layout = (): void => {
    const ratio = pr()
    uniforms.uPR.value = ratio
    uniforms.uGap.value = STRAND_GAP_PX * ratio

    const g = document.createElement('canvas').getContext('2d')
    const left = clampTo(28, 0.06 * width, 120)
    const lines: Array<[string, number, number, number]> = [
      [slide.headline, 900, clampTo(56, 0.105 * width, 184), -0.045],
      [slide.caption, 600, clampTo(19, 0.023 * width, 40), -0.015],
      [slide.detail ?? '', 500, clampTo(13, 0.011 * width, 18), 0]
    ]
    let widest = 0
    for (const [text, weight, size, track] of lines) {
      let w = 0.56 * size * text.length
      if (g !== null) {
        g.font = `${weight} ${size}px Archivo`
        g.letterSpacing = `${track * size}px`
        w = g.measureText(text).width
      }
      widest = Math.max(widest, w)
    }
    /*
     * `SPREAD` is the slack the drawing takes past its nominal radius: the
     * boundaries wander by about a tenth and the pith sits off centre. The
     * first build budgeted for the radius alone and the outline came within a
     * few pixels of the caption.
     */
    const SPREAD = 1.16
    const edge = left + widest + Math.max(24, 0.022 * width)
    const R = Math.min(0.58 * height, Math.max(0.3 * height, (width - edge) * 0.72))
    const cx = Math.min(edge + R * SPREAD, width - 0.1 * R)

    woodPx = R * ratio
    pithPx = Math.max(2 * ratio, woodPx * 0.05)
    uniforms.uCenter.value.set(cx * ratio, 0.5 * height * ratio)
    ringPx = shares.map((s) => s * (woodPx - pithPx))
  }
  layout()

  let alive = true
  document.fonts
    ?.load('900 18px Archivo')
    .then(() => {
      if (alive) layout()
    })
    .catch(() => {})

  /**
   * How far out the drawing has got, from the intro's progress.
   *
   * Every year takes the same time, so a year with more hours in it lays its
   * wood faster - which is the honest reading of the picture and of a tree.
   * Inside a year the growth is fast at first and slows into the line that
   * closes it.
   */
  const growAt = (p: number): number => {
    const q = Math.min(1, Math.max(0, p))
    if (q <= 0.08) return pithPx * (q / 0.08)
    const x = ((q - 0.08) / 0.92) * ringPx.length
    const i = Math.min(ringPx.length - 1, Math.floor(x))
    const tau = Math.min(1, x - i)
    let r = pithPx
    for (let k = 0; k < i; k++) r += ringPx[k]
    return r + (1 - Math.pow(1 - tau, 1.8)) * (ringPx[i] ?? 0)
  }

  /** Past this the shader is linked whether the promise has said so or not. */
  const COMPILE_DEADLINE_MS = 700

  /**
   * The pull-back.
   *
   * A stem a tenth of its final size would be a speck in the corner for the
   * first second, which is the empty-band failure this project has a rule
   * about. So the camera starts in close and withdraws as the wood is laid:
   * the stem on screen opens at about two fifths of its settled size and grows
   * to it, rather than from nothing. It is a scale about the pith, so every
   * length is multiplied and the composition at rest is untouched.
   */
  const zoomAt = (grown: number): number =>
    clampTo(1, (0.46 + 0.54 * (grown / woodPx)) / Math.max(grown / woodPx, 0.001), 4)

  const draw = (t: number, grow: number): void => {
    if (!ready && t < COMPILE_DEADLINE_MS) return
    ready = true
    placeRects(renderer, width, height, lineRects(), uniforms.uRects.value)
    const grown = growAt(grow / INTRO_MS)
    const z = zoomAt(grown)
    uniforms.uGrow.value = grown * z
    uniforms.uRw.value = woodPx * z
    uniforms.uPith.value = pithPx * z
    uniforms.uDrift.value.set(-0.045 * woodPx * z, 0.03 * woodPx * z)
    for (let i = 0; i < MAX_RINGS; i++) uniforms.uW.value[i] = (ringPx[i] ?? 0) * z
    // One turn in about four and a half minutes.
    uniforms.uSpin.value = (t / 1000) * 0.023
    renderer.render(scene, camera)
  }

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
      draw(t, t + skipGap * k * k * (3 - 2 * k))
    },
    still(): void {
      draw(STILL_AT, STILL_AT)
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
      alive = false
      geometry.dispose()
      material.dispose()
    }
  }
}
