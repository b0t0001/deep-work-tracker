/**
 * Projects: a two-drum risograph print. The year's top projects are pink
 * halftone pills, each over a cobalt pass printed a little off-register so the
 * two overprint to violet; a yellow halftone sun sits behind the first; each
 * label is printed in ink. Everything is on paper.
 *
 * The whole print is one fullscreen fragment shader, so every halftone dot is
 * computed per device pixel - a real dot at native resolution, never a
 * stretched raster - and the inks multiply the way translucent riso inks do.
 * The labels are drawn once into a canvas the size of the drawing buffer and
 * read back pixel for pixel.
 *
 * The shader writes display (sRGB) values: the host copies targets to the
 * screen without encoding, so colours are passed converted and there is no
 * colorspace include.
 *
 * Motion: the yellow drum stamps the sun, then each pill prints cobalt then
 * pink, each pass landing with a small registration wobble that settles.
 * Then the print holds, the cobalt drum breathing by under a pixel.
 *
 * Draw calls: 1.
 */
import {
  CanvasTexture,
  Color,
  LinearFilter,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4
} from 'three'
import type { SceneFactory } from '../scene'

const MAX_PILLS = 5
/** The most text lines held clear; more than this falls back to the whole text box. */
const MAX_KEEP = 8
/** The most of the window's width one label may take from the bars' scale. */
const LABEL_CLAIM = 0.12
// The warp in lasts 1.1 s; the print starts as it clears, so the stamps are seen.
const SUN_AT = 900
const FIRST_PASS_AT = 1150
const PILL_EVERY = 320
const PINK_AFTER = 160
const SETTLE_MS = 380
const INTRO_MS = FIRST_PASS_AT + (MAX_PILLS - 1) * PILL_EVERY + PINK_AFTER + SETTLE_MS

