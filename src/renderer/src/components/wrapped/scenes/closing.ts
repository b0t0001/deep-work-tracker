/**
 * `closing`: an aurora over a ridge, as photographed
 * (`notes/wrapped-frames/refs/aurora-abisko.jpg`). The story ends at rest.
 *
 * Three curtains of light hang across the sky. Each is drawn as rays, never
 * a wash: thin vertical strands, each with its own length and brightness, on
 * a bright cyan hem that fades up through cobalt into pink fringes. One
 * curtain hangs high over the type and sweeps down to the ridge on the right,
 * a fainter one rides behind it, and a low one burns just over the ridge on
 * the left, below the type. Stars show through everything, a black ridge cuts
 * the sky off, and a still lake takes the colour back below it in broken
 * horizontal strands.
 *
 * The whole picture is one fullscreen fragment shader in device pixels, so
 * every ray and star is crisp at the renderer's resolution. The lake is the
 * same sky function evaluated at the mirrored point, so it cannot disagree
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
import { rng } from '../sceneKitA'
import type { SceneContext, WrappedScene } from '../scene'

const INTRO_MS = 2600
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
uniform float uGrow;
uniform float uHorizon;
uniform float uTextEnd;
uniform float uHem0;
uniform vec4 uLine[3];
uniform float uSoft;
uniform vec3 uSeed;
uniform vec3 uNight;
uniform vec3 uLight;
uniform vec3 uCyan;
uniform vec3 uCobalt;
uniform vec3 uPink;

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
float vnoise(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(ihash(i), ihash(i + 1.0), f * f * (3.0 - 2.0 * f));
}
float fbm(float x) {
  return 0.5 * vnoise(x) + 0.3 * vnoise(x * 2.03 + 7.1) + 0.2 * vnoise(x * 4.11 + 3.3);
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

// One curtain. hem0/hem1: the hem's height (fraction of H) at the left and the
// right; len: the rays' length (fraction of H); pink: how far the top turns pink.
vec3 curtain(vec2 p, float hem0, float hem1, float bend, float len, float gain, float pink, float salt) {
  float u = p.x / uSize.x;
  float H = uSize.y;
  float drift = uT * 0.035;
  float hem = H * mix(hem0, hem1, smoothstep(bend, 1.05, u));
  hem += H * 0.035 * sin(u * 6.3 + salt + drift * 3.0);
  hem += H * 0.018 * sin(u * 15.0 - salt * 2.0 - drift * 5.0);
  hem += H * 0.03 * (fbm(u * 5.0 + salt) - 0.5);
  float d = hem - p.y;
  float L = H * len;
  if (d < -12.0 || d > L * 1.4) return vec3(0.0);
  // Rays lean a touch and slide with the fold, so the curtain ripples sideways.
  float rx = p.x + d * 0.08 * sin(u * 3.0 + salt) + H * 0.02 * sin(u * 9.0 + drift * 4.0 + salt);
  vec2 fine = rays(rx, 3.2, salt, 0.9);
  vec2 mid = rays(rx, 11.0, salt + 1319.0, 0.45);
  float broad = 0.25 + 0.75 * smoothstep(0.25, 0.75, fbm(rx / 110.0 + salt * 3.0 + drift * 6.0));
  broad *= broad;
  float v = d / (L * mid.y * (0.7 + 0.3 * fine.y) * uGrow + 1.0);
  // Sharp lower edge, a hot hem, then a long fade up the ray.
  // A faint scatter of light just under the hem, then nothing.
  float lower = d >= 0.0 ? 1.0 : exp(d / 7.0) * 0.6;
  float body = exp(-v * 2.0) * (1.0 - smoothstep(0.75, 1.0, v));
  float fringe = exp(-pow((v - 0.72) * 4.0, 2.0)) * 0.3 * pink;
  float strand = (0.55 * fine.x + 0.45 * mid.x * 1.3 + 0.08);
  float I = gain * broad * strand * lower;
  vec3 c = mix(uCyan, uCobalt, smoothstep(0.12, 0.6, v));
  c = mix(c, uPink, smoothstep(0.35, 0.85, v) * pink);
  vec3 col = c * I * body + uPink * I * fringe;
  // The hem burns nearly white where the ray meets it.
  // Folds catch more light: brighter knots travel along the hem.
  float knot = 0.6 + 0.9 * smoothstep(0.45, 0.85, vnoise(u * 22.0 + salt - drift * 8.0));
  col += mix(uCyan, uLight, 0.5) * I * knot * (exp(-abs(d) / 4.0) * 1.6 + exp(-max(d, 0.0) / 22.0) * 0.8);
  return col;
}

float ridgeY(float x) {
  float u = x / uSize.x;
  float H = uSize.y;
  float rise = smoothstep(0.42, 1.0, u);
  float y = uHorizon - H * (0.02 + 0.03 * fbm(u * 6.0 + 2.0) + 0.17 * rise * (0.6 + 0.5 * fbm(u * 3.2 + 5.0)));
  // Birch scrub along the crest: fine jagged teeth.
  y -= 2.0 + 5.0 * pow(ihash(floor(x / 2.0)), 6.0) * smoothstep(0.35, 0.7, vnoise(x / 40.0));
  return y;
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

// Light the scene adds at p (above the horizon): stars, curtains, cut by the ridge.
vec3 sky(vec2 p, bool withStars) {
  if (p.y > ridgeY(p.x)) return vec3(0.0);
  vec3 col = withStars ? stars(p) : vec3(0.0);
  col += curtain(p, 0.13, 0.2, 0.0, 0.22, 1.0, 0.9, uSeed.y);
  col += curtain(p, uHem0, 0.8, uTextEnd / uSize.x - 0.08, 0.4, 2.0, 1.0, uSeed.x);
  // The low curtain over the ridge on the left, under the type; it fades out to the right.
  float lowFade = 1.0 - smoothstep(uTextEnd / uSize.x, uTextEnd / uSize.x + 0.5, p.x / uSize.x);
  col += curtain(p, 0.74, 0.74, 0.0, 0.14, 2.0, 0.6, uSeed.z) * lowFade;
  return col;
}

float boxDist(vec2 p, vec4 r) {
  vec2 d = max(r.xy - p, p - r.zw);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRatio;
  vec3 light;
  if (p.y < uHorizon) {
    light = sky(p, true);
  } else {
    // The lake: the sky at the mirrored point, compressed, broken into strands by a breath of wind.
    float dy = p.y - uHorizon;
    float row = floor(dy / 2.0);
    float wob = (vnoise(row * 0.21 + uT * 0.3) - 0.5) * (1.5 + dy * 0.05);
    vec2 q = vec2(p.x + wob, uHorizon - 1.0 - dy * 1.7);
    float streak = vnoise(p.x / (40.0 + dy) + floor(dy / 2.0) * 13.7 + uT * 0.05);
    float lines = 0.35 + 0.65 * smoothstep(0.2, 0.8, streak);
    light = sky(q, false) * 1.0 * lines;
    light += stars(vec2(p.x, uHorizon - dy * 1.7)) * 0.25 * lines;
  }

  // Dim only the scene's own light, in a tight soft margin round each line of type.
  float m = 1.0;
  for (int i = 0; i < 3; i++) m = min(m, smoothstep(0.0, uSoft, boxDist(p, uLine[i])));
  light *= mix(0.03, 1.0, m);

  // Additive light, rolled off so dense rays saturate rather than clip.
  vec3 col = uNight + (1.0 - exp(-light * 1.25));
  // Film grain: a fixed speckle per device pixel.
  col += (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.012;
  gl_FragColor = vec4(col, 1.0);
}
`

const clampPx = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v))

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
    uGrow: { value: 0 },
    uHorizon: { value: 0 },
    uTextEnd: { value: 0 },
    uHem0: { value: 0.27 },
    uLine: { value: [new Vector4(), new Vector4(), new Vector4()] },
    uSoft: { value: 18 },
    // Whole numbers: the shader's hash is exact only on integers.
    uSeed: { value: new Vector3(seed(), seed(), seed()) },
    uNight: { value: rgb(palette.background) },
    uLight: { value: rgb(P.light) },
    uCyan: { value: rgb(P.cyan) },
    uCobalt: { value: rgb(P.cobalt) },
    uPink: { value: rgb(P.pink) }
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
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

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
    uniforms.uHorizon.value = 0.8 * height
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
    let y = (17 + height - foot) / 2 - block / 2
    let textEnd = left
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
      y += box
    })
    uniforms.uTextEnd.value = textEnd
    // The main curtain's hem hangs clear above the headline's margin, so the margin never cuts it.
    const top = uniforms.uLine.value[0].y - uniforms.uSoft.value
    uniforms.uHem0.value = clampPx(0.12, top / height - 0.07, 0.3)
  }
  layout()

  let alive = true
  document.fonts
    ?.load('900 18px Archivo')
    .then(() => {
      if (alive) layout()
    })
    .catch(() => {})

  const draw = (t: number): void => {
    const u = Math.min(1, Math.max(0, t / INTRO_MS))
    uniforms.uGrow.value = 0.05 + 0.95 * u * u * (3 - 2 * u)
    uniforms.uT.value = t / 1000
    renderer.render(scene, camera)
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  let skip = false
  let offset = 0
  return {
    introMs: INTRO_MS,
    frame(t: number): void {
      if (skip) {
        skip = false
        offset = Math.max(0, INTRO_MS - t)
      }
      draw(t + offset)
    },
    still(): void {
      draw(STILL_AT)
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
      uniforms.uHorizon.value = 0.8 * height
      clearTimeout(timer)
      timer = setTimeout(layout, 150)
    },
    dispose(): void {
      alive = false
      clearTimeout(timer)
      geometry.dispose()
      material.dispose()
    }
  }
}
