/**
 * `years`: the history as a stem cut across the grain, one growth ring a year.
 *
 * The datum and the physical fact are the same fact here, which is why this
 * shape was chosen: a tree really does lay down a wide ring in a good season
 * and a narrow one in a lean one, so nothing is illustrated by analogy. Each
 * ring's **width** is that year's hours, so the ratio the headline states -
 * this year against the first - is read straight off the picture. Width, not
 * area: the outer rings enclose far more wood only because the circumference
 * is larger, exactly as on a real stem.
 *
 * A year that fell back is drawn as it is. 2026 is narrower than 2025, and a
 * narrow ring after a broad one is the thing rings are read for.
 *
 * The anatomy is from photographs, not memory
 * (`notes/wrapped-frames/refs/tree-rings-oak-log-commons.jpg`, the weathered
 * end grain beside it, and a stained four-year Pinus section for the cell
 * structure):
 *
 * - A ring is pale earlywood thickening **gradually** into dark latewood, and
 *   then a **step**: the last dark cells of one season against the first pale
 *   cells of the next. That step is the ring boundary, and on a true ring it
 *   is sharp the whole way round - a gradual or broken boundary is what a
 *   false ring looks like.
 * - **Rays** run radially across the rings as fine pale lines, in
 *   generations: a set starts where the circumference has opened enough room
 *   for it, so new rays appear part way out and the picture is not a fan of
 *   lines all beginning at the pith. Oak's broad multiseriate rays run the
 *   whole way.
 * - Nothing is concentric. The boundaries wander on a slow field over angle
 *   and depth, the pith sits off centre, the outline is lumpy, radial checks
 *   open from the middle and faint saw arcs sweep the face.
 *
 * Wood is pigment and grain, not speckle and not dots of light: the dots rule
 * governs light, and this is a lit solid. The whole picture is one fullscreen
 * fragment shader in device pixels, so every ray is one pixel wide at the
 * renderer's own resolution.
 *
 * Ground **night**, headline **cyan**, both this builder's call. Night rather
 * than paper because `course` is already ink on paper and two paper
 * landscapes in one story is the clash to avoid - and because a stump reads as
 * a lit solid out of the dark rather than as a diagram. Cyan because the wood
 * is mixed out of paper, orange and ink, so it is the one hue in palette C
 * that cannot be mistaken for a wood tone; it carries 9.6:1 on night.
 *
 * Motion: the stem grows. Each year takes the same time and a wide ring is
 * therefore laid faster, which is the honest reading - fast in spring, slowing
 * into the dark line that closes the season - with the cambium and the bark
 * riding the growing edge. Then it turns, very slowly, and the light swings
 * with it.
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
import { ringWidths, yearlyHours } from '@shared/wrapped'
import type { SceneContext, WrappedScene } from '../scene'

/** The stem is grown over this long, and the text waits for it. */
const INTRO_MS = 3000
/** A skipped intro eases the rest of the growth in over this, rather than cutting. */
const SKIP_MS = 350
/** The clock the still frame is drawn at: grown, and a little way into the turn. */
const STILL_AT = INTRO_MS + 5000
/** The most rings the shader will draw. The history would have to run to 2038. */
const MAX_RINGS = 16

/**
 * Two colours mixed as pigment rather than as light: in the display values a
 * render target holds, which is also where a painter's intuition about mixing
 * paper into orange is right. A linear mix of the same two is far paler.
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
/** The finished wood radius, and the bark's finished thickness. */
uniform float uRw;
uniform float uBark;
uniform float uPith;
/** Each ring's width in device pixels, innermost first. */
uniform float uW[${MAX_RINGS}];
uniform int uCount;
/** How far out wood has been laid so far: uRw once it has finished growing. */
uniform float uGrow;
uniform float uSpin;
/** Rays around the rim, a whole number so the set closes on itself. */
uniform float uRayN;
uniform vec2 uLight;
uniform vec2 uSaw;
uniform vec4 uRects[3];
uniform float uCaps[3];
uniform vec3 cNight;
uniform vec3 cEarly;
uniform vec3 cBody;
uniform vec3 cLate;
uniform vec3 cHeart;
uniform vec3 cBark;
uniform vec3 cCambium;
uniform vec3 cPale;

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
float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise2(p);
    p = p * 2.07 + 11.0;
    a *= 0.5;
  }
  return v / 0.875;
}

