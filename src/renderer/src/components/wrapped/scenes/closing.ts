/**
 * `closing`: an aurora over a ridge, as photographed
 * (`notes/wrapped-frames/refs/aurora-abisko.jpg`). The story ends at rest.
 *
 * One great curtain of light hangs behind a dark mountain that rises from the
 * lower left, carries the type on its flank and falls away to the right. The
 * curtain is drawn as rays, never a wash: thin vertical strands, each with its
 * own length and brightness, cyan where they rise from behind the crest and
 * fading up through cobalt into pink fringes. Its hem hangs below the crest,
 * so the rays disappear behind the mountain rather than ending in open sky; a
 * fainter curtain rides behind it. Stars show through, and a lake in the lower
 * right takes the colour back in fine horizontal strands on a smooth swell.
 *
 * The whole picture is one fullscreen fragment shader in device pixels, so
 * every ray and star is crisp at the renderer's resolution. The lake is the
 * same aurora function evaluated at the mirrored point, so it cannot disagree
 * with the sky.
 *
 * Text: the slide's three lines are measured with main.css's sizes, and the
 * scene's own light (aurora and stars) is dimmed in a tight soft margin round
 * each line. Nothing is drawn behind them.
 *
 * Motion: the curtains light from the hem upward over the intro; then the
 * folds drift sideways slowly and the rays shimmer, each on its own clock.
 */
import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4
} from 'three'
import { rng, warmUp } from '../sceneKitA'
import type { SceneContext, WrappedScene } from '../scene'
import { signIntroMs } from '@shared/wrappedScenes/neon'
import { createSign, SIGN_RISE, SIGN_DROP } from './neon/sign'

const INTRO_MS = 3000
const STILL_AT = INTRO_MS + 4000

/** A palette hex as the display value a target must hold (the finish copies without encoding). */
const rgb = (hex: string): Vector3 =>
  new Vector3(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255
  )

const VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uRatio;
uniform vec2 uSize;
uniform float uT;
// The intro, all three from one clock: how far the writing edge has swept
// across the frame, how magnified the sampling still is, and how much of the
// margin round the type is dimmed (nothing while the text is not there yet).
uniform float uDraw;
uniform float uZoom;
uniform float uDim;
uniform float uHorizon;
uniform vec3 uPeak;
uniform vec4 uLine[3];
uniform float uSoft;
uniform vec3 uSeed;
uniform vec3 uNight;
uniform vec3 uLight;
uniform vec3 uCyan;
uniform vec3 uCobalt;
uniform vec3 uPink;
// The neon sign's pink spill on the hill: centre and radius (CSS px), and the share of letters lit.
uniform vec3 uSpill;
uniform float uSpillN;

// How grown and how bright the curtain is under this pixel, written once in
// main from the sweep. Globals rather than two more arguments through curtain:
// the sweep is a property of the screen, not of the point being sampled.
float gGrow;
float gInk;
/*
 * How the ray widths are divided while the camera is in close.
 *
 * Magnifying the picture alone magnifies its strands with it, and a strand
 * tens of pixels wide is a band of satin, not a strand. Real curtains have
 * striation at every scale, so the widths are divided as the camera closes in
 * and the frame keeps roughly the number of strands it has at rest. It is a
 * power below one, so the finest structure still coarsens a little as you
 * approach, and it is exactly 1 at rest - the finished picture is untouched.
 */
float gFine;

