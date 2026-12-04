/**
 * `month`: a Swiss grid poster on paper, after Josef Muller-Brockmann
 * (`notes/wrapped-frames/refs/muller-brockmann-musica-viva.jpg`).
 *
 * Twelve cobalt columns stand on thin ink rules, one per month of the year,
 * as tall as its hours. The biggest month's column is pink and towers through
 * a yellow sun. The sun is a halftone dot field, not a fill: a disc of dots
 * that touch, then a corona of dots shrinking away across the top of the
 * poster. The columns are printed solid with a fine screen of paper showing
 * through, so nothing on the page is a flat patch.
 *
 * The whole poster is one fullscreen fragment shader in device pixels, so
 * every edge is crisp at the renderer's resolution; the month initials and
 * the one figure are drawn into a canvas the size of the chart at device
 * resolution and read back texel for texel, never stretched.
 *
 * Motion: the columns rise left to right while the sun slides down behind the
 * peak, then the figure prints. The hold breathes: a slow ripple runs out
 * through the corona's dots.
 */
import {
  CanvasTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4
} from 'three'
import { MAX_COLUMNS, monthPlan, riseAt } from '@shared/wrappedScenes/month'
import type { SceneContext, WrappedScene } from '../scene'

const STAGGER_MS = 110
const RISE_MS = 900
const SUN_FROM_MS = 250
const SUN_MS = 1700
const FIGURE_FROM_MS = 2050
const FIGURE_MS = 350
const INTRO_MS = 2400
const STILL_AT = INTRO_MS + 1200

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
uniform vec4 uChart;
uniform float uRuleLeft;
uniform float uN;
uniform float uH[${MAX_COLUMNS}];
uniform float uPeak;
uniform vec3 uSun;
uniform float uSunK;
uniform float uPitch;
uniform float uT;
uniform vec4 uMask;
uniform float uSoft;
uniform sampler2D uLabels;
uniform vec4 uLabelRect;
uniform float uFigure;
uniform vec3 uPaper;
uniform vec3 uInk;
uniform vec3 uCobalt;
uniform vec3 uPink;
uniform vec3 uYellow;

// Coverage of a shape from its signed distance in CSS px (positive inside),
// antialiased over one device pixel.
float hash(vec2 q) {
  return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453);
}