/*
 * Noise around the disc, sampled on a circle in the noise field rather than
 * on the angle itself.
 *
 * Reading noise straight from atan's output puts a seam down the picture
 * where the angle wraps at the half turn: the first capture of this scene had
 * a step bitten out of the bark exactly there. A circle of radius f closes
 * on itself, so it cannot. It carries about TAU * f features round the stem,
 * and depth moves the sample so the field varies with how far out it is.
 */
float ringNoise(float a, float f, float depth) {
  return noise2(vec2(cos(a), sin(a)) * f + vec2(depth, depth * 0.73) + 17.0);
}
float ringFbm(float a, float f, float depth) {
  return fbm2(vec2(cos(a), sin(a)) * f + vec2(depth, depth * 0.73) + 5.0);
}

/*
 * The wood at one depth: how much of the season's first pale cells it holds
 * (x), how far into the dark line that closes the season it is (y), and which
 * ring it is in, or -1 outside the wood.
 *
 * The three parts are the ring as a photograph shows it: a bright band of
 * earlywood right after the boundary, a long mid-brown body, and a gradual
 * darkening into the latewood that closes the year. Only the boundary itself
 * is a step, and it is left as one - a boundary that fades is what a false
 * ring looks like.
 *
 * A loop, never one block per ring. GLSL has no call - the compiler inlines
 * every one - and a scene on this project went from a 4,091 ms compile to
 * 310 ms by looping alone. The ring count is a uniform, so the same program
 * draws a fourth December and a fourteenth.
 */
vec3 woodAt(float r) {
  float inR = uPith;
  vec3 out_ = vec3(0.0, 0.0, -1.0);
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    if (i >= uCount) break;
    float w = uW[i];
    if (r >= inR && r < inR + w) {
      float j = float(i);
      /* The pale band and the dark line are cells, not shares. They are about
         as wide on a lean year as on a good one, so a wide ring is a wider
         *body* of pale wood rather than a scaled-up copy of a narrow one -
         which is also why a narrow ring reads dark, and what makes the rings
         countable at a glance. They are capped as a share only so the
         narrowest year still shows some of each. */
      float pore = min(0.20 * w, uRw * (0.010 + 0.005 * hash11(j * 5.0 + 9.0)));
      float lat = min(0.22 * w, uRw * (0.022 + 0.013 * hash11(j * 7.0 + 3.0)));
      float lead = min(0.22 * w, uRw * 0.048);
      float d = inR + w - r;
      out_ = vec3(
        1.0 - smoothstep(0.0, pore, r - inR),
        smoothstep(lat + lead, lat * 0.35, d),
        j
      );
    }
    inR += w;
  }
  return out_;
}

/*
 * Rays: fine pale lines running radially across every ring.
 *
 * Each set holds its lines to about a pixel wide, so its gaps open as the
 * circumference grows and a finer set starts once there is room for it - which
 * is why rays appear part way out on a real stem rather than all radiating
 * from the pith. The last set is oak's broad multiseriate rays, which do run
 * the whole way and are what makes the end grain read as oak.
 *
 * They are quiet. In the photographs they are flecks you notice second, not
 * strokes: drawn loud they turn the whole face into a starburst, which is what
 * the first build of this scene looked like.
 */