float hash(vec2 q) {
  return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453);
}
// A hash of an integer in exact float arithmetic (every step stays under 2^24).
// The usual fract(sin(x) * 43758) is not safe for noise: the GPU compiler may
// rewrite sin((i + 1) * k) as sin(i * k + k), and the multiplier turns that
// rounding into a different value, so neighbouring cells disagree and the
// noise breaks into hard vertical seams.
float perm(float x) {
  return mod((x * 34.0 + 1.0) * x, 289.0);
}
float ihash(float i) {
  return perm(perm(mod(i, 289.0)) + mod(floor(i / 289.0), 289.0)) / 289.0;
}
// Loops, not repeated calls: see the note on aurora() below.
float vnoise(float x) {
  float i = floor(x);
  float u = fract(x);
  u = u * u * (3.0 - 2.0 * u);
  float s = 0.0;
  for (int k = 0; k < 2; k++) s += ihash(i + float(k)) * (k == 0 ? 1.0 - u : u);
  return s;
}
float fbm(float x) {
  float s = 0.0;
  for (int k = 0; k < 3; k++) {
    float w = k == 0 ? 0.5 : (k == 1 ? 0.3 : 0.2);
    float m = k == 0 ? 1.0 : (k == 1 ? 2.03 : 4.11);
    float o = k == 0 ? 0.0 : (k == 1 ? 7.1 : 3.3);
    s += w * vnoise(x * m + o);
  }
  return s;
}
float cover(float sd) {
  return clamp(sd * uRatio + 0.5, 0.0, 1.0);
}

// Rays of one width: strands w CSS px apart, each with its own brightness,
// flickering on its own clock. Returns brightness (x) and the strand's length factor (y).
vec2 rays(float x, float w, float salt, float rate) {
  float s = x / w;
  float i = floor(s);
  float f = fract(s);
  float tt = uT * rate + ihash(i + salt) * 7.0;
  float k = fract(tt);
  float n = floor(tt);
  float b = mix(ihash(i * 7.0 + n + salt), ihash(i * 7.0 + n + 1.0 + salt), k * k * (3.0 - 2.0 * k));
  // Each strand is a thin core in its cell, not a filled stripe.
  float off = 0.25 + 0.5 * ihash(i + salt + 501.0);
  float prof = exp(-pow((f - off) * 3.6, 2.0));
  return vec2(pow(b, 1.6) * prof, 0.45 + 0.75 * ihash(i + salt + 907.0));
}

// One curtain. hemBase: the hem's height in px before its folds; len: the rays' length (fraction of H); pink: how far the top turns pink.
vec3 curtain(vec2 p, float hemBase, float len, float gain, float pink, float salt) {
  float u = p.x / uSize.x;
  float H = uSize.y;
  float drift = uT * 0.035;
  float hem = hemBase;
  hem += H * 0.035 * sin(u * 6.3 + salt + drift * 3.0);
  hem += H * 0.018 * sin(u * 15.0 - salt * 2.0 - drift * 5.0);
  hem += H * 0.03 * (fbm(u * 5.0 + salt) - 0.5);
  float d = hem - p.y;
  float L = H * len;
  if (d < -12.0 || d > L * 1.4) return vec3(0.0);
  // Rays lean a touch and slide with the fold, so the curtain ripples sideways.
  float rx = p.x + d * 0.08 * sin(u * 3.0 + salt) + H * 0.02 * sin(u * 9.0 + drift * 4.0 + salt);
  vec2 fine = vec2(0.0);
  vec2 mid = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 one = rays(rx, (k == 0 ? 3.2 : 11.0) / gFine, salt + (k == 0 ? 0.0 : 1319.0), k == 0 ? 0.9 : 0.45);
    if (k == 0) fine = one; else mid = one;
  }
  float broad = 0.25 + 0.75 * smoothstep(0.25, 0.75, fbm(rx * gFine / 110.0 + salt * 3.0 + drift * 6.0));
  broad *= broad;
  float v = d / (L * mid.y * (0.7 + 0.3 * fine.y) * gGrow + 1.0);
  // Sharp lower edge, a hot hem, then a long fade up the ray.
  // A faint scatter of light just under the hem, then nothing.
  float lower = d >= 0.0 ? 1.0 : exp(d / 7.0) * 0.6;
  float body = exp(-v * 2.0) * (1.0 - smoothstep(0.75, 1.0, v));
  float fringe = exp(-pow((v - 0.72) * 4.0, 2.0)) * 0.3 * pink;
  float strand = (0.55 * fine.x + 0.45 * mid.x * 1.3 + 0.08);
  float I = gain * broad * strand * lower * gInk;
  vec3 c = mix(uCyan, uCobalt, smoothstep(0.12, 0.6, v));
  c = mix(c, uPink, smoothstep(0.45, 0.95, v) * pink);
  vec3 col = c * I * body + uPink * I * fringe;
  // The hem burns nearly white where the ray meets it.
  // Folds catch more light: brighter knots travel along the hem.
  float knot = 0.6 + 0.9 * smoothstep(0.45, 0.85, vnoise(u * 22.0 + salt - drift * 8.0));
  col += mix(uCyan, uLight, 0.5) * I * knot * (exp(-abs(d) / 4.0) * 1.6 + exp(-max(d, 0.0) / 22.0) * 0.8);
  return col;
}