float cover(float sd) {
  return clamp(sd * uRatio + 0.5, 0.0, 1.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRatio;

  // How far outside the text's margin this pixel is: art fades to paper inside it.
  vec2 dd = max(uMask.xy - p, p - uMask.zw);
  float outside = length(max(dd, 0.0)) + min(max(dd.x, dd.y), 0.0);
  float keep = smoothstep(0.0, uSoft, outside);

  vec3 col = uPaper;

  // ---- the sun: a yellow dot screen at 15 degrees. It may run behind the type:
  // cobalt on yellow is 4.70:1 and ink on yellow 12:1, so only the columns and
  // rules, which are dark, keep out of the text's margin. The 4.70 is the
  // whole margin there is, which is why the paper tooth below stops at the
  // same margin rather than printing over it.
  const float C = 0.96593;
  const float S = 0.25882;
  vec2 q = mat2(C, S, -S, C) * p / uPitch;
  vec2 cell = floor(q) + 0.5;
  vec2 centre = mat2(C, -S, S, C) * cell * uPitch;
  float d = length(centre - uSun.xy) / uSun.z;
  float disc = 0.5 * (1.0 - 0.09 * d * d);
  float ripple = 1.0 + 0.12 * sin(d * 7.0 - uT * 0.9);
  float corona = max(0.0, 0.31 * exp(-(d - 1.0) * 1.25) * ripple - 0.035);
  float k = mix(disc, corona, smoothstep(0.985, 1.015, d)) * uSunK;
  float dotR = k * uPitch;
  float dotA = cover(dotR - length(p - centre));
  col = mix(col, uYellow, dotA);

  float x0 = uChart.x;
  float x1 = uChart.y;
  float top = uChart.z;
  float base = uChart.w;
  float cw = (x1 - x0) / max(uN, 1.0);

  // ---- the grid: a hairline at every column boundary.
  if (uN > 0.0 && p.y > top && p.y < base) {
    float j = clamp(floor((p.x - x0) / cw + 0.5), 0.0, uN);
    float dx = abs(p.x - (x0 + j * cw)) * uRatio;
    col = mix(col, uInk, 0.26 * clamp(1.0 - dx, 0.0, 1.0) * keep);
  }

  // ---- the columns, printed solid with a fine screen of paper in them.
  float i = floor((p.x - x0) / cw);
  if (uN > 0.0 && i >= 0.0 && i < uN) {
    float h = uH[int(i)] * (base - top);
    float lx = p.x - x0 - i * cw;
    float inset = cw * 0.085;
    float sd = min(min(lx - inset, cw - inset - lx), min(p.y - (base - h), base - p.y));
    float a = cover(sd) * step(0.01, h);
    // A 45-degree screen of tiny paper holes, so the column is ink on paper, not a fill.
    vec2 hq = mat2(0.7071, 0.7071, -0.7071, 0.7071) * p / (uPitch * 0.42);
    float hole = cover(0.13 * uPitch * 0.42 - length(fract(hq) - 0.5) * uPitch * 0.42);
    a *= 1.0 - 0.75 * hole;
    // Ink lies a little unevenly in a solid, as it does off a drum.
    a *= 0.94 + 0.06 * hash(floor(p / (uPitch * 0.6)));
    a *= keep;
    col = mix(col, abs(i - uPeak) < 0.5 ? uPink : uCobalt, a);
  }

  // ---- the baseline, run across the whole poster under the text.
  if (uN > 0.0) {
    float sdb = min(min(p.y - base, base + 2.0 - p.y), min(p.x - uRuleLeft, x1 - p.x));
    col = mix(col, uInk, cover(sdb));
  }

  // ---- labels: initials in red, the figure in green, read texel for texel.
  vec2 lu = (gl_FragCoord.xy - uLabelRect.xy) / uLabelRect.zw;
  if (lu.x >= 0.0 && lu.y >= 0.0 && lu.x <= 1.0 && lu.y <= 1.0) {
    vec4 l = texture2D(uLabels, lu);
    float la = l.a * max(l.r, l.g * uFigure) * keep;
    col = mix(col, uInk, la);
  }

  // Paper tooth: a fixed speckle per device pixel, so the sheet reads printed,
  // not flat - everywhere but under the type, where it is the whole of the
  // contrast failure. Cobalt on the sun's yellow is 4.70:1 with nothing to
  // spare, and a 3% speckle over the yellow takes it to 4.41:1, which the
  // story check reads as 1.3% of the headline's glyphs below the floor. It is
  // suppressed through the same keep margin the columns use, so the only
  // thing that changes under the words is a speckle of three percent.
  col *= 1.0 - 0.03 * hash(floor(gl_FragCoord.xy)) * keep;
  gl_FragColor = vec4(col, 1.0);
}
`

/*
 * The type's sizes, from main.css (`.wrapped__headline`, `__caption`,
 * `__detail`, and the advance button's padding). Measured, so the columns can
 * start just past the widest line of this year's text instead of a guess:
 * "May" leaves more room than "September".
 */
const clampPx = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v))

export default function month(ctx: SceneContext): WrappedScene {
  const { renderer, palette, slide, textBox } = ctx
  const P = palette.hues
  const plan = monthPlan(slide.chart?.kind === 'bars' ? slide.chart.bars : undefined)
  const n = plan.heights.length
  let width = ctx.width
  let height = ctx.height
  let ratio = renderer.getPixelRatio()

  const labels = document.createElement('canvas')
  labels.width = labels.height = 1
  const labelTex = new CanvasTexture(labels)
  // Linear is exact here: the canvas matches the target texel for texel.
  labelTex.minFilter = LinearFilter
  labelTex.magFilter = LinearFilter
  labelTex.generateMipmaps = false

  const uniforms = {
    uRes: { value: new Vector2(1, 1) },
    uRatio: { value: ratio },
    uChart: { value: new Vector4() },
    uRuleLeft: { value: 0 },
    uN: { value: n },
    uH: { value: new Array<number>(MAX_COLUMNS).fill(0) },
    uPeak: { value: plan.peak },
    uSun: { value: new Vector3() },
    uSunK: { value: 0 },
    uPitch: { value: 7 },
    uT: { value: 0 },
    uMask: { value: new Vector4() },
    uSoft: { value: 18 },
    uLabels: { value: labelTex },
    uLabelRect: { value: new Vector4(0, 0, 1, 1) },
    uFigure: { value: 0 },
    uPaper: { value: rgb(P.paper) },
    uInk: { value: rgb(P.ink) },
    uCobalt: { value: rgb(P.cobalt) },
    uPink: { value: rgb(P.pink) },
    uYellow: { value: rgb(P.yellow) }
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

  /** Final sun position (CSS px), before the slide-in. */
  const sun = new Vector3()

  const measure = (): number => {
    const g = document.createElement('canvas').getContext('2d')
    if (g === null) return textBox.right * width
    const lines: [string, number, number, number][] = [
      [slide.headline, 900, clampPx(56, 0.105 * width, 184), -0.045],
      [slide.caption, 600, clampPx(19, 0.023 * width, 40), -0.015],
      [slide.detail ?? '', 500, clampPx(13, 0.011 * width, 18), 0]
    ]
    let widest = 0
    for (const [text, weight, size, track] of lines) {
      g.font = `${weight} ${size}px Archivo`
      g.letterSpacing = `${track * size}px`
      widest = Math.max(widest, g.measureText(text).width)
    }
    return clampPx(28, 0.06 * width, 120) + widest
  }

  const layout = (): void => {
    ratio = renderer.getPixelRatio()
    const buf = renderer.getDrawingBufferSize(new Vector2())
    uniforms.uRes.value.copy(buf)
    uniforms.uRatio.value = ratio

    const textEnd = measure()
    const x0 = clampPx(0.5 * width, textEnd + 0.045 * width, 0.62 * width)
    const x1 = 0.965 * width
    const top = 0.115 * height
    const base = 0.855 * height
    const cw = (x1 - x0) / Math.max(n, 1)
    uniforms.uChart.value.set(x0, x1, top, base)
    uniforms.uRuleLeft.value = clampPx(28, 0.06 * width, 120)
    uniforms.uMask.value.set(
      -1e4,
      textBox.top * height,
      textEnd + 0.012 * width,
      textBox.bottom * height
    )
    uniforms.uSoft.value = Math.max(12, 0.012 * width)
    uniforms.uPitch.value = Math.max(5, 0.0085 * height)

    const R = 0.215 * height
    const at = plan.peak >= 0 ? plan.peak : (n - 1) / 2
    sun.set(x0 + (at + 0.5) * cw, top + R * 0.95, R)

    // The labels' canvas covers the chart, at device resolution, on whole device pixels.
    const fsMonth = Math.max(11, 0.0155 * height)
    const fsFigure = Math.max(14, 0.021 * height)
    const left = Math.floor((x0 - fsFigure * 3) * ratio)
    const right = Math.ceil((x1 + fsFigure * 3) * ratio)
    const upper = Math.floor((top - fsFigure * 2.2) * ratio)
    const lower = Math.ceil((base + fsMonth * 3) * ratio)
    labels.width = Math.max(1, right - left)
    labels.height = Math.max(1, lower - upper)
    uniforms.uLabelRect.value.set(left, buf.y - lower, labels.width, labels.height)
    const g = labels.getContext('2d')
    if (g !== null) {
      g.clearRect(0, 0, labels.width, labels.height)
      g.setTransform(ratio, 0, 0, ratio, -left, -upper)
      g.textAlign = 'center'
      g.textBaseline = 'alphabetic'
      g.fillStyle = '#ff0000'
      g.font = `700 ${fsMonth}px Archivo`
      plan.initials.forEach((ch, i) => g.fillText(ch, x0 + (i + 0.5) * cw, base + fsMonth * 1.9))
      if (plan.peak >= 0) {
        g.fillStyle = '#00ff00'
        g.font = `800 ${fsFigure}px Archivo`
        const colTop = base - plan.heights[plan.peak] * (base - top)
        g.fillText(plan.figure, x0 + (plan.peak + 0.5) * cw, colTop - fsFigure * 0.65)
      }
    }
    labelTex.dispose()
    labelTex.needsUpdate = true
  }
  layout()

  let alive = true
  document.fonts
    ?.load('800 18px Archivo')
    .then(() => {
      if (alive) layout()
    })
    .catch(() => {})

  const draw = (t: number): void => {
    for (let i = 0; i < n; i++)
      uniforms.uH.value[i] = plan.heights[i] * riseAt(i, n, t, STAGGER_MS, RISE_MS)
    const s = Math.min(1, Math.max(0, (t - SUN_FROM_MS) / SUN_MS))
    const e = 1 - Math.pow(1 - s, 3)
    uniforms.uSun.value.set(sun.x, sun.y - (1 - e) * 0.55 * height, sun.z)
    uniforms.uSunK.value = e
    const f = Math.min(1, Math.max(0, (t - FIGURE_FROM_MS) / FIGURE_MS))
    uniforms.uFigure.value = f
    uniforms.uT.value = t / 1000
    renderer.render(scene, camera)
  }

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
      width = w
      height = h
      layout()
    },
    dispose(): void {
      alive = false
      geometry.dispose()
      material.dispose()
      labelTex.dispose()
    }
  }
}