float rayMark(float a, float r) {
  float m = 0.0;
  for (int k = 0; k < 3; k++) {
    float broad = k == 2 ? 1.0 : 0.0;
    float n = max(8.0, floor(mix(uRayN * (k == 0 ? 0.5 : 1.0), uRayN / 22.0, broad)));
    float s = (a / TAU + 0.5) * n;
    float cell = mod(floor(s), n);
    float h1 = hash11(cell + float(k) * 311.0);
    float h2 = hash11(cell * 1.7 + float(k) * 97.0 + 5.0);
    /* Where this one begins, jittered so a set does not switch on along one
       circle. */
    float start = mix(k == 0 ? uPith : uRw * 0.42, uPith, broad) * (0.8 + 0.5 * h2);
    if (r < start) continue;
    float wpx = mix(0.75, 2.4, broad) * uPR * (0.6 + 0.8 * h1);
    float arc = (fract(s) - 0.5) * (TAU * r / n);
    // Each ray fades in and out along its length: a line of even weight the
    // whole way out reads as motion blur rather than as wood.
    float along = 0.2 + 1.1 * noise2(vec2(cell * 0.37 + float(k) * 13.0, r * 0.016));
    m += exp(-arc * arc / (wpx * wpx)) * (0.3 + 0.7 * h1) * along * mix(0.85, 1.5, broad);
  }
  // Nearer the pith than the lines can be told apart, they are a wash, not rays.
  return m * smoothstep(0.03, 0.12, r / uRw);
}