// The mountain's crest, smooth: it rises from the lower left to a shoulder just
// past the type (uPeak: x as a fraction of W, y in px, start height in px),
// then falls away to the right. The curtains hang from it, so they share its shape.
float crestSmooth(float x) {
  float u = x / uSize.x;
  float H = uSize.y;
  float y = mix(uPeak.z, uPeak.y, smoothstep(-0.1, uPeak.x, u));
  float fall = smoothstep(uPeak.x, 1.1, u);
  y += (0.72 * H - uPeak.y) * fall * (0.7 + 0.3 * fall);
  y += H * 0.04 * (fbm(u * 3.5 + 11.0) - 0.5) + H * 0.012 * (vnoise(u * 19.0 + 3.0) - 0.5);
  return y;
}

// The crest as drawn (x) and the smooth line it is cut from (y), returned
// together because a second call to crestSmooth would be a second inlined copy.
vec2 crestY(float x) {
  float teeth = pow(ihash(floor(x / 2.5)), 4.0) * smoothstep(0.4, 0.75, vnoise(x / 35.0));
  float c = crestSmooth(x);
  return vec2(c - 1.5 - 5.0 * teeth - 2.0 * vnoise(x / 9.0), c);
}

vec3 stars(vec2 p) {
  vec3 col = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float cs = layer == 0 ? 15.0 : 7.0;
    vec2 cell = floor(p / cs);
    float h = hash(cell + float(layer) * 31.0);
    if (h > (layer == 0 ? 0.45 : 0.3)) continue;
    vec2 at = (cell + 0.2 + 0.6 * vec2(hash(cell + 3.7), hash(cell + 9.1))) * cs;
    float b = pow(hash(cell + 5.3), 5.0);
    float r = (layer == 0 ? 0.6 + 1.3 * b : 0.45);
    float tw = 0.8 + 0.2 * sin(uT * (1.0 + 2.0 * h) + h * 40.0);
    float a = cover(r - length(p - at)) * (layer == 0 ? 0.3 + 0.7 * b : 0.18) * tw;
    col += mix(uLight, mix(uCyan, uLight, 0.6), hash(cell + 1.1)) * a;
  }
  return col;
}

// The aurora at p, unoccluded. Both curtains' hems hang below the crest, so
// their rays rise from behind the mountain rather than ending in open sky.
//
// The two curtains are a loop, not two calls, and so is every other repeated
// call in this shader. GLSL has no call: the compiler inlines every one, and
// the slide's first frame waits on that compile. Written out, the five calls
// to this function became ten copies of the curtain and the ANGLE/D3D compile
// took **4.1 seconds** - a dead page that ate the whole transition in and the
// whole intro. Measured again after: see the scene's commit.
vec3 aurora(vec2 p, float c) {
  float H = uSize.y;
  vec3 col = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float n = float(i);
    col += curtain(
      p,
      c + mix(0.1, 0.03, n) * H,
      mix(0.45, 0.62, n),
      mix(1.0, 2.4, n),
      mix(0.6, 1.0, n),
      mix(uSeed.y, uSeed.x, n)
    );
  }
  return col;
}