const QUAD_VERT = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const PRINT_FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uPr;
uniform float uStep;
uniform vec3 uPaper;
uniform vec3 uInk;
uniform vec3 uPink;
uniform vec3 uCobalt;
uniform vec3 uYellow;
uniform int uCount;
uniform vec4 uPill[${MAX_PILLS}];
uniform vec4 uPinkS[${MAX_PILLS}];
uniform vec4 uCobS[${MAX_PILLS}];
uniform float uLabelA[${MAX_PILLS}];
uniform vec4 uSun;
uniform vec2 uSunOff;
uniform vec4 uKeep[${MAX_KEEP}];
uniform int uKeepN;
uniform sampler2D uLabels;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Uneven ink: a riso drum starves in soft patches and in bands along its travel.
float inkFlow(vec2 p, float seed) {
  return 0.84 + 0.22 * vnoise(p / 85.0 + seed) + 0.1 * vnoise(vec2(p.x / 700.0, p.y / 9.0) + seed);
}
// One drum's dot screen at angle a: coverage of the four nearest dots, each
// as big as sqrt(density) and jittered the way a real screen never is.
float screen(vec2 p, float a, float dens, float seed) {
  float c = cos(a), s = sin(a);
  vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y) / uStep;
  vec2 base = floor(q - 0.5);
  float flow = inkFlow(p, seed);
  float cov = 0.0;
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 2; j++) {
      vec2 cell = base + vec2(float(i), float(j));
      float d = length(q - cell - 0.5) * uStep;
      float r = uStep * 0.52 * sqrt(dens) * (0.9 + 0.2 * hash(cell + seed)) * flow;
      cov = max(cov, clamp((r - d) * uPr + 0.5, 0.0, 1.0));
    }
  }
  return cov;
}
// The sun is a halftone ball: dots full at the middle, thinning to the rim,
// each sized by where its own centre sits.
float sunScreen(vec2 p) {
  float a = 0.7;
  float c = cos(a), s = sin(a);
  vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y) / uStep;
  vec2 base = floor(q - 0.5);
  float flow = inkFlow(p, 7.0);
  float cov = 0.0;
  for (int i = 0; i < 2; i++) {
    for (int j = 0; j < 2; j++) {
      vec2 cell = base + vec2(float(i), float(j));
      vec2 cq = (cell + 0.5) * uStep;
      vec2 centre = vec2(c * cq.x - s * cq.y, s * cq.x + c * cq.y);
      float k = length(centre - uSun.xy) / uSun.z;
      float dens = mix(1.15, 0.45, smoothstep(0.35, 1.0, k));
      float d = length(q - cell - 0.5) * uStep;
      float r = uStep * 0.52 * sqrt(dens) * (0.9 + 0.2 * hash(cell + 7.0)) * flow;
      cov = max(cov, clamp((r - d) * uPr + 0.5, 0.0, 1.0));
    }
  }
  return cov;
}
// A pill: x0, top, length, height. Signed distance, CSS px.
float pillSd(vec2 p, vec4 b) {
  float r = b.w * 0.5;
  vec2 a = vec2(b.x + r, b.y + r);
  vec2 e = vec2(b.x + b.z - r, b.y + r);
  vec2 pa = p - a, ba = e - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
  return length(pa - ba * h) - r;
}
float edge(float sd) { return clamp(0.5 - sd * uPr, 0.0, 1.0); }

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uPr;

  // Keep the drums off the slide's text, with a soft margin.
  float keep = 1.0;
  for (int i = 0; i < ${MAX_KEEP}; i++) {
    if (i >= uKeepN) break;
    vec2 kd = max(uKeep[i].xy - p, p - uKeep[i].zw);
    keep = min(keep, smoothstep(0.0, 14.0, max(kd.x, kd.y)));
  }

  // Each drum takes the pill nearest it (pills never overlap), so a pixel
  // pays for one screen per drum rather than one per pill.
  float pinkSd = 1e5, cobSd = 1e5, pinkInk = 0.0, cobInk = 0.0, pinkDens = 0.7, cobDens = 0.42;
  float label = 0.0, rowD = 1e5;
  for (int i = 0; i < ${MAX_PILLS}; i++) {
    if (i >= uCount) break;
    float sp = pillSd(p - uPinkS[i].xy, uPill[i]);
    if (sp < pinkSd) { pinkSd = sp; pinkInk = uPinkS[i].z; pinkDens = uPinkS[i].w; }
    float sc = pillSd(p - uCobS[i].xy, uPill[i]);
    if (sc < cobSd) { cobSd = sc; cobInk = uCobS[i].z; cobDens = uCobS[i].w; }
    float dy = abs(p.y - uPill[i].y - uPill[i].w * 0.5);
    if (dy < rowD) { rowD = dy; label = uLabelA[i]; }
  }

  float cp = 0.0, cc = 0.0, cy = 0.0;
  if (pinkInk > 0.0 && pinkSd < 2.0)
    cp = edge(pinkSd) * pinkInk * screen(p, 0.26, pinkDens * (0.6 + 0.4 * pinkInk), 3.0);
  if (cobInk > 0.0 && cobSd < 2.0)
    cc = edge(cobSd) * cobInk * screen(p, 1.31, cobDens * (0.6 + 0.4 * cobInk), 5.0);
  vec2 ps = p - uSunOff;
  float sunSd = length(ps - uSun.xy) - uSun.z;
  if (uSun.w > 0.0 && sunSd < 2.0) cy = edge(sunSd) * uSun.w * sunScreen(ps);

  // Paper: a faint tooth and the odd dark fleck of pulp.
  vec3 col = uPaper * (1.0 + (hash(floor(p * 1.5)) - 0.5) * 0.035);
  vec2 fc = floor(p / 19.0);
  float fleck = step(0.965, hash(fc + 11.0));
  vec2 fp = (fc + 0.2 + 0.6 * vec2(hash(fc + 3.0), hash(fc + 5.0))) * 19.0;
  col *= 1.0 - fleck * 0.16 * clamp((0.7 - length(p - fp)) * uPr + 0.5, 0.0, 1.0);

  // The inks are translucent: each one filters what is under it.
  col *= mix(vec3(1.0), uYellow, cy * keep);
  col *= mix(vec3(1.0), uCobalt, cc * keep);
  col *= mix(vec3(1.0), uPink, cp * keep);

  float lab = texture2D(uLabels, gl_FragCoord.xy / uRes).a * label;
  col = mix(col, uInk, lab);
  gl_FragColor = vec4(col, 1.0);
}
`

/** A hex as the display value the target must hold (no encoding on the way out). */
const display = (hex: string): Color => new Color(hex).convertLinearToSRGB()

/** A seeded random, so the misregistration is the same print every time. */
function rng(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

interface Pill {
  x0: number
  top: number
  len: number
  h: number
  label: string
  value: string
  /** The label's type size against the usual, when a long name had to shrink. */
  scale: number
}

/** How far a stamp has landed `u` ms after it began, and its wobble. */
function stamp(u: number, dir: Vector2, amp: number): { ink: number; dx: number; dy: number } {
  if (u < 0) return { ink: 0, dx: 0, dy: 0 }
  const w = amp * Math.exp(-u / 110) * Math.cos(u / 38)
  return { ink: Math.min(1, u / 70), dx: dir.x * w, dy: dir.y * w }
}

const scene: SceneFactory = (ctx) => {
  const { renderer, palette } = ctx
  const hues = palette.hues
  const rows = (ctx.slide.rows ?? []).slice(0, MAX_PILLS)
  const n = rows.length
  const rand = rng(31)
  // Every stamp lands from its own direction.
  const dirs = Array.from({ length: MAX_PILLS * 2 + 1 }, () => {
    const a = rand() * Math.PI * 2
    return new Vector2(Math.cos(a), Math.sin(a))
  })
  const jitter = Array.from({ length: MAX_PILLS }, () => new Vector2(rand() - 0.5, rand() - 0.5))

  let W = Math.max(1, ctx.width)
  let H = Math.max(1, ctx.height)
  let pills: Pill[] = []
  const sun = new Vector4()
  let bh = 1

  // The label canvas, also used to measure the labels before the layout.
  const canvas = document.createElement('canvas')
  const measure = canvas.getContext('2d')
  const LABEL_FONT = (px: number): string => `600 ${px.toFixed(1)}px Archivo, system-ui, sans-serif`
  const VALUE_FONT = (px: number): string => `800 ${px.toFixed(1)}px Archivo, system-ui, sans-serif`
  const widthOf = (text: string, font: string): number => {
    if (measure === null) return text.length * 0.6 * parseFloat(font.split(' ')[1])
    measure.font = font
    return measure.measureText(text).width
  }

  /**
   * Where the slide's text lines actually are, as main.css sets them:
   * `.wrapped__advance` pads clamp(28px, 6vw, 120px) and centres the slide
   * (max 1100px) between the bars and the footer; headline, caption and
   * detail take their clamp() sizes and line heights. Letter-spacing is
   * negative and left out, so a measure errs wide. Each rect is the line plus
   * 2.5% W to its right; null if anything could not be measured.
   */
  type Keep = { l: number; t: number; r: number; b: number }
  let keeps: Keep[] = []
  const measuredLines = (): Keep[] | null => {
    if (measure === null) return null
    const clamp = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v))
    const vw = W / 100
    const pad = clamp(28, 6 * vw, 120)
    const maxW = Math.max(1, Math.min(1100, W - 2 * pad))
    const head = ctx.slide.headline ?? ''
    const long = head.length > 12
    const hs = long ? clamp(40, 6 * vw, 104) : clamp(56, 10.5 * vw, 184)
    const cs = clamp(19, 2.3 * vw, 40)
    const ds = clamp(13, 1.1 * vw, 18)
    const blocks = [
      { text: head, weight: 900, size: hs, lh: long ? 0.95 : 0.88, gap: 0 },
      { text: ctx.slide.caption ?? '', weight: 600, size: cs, lh: 1.15, gap: 10 },
      { text: ctx.slide.detail ?? '', weight: 500, size: ds, lh: 1.3, gap: 18 }
    ].filter((x) => x.text !== '')
    const lines: { w: number; h: number; gap: number }[] = []
    for (const blk of blocks) {
      measure.font = `${blk.weight} ${blk.size}px Archivo, system-ui, sans-serif`
      let line = ''
      let first = true
      const push = (text: string): void => {
        lines.push({
          w: measure.measureText(text).width,
          h: blk.size * blk.lh,
          gap: first ? blk.gap : 0
        })
        first = false
      }
      for (const word of blk.text.split(' ')) {
        const next = line === '' ? word : `${line} ${word}`
        if (line !== '' && measure.measureText(next).width > maxW) {
          push(line)
          line = word
        } else line = next
      }
      push(line)
    }
    if (lines.length === 0 || lines.length > MAX_KEEP) return null
    if (!lines.every((x) => Number.isFinite(x.w) && Number.isFinite(x.h))) return null
    const total = lines.reduce((s, x) => s + x.h + x.gap, 0)
    // Bars above about 18px, footer below about 65px.
    let y = (18 + H - 65) / 2 - total / 2
    return lines.map((x) => {
      y += x.gap
      const k = {
        l: pad,
        t: y - 0.012 * H,
        r: pad + Math.min(x.w, maxW) + 0.025 * W,
        b: y + x.h + 0.012 * H
      }
      y += x.h
      return k
    })
  }
  /** The measured lines, or the whole text box when measuring fails. */
  const textKeeps = (): Keep[] => {
    const b = ctx.textBox
    return (
      measuredLines() ?? [
        { l: b.left * W, t: b.top * H, r: b.right * W + 0.012 * W, b: b.bottom * H }
      ]
    )
  }

  const layout = (): void => {
    const right = 0.965 * W
    bh = Math.min(0.115 * H, (0.15 * W) / 1.6)
    const gap = 0.3 * bh
    const labelGap = 0.22 * bh
    const minLen = 1.7 * bh
    // Anchored at the top, so the first (longest) pill clears the text.
    const top0 = 0.1375 * H
    const margin = 0.04 * W
    const shares = rows.map((r) =>
      Number.isFinite(r.share) ? Math.min(1, Math.max(0, r.share)) : 0
    )
    keeps = textKeeps()
    // A row level with a text line keeps clear of that line's right edge;
    // a row with no line beside it only keeps off the window edge.
    const bounds = rows.map((_, i) => {
      const y = top0 + i * (bh + gap)
      return keeps.reduce((m, k) => (y + bh > k.t && y < k.b ? Math.max(m, k.r) : m), margin)
    })
    const widest = (label: string, value: string, q: number): number =>
      Math.max(widthOf(label, LABEL_FONT(0.21 * bh * q)), widthOf(value, VALUE_FONT(0.25 * bh * q)))
    // One scale for every pill, as long as it can be while every label still
    // fits inside its bound: the bars stay proportional and the art spreads.
    // A label claims at most LABEL_CLAIM of the width here, so one long name
    // shrinks its own type rather than every bar on the slide.
    let maxL = 0.52 * W
    shares.forEach((sh, i) => {
      const claim = Math.min(widest(rows[i].label, rows[i].value, 1), LABEL_CLAIM * W)
      if (sh > 0) maxL = Math.min(maxL, (right - bounds[i] - labelGap - claim) / sh)
    })
    maxL = Math.max(minLen, maxL)
    pills = rows.map((r, i) => {
      const len = Math.max(minLen, shares[i] * maxL)
      const x0 = right - len
      // Measured against the room left of its pill: set smaller down to a
      // floor, then cut short.
      const room = Math.max(0, x0 - labelGap - bounds[i])
      let k = 1
      while (k > 0.62 && widest(r.label, r.value, k) > room) k -= 0.04
      let label = r.label
      if (widest(label, r.value, k) > room) {
        const font = LABEL_FONT(0.21 * bh * k)
        while (label.length > 1 && widthOf(label + '…', font) > room) label = label.slice(0, -1)
        label = label.trimEnd() + '…'
      }
      return { x0, top: top0 + i * (bh + gap), len, h: bh, label, value: r.value, scale: k }
    })
    const first = pills[0] ?? { x0: right - maxL, top: top0, len: maxL, h: bh }
    const cy = first.top + first.h * 0.5
    const r = 1.3 * bh
    // Behind the first pill, pushed right only as far as clearing every text
    // line takes.
    let cx = first.x0 + 0.4 * first.len
    for (const k of keeps) {
      const dy = Math.max(0, k.t - cy, cy - k.b)
      if (dy < r) cx = Math.max(cx, k.r + Math.sqrt(r * r - dy * dy))
    }
    sun.set(cx, cy, r, 0)
  }
  layout()

  // ---- labels, printed in ink, at the drawing buffer's own resolution
  const labels = new CanvasTexture(canvas)
  labels.colorSpace = NoColorSpace
  labels.generateMipmaps = false
  labels.minFilter = LinearFilter
  labels.magFilter = LinearFilter
  const paintLabels = (): void => {
    const pr = renderer.getPixelRatio()
    const cw = Math.max(1, Math.round(W * pr))
    const ch = Math.max(1, Math.round(H * pr))
    if (canvas.width !== cw || canvas.height !== ch) {
      labels.dispose()
      canvas.width = cw
      canvas.height = ch
    }
    const c = measure
    if (c === null) return
    c.setTransform(pr, 0, 0, pr, 0, 0)
    c.clearRect(0, 0, W, H)
    c.fillStyle = '#000'
    c.textAlign = 'right'
    c.textBaseline = 'middle'
    for (const p of pills) {
      const x = p.x0 - 0.22 * bh
      const y = p.top + p.h / 2
      c.font = LABEL_FONT(0.21 * bh * p.scale)
      c.fillText(p.label, x, y - 0.146 * bh * p.scale)
      c.font = VALUE_FONT(0.25 * bh * p.scale)
      c.fillText(p.value, x, y + 0.146 * bh * p.scale)
    }
    labels.needsUpdate = true
  }
  paintLabels()
  let alive = true

  const pillU = Array.from({ length: MAX_PILLS }, () => new Vector4())
  const pinkS = Array.from({ length: MAX_PILLS }, () => new Vector4())
  const cobS = Array.from({ length: MAX_PILLS }, () => new Vector4())
  const labelA = new Array<number>(MAX_PILLS).fill(0)
  const sunOff = new Vector2()
  const res = new Vector2()
  const keepU = Array.from({ length: MAX_KEEP }, () => new Vector4())

  const material = new ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: PRINT_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uRes: { value: res },
      uPr: { value: 1 },
      uStep: { value: 1 },
      uPaper: { value: display(palette.background) },
      uInk: { value: display(hues.ink) },
      uPink: { value: display(hues.pink) },
      uCobalt: { value: display(hues.cobalt) },
      uYellow: { value: display(hues.yellow) },
      uCount: { value: n },
      uPill: { value: pillU },
      uPinkS: { value: pinkS },
      uCobS: { value: cobS },
      uLabelA: { value: labelA },
      uSun: { value: sun },
      uSunOff: { value: sunOff },
      uKeep: { value: keepU },
      uKeepN: { value: 0 },
      uLabels: { value: labels }
    }
  })
  const quad = new Mesh(new PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  const world = new Scene()
  world.add(quad)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const sizeUniforms = (): void => {
    const pr = renderer.getPixelRatio()
    res.set(Math.round(W * pr), Math.round(H * pr))
    material.uniforms.uPr.value = pr
    material.uniforms.uStep.value = 0.0072 * H
    keeps.forEach((k, i) => keepU[i].set(k.l, k.t, k.r, k.b))
    material.uniforms.uKeepN.value = keeps.length
    pills.forEach((p, i) => pillU[i].set(p.x0, p.top, p.len, p.h))
  }
  sizeUniforms()
  // Archivo may arrive after the first measure: lay out and print again with it.
  // Every weight measured here: the text's 500, 600 and 900, and the labels' 600 and 800.
  Promise.all([500, 600, 800, 900].map((w) => document.fonts?.load(`${w} 24px Archivo`)))
    .then(() => {
      if (!alive) return
      layout()
      sizeUniforms()
      paintLabels()
    })
    .catch(() => {})

  const pose = (t: number): void => {
    // Registration: cobalt rests down and right of pink, as the frame prints it.
    const cobRest = new Vector2(0.17 * bh, 0.125 * bh)
    const breathe = new Vector2(
      0.8 * Math.sin(Math.max(0, t - INTRO_MS) / 1600),
      0.6 * Math.cos(Math.max(0, t - INTRO_MS) / 2300)
    ).multiplyScalar(Math.min(1, Math.max(0, t - INTRO_MS) / 1500))
    const amp = 0.07 * bh
    const s = stamp(t - SUN_AT, dirs[MAX_PILLS * 2], amp)
    sun.w = s.ink
    sunOff.set(s.dx, s.dy)
    for (let i = 0; i < n; i++) {
      const at = FIRST_PASS_AT + i * PILL_EVERY
      const c = stamp(t - at, dirs[i * 2], amp)
      cobS[i].set(cobRest.x + c.dx + breathe.x, cobRest.y + c.dy + breathe.y, c.ink, 0.42)
      const k = stamp(t - at - PINK_AFTER, dirs[i * 2 + 1], amp)
      pinkS[i].set(jitter[i].x * 2 + k.dx, jitter[i].y * 2 + k.dy, k.ink, i === 0 ? 1.1 : 0.72)
      labelA[i] = Math.min(1, Math.max(0, (t - at - PINK_AFTER - 60) / 120))
    }
  }

  let offset = 0
  let last = 0
  const draw = (t: number): void => {
    pose(t)
    renderer.render(world, camera)
  }

  return {
    introMs: INTRO_MS,
    frame(t) {
      last = t
      draw(t + offset)
    },
    still() {
      draw(INTRO_MS)
    },
    skipIntro() {
      offset = Math.max(offset, INTRO_MS - last)
    },
    resize(width, height) {
      W = Math.max(1, width)
      H = Math.max(1, height)
      layout()
      sizeUniforms()
      paintLabels()
    },
    dispose() {
      alive = false
      quad.geometry.dispose()
      material.dispose()
      labels.dispose()
    }
  }
}

export default scene