/* Radial checks: a cut stump always opens two or three, widest at the pith. */
float checkMark(float a, float r) {
  float m = 0.0;
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float reach = uRw * (0.34 + 0.26 * hash11(fk + 11.0));
    if (r > reach) continue;
    float d = a - hash11(fk * 3.0 + 1.0) * TAU + 0.10 * sin(r / uRw * 5.5 + fk * 2.0);
    d = mod(d + 3.14159265, TAU) - 3.14159265;
    float wpx = (1.2 + 3.4 * (1.0 - r / reach)) * uPR;
    float arc = d * max(r, uPith);
    m = max(m, exp(-arc * arc / (wpx * wpx)) * smoothstep(reach, reach * 0.5, r));
  }
  return m;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec3 col = cNight;

  // The disc turns about its pith, so outline, rays and checks turn together.
  vec2 d0 = px - uCenter;
  float cs = cos(uSpin);
  float sn = sin(uSpin);
  vec2 q = vec2(d0.x * cs - d0.y * sn, d0.x * sn + d0.y * cs);

  float r0 = length(q);
  // The pith off centre: the outer rings carry further than the inner ones.
  vec2 qs = q - uDrift * clamp(r0 / uRw, 0.0, 1.15);
  float a = atan(qs.y, qs.x);
  /* Boundaries wander on a slow field over angle and depth, so no two of them
     share an outline. Shallow enough that depth stays monotonic. */
  float wob = 1.0
    + 0.048 * sin(a * 2.0 + 1.1)
    + 0.024 * sin(a * 3.0 - 0.7)
    + 0.085 * (ringNoise(a, 1.6, r0 / uRw * 1.3) - 0.5);
  float r = length(qs) / wob;

  float rim = uGrow;
  // The bark keeps its share of the stem while the stem grows, never its
  // final thickness on a sapling: that drew a gear rather than a bark.
  float barkT = uBark * clamp(uGrow / uRw, 0.3, 1.0);
  float outline = rim * (1.0 + 0.030 * (ringFbm(a, 1.3, 0.0) - 0.45))
    + barkT * (0.5 + 1.0 * ringFbm(a, 2.6, 0.0));
  if (r > outline + 1.5) {
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // One pixel of the depth, for the box filter over the ring boundaries.
  float fw = max(fwidth(r), 0.0001);

  if (r <= rim) {
    /* The ring, box filtered across one pixel of depth. Two samples, in a
       loop: the boundary is a step and a single sample stair-steps on it,
       while softening the step itself is what a false ring looks like. */
    float pore = 0.0;
    float late = 0.0;
    float idx = -1.0;
    for (int s = 0; s < 2; s++) {
      vec3 w = woodAt(r + (float(s) - 0.5) * 0.62 * fw);
      pore += w.x * 0.5;
      late += w.y * 0.5;
      if (s == 0) idx = w.z;
    }

    vec3 base = mix(cBody, cEarly, pore * 0.92);
    base = mix(base, cLate, late);
    // Heartwood: the middle of the face is redder and darker than the sapwood.
    float heart = 1.0 - smoothstep(0.10, 0.74, r / uRw);
    base = mix(base, mix(base, cHeart, 0.55) * 0.88, heart);

    if (idx < 0.0) {
      // The pith: soft, dark and a little ragged, never a drawn dot.
      base = mix(cLate, cHeart, 0.3) * (0.30 + 0.42 * ringFbm(a, 2.6, r * 0.09));
    }

    /* Grain: pigment drawn out along the grain, fast round the stem and slow
       through its depth, at two scales. Not speckle - the dots rule governs
       light, and this is a lit solid. */
    float grain = (ringNoise(a, 5.0, r * 0.0035) - 0.5) * 0.085
      + (ringNoise(a, 520.0, r * 0.09) - 0.5) * 0.085
      + (ringNoise(a, 330.0, r * 0.055) - 0.5) * 0.10
      + (ringNoise(a, 150.0, r * 0.030) - 0.5) * 0.075
      + (ringNoise(a, 46.0, r * 0.011) - 0.5) * 0.05;
    base *= 1.0 + grain;

    // Rays lie a little paler than the wood around them and cross every ring.
    base = mix(base, mix(base, cPale, 0.55), clamp(rayMark(a, r), 0.0, 1.0) * 0.30);

    // Saw arcs: faint, swept from a centre the blade had, not the stem's.
    base *= 0.985 + 0.06 * noise2(vec2(length(px - uSaw) * 0.026, 2.0));

    base *= 1.0 - 0.55 * checkMark(a, r);
    col = base;

    // The cambium: a bright line laid right under the bark, growing edge included.
    col = mix(col, cCambium, smoothstep(rim - 2.0 * uPR, rim - 0.3 * uPR, r) * 0.35);
  } else {
    /* Bark: dark, rough and fissured down its length - never a second ring.
       The fissures are cut as lines rather than shaded, because that is the
       one thing that tells bark from a darker fifth ring at a glance. */
    float f = ringFbm(a, 10.0, (r - rim) * 0.03);
    float fis = ringFbm(a, 26.0, (r - rim) * 0.008);
    col = cBark * (0.5 + 1.5 * f * f) * (0.5 + 0.85 * smoothstep(0.3, 0.72, fis));
  }

  // A broad sheen across the face, so it reads as a lit solid rather than a chart.
  /* One broad light across the face, so the disc reads as a lit solid rather
     than as a chart: a gradient over the whole stem, not a sheen on the rim. */
  col *= 0.70 + 0.40 * (0.5 + 0.5 * dot(qs / max(r0, 1.0), uLight)) * smoothstep(0.0, 0.45, r / uRw)
    + 0.14 * (1.0 - smoothstep(0.0, 0.45, r / uRw));
  col *= 1.0 - 0.22 * smoothstep(0.78, 1.05, r / max(outline, 1.0));

  // One pixel of edge, so the outline is not stair-stepped against the ground.
  col = mix(col, cNight, smoothstep(outline - 0.7, outline + 0.7, r));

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
    uBark: { value: 1 },
    uPith: { value: 1 },
    uW: { value: new Array<number>(MAX_RINGS).fill(0) },
    uCount: { value: count },
    uGrow: { value: 0 },
    uSpin: { value: 0 },
    uRayN: { value: 560 },
    uLight: { value: new Vector2(-0.6, 0.8) },
    uSaw: { value: new Vector2() },
    uRects: { value: TEXT_LINES.map(() => new Vector4(-1e4, -1e4, -1e4, -1e4)) },
    uCaps: {
      value: [capFor(palette.headline, 1), capFor(palette.text, 1), capFor(palette.text, 0.75)]
    },
    cNight: { value: display(palette.background) },
    /*
     * The wood, mixed as pigment out of paper, orange and ink - the three of
     * palette C that a cut face is made of. The values are read off the oak
     * log in `refs/`: a pale cream band of earlywood, a mid tan body, a dark
     * brown line closing the season, and a redder, darker heart.
     */
    cEarly: { value: blend(P.paper, P.orange, 0.26) },
    cBody: { value: tint(blend(P.paper, P.orange, 0.5), display(P.ink), 0.26) },
    cLate: { value: blend(P.orange, P.ink, 0.78) },
    cHeart: { value: blend(P.orange, P.ink, 0.52) },
    cBark: { value: blend(P.ink, P.orange, 0.24) },
    cCambium: { value: blend(P.paper, P.yellow, 0.22) },
    cPale: { value: display(P.paper) }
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
   * pith, the wood's outer radius and the bark's thickness. `draw` scales all
   * of them together for the intro's pull-back, so these are the unscaled
   * truth and the uniforms are what is on screen this frame.
   */
  let ringPx: number[] = []
  let pithPx = 1
  let woodPx = 1
  let barkPx = 1

  /*
   * Where the stem goes.
   *
   * The three lines are measured with main.css's own sizes rather than read
   * from the DOM, because the text is not rendered at all while the intro
   * runs - a placement that read `lineRects()` would jump the moment it
   * appeared. The disc's left tangent sits a margin clear of the widest line,
   * and the disc is as large as what is left allows: it runs off the right
   * edge and off the top and bottom, which is how a stump is photographed.
   */
  const layout = (): void => {
    const ratio = pr()
    uniforms.uPR.value = ratio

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
     * The stem is as big as what is left of the frame allows, and it runs off
     * the right edge and off the top and bottom: that is how a stump is
     * photographed, and it is what keeps the art on most of the screen.
     *
     * `SPREAD` is the slack the drawing takes past its nominal radius - the
     * boundaries wander by about a tenth, the pith is off centre, and the bark
     * lies outside all of it. The first build budgeted for the radius alone
     * and the bark came within a few pixels of the caption.
     */
    const SPREAD = 1.2
    const edge = left + widest + Math.max(24, 0.022 * width)
    const R = Math.min(0.58 * height, Math.max(0.3 * height, (width - edge) * 0.72))
    const cx = Math.min(edge + R * SPREAD, width - 0.1 * R)

    const outer = R * ratio
    barkPx = outer * 0.07
    woodPx = outer - barkPx
    pithPx = Math.max(2 * ratio, woodPx * 0.045)
    uniforms.uCenter.value.set(cx * ratio, 0.5 * height * ratio)
    uniforms.uSaw.value.set(-0.9 * width * ratio, 1.7 * height * ratio)
    // A whole number, so the ray set closes on itself round the stem.
    uniforms.uRayN.value = Math.round(clampTo(280, woodPx * 1.5, 1300))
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
   * How far out the wood has been laid, from the intro's progress.
   *
   * Every year takes the same time, so a year with more hours in it lays its
   * wood faster - which is the honest reading of the picture and of a tree.
   * Inside a year the growth is fast at first and slows into the dark line
   * that closes it.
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
   * the stem on screen opens at about two fifths of its settled size and
   * grows to it, rather than from nothing. It is a scale about the pith, so
   * every length is multiplied and the composition at rest is untouched.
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
    uniforms.uBark.value = barkPx * z
    uniforms.uPith.value = pithPx * z
    uniforms.uDrift.value.set(-0.055 * woodPx * z, 0.035 * woodPx * z)
    for (let i = 0; i < MAX_RINGS; i++) uniforms.uW.value[i] = (ringPx[i] ?? 0) * z
    // One turn in about four and a half minutes, and the light swings with it.
    uniforms.uSpin.value = (t / 1000) * 0.023
    const lit = -2.2 + Math.sin((t / 1000) * 0.05) * 0.25
    uniforms.uLight.value.set(Math.cos(lit), Math.sin(lit))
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