float boxDist(vec2 p, vec4 r) {
  vec2 d = max(r.xy - p, p - r.zw);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRatio;
  float H = uSize.y;
  float W = uSize.x;

  /*
   * The intro opens among the rays and flies back out.
   *
   * The flight is a change of sampling, not of geometry: the picture is read
   * about a point in the curtain, magnified by uZoom, so at uZoom = 1 this is
   * the identity and the finished frame is exactly what it always was. The
   * focus sits above the crest's shoulder, so at full magnification the frame
   * holds nothing but strands - a few dozen of them, each tens of pixels wide.
   *
   * The stars are read at the screen point, not the magnified one. They are
   * infinitely far away: they do not grow as the camera pulls back, and
   * holding them still is the parallax that makes the flight read as one.
   */
  vec2 focus = vec2(0.35 * W, uPeak.y - 0.12 * H);
  vec2 p = focus + (screen - focus) / uZoom;
  gFine = pow(uZoom, 0.62);

  /*
   * The curtain is written in rather than faded up: an edge sweeps across the
   * frame and each region lights from the hem upward as it passes, with the
   * edge itself burning brighter than what it leaves behind.
   */
  float edge = uDraw * 1.34 - 0.17;
  float ahead = edge - screen.x / W;
  float drawn = clamp(ahead / 0.17, 0.0, 1.0);
  gGrow = drawn;
  gInk = drawn * (1.0 + 2.2 * exp(-pow((ahead - 0.085) / 0.07, 2.0)));

  vec2 crest = crestY(p.x);
  // Sky above the crest, with a soft two-pixel edge; the mountain below is unlit.
  // Just under the crest, snow catches a little of the same light.
  float under = p.y - crest.x;
  float open = 1.0 - smoothstep(-1.0, 2.0, under);
  float rim = under > 0.0 && under < 10.0 ? 0.22 * exp(-under / 2.5) : 0.0;

  // The lake, in the lower right past the mountain's foot: the aurora mirrored,
  // drawn out sideways into fine strands and moved by a smooth swell.
  float dy = p.y - uHorizon;
  float shore = uSize.x * (0.86 - 1.2 * dy / H);
  float lake = dy > 0.0
    ? smoothstep(0.0, 60.0, p.x - shore) * smoothstep(0.0, 0.035 * H, dy)
    : 0.0;
  float swell = sin(dy * 0.11 + uT * 0.6) * (1.5 + dy * 0.05) + (vnoise(dy * 0.045 - uT * 0.25) - 0.5) * 8.0;
  float spread = 10.0 + dy * 0.25;

  /*
   * Every pixel needs the aurora at one point - its own in the sky, or the
   * point on the crest whose light the snow catches - or at three points
   * across the lake's mirror. Sky and lake are exclusive, so the samples are
   * read in one loop that breaks after the first when there is only one. The
   * loop is the point: a second written-out call to aurora() is a second whole
   * copy of the curtain in the compiled program, and that compile is what the
   * slide's first frame waits on.
   */
  bool wet = lake > 0.0;
  bool sky = open > 0.0;
  vec2 base = wet
    ? vec2(p.x + swell, uHorizon - 0.14 * H - dy * 2.2)
    : (sky ? p : vec2(p.x, crest.y - 2.0));
  float across = wet ? spread : 0.0;
  float one = wet ? 0.0 : (sky ? open : rim);
  vec3 acc = vec3(0.0);
  if (wet || sky || rim > 0.0) {
    for (int i = 0; i < 3; i++) {
      if (!wet && i > 0) break;
      vec2 q = base + vec2((float(i) - 1.0) * across, 0.0);
      acc += aurora(q, crestSmooth(q.x)) * (wet ? (i == 1 ? 0.4 : 0.3) : one);
    }
  }
  vec3 light = acc;
  if (sky) light += stars(screen) * open;
  if (wet) {
    float st = vnoise(dy * 0.55 + 2.5 * vnoise(p.x / 180.0 + uT * 0.08) + uT * 0.3);
    light *= (0.25 + 0.75 * smoothstep(0.3, 0.85, st)) * lake * 1.3 * exp(-dy / (0.3 * H));
  }

  // Dim only the scene's own light, in a tight soft margin round each line of type.
  float m = 1.0;
  for (int i = 0; i < 3; i++) m = min(m, smoothstep(0.0, uSoft, boxDist(screen, uLine[i])));
  float quiet = mix(mix(1.0, 0.03, uDim), 1.0, m);
  light *= quiet;

  // Additive light, rolled off so dense rays saturate rather than clip.
  vec3 col = uNight + (1.0 - exp(-light * 1.25));
  float spill = max(0.0, 1.0 - length(screen - uSpill.xy) / uSpill.z);
  col += uPink * (quiet * 0.12 * uSpillN * spill * spill);
  // Film grain: a fixed speckle per device pixel.
  col += (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.012;
  gl_FragColor = vec4(col, 1.0);
}
`

const clampPx = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const smoothRange = (a: number, b: number, x: number): number => {
  const t = clampPx(0, (x - a) / (b - a), 1)
  return t * t * (3 - 2 * t)
}

export default function closing(ctx: SceneContext): WrappedScene {
  const { renderer, palette, slide } = ctx
  const P = palette.hues
  const r = rng(1402)
  const seed = (): number => Math.floor(r() * 4000)
  let width = Math.max(1, ctx.width)
  let height = Math.max(1, ctx.height)

  const uniforms = {
    uRes: { value: new Vector2(1, 1) },
    uRatio: { value: 1 },
    uSize: { value: new Vector2(width, height) },
    uT: { value: 0 },
    uDraw: { value: 0 },
    uZoom: { value: 1 },
    uDim: { value: 1 },
    uHorizon: { value: 0 },
    uPeak: { value: new Vector3() },
    uLine: { value: [new Vector4(), new Vector4(), new Vector4()] },
    uSoft: { value: 18 },
    // Whole numbers: the shader's hash is exact only on integers.
    uSeed: { value: new Vector3(seed(), seed(), seed()) },
    uNight: { value: rgb(palette.background) },
    uLight: { value: rgb(P.light) },
    uCyan: { value: rgb(P.cyan) },
    uCobalt: { value: rgb(P.cobalt) },
    uPink: { value: rgb(P.pink) },
    uSpill: { value: new Vector3(0, 0, 1) },
    uSpillN: { value: 0 }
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
  scene.add(new Mesh(geometry, material))
  // The total, as a neon sign on the hill; the DOM headline is transparent (`wrapped__headline--sign`).
  const sign = createSign(slide.headline)
  scene.add(sign.mesh)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  /*
   * The shader is linked off the main thread before anything is drawn with it.
   *
   * GLSL has no call, so every call site is a copy, and this picture asks for
   * the aurora at up to three points: written out, the compile measured
   * **4,091 ms** inside the slide's first `render`, with timers and animation
   * frames dead for all of it. The transition in got two frames - one at
   * progress 0 and one at 1 - which is the user's *"the transition to the
   * aurora isn't working"*, and the intro had run out before a frame of it was
   * ever shown. The loops through this shader cut that to ~300 ms; this moves
   * the rest off the main thread, where it costs nobody anything.
   *
   * Until it resolves the scene draws nothing, which the host has already
   * cleared to the slide's own ground - and which the transition's burnout is
   * over the top of anyway. The deadline is the guarantee: if the promise
   * never settles (no parallel-compile extension, a context loss), the scene
   * draws on the old terms rather than not at all.
   */
  let ready = false
  const done = (): void => {
    ready = true
  }
  warmUp(renderer, [[scene, camera]]).then(done, done)

  /*
   * The three lines' boxes, from main.css: `.wrapped__advance` centres the
   * slide between the progress bars (17px) and the footer, with padding
   * clamp(28px, 6vw, 120px) on the left; the headline's line box is 0.88 of
   * its size, the caption's 1.15 after a 10px margin, the detail's ~1.25
   * after 18px.
   */
  const layout = (): void => {
    const ratio = renderer.getPixelRatio()
    const buf = renderer.getDrawingBufferSize(new Vector2())
    uniforms.uRes.value.copy(buf)
    uniforms.uRatio.value = ratio
    uniforms.uSize.value.set(width, height)
    uniforms.uHorizon.value = 0.84 * height
    uniforms.uSoft.value = Math.max(12, 0.014 * width)

    const lines: [string, number, number, number, number, number][] = [
      [slide.headline, 900, clampPx(56, 0.105 * width, 184), -0.045, 0.88, 0],
      [slide.caption, 600, clampPx(19, 0.023 * width, 40), -0.015, 1.15, 10],
      [slide.detail ?? '', 500, clampPx(13, 0.011 * width, 18), 0, 1.25, 18]
    ]
    const g = document.createElement('canvas').getContext('2d')
    const left = clampPx(28, 0.06 * width, 120)
    const foot = 37 + clampPx(16, 0.03 * height, 32)
    const block = lines.reduce((s, l) => s + l[5] + l[2] * l[4], 0)
    // BASE's centred block, which the mountain is still shaped from (R17: the aurora as it was).
    const centredTop = (17 + height - foot) / 2 - block / 2
    // On this slide the block sits low instead (`.wrapped__slide--low`: flex-end, 6vh above the
    // footer), so the sign has the mountain's body between the crest and the caption.
    let y = height - foot - 0.06 * height - block
    let textEnd = left
    let captionTop = height
    lines.forEach(([text, weight, size, track, lh, margin], i) => {
      y += margin
      let w = 0.6 * size * text.length
      if (g !== null) {
        g.font = `${weight} ${size}px Archivo`
        g.letterSpacing = `${track * size}px`
        w = g.measureText(text).width
      }
      const box = lh * size
      // Glyphs overhang a tight line box (0.88) above and below; pad by a share of the size.
      const pad = i === 0 ? 0.1 * size : 0.05 * size
      if (text === '') uniforms.uLine.value[i].set(-1e4, -1e4, -1e4, -1e4)
      else uniforms.uLine.value[i].set(left - 6, y - pad, left + w + 6, y + box + pad)
      textEnd = Math.max(textEnd, left + w)
      if (i === 1) captionTop = y - pad
      y += box
    })
    // The mountain exactly as at BASE, from the centred headline.
    const top = centredTop - 0.1 * lines[0][2] - uniforms.uSoft.value
    const peakY = clampPx(0.1 * height, top - 0.05 * height, 0.3 * height)
    const peakX = clampPx(0.35, textEnd / width + 0.04, 0.7)
    uniforms.uPeak.value.set(peakX, peakY, peakY + 0.07 * height)
    /** The crest without its noise, as `crestSmooth` in the shader. */
    const crest = (x: number): number => {
      const u = x / width
      const s1 = smoothRange(-0.1, peakX, u)
      const fall = smoothRange(peakX, 1.1, u)
      const c = peakY + 0.07 * height * (1 - s1)
      return c + (0.72 * height - peakY) * fall * (0.7 + 0.3 * fall)
    }
    /*
     * The sign at the mockup's proportions (R16, R17): 0.035 W to 0.85 W, its foot at 0.72 H rising
     * 0.144 H to the right, its scale span / 1300 px. The foot is lifted if a comma's descent would
     * reach the caption; the scale is shrunk wherever a letter's top would pass the crest (with room
     * for the crest's noise), never the crest raised.
     */
    const x0 = 0.035 * width
    const span = 0.81 * width
    const m0 = span / 1300
    const base = Math.min(0.722 * height, captionTop - SIGN_DROP * m0 - 8)
    const y1 = base - 0.144 * height
    const clear = 0.035 * height
    let m = m0
    for (let k = 0; k <= 12; k++) {
      const u = (sign.uEnd * k) / 12
      const x = x0 + (span * u * 2) / (1 + u)
      const footAt = base + ((y1 - base) * (x - x0)) / span
      m = Math.min(m, ((footAt - crest(x) - clear) * (1 + u)) / SIGN_RISE)
    }
    m = Math.max(0.05 * m0, m)
    sign.place(x0, base, span, y1, m, width, height)
    // The spill's centre is lifted into the sign and falls off squared, so little of it reaches the
    // caption, where the line mask would otherwise show its box as a darker patch.
    uniforms.uSpill.value.set(x0 + 0.495 * span, base - 150 * m, 650 * m)
    // The headline is transparent (the sign is drawn instead), so there is no line there to quiet.
    uniforms.uLine.value[0].set(-1e4, -1e4, -1e4, -1e4)
  }
  layout()

  let alive = true
  Promise.all([document.fonts?.load('900 18px Archivo'), document.fonts?.load('800 300px Archivo')])
    .then(() => {
      if (!alive) return
      sign.invalidate()
      layout()
      ctx.redraw?.()
    })
    .catch(() => {})

  const SKIP_MS = 350
  /** How far in the writing starts: as the move's burnout begins to thin. */
  const DRAW_FROM = 0.1
  /** How far in the writing is finished; the flight overlaps its last part. */
  const DRAW_TO = 0.7
  /** How far in the flight starts: the writing is most of the way across. */
  const FLY_FROM = 0.55
  /** The magnification the intro opens at: a few dozen strands fill the frame. */
  const ZOOM = 10

  const ease = (x: number): number => x * x * (3 - 2 * x)
  const span = (x: number, a: number, b: number): number =>
    Math.min(1, Math.max(0, (x - a) / (b - a)))

  /** Past this the shader is linked whether the promise said so or not. */
  const COMPILE_DEADLINE_MS = 700

  const draw = (t: number, grow = t, skipMs: number | null = null): void => {
    if (!ready && t < COMPILE_DEADLINE_MS) return
    ready = true
    sign.draw(t / 1000, skipMs)
    uniforms.uSpillN.value = sign.lit
    const q = Math.min(1, Math.max(0, grow / INTRO_MS))
    /*
     * The writing starts a beat in rather than at zero. The move that brings
     * you here burns the frame out to white for its middle half, so a sweep
     * begun at zero would be over before there was anything to see it against;
     * started here, the burnout thins away onto a curtain being written.
     */
    uniforms.uDraw.value = ease(span(q, DRAW_FROM, DRAW_TO))
    // The pull-back is even in magnification rather than in scale, so it reads
    // as one steady flight instead of a lunge and a crawl, and eases to rest.
    const fly = ease(span(q, FLY_FROM, 1))
    uniforms.uZoom.value = Math.exp(Math.log(ZOOM) * (1 - fly))
    // Nothing is dimmed for type that is not on screen yet.
    uniforms.uDim.value = ease(span(q, 0.85, 1))
    uniforms.uT.value = t / 1000
    renderer.render(scene, camera)
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  let skip = false
  /** When a skip was asked (ms) and how far the rise had to go; -1 = no skip. */
  let skipAt = -1
  let skipGap = 0
  return {
    // Past the 3 s rule on purpose: the caption waits for the sign's last letter (CLAUDE.md).
    introMs: signIntroMs(slide.headline),
    frame(t: number): void {
      if (skip) {
        skip = false
        skipAt = t
        skipGap = Math.max(0, INTRO_MS - t)
      }
      // A skip eases the rest of the rise in over SKIP_MS rather than cutting to it.
      const k = skipAt < 0 ? 0 : Math.min(1, (t - skipAt) / SKIP_MS)
      draw(t, t + skipGap * k * k * (3 - 2 * k), skipAt < 0 ? null : t - skipAt)
    },
    still(): void {
      // Every letter fully lit: a skip long since finished.
      draw(STILL_AT, STILL_AT, 1e9)
    },
    skipIntro(): void {
      skip = true
    },
    resize(w: number, h: number): void {
      width = Math.max(1, w)
      height = Math.max(1, h)
      // The buffer size changes now; the line boxes follow on a short trailing debounce.
      uniforms.uRes.value.copy(renderer.getDrawingBufferSize(new Vector2()))
      uniforms.uSize.value.set(width, height)
      uniforms.uHorizon.value = 0.84 * height
      clearTimeout(timer)
      timer = setTimeout(layout, 150)
    },
    dispose(): void {
      alive = false
      clearTimeout(timer)
      geometry.dispose()
      material.dispose()
      sign.dispose()
    }
  }
}
